// Idempotent bootstrap script for provisioning a platform_super_admin user
// and (optionally) an initial active organization, HQ branch, settings,
// employee record, and org_owner assignment.
//
// Usage:
//   $env:SUPER_ADMIN_EMAIL = "admin@example.com"
//   $env:SUPER_ADMIN_PASSWORD = "<strong-password>"
//   pnpm supabase:bootstrap-admin
//
// Flags:
//   --reset-password  Update the existing Auth user's password to SUPER_ADMIN_PASSWORD
//   --no-org          Skip bootstrapping the initial organization, branch, and org_owner role
//   --help            Print usage and exit
//
// Never hardcodes or logs passwords, tokens, or API keys.

import { createClient } from "@supabase/supabase-js";
import pg from "pg";

const { Client } = pg;

const USAGE = `Usage: node --env-file=.env scripts/bootstrap-super-admin.mjs [options]

Required environment variables:
  SUPABASE_URL              Supabase gateway URL (e.g. http://localhost:8005)
  SUPABASE_SECRET_KEY       Server secret / service-role key (fallback: SUPABASE_SERVICE_ROLE_KEY)
  DATABASE_URL              PostgreSQL connection string
  SUPER_ADMIN_EMAIL         Email address for the platform_super_admin account
  SUPER_ADMIN_PASSWORD      Required when creating a new user or with --reset-password

Optional environment variables (defaults shown):
  SUPER_ADMIN_FULL_NAME     "Ahmed Super Admin"
  SUPER_ADMIN_LOCALE        "en" (en | ar)
  BOOTSTRAP_ORG_NAME        "Default Gym"
  BOOTSTRAP_ORG_SLUG        "default-gym"
  BOOTSTRAP_ORG_CURRENCY    "USD"
  BOOTSTRAP_ORG_TIMEZONE    "UTC"
  BOOTSTRAP_HQ_CODE         "HQ"
  BOOTSTRAP_HQ_NAME         "Main Branch"
  BOOTSTRAP_EMPLOYEE_NUMBER "EMP-0001"
  BOOTSTRAP_JOB_TITLE       "Platform Super Admin"

Options:
  --reset-password          Reset password if the user already exists in auth.users
  --no-org                  Only provision the Auth user, app_users row, and platform_super_admin role
  --help                    Show this help message
`;

const args = new Set(process.argv.slice(2));
if (args.has("--help") || args.has("-h")) {
  console.log(USAGE);
  process.exit(0);
}

const knownFlags = new Set(["--reset-password", "--no-org", "--help", "-h"]);
for (const arg of args) {
  if (!knownFlags.has(arg)) {
    console.error(`Unknown argument: ${arg}\n`);
    console.error(USAGE);
    process.exit(1);
  }
}

const shouldResetPassword = args.has("--reset-password");
const skipOrg = args.has("--no-org");

function validateEmail(raw) {
  const email = (raw ?? "").trim().toLowerCase();
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("SUPER_ADMIN_EMAIL must be a valid email address.");
  }
  return email;
}

function validatePassword(password) {
  if (typeof password !== "string" || password.length < 10 || password.length > 128) {
    throw new Error("SUPER_ADMIN_PASSWORD must be between 10 and 128 characters.");
  }
  const issues = [];
  if (!/[a-z]/.test(password)) issues.push("lowercase letter");
  if (!/[A-Z]/.test(password)) issues.push("uppercase letter");
  if (!/\d/.test(password)) issues.push("number");
  if (!/[^A-Za-z0-9]/.test(password)) issues.push("special character");
  if (issues.length > 0) {
    throw new Error(`SUPER_ADMIN_PASSWORD must include at least one: ${issues.join(", ")}.`);
  }
  return password;
}

