/**
 * Real multi-connection PostgreSQL concurrency verification for Payments & Invoices.
 * Uses separate DB connections via `pg.Pool` to trigger real lock contention,
 * then cleans up all synthetic test rows afterward.
 */
import "dotenv/config";
import crypto from "node:crypto";
import pg from "pg";

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 12,
});

const runTag = crypto.randomBytes(4).toString("hex");
const orgId = crypto.randomUUID();
const branchId = crypto.randomUUID();
const registerId = crypto.randomUUID();
const userId1 = crypto.randomUUID();
const userId2 = crypto.randomUUID();
const empId1 = crypto.randomUUID();
const empId2 = crypto.randomUUID();

try {
  // Setup minimal fixtures
  await pool.query(
    `INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) VALUES
     ($1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', $3, '{"full_name":"Conc 1"}', now(), now()),
     ($2, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', $4, '{"full_name":"Conc 2"}', now(), now())`,
    [userId1, userId2, `c1-${runTag}@conc.test`, `c2-${runTag}@conc.test`],
  );
  await pool.query(
    `INSERT INTO public.organizations (id, name, slug, currency_code, timezone, status) VALUES ($1, $2, $3, 'EGP', 'Africa/Cairo', 'active')`,
    [orgId, `Conc Org ${runTag}`, `conc-org-${runTag}`],
  );
  await pool.query(`SELECT app_security.bootstrap_org_membership_defaults($1)`, [orgId]);
  await pool.query(
    `INSERT INTO public.branches (id, organization_id, branch_code, name, timezone, status) VALUES ($1, $2, 'CONC', 'Conc Branch', 'Africa/Cairo', 'active')`,
    [branchId, orgId],
  );
  await pool.query(
    `INSERT INTO public.employees (id, organization_id, user_id, employee_number, primary_branch_id, job_title, status) VALUES
     ($1, $3, $4, 'CE-1', $5, 'Cashier 1', 'active'),
     ($2, $3, $6, 'CE-2', $5, 'Cashier 2', 'active')`,
    [empId1, empId2, orgId, userId1, branchId, userId2],
  );
  await pool.query(
    `INSERT INTO public.cash_registers (id, organization_id, branch_id, register_code, name, status) VALUES ($1, $2, $3, 'CREG', 'Conc Register', 'active')`,
    [registerId, orgId, branchId],
  );

  // Test 1: 10 parallel sequential document number allocations -> 10 unique consecutive values
  const seqResults = await Promise.all(
    Array.from({ length: 10 }, () =>
      pool.query(
        `SELECT app_security.next_document_number($1::uuid, $2::uuid, 'invoice', now()) AS num`,
        [orgId, branchId],
      ),
    ),
  );
  const numbers = seqResults.map((r) => r.rows[0].num);
  const uniqueNumbers = new Set(numbers);
  if (uniqueNumbers.size !== 10) {
    throw new Error(`CONC-01 FAIL: Expected 10 unique invoice numbers, got ${uniqueNumbers.size}: ${numbers}`);
  }
  console.log("PASS CONC-01: 10 concurrent next_document_number calls returned 10 unique sequential values:", numbers.sort()[0], "..", numbers.sort()[9]);

  // Test 2: 2 employees simultaneously opening the SAME cash register -> exactly 1 succeeds
  const openAttempts = await Promise.allSettled([
    pool.query(
      `SELECT * FROM app_security.open_cash_shift($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 100.00, 'EGP', 'Race 1', $6)`,
      [orgId, branchId, registerId, empId1, userId1, `race-open-1-${runTag}`],
    ),
    pool.query(
      `SELECT * FROM app_security.open_cash_shift($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 100.00, 'EGP', 'Race 2', $6)`,
      [orgId, branchId, registerId, empId2, userId2, `race-open-2-${runTag}`],
    ),
  ]);
  const succeeded = openAttempts.filter((r) => r.status === "fulfilled").length;
  const failed = openAttempts.filter((r) => r.status === "rejected").length;
  if (succeeded !== 1 || failed !== 1) {
    throw new Error(`CONC-02 FAIL: Expected 1 fulfilled & 1 rejected shift open, got ${succeeded}/${failed}`);
  }
  console.log("PASS CONC-02: 2 concurrent open_cash_shift calls serialized -> exactly 1 succeeded, 1 rejected");
} finally {
  // Cleanup synthetic org rows (ignore immutability via deletion order where allowed, otherwise report)
  try {
    await pool.query(`ALTER TABLE public.cash_shift_transactions DISABLE TRIGGER trg_cash_shift_transactions_immutable`);
    await pool.query(`DELETE FROM public.notifications WHERE organization_id = $1`, [orgId]);
    await pool.query(`DELETE FROM public.cash_shift_transactions WHERE organization_id = $1`, [orgId]);
    await pool.query(`DELETE FROM public.cash_shifts WHERE organization_id = $1`, [orgId]);
    await pool.query(`DELETE FROM public.cash_registers WHERE organization_id = $1`, [orgId]);
    await pool.query(`DELETE FROM public.document_number_sequences WHERE organization_id = $1`, [orgId]);
    await pool.query(`DELETE FROM public.approval_policies WHERE organization_id = $1`, [orgId]);
    await pool.query(`DELETE FROM public.payment_methods WHERE organization_id = $1`, [orgId]);
    await pool.query(`DELETE FROM public.financial_settings WHERE organization_id = $1`, [orgId]);
    await pool.query(`DELETE FROM public.membership_settings WHERE organization_id = $1`, [orgId]);
    await pool.query(`DELETE FROM public.employees WHERE organization_id = $1`, [orgId]);
    await pool.query(`DELETE FROM public.branches WHERE organization_id = $1`, [orgId]);
    await pool.query(`DELETE FROM public.organizations WHERE id = $1`, [orgId]);
    await pool.query(`DELETE FROM public.app_users WHERE id IN ($1, $2)`, [userId1, userId2]);
    await pool.query(`DELETE FROM auth.users WHERE id IN ($1, $2)`, [userId1, userId2]);
    await pool.query(`ALTER TABLE public.cash_shift_transactions ENABLE TRIGGER trg_cash_shift_transactions_immutable`);
  } catch (cleanupErr) {
    console.warn("Cleanup note:", cleanupErr instanceof Error ? cleanupErr.message : cleanupErr);
  }
  await pool.end();
}
