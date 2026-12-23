// Opt-in, idempotent dev demo seed script for Class Scheduling.
// NEVER invoked by migrations. Leaves existing records intact.
// Usage: node --env-file=.env scripts/seed-scheduling-demo.mjs
import pg from "pg";

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

try {
  const org = (await pool.query(`SELECT id, name FROM public.organizations ORDER BY created_at ASC LIMIT 1`)).rows[0];
  if (!org) {
    console.error("No organization found. Bootstrap an organization first.");
    process.exit(1);
  }
  const branch = (
    await pool.query(
      `SELECT id, name, timezone FROM public.branches WHERE organization_id = $1 AND status = 'active' ORDER BY is_main_branch DESC, created_at ASC LIMIT 1`,
      [org.id],
    )
  ).rows[0];
  if (!branch) {
    console.error("No active branch found.");
    process.exit(1);
  }

  const ftStudio = (await pool.query(`SELECT id FROM public.facility_types WHERE code = 'yoga_studio' LIMIT 1`)).rows[0];
  const catYoga = (await pool.query(`SELECT id FROM public.class_categories WHERE code = 'yoga_mobility' LIMIT 1`)).rows[0];
  const ctGroup = (await pool.query(`SELECT id FROM public.class_types WHERE code = 'group' LIMIT 1`)).rows[0];

  // Ensure demo facility
  const facRes = await pool.query(
    `INSERT INTO public.facilities (organization_id, branch_id, facility_type_id, code, name, capacity, status)
     VALUES ($1, $2, $3, 'DEMO-ST1', 'Demo Yoga Studio', 20, 'active')
     ON CONFLICT (organization_id, branch_id, code) DO UPDATE SET name = EXCLUDED.name
     RETURNING id`,
    [org.id, branch.id, ftStudio.id],
  );
  const facilityId = facRes.rows[0].id;

  // Ensure demo program category & program
  const progCat = (
    await pool.query(
      `INSERT INTO public.training_program_categories (organization_id, code, name)
       VALUES ($1, 'group_fitness', 'Group Fitness')
       ON CONFLICT (organization_id, code) WHERE organization_id IS NOT NULL DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [org.id],
    )
  ).rows[0];

  const program = (
    await pool.query(
      `INSERT INTO public.training_programs (organization_id, category_id, code, name, status)
       VALUES ($1, $2, 'DEMO-GRP', 'Group Fitness Program', 'published')
       ON CONFLICT (organization_id, code) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [org.id, progCat.id],
    )
  ).rows[0];

  // Two demo classes: indoor (requires facility) + outdoor (no facility required)
  const yoga = (
    await pool.query(
      `INSERT INTO public.classes (
        organization_id, training_program_id, category_id, class_type_id,
        code, name, duration_minutes, min_capacity, max_capacity, requires_facility, status
      ) VALUES ($1, $2, $3, $4, 'DEMO-YOGA', 'Evening Vinyasa Yoga', 60, 1, 20, true, 'active')
       ON CONFLICT (organization_id, code) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [org.id, program.id, catYoga.id, ctGroup.id],
    )
  ).rows[0];

  await pool.query(
    `INSERT INTO public.classes (
      organization_id, training_program_id, category_id, class_type_id,
      code, name, duration_minutes, min_capacity, max_capacity, requires_facility, status
    ) VALUES ($1, $2, $3, $4, 'DEMO-OUTDOOR', 'Sunrise Park Mobility', 45, 1, 30, false, 'active')
     ON CONFLICT (organization_id, code) DO UPDATE SET name = EXCLUDED.name`,
    [org.id, program.id, catYoga.id, ctGroup.id],
  );

  // Ensure demo trainer linked to first employee (if present)
  const emp = (
    await pool.query(
      `SELECT id FROM public.employees WHERE organization_id = $1 ORDER BY created_at ASC LIMIT 1`,
      [org.id],
    )
  ).rows[0];
  if (emp) {
    const trn = (
      await pool.query(
        `INSERT INTO public.trainers (organization_id, employee_id, specialization, experience_years, status)
         VALUES ($1, $2, 'Yoga & Mobility', 5, 'active')
         ON CONFLICT (organization_id, employee_id) DO UPDATE SET status = 'active'
         RETURNING id`,
        [org.id, emp.id],
      )
    ).rows[0];
    await pool.query(
      `INSERT INTO public.trainer_branch_assignments (organization_id, trainer_id, branch_id, is_primary, status)
       VALUES ($1, $2, $3, true, 'active')
       ON CONFLICT DO NOTHING`,
      [org.id, trn.id, branch.id],
    );
    await pool.query(
      `INSERT INTO public.trainer_program_qualifications (organization_id, trainer_id, program_id, status)
       VALUES ($1, $2, $3, 'active')
       ON CONFLICT (trainer_id, program_id) DO NOTHING`,
      [org.id, trn.id, program.id],
    );
  }

  console.log(`Seeded demo scheduling prerequisites for org="${org.name}", branch="${branch.name}" (facility=${facilityId}, class=${yoga.id}).`);
} finally {
  await pool.end();
}