function readConfig() {
  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const secretKey =
    process.env.SUPABASE_SECRET_KEY?.trim() || process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const databaseUrl = process.env.DATABASE_URL?.trim();

  if (!supabaseUrl) throw new Error("Missing SUPABASE_URL.");
  if (!secretKey) throw new Error("Missing SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY).");
  if (!databaseUrl) throw new Error("Missing DATABASE_URL.");

  const email = validateEmail(process.env.SUPER_ADMIN_EMAIL);
  const password = process.env.SUPER_ADMIN_PASSWORD || undefined;
  const fullName = (process.env.SUPER_ADMIN_FULL_NAME ?? "Ahmed Super Admin").trim();
  const locale = (process.env.SUPER_ADMIN_LOCALE ?? "en").trim().toLowerCase();

  if (fullName.length < 1 || fullName.length > 150) {
    throw new Error("SUPER_ADMIN_FULL_NAME must be between 1 and 150 characters.");
  }
  if (locale !== "en" && locale !== "ar") {
    throw new Error('SUPER_ADMIN_LOCALE must be "en" or "ar".');
  }
  if (shouldResetPassword && !password) {
    throw new Error("SUPER_ADMIN_PASSWORD is required when --reset-password is passed.");
  }
  if (password) {
    validatePassword(password);
  }

  const orgName = (process.env.BOOTSTRAP_ORG_NAME ?? "Default Gym").trim();
  const orgSlug = (process.env.BOOTSTRAP_ORG_SLUG ?? "default-gym").trim().toLowerCase();
  const orgCurrency = (process.env.BOOTSTRAP_ORG_CURRENCY ?? "USD").trim().toUpperCase();
  const orgTimezone = (process.env.BOOTSTRAP_ORG_TIMEZONE ?? "UTC").trim();
  const hqCode = (process.env.BOOTSTRAP_HQ_CODE ?? "HQ").trim().toUpperCase();
  const hqName = (process.env.BOOTSTRAP_HQ_NAME ?? "Main Branch").trim();
  const employeeNumber = (process.env.BOOTSTRAP_EMPLOYEE_NUMBER ?? "EMP-0001").trim();
  const jobTitle = (process.env.BOOTSTRAP_JOB_TITLE ?? "Platform Super Admin").trim();

  if (!skipOrg) {
    if (orgName.length < 2 || orgName.length > 150) {
      throw new Error("BOOTSTRAP_ORG_NAME must be between 2 and 150 characters.");
    }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(orgSlug) || orgSlug.length < 2 || orgSlug.length > 64) {
      throw new Error("BOOTSTRAP_ORG_SLUG must be lowercase kebab-case (2-64 chars).");
    }
    if (!/^[A-Z]{3}$/.test(orgCurrency)) {
      throw new Error("BOOTSTRAP_ORG_CURRENCY must be a 3-letter ISO currency code (e.g. USD).");
    }
    if (!/^[A-Z0-9_-]{2,32}$/.test(hqCode)) {
      throw new Error("BOOTSTRAP_HQ_CODE must match ^[A-Z0-9_-]{2,32}$.");
    }
    if (hqName.length < 2 || hqName.length > 150) {
      throw new Error("BOOTSTRAP_HQ_NAME must be between 2 and 150 characters.");
    }
    if (employeeNumber.length < 1 || employeeNumber.length > 32) {
      throw new Error("BOOTSTRAP_EMPLOYEE_NUMBER must be between 1 and 32 characters.");
    }
    if (jobTitle.length < 2 || jobTitle.length > 120) {
      throw new Error("BOOTSTRAP_JOB_TITLE must be between 2 and 120 characters.");
    }
  }

  return {
    supabaseUrl,
    secretKey,
    databaseUrl,
    email,
    password,
    fullName,
    locale,
    orgName,
    orgSlug,
    orgCurrency,
    orgTimezone,
    hqCode,
    hqName,
    employeeNumber,
    jobTitle,
  };
}

async function findAuthUserByEmail(adminClient, targetEmail) {
  const perPage = 1000;
  let page = 1;
  while (true) {
    const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage });
    if (error) {
      throw new Error(`Failed to list Supabase Auth users: ${error.message}`);
    }
    const users = data?.users ?? [];
    const match = users.find((u) => (u.email ?? "").toLowerCase() === targetEmail);
    if (match) return match;
    if (users.length < perPage) return null;
    page += 1;
  }
}

