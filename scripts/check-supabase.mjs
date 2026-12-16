// Connection check for the (self-hosted) Supabase stack in `gym_backend/`.
// Usage: npm run supabase:check   (loads the app root `.env` via node --env-file)
//
// Reads SUPABASE_URL (or VITE_SUPABASE_URL) and a server key
// (SUPABASE_SECRET_KEY, falling back to SUPABASE_SERVICE_ROLE_KEY, then the
// publishable key). Prints safe results only — never keys or secrets.
// Exit codes: 0 = reachable, 1 = configured but unreachable/failed, 2 = not configured.
import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const publishableKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const key = secretKey || publishableKey;

if (!url || !key) {
  console.error(
    "Supabase is not configured. Set SUPABASE_URL + SUPABASE_SECRET_KEY " +
      "(and VITE_SUPABASE_URL + VITE_SUPABASE_PUBLISHABLE_KEY for the browser) " +
      "from gym_backend/.env — see .env.example.",
  );
  process.exit(2);
}

function originOf(value) {
  try {
    return new URL(value).origin;
  } catch {
    return "(invalid URL)";
  }
}

console.log(`Supabase URL: ${originOf(url)}`);
console.log(`Key type:     ${secretKey ? "server (secret/service-role)" : "publishable (anon)"}`);

let failures = 0;

// 1) Auth service health (routed through the Kong gateway).
try {
  const res = await fetch(`${url.replace(/\/$/, "")}/auth/v1/health`, {
    headers: { apikey: key },
    signal: AbortSignal.timeout(10_000),
  });
  console.log(`Auth health:  HTTP ${res.status}`);
  if (!res.ok) failures += 1;
} catch (error) {
  console.log(`Auth health:  FAILED (${error instanceof Error ? error.message : "network error"})`);
  failures += 1;
}

// 2) Privileged SDK call — only meaningful with the server key.
if (secretKey) {
  const client = createClient(url, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const { data, error } = await client.storage.listBuckets();
  if (error) {
    console.log(`Storage list: FAILED (${error.message})`);
    failures += 1;
  } else {
    console.log(`Storage list: OK (${data.length} bucket(s))`);
  }
} else {
  console.log("Storage list: skipped (no server key configured)");
}

if (failures > 0) {
  console.error("Supabase connection check FAILED — is `docker compose up -d` running in gym_backend/?");
  process.exit(1);
}
console.log("Supabase connection check OK");
