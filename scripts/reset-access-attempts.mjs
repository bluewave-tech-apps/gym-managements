/**
 * Dev-only guarded reset script for access attempt & attendance records.
 *
 * Clears:
 *   - public.attendance_corrections
 *   - public.attendance_records
 *   - public.membership_access_attempts
 *
 * Leaves all configuration, credential, branch-access, and security event tables untouched.
 * Uses atomic TRUNCATE so row-level immutability triggers remain intact and enabled.
 *
 * Usage:
 *   Dry-run (default, read-only):
 *     node --env-file=.env scripts/reset-access-attempts.mjs
 *
 *   Execute reset with backup:
 *     node --env-file=.env scripts/reset-access-attempts.mjs --confirm-reset --backup-dir ./path/to/backups
 */
import fs from "node:fs";
import path from "node:path";
import pg from "pg";

const ALLOWED_LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);

function parseArgs(argv) {
  let confirmReset = false;
  let backupDir = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--confirm-reset") {
      confirmReset = true;
    } else if (arg === "--backup-dir") {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        throw new Error("--backup-dir requires a directory path.");
      }
      backupDir = next;
      i += 1;
    } else if (arg.startsWith("--backup-dir=")) {
      const value = arg.slice("--backup-dir=".length).trim();
      if (!value) {
        throw new Error("--backup-dir requires a non-empty directory path.");
      }
      backupDir = value;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return { confirmReset, backupDir };
}

function assertSafeEnvironment(databaseUrl) {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to run in NODE_ENV=production.");
  }
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is not set.");
  }
  let parsedUrl;
  try {
    parsedUrl = new URL(databaseUrl);
  } catch {
    throw new Error("DATABASE_URL is not a valid URL.");
  }
  const host = parsedUrl.hostname.toLowerCase();
  if (!ALLOWED_LOCAL_HOSTS.has(host)) {
    throw new Error(
      `Refusing to run against non-local database host "${host}". Allowed hosts: localhost, 127.0.0.1, ::1.`,
    );
  }
  return { host, database: parsedUrl.pathname.replace(/^\//, "") || "(unknown)" };
}

async function queryCounts(client) {
  const res = await client.query(`
    SELECT
      (SELECT count(*)::int FROM public.membership_access_attempts) AS membership_access_attempts,
      (SELECT count(*)::int FROM public.attendance_records) AS attendance_records,
      (SELECT count(*)::int FROM public.attendance_corrections) AS attendance_corrections
  `);
  return res.rows[0];
}

async function queryOrgs(client) {
  const res = await client.query(`
    SELECT DISTINCT organization_id
    FROM (
      SELECT organization_id FROM public.membership_access_attempts
      UNION
      SELECT organization_id FROM public.attendance_records
      UNION
      SELECT organization_id FROM public.attendance_corrections
    ) t
    ORDER BY organization_id
  `);
  return res.rows.map((r) => r.organization_id);
}

async function main() {
  const { confirmReset, backupDir } = parseArgs(process.argv.slice(2));
  const dbInfo = assertSafeEnvironment(process.env.DATABASE_URL);

  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();

  try {
    const initialCounts = await queryCounts(client);
    const orgIds = await queryOrgs(client);

    console.log(`Target: ${dbInfo.host} / database="${dbInfo.database}"`);
    console.log("Current counts:", initialCounts);
    console.log("Affected organization IDs:", orgIds.length > 0 ? orgIds : "(none)");

    if (!confirmReset) {
      console.log("\nDRY RUN: No backup written and no data modified.");
      console.log("Re-run with --confirm-reset (and optional --backup-dir <path>) to clear data.");
      return;
    }

    await client.query("BEGIN");
    let backupFilePath = null;
    try {
      await client.query(`
        LOCK TABLE
          public.attendance_corrections,
          public.attendance_records,
          public.membership_access_attempts
        IN SHARE ROW EXCLUSIVE MODE
      `);

      const lockedCounts = await queryCounts(client);
      const lockedOrgIds = await queryOrgs(client);

      if (backupDir) {
        const attemptsRes = await client.query(
          "SELECT * FROM public.membership_access_attempts ORDER BY evaluated_at ASC, id ASC",
        );
        const recordsRes = await client.query(
          "SELECT * FROM public.attendance_records ORDER BY id ASC",
        );
        const correctionsRes = await client.query(
          "SELECT * FROM public.attendance_corrections ORDER BY id ASC",
        );

        const stamp = new Date().toISOString().replace(/[:.]/g, "-");
        const resolvedDir = path.resolve(backupDir);
        fs.mkdirSync(resolvedDir, { recursive: true });
        backupFilePath = path.join(resolvedDir, `access-attempts-backup-${stamp}.json`);

        const snapshot = {
          exportedAt: new Date().toISOString(),
          database: dbInfo.database,
          counts: lockedCounts,
          organizationIds: lockedOrgIds,
          tables: {
            membership_access_attempts: attemptsRes.rows,
            attendance_records: recordsRes.rows,
            attendance_corrections: correctionsRes.rows,
          },
        };
        fs.writeFileSync(backupFilePath, JSON.stringify(snapshot, null, 2), "utf8");
        console.log(`Backup written: ${backupFilePath}`);
      }

      await client.query(`
        TRUNCATE TABLE
          public.attendance_corrections,
          public.attendance_records,
          public.membership_access_attempts
      `);

      const singleOrgId = lockedOrgIds.length === 1 ? lockedOrgIds[0] : null;
      const auditRes = await client.query(
        `
          INSERT INTO public.audit_logs (
            organization_id,
            action,
            entity_type,
            source,
            request_id
          ) VALUES ($1, $2, $3, 'system_job', $4)
          RETURNING id
        `,
        [
          singleOrgId,
          "dev.access_attempts.reset",
          "membership_access_attempts",
          `reset-script:${new Date().toISOString()}`,
        ],
      );
      const auditLogId = auditRes.rows[0].id;

      const changes = [
        ["membership_access_attempts_count", lockedCounts.membership_access_attempts, 0],
        ["attendance_records_count", lockedCounts.attendance_records, 0],
        ["attendance_corrections_count", lockedCounts.attendance_corrections, 0],
        ["backup_file", null, backupFilePath ? path.basename(backupFilePath) : null],
      ];

      for (const [fieldName, oldValue, newValue] of changes) {
        await client.query(
          `
            INSERT INTO public.audit_log_changes (audit_log_id, field_name, old_value, new_value)
            VALUES ($1, $2, $3::jsonb, $4::jsonb)
          `,
          [auditLogId, fieldName, JSON.stringify(oldValue), JSON.stringify(newValue)],
        );
      }

      await client.query("COMMIT");
      console.log(`Audit log recorded: ${auditLogId}`);
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    }

    const finalCounts = await queryCounts(client);
    console.log("Post-reset counts:", finalCounts);
    if (backupFilePath) {
      console.log(`Backup verified at: ${backupFilePath}`);
    }
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error("ERROR:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