async function ensureAuthUser(config) {
  const adminClient = createClient(config.supabaseUrl, config.secretKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });

  const existing = await findAuthUserByEmail(adminClient, config.email);
  if (existing) {
    let passwordUpdated = false;
    if (shouldResetPassword && config.password) {
      const { error } = await adminClient.auth.admin.updateUserById(existing.id, {
        password: config.password,
        email_confirm: true,
        user_metadata: {
          ...(existing.user_metadata ?? {}),
          full_name: config.fullName,
        },
      });
      if (error) {
        throw new Error(`Failed to reset Auth user password: ${error.message}`);
      }
      passwordUpdated = true;
    }
    return {
      userId: existing.id,
      emailConfirmed: Boolean(existing.email_confirmed_at) || passwordUpdated,
      created: false,
      passwordUpdated,
    };
  }

  if (!config.password) {
    throw new Error(
      `No Auth user found for ${config.email}. Set SUPER_ADMIN_PASSWORD to create it.`,
    );
  }

  const { data, error } = await adminClient.auth.admin.createUser({
    email: config.email,
    password: config.password,
    email_confirm: true,
    user_metadata: { full_name: config.fullName },
  });
  if (error || !data?.user) {
    throw new Error(`Failed to create Auth user: ${error?.message ?? "unknown error"}`);
  }

  return {
    userId: data.user.id,
    emailConfirmed: Boolean(data.user.email_confirmed_at),
    created: true,
    passwordUpdated: false,
  };
}

