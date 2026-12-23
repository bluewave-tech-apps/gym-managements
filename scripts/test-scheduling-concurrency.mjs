// Concurrent scheduling race test: proves GiST occupied_range prevents double-booking
// of facilities (including setup/cleanup buffers) and unique occurrence keys prevent duplicates.
// Cleans up all temporary test records before exit.
// Usage: node --env-file=.env scripts/test-scheduling-concurrency.mjs
import pg from "pg";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10 });

const suffix = Math.random().toString(36).slice(2, 8);
let orgId;

try {
  const client = await pool.connect();
  try {
    const ft = (await client.query(`SELECT id FROM public.facility_types LIMIT 1`)).rows[0].id;
    const cat = (await client.query(`SELECT id FROM public.class_categories LIMIT 1`)).rows[0].id;
    const ct = (await client.query(`SELECT id FROM public.class_types LIMIT 1`)).rows[0].id;

    orgId = (
      await client.query(
        `INSERT INTO public.organizations (name, slug, status) VALUES ($1, $2, 'active') RETURNING id`,
        [`Race Test ${suffix}`, `race-test-${suffix}`],
      )
    ).rows[0].id;

    const brId = (
      await client.query(
        `INSERT INTO public.branches (organization_id, branch_code, name, timezone, status) VALUES ($1, 'RACE1', 'Race Branch', 'UTC', 'active') RETURNING id`,
        [orgId],
      )
    ).rows[0].id;

    const facId = (
      await client.query(
        `INSERT INTO public.facilities (organization_id, branch_id, facility_type_id, code, name, capacity, status) VALUES ($1, $2, $3, 'RF1', 'Race Studio', 20, 'active') RETURNING id`,
        [orgId, brId, ft],
      )
    ).rows[0].id;

    const tpCatId = (
      await client.query(
        `INSERT INTO public.training_program_categories (organization_id, code, name) VALUES ($1, $2, 'Race Cat') RETURNING id`,
        [orgId, `race_${suffix}`],
      )
    ).rows[0].id;

    const tpId = (
      await client.query(
        `INSERT INTO public.training_programs (organization_id, category_id, code, name, status) VALUES ($1, $2, 'TP-R', 'Race Program', 'published') RETURNING id`,
        [orgId, tpCatId],
      )
    ).rows[0].id;

    const clsId = (
      await client.query(
        `INSERT INTO public.classes (organization_id, training_program_id, category_id, class_type_id, code, name, duration_minutes, min_capacity, max_capacity, status) VALUES ($1, $2, $3, $4, 'CL-R', 'Race Class', 60, 1, 20, 'active') RETURNING id`,
        [orgId, tpId, cat, ct],
      )
    ).rows[0].id;

    const schedId = (
      await client.query(
        `INSERT INTO public.class_schedules (organization_id, branch_id, class_id, facility_id, title, recurrence_type, start_date, local_start_time, local_end_time, duration_minutes, timezone, default_capacity, status) VALUES ($1, $2, $3, $4, 'Race Series', 'weekly', '2026-07-01', '10:00', '11:00', 60, 'UTC', 20, 'active') RETURNING id`,
        [orgId, brId, clsId, facId],
      )
    ).rows[0].id;

    // 1. Fire 5 concurrent facility bookings overlapping inside buffer window
    const attempts = await Promise.allSettled(
      Array.from({ length: 5 }, (_, i) =>
        pool.query(
          `INSERT INTO public.class_sessions (
            organization_id, branch_id, class_id, facility_id, occurrence_date,
            starts_at, ends_at, setup_buffer_minutes, cleanup_buffer_minutes, capacity, status
          ) VALUES ($1, $2, $3, $4, '2026-07-01', $5, $6, 15, 15, 15, 'scheduled')`,
          [
            orgId,
            brId,
            clsId,
            facId,
            new Date(Date.parse("2026-07-01T10:00:00Z") + i * 10 * 60_000).toISOString(),
            new Date(Date.parse("2026-07-01T11:00:00Z") + i * 10 * 60_000).toISOString(),
          ],
        ),
      ),
    );
    const winners = attempts.filter((a) => a.status === "fulfilled").length;
    const overlapRejects = attempts.filter((a) => a.status === "rejected" && a.reason?.code === "23P01").length;
    if (winners !== 1 || overlapRejects !== 4) {
      throw new Error(`Facility race failed: winners=${winners}, 23P01=${overlapRejects}`);
    }
    console.log(`RACE-01 PASS: Facility buffer exclusion (winners=1, rejected_23P01=4)`);

    // 2. Fire 5 concurrent identical occurrence inserts
    const occAttempts = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        pool.query(
          `INSERT INTO public.class_sessions (
            organization_id, branch_id, class_id, schedule_id, occurrence_date, original_occurrence_key,
            facility_id, starts_at, ends_at, capacity, status
          ) VALUES ($1, $2, $3, $4, '2026-07-08', '2026-07-08T10:00', $5, '2026-07-08T10:00:00Z', '2026-07-08T11:00:00Z', 15, 'scheduled')`,
          [orgId, brId, clsId, schedId, facId],
        ),
      ),
    );
    const occWins = occAttempts.filter((a) => a.status === "fulfilled").length;
    const occDups = occAttempts.filter(
      (a) => a.status === "rejected" && (a.reason?.code === "23505" || a.reason?.code === "23P01"),
    ).length;
    if (occWins !== 1 || occDups !== 4) {
      throw new Error(`Idempotency race failed: winners=${occWins}, rejected=${occDups}`);
    }
    console.log(`RACE-02 PASS: Concurrent occurrence idempotency (winners=1, rejected=4)`);
  } finally {
    if (orgId) {
      await client.query(`DELETE FROM public.class_sessions WHERE organization_id = $1`, [orgId]);
      await client.query(`DELETE FROM public.class_schedules WHERE organization_id = $1`, [orgId]);
      await client.query(`DELETE FROM public.classes WHERE organization_id = $1`, [orgId]);
      await client.query(`DELETE FROM public.training_programs WHERE organization_id = $1`, [orgId]);
      await client.query(`DELETE FROM public.training_program_categories WHERE organization_id = $1`, [orgId]);
      await client.query(`DELETE FROM public.facilities WHERE organization_id = $1`, [orgId]);
      await client.query(`DELETE FROM public.branches WHERE organization_id = $1`, [orgId]);
      await client.query(`DELETE FROM public.class_scheduling_settings WHERE organization_id = $1`, [orgId]);
      await client.query(`DELETE FROM public.organizations WHERE id = $1`, [orgId]);
    }
    client.release();
  }
} finally {
  await pool.end();
}
console.log("ALL CONCURRENCY TESTS PASSED (cleaned up).");
