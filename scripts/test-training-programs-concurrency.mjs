// Multi-connection PostgreSQL concurrency check for Training Programs invariants.
// Usage: node scripts/test-training-programs-concurrency.mjs
import pg from "pg";
import "dotenv/config";

const { Client } = pg;

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required");

  const admin = new Client({ connectionString: url });
  await admin.connect();

  // Setup committed synthetic fixture inside try/finally cleanup
  const suffix = Date.now().toString(36);
  let orgId, branchId, emp1, emp2, tr1, tr2, memberId, catId, goalId, progId, verId, asmId, mtpId;

  try {
    orgId = (
      await admin.query(
        `INSERT INTO public.organizations (slug, name, status) VALUES ($1, 'Conc Org', 'active') RETURNING id`,
        [`conc-tp-${suffix}`],
      )
    ).rows[0].id;

    branchId = (
      await admin.query(
        `INSERT INTO public.branches (organization_id, branch_code, name, timezone, status) VALUES ($1, 'C1', 'B1', 'UTC', 'active') RETURNING id`,
        [orgId],
      )
    ).rows[0].id;

    emp1 = (
      await admin.query(
        `INSERT INTO public.employees (organization_id, primary_branch_id, employee_number, job_title, status) VALUES ($1, $2, 'CE1', 'Trainer', 'active') RETURNING id`,
        [orgId, branchId],
      )
    ).rows[0].id;
    emp2 = (
      await admin.query(
        `INSERT INTO public.employees (organization_id, primary_branch_id, employee_number, job_title, status) VALUES ($1, $2, 'CE2', 'Trainer', 'active') RETURNING id`,
        [orgId, branchId],
      )
    ).rows[0].id;

    tr1 = (
      await admin.query(
        `INSERT INTO public.trainers (organization_id, employee_id, status) VALUES ($1, $2, 'active') RETURNING id`,
        [orgId, emp1],
      )
    ).rows[0].id;
    tr2 = (
      await admin.query(
        `INSERT INTO public.trainers (organization_id, employee_id, status) VALUES ($1, $2, 'active') RETURNING id`,
        [orgId, emp2],
      )
    ).rows[0].id;

    memberId = (
      await admin.query(
        `INSERT INTO public.members (organization_id, member_number, status) VALUES ($1, 'CM1', 'active') RETURNING id`,
        [orgId],
      )
    ).rows[0].id;

    catId = (
      await admin.query(`SELECT id FROM public.training_program_categories WHERE organization_id IS NULL LIMIT 1`)
    ).rows[0].id;
    goalId = (
      await admin.query(`SELECT id FROM public.training_goals WHERE organization_id IS NULL LIMIT 1`)
    ).rows[0].id;

    progId = (
      await admin.query(
        `INSERT INTO public.training_programs (organization_id, category_id, code, name, program_kind, status) VALUES ($1, $2, 'CP1', 'Conc Prog', 'workout_template', 'draft') RETURNING id`,
        [orgId, catId],
      )
    ).rows[0].id;
    verId = (
      await admin.query(
        `INSERT INTO public.training_program_versions (organization_id, program_id, version_number, title, duration_weeks, status) VALUES ($1, $2, 1, 'V1', 4, 'draft') RETURNING id`,
        [orgId, progId],
      )
    ).rows[0].id;
    await admin.query(
      `INSERT INTO public.training_program_goals (organization_id, version_id, goal_id, is_primary) VALUES ($1, $2, $3, true)`,
      [orgId, verId, goalId],
    );
    await admin.query(
      `UPDATE public.training_program_versions SET status='published', published_at=now() WHERE id=$1`,
      [verId],
    );

    const dummyUser = (await admin.query(`SELECT id FROM public.app_users LIMIT 1`)).rows[0]?.id ?? null;
    if (!dummyUser) {
      console.log("Skipping concurrency test: no app_users row available for approved_by.");
      return;
    }

    asmId = (
      await admin.query(
        `INSERT INTO public.member_training_assessments (organization_id, branch_id, member_id, assessment_number, fitness_level, status, approved_at, approved_by) VALUES ($1, $2, $3, 'ASM-CONC-1', 'beginner', 'approved', now(), $4) RETURNING id`,
        [orgId, branchId, memberId, dummyUser],
      )
    ).rows[0].id;

    mtpId = (
      await admin.query(
        `INSERT INTO public.member_training_programs (organization_id, branch_id, member_id, assessment_id, source_program_id, source_version_id, source_version_number, assignment_number, program_code, program_name, duration_weeks, start_date, planned_end_date, status, idempotency_key) VALUES ($1, $2, $3, $4, $5, $6, 1, 'TPG-CONC-1', 'CP1', 'Conc Prog', 4, CURRENT_DATE, CURRENT_DATE + 27, 'active', 'idem-conc-1') RETURNING id`,
        [orgId, branchId, memberId, asmId, progId, verId],
      )
    ).rows[0].id;

    // Race 1: Two concurrent connections try to insert active PRIMARY trainer
    const c1 = new Client({ connectionString: url });
    const c2 = new Client({ connectionString: url });
    await Promise.all([c1.connect(), c2.connect()]);

    const r = await Promise.allSettled([
      c1.query(
        `INSERT INTO public.member_program_trainers (organization_id, member_program_id, trainer_id, trainer_role) VALUES ($1, $2, $3, 'primary')`,
        [orgId, mtpId, tr1],
      ),
      c2.query(
        `INSERT INTO public.member_program_trainers (organization_id, member_program_id, trainer_id, trainer_role) VALUES ($1, $2, $3, 'primary')`,
        [orgId, mtpId, tr2],
      ),
    ]);
    await Promise.all([c1.end(), c2.end()]);

    const succeeded = r.filter((x) => x.status === "fulfilled").length;
    const rejected = r.filter((x) => x.status === "rejected").length;
    if (succeeded !== 1 || rejected !== 1) {
      throw new Error(`Expected exactly 1 success and 1 rejection for primary trainer race, got ${succeeded}/${rejected}`);
    }

    // Race 2: Duplicate idempotency key blocked
    const dupIdem = await admin
      .query(
        `INSERT INTO public.member_training_programs (organization_id, branch_id, member_id, assessment_id, source_program_id, source_version_id, source_version_number, assignment_number, program_code, program_name, duration_weeks, start_date, planned_end_date, status, idempotency_key) VALUES ($1, $2, $3, $4, $5, $6, 1, 'TPG-CONC-2', 'CP1', 'Conc Prog', 4, CURRENT_DATE, CURRENT_DATE + 27, 'active', 'idem-conc-1')`,
        [orgId, branchId, memberId, asmId, progId, verId],
      )
      .then(() => false)
      .catch((e) => e.code === "23505");

    if (!dupIdem) throw new Error("Duplicate idempotency_key was NOT rejected!");

    console.log("CONCURRENCY TEST PASSED: primary-trainer race (1/1) and idempotency key lock OK.");
  } finally {
    if (orgId) {
      await admin.query(`BEGIN`);
      await admin.query(`SET LOCAL session_replication_role = 'replica'`);
      await admin.query(`DELETE FROM public.member_program_trainers WHERE organization_id = $1`, [orgId]);
      await admin.query(`DELETE FROM public.member_training_programs WHERE organization_id = $1`, [orgId]);
      await admin.query(`DELETE FROM public.member_training_assessments WHERE organization_id = $1`, [orgId]);
      await admin.query(`DELETE FROM public.training_program_goals WHERE organization_id = $1`, [orgId]);
      await admin.query(`DELETE FROM public.training_program_versions WHERE organization_id = $1`, [orgId]);
      await admin.query(`DELETE FROM public.training_programs WHERE organization_id = $1`, [orgId]);
      await admin.query(`DELETE FROM public.trainers WHERE organization_id = $1`, [orgId]);
      await admin.query(`DELETE FROM public.employees WHERE organization_id = $1`, [orgId]);
      await admin.query(`DELETE FROM public.members WHERE organization_id = $1`, [orgId]);
      await admin.query(`DELETE FROM public.branches WHERE organization_id = $1`, [orgId]);
      await admin.query(`DELETE FROM public.training_program_settings WHERE organization_id = $1`, [orgId]);
      await admin.query(`DELETE FROM public.organizations WHERE id = $1`, [orgId]);
      await admin.query(`COMMIT`);
    }
    await admin.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