async function run() {
  const config = readConfig();
  const authResult = await ensureAuthUser(config);
  const userId = authResult.userId;

  const db = new Client({ connectionString: config.databaseUrl });
  await db.connect();

  const summary = {
    authUserCreated: authResult.created,
    passwordUpdated: authResult.passwordUpdated,
    appUserCreated: false,
    platformRoleGranted: false,
    organizationId: null,
    organizationCreated: false,
    branchId: null,
    branchCreated: false,
    membershipCreated: false,
    employeeId: null,
    employeeCreated: false,
    branchAssignmentCreated: false,
    orgOwnerRoleGranted: false,
  };

  try {
    await db.query("BEGIN");

    // 1. Ensure public.app_users exists and matches profile defaults.
    //    Normally already created by trg_auth_users_sync_app_user on auth.users INSERT.
    const appUserRes = await db.query(
      `INSERT INTO public.app_users (id, email, full_name, display_name, preferred_locale, status)
       VALUES ($1, $2, $3, $3, $4, 'active')
       ON CONFLICT (id) DO UPDATE
         SET email = EXCLUDED.email,
             full_name = EXCLUDED.full_name,
             display_name = EXCLUDED.display_name,
             preferred_locale = EXCLUDED.preferred_locale,
             status = 'active',
             status_reason = NULL,
             updated_at = now()
       RETURNING (xmax = 0) AS inserted`,
      [userId, config.email, config.fullName, config.locale],
    );
    summary.appUserCreated = Boolean(appUserRes.rows[0]?.inserted);

    // 2. Lookup system roles (platform_super_admin, org_owner)
    const rolesRes = await db.query(
      `SELECT id, code
       FROM public.roles
       WHERE organization_id IS NULL
         AND is_system = true
         AND is_active = true
         AND code = ANY($1::text[])`,
      [skipOrg ? ["platform_super_admin"] : ["platform_super_admin", "org_owner"]],
    );
    const roleIds = new Map(rolesRes.rows.map((r) => [r.code, r.id]));
    const superAdminRoleId = roleIds.get("platform_super_admin");
    if (!superAdminRoleId) {
      throw new Error(
        "System role 'platform_super_admin' not found. Run database migrations first.",
      );
    }

    // 3. Grant platform_super_admin in public.platform_role_assignments
    const existingPlatformGrant = await db.query(
      `SELECT id
       FROM public.platform_role_assignments
       WHERE user_id = $1 AND role_id = $2 AND is_active = true
       LIMIT 1`,
      [userId, superAdminRoleId],
    );
    if (existingPlatformGrant.rowCount === 0) {
      await db.query(
        `INSERT INTO public.platform_role_assignments (user_id, role_id, assigned_by, is_active)
         VALUES ($1, $2, $1, true)`,
        [userId, superAdminRoleId],
      );
      summary.platformRoleGranted = true;
    }

    // 4. Optional initial organization + settings + HQ branch + staff profile + org_owner role
    if (!skipOrg) {
      const orgOwnerRoleId = roleIds.get("org_owner");
      if (!orgOwnerRoleId) {
        throw new Error("System role 'org_owner' not found. Run database migrations first.");
      }

      const currencyRes = await db.query(
        `SELECT code, decimal_places, is_active FROM public.currencies WHERE code = $1`,
        [config.orgCurrency],
      );
      if (currencyRes.rowCount === 0 || !currencyRes.rows[0].is_active) {
        throw new Error(
          `BOOTSTRAP_ORG_CURRENCY '${config.orgCurrency}' is missing or inactive in public.currencies.`,
        );
      }
      if (Number(currencyRes.rows[0].decimal_places) > 2) {
        throw new Error(
          `BOOTSTRAP_ORG_CURRENCY '${config.orgCurrency}' (${currencyRes.rows[0].decimal_places} decimals) is not yet supported in V1.`,
        );
      }

      const orgRes = await db.query(
        `INSERT INTO public.organizations (name, slug, email, timezone, currency_code, status)
         VALUES ($1, $2, $3, $4, $5, 'active')
         ON CONFLICT (slug) DO UPDATE
           SET updated_at = public.organizations.updated_at
         RETURNING id, currency_code, (xmax = 0) AS inserted`,
        [config.orgName, config.orgSlug, config.email, config.orgTimezone, config.orgCurrency],
      );
      const organizationId = orgRes.rows[0].id;
      summary.organizationId = organizationId;
      summary.organizationCurrency = orgRes.rows[0].currency_code;
      summary.organizationCreated = Boolean(orgRes.rows[0].inserted);

      await db.query(
        `INSERT INTO public.organization_settings (organization_id, default_locale, updated_by)
         VALUES ($1, $2, $3)
         ON CONFLICT (organization_id) DO NOTHING`,
        [organizationId, config.locale, userId],
      );

      await db.query(
        `INSERT INTO public.membership_settings (organization_id, updated_by)
         VALUES ($1, $2)
         ON CONFLICT (organization_id) DO NOTHING`,
        [organizationId, userId],
      );

      // Seed default payment_methods and approval_policies for this organization (idempotent).
      await db.query(`SELECT app_security.bootstrap_org_membership_defaults($1)`, [organizationId]);

      const branchRes = await db.query(
        `INSERT INTO public.branches (organization_id, branch_code, name, timezone, status)
         VALUES ($1, $2, $3, $4, 'active')
         ON CONFLICT (organization_id, branch_code) DO UPDATE
           SET updated_at = public.branches.updated_at
         RETURNING id, (xmax = 0) AS inserted`,
        [organizationId, config.hqCode, config.hqName, config.orgTimezone],
      );
      const branchId = branchRes.rows[0].id;
      summary.branchId = branchId;
      summary.branchCreated = Boolean(branchRes.rows[0].inserted);

      const existingMembership = await db.query(
        `SELECT id, membership_type, status
         FROM public.organization_memberships
         WHERE organization_id = $1 AND user_id = $2
         LIMIT 1`,
        [organizationId, userId],
      );
      if (existingMembership.rowCount === 0) {
        await db.query(
          `INSERT INTO public.organization_memberships
             (organization_id, user_id, membership_type, status, joined_at)
           VALUES ($1, $2, 'employee', 'active', now())`,
          [organizationId, userId],
        );
        summary.membershipCreated = true;
      } else {
        const current = existingMembership.rows[0];
        const nextType = current.membership_type === "member" ? "both" : current.membership_type;
        if (current.status !== "active" || nextType !== current.membership_type) {
          await db.query(
            `UPDATE public.organization_memberships
             SET membership_type = $2,
                 status = 'active',
                 status_reason = NULL,
                 joined_at = COALESCE(joined_at, now()),
                 updated_at = now()
             WHERE id = $1`,
            [current.id, nextType],
          );
        }
      }

      const existingEmployee = await db.query(
        `SELECT id, status, primary_branch_id
         FROM public.employees
         WHERE organization_id = $1 AND user_id = $2
         LIMIT 1`,
        [organizationId, userId],
      );
      let employeeId;
      if (existingEmployee.rowCount === 0) {
        const empRes = await db.query(
          `INSERT INTO public.employees
             (organization_id, user_id, employee_number, primary_branch_id, job_title, employment_type, hire_date, status)
           VALUES ($1, $2, $3, $4, $5, 'full_time', CURRENT_DATE, 'active')
           RETURNING id`,
          [organizationId, userId, config.employeeNumber, branchId, config.jobTitle],
        );
        employeeId = empRes.rows[0].id;
        summary.employeeCreated = true;
      } else {
        employeeId = existingEmployee.rows[0].id;
      }
      summary.employeeId = employeeId;

      const existingPair = await db.query(
        `SELECT id
         FROM public.employee_branch_assignments
         WHERE employee_id = $1 AND branch_id = $2 AND status = 'active'
         LIMIT 1`,
        [employeeId, branchId],
      );
      if (existingPair.rowCount === 0) {
        const existingPrimary = await db.query(
          `SELECT id
           FROM public.employee_branch_assignments
           WHERE employee_id = $1 AND is_primary = true AND status = 'active'
           LIMIT 1`,
          [employeeId],
        );
        const isPrimary = existingPrimary.rowCount === 0;
        await db.query(
          `INSERT INTO public.employee_branch_assignments
             (organization_id, employee_id, branch_id, is_primary, status, assigned_by)
           VALUES ($1, $2, $3, $4, 'active', $5)`,
          [organizationId, employeeId, branchId, isPrimary, userId],
        );
        summary.branchAssignmentCreated = true;
      }

      const existingOrgOwnerGrant = await db.query(
        `SELECT id
         FROM public.user_role_assignments
         WHERE organization_id = $1
           AND user_id = $2
           AND role_id = $3
           AND scope_type = 'organization'
           AND branch_id IS NULL
           AND is_active = true
         LIMIT 1`,
        [organizationId, userId, orgOwnerRoleId],
      );
      if (existingOrgOwnerGrant.rowCount === 0) {
        await db.query(
          `INSERT INTO public.user_role_assignments
             (organization_id, user_id, role_id, scope_type, branch_id, assigned_by, is_active)
           VALUES ($1, $2, $3, 'organization', NULL, $2, true)`,
          [organizationId, userId, orgOwnerRoleId],
        );
        summary.orgOwnerRoleGranted = true;
      }
    }

    // 5. Append immutable audit & security records only when state changed
    const changed =
      summary.authUserCreated ||
      summary.passwordUpdated ||
      summary.platformRoleGranted ||
      summary.organizationCreated ||
      summary.branchCreated ||
      summary.membershipCreated ||
      summary.employeeCreated ||
      summary.branchAssignmentCreated ||
      summary.orgOwnerRoleGranted;

    if (changed) {
      await db.query(
        `INSERT INTO public.security_events
           (organization_id, branch_id, actor_user_id, event_type, severity, target_user_id, metadata)
         VALUES ($1, $2, $3, 'admin_security_op', 'high', $3, $4::jsonb)`,
        [
          summary.organizationId,
          summary.branchId,
          userId,
          JSON.stringify({
            operation: "bootstrap_super_admin",
            authUserCreated: summary.authUserCreated,
            passwordUpdated: summary.passwordUpdated,
            platformRoleGranted: summary.platformRoleGranted,
            organizationCreated: summary.organizationCreated,
            branchCreated: summary.branchCreated,
            membershipCreated: summary.membershipCreated,
            employeeCreated: summary.employeeCreated,
            branchAssignmentCreated: summary.branchAssignmentCreated,
            orgOwnerRoleGranted: summary.orgOwnerRoleGranted,
          }),
        ],
      );

      await db.query(
        `INSERT INTO public.audit_logs
           (organization_id, branch_id, actor_user_id, action, entity_type, entity_id, source)
         VALUES ($1, $2, $3, 'platform_super_admin.bootstrapped', 'app_user', $3, 'backend')`,
        [summary.organizationId, summary.branchId, userId],
      );
    }

    await db.query("COMMIT");

    console.log("Bootstrap complete:");
    console.log(`  Email:               ${config.email}`);
    console.log(`  User ID:             ${userId}`);
    console.log(`  Email confirmed:     ${authResult.emailConfirmed}`);
    console.log(`  Auth user created:   ${summary.authUserCreated}`);
    console.log(`  Password updated:    ${summary.passwordUpdated}`);
    console.log(
      `  Platform super role: ${summary.platformRoleGranted ? "granted" : "already active"}`,
    );
    if (!skipOrg) {
      console.log(
        `  Organization ID:     ${summary.organizationId} (${summary.organizationCreated ? "created" : "existing"})`,
      );
      console.log(
        `  HQ Branch ID:        ${summary.branchId} (${summary.branchCreated ? "created" : "existing"})`,
      );
      console.log(
        `  Employee ID:         ${summary.employeeId} (${summary.employeeCreated ? "created" : "existing"})`,
      );
      console.log(
        `  org_owner role:      ${summary.orgOwnerRoleGranted ? "granted" : "already active"}`,
      );
    }
    if (!changed) {
      console.log("  No changes needed (already bootstrapped).");
    }
  } catch (error) {
    await db.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    await db.end();
  }
}

run().catch((error) => {
  console.error("Bootstrap FAILED:", error instanceof Error ? error.message : String(error));
  process.exit(1);
});
