#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const strict = args.includes("--strict");
const areaIdx = args.indexOf("--area");
const areaFilter = areaIdx >= 0 ? args[areaIdx + 1]?.replace(/\\/g, "/") : null;
const summaryOnly = args.includes("--summary");

const ROOT = process.cwd();

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (
      /\.tsx$/.test(entry.name) &&
      !/\.test\./.test(entry.name) &&
      !full.includes(path.join("routes", "api"))
    ) {
      out.push(full);
    }
  }
  return out;
}

const SKIP_NO_I18N = new Set([
  "src/routes/_app.tsx",
  "src/routes/_app/index.tsx",
  "src/components/providers/theme-provider.tsx",
  "src/components/shared/empty-state.tsx",
  "src/components/shared/page-header.tsx",
  "src/features/auth/components/auth-layout.tsx",
]);

const PHYSICAL_DIR_RE =
  /(?:^|[\s"'`])(ml|mr|pl|pr|left|right|border-l|border-r)-(?:\d|\[|\b)|(?:^|[\s"'`])text-(left|right)\b/g;
const DIRECTIONAL_ICON_RE = /<(ArrowLeft|ArrowRight|ChevronLeft|ChevronRight)\b/;
const JSX_TEXT_RE = />([^<>{}\n]+)</g;
const ATTR_RE = /\b(title|description|placeholder|label|aria-label|alt)="([^"]+)"/g;

// Filter out obvious non-prose literals (acronyms, units, symbols, brand names, code tokens)
function isTranslatableText(raw) {
  const s = raw.trim();
  if (s.length < 3) return false;
  if (!/[A-Za-z]{2,}/.test(s)) return false;
  // Ignore pure acronyms / codes / IDs / URLs / CSS / numbers
  if (/^[A-Z0-9_\-./:()·#+\s]+$/.test(s)) {
    const words = s.split(/\s+/).filter((w) => /[A-Z]{2,}/.test(w));
    const knownAcronyms = new Set([
      "QR", "MFA", "TOTP", "RBAC", "CSV", "PDF", "ID", "UUID", "TRN", "API",
      "EGP", "USD", "EUR", "SAR", "AED", "UTC", "ISO", "KPI", "URL", "HTTP",
      "HTTPS", "PIN", "OTP", "POS", "VAT", "TIN", "SMS", "PWA", "SW", "DB",
      "SQL", "RLS", "SSR", "RTL", "LTR", "EN", "AR", "AM", "PM", "GMT", "GPS",
      "OK", "N/A", "TBD", "WIP", "IDs", "SKU", "IP", "MAC", "DNS", "JSON",
      "HTML", "CSS", "E-INVOICE", "E.G.", "I.E.", "VS", "MB", "KB", "GB", "MS",
      "MIN", "MAX", "AVG", "KG", "CM", "MM", "BPM", "RPE", "RM", "HIIT", "PR",
    ]);
    if (words.every((w) => knownAcronyms.has(w.replace(/[^A-Z0-9/]/g, "")))) return false;
  }
  if (/^https?:\/\//.test(s)) return false;
  if (/^[^\s]+@[^\s]+\.[^\s]+$/.test(s)) return false;
  if (/^[a-z0-9_.:/-]+$/.test(s) && !s.includes(" ")) return false;
  // Ignore sample placeholder codes like MAIN_GATE_1 or GymOps
  if (/^[A-Z0-9_]+$/.test(s) && s.includes("_")) return false;
  if (/^(GymOps|GymOS|Supabase|Prisma|PostgreSQL|Mailpit|Stripe|ETA|ZATCA)$/.test(s)) return false;
  // Ignore pure tag/type names that happen to be between > and < in TS generics
  if (/^(string|number|boolean|null|undefined|void|never|unknown|true|false|div|span|button|input|svg|path|br|hr|React|Record|Array|Promise|Partial|Omit|Pick|JSX|HTML)$/i.test(s)) return false;
  // Ignore TS generic fragments like "foo | bar" or "a && b"
  if (/(&&|\|\||=>|===|!==|\btypeof\b|\bkeyof\b|\bextends\b|\bas const\b|\breturn\b|\bconst\b|\bimport\b)/.test(s)) return false;
  if (/[;{}]/.test(s) && !/[.!?]$/.test(s)) return false;
  if (/^\s*[,.:;!?()[\]]+\s*$/.test(s)) return false;
  return true;
}

function scanFile(file) {
  const rel = path.relative(ROOT, file).replace(/\\/g, "/");
  const content = fs.readFileSync(file, "utf8");
  const hasI18n = /useI18n|\bt\(/.test(content);

  const lines = content.split("\n");
  const hardcoded = [];
  const physicalDirs = [];
  const unrotatedIcons = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) continue;
    if (trimmed.startsWith("import ") || trimmed.startsWith("export type ")) continue;

    // Check JSX text on line (strip JSX comments)
    const noComment = line.replace(/\{\/\*.*?\*\/\}/g, "");
    for (const m of noComment.matchAll(JSX_TEXT_RE)) {
      if (isTranslatableText(m[1])) {
        // Skip TS generic annotations on declarations (e.g. function Foo<Bar>)
        if (/\b(type|interface|useState|useQuery|useMutation|useRef|useMemo|useCallback|Record|Array|Promise|Map|Set|Partial|Omit|Pick|React\.|z\.)\s*</.test(noComment)) continue;
        // Skip pure comparison expressions like `a > b && c < d`
        const beforeIdx = m.index ?? 0;
        const prefix = noComment.slice(Math.max(0, beforeIdx - 3), beforeIdx);
        if (/\s$/.test(prefix) && /^\s/.test(m[1]) && /\s$/.test(m[1])) continue;
        hardcoded.push({ line: i + 1, kind: "text", sample: m[1].trim().slice(0, 60) });
      }
    }

    for (const m of noComment.matchAll(ATTR_RE)) {
      const attrVal = m[2];
      if (isTranslatableText(attrVal)) {
        // Ignore route path/className-like values or obvious code examples
        if (m[1] === "placeholder" && /^(https?:\/\/|\+?\d[\d\s\-()]+|name@|e\.g\.\s*[A-Z0-9_-]+$)/.test(attrVal.trim())) continue;
        hardcoded.push({ line: i + 1, kind: m[1], sample: attrVal.trim().slice(0, 60) });
      }
    }

    if (/className=/.test(line) || /\bcn\(/.test(line)) {
      const dirMatches = [...line.matchAll(PHYSICAL_DIR_RE)];
      if (dirMatches.length > 0) {
        physicalDirs.push({ line: i + 1, matches: dirMatches.map((m) => m[0].trim()) });
      }
    }

    if (DIRECTIONAL_ICON_RE.test(line)) {
      const windowText = lines.slice(i, Math.min(lines.length, i + 4)).join(" ");
      if (!/rtl:rotate-180/.test(windowText)) {
        unrotatedIcons.push({ line: i + 1, sample: trimmed.slice(0, 60) });
      }
    }
  }

  return {
    rel,
    hasI18n,
    missingI18n: !hasI18n && !SKIP_NO_I18N.has(rel),
    hardcoded,
    physicalDirs,
    unrotatedIcons,
  };
}

// Check missing nav.segment.* keys
function checkNavSegments() {
  const navPath = path.join(ROOT, "src/lib/i18n/locales/nav.ts");
  if (!fs.existsSync(navPath)) return [];
  const navContent = fs.readFileSync(navPath, "utf8");
  const existingSegs = new Set(
    [...navContent.matchAll(/"nav\.segment\.([^"]+)"/g)].map((m) => m[1]),
  );
  const segs = new Set();
  for (const f of walk(path.join(ROOT, "src/routes"))) {
    const rel = path
      .relative(path.join(ROOT, "src/routes"), f)
      .replace(/\\/g, "/")
      .replace(/^_app\//, "")
      .replace(/\.tsx$/, "");
    for (const seg of rel.split("/")) {
      if (!seg || seg === "index" || seg.startsWith("$") || seg.startsWith("_")) continue;
      segs.add(seg);
    }
  }
  return [...segs].filter((s) => !existingSegs.has(s)).sort();
}

const files = [
  ...walk(path.join(ROOT, "src/routes")),
  ...walk(path.join(ROOT, "src/features")),
  ...walk(path.join(ROOT, "src/components")).filter(
    (f) => !f.replace(/\\/g, "/").includes("/src/components/ui/"),
  ),
].filter((f) => {
  if (!areaFilter) return true;
  return path.relative(ROOT, f).replace(/\\/g, "/").includes(areaFilter);
});

const results = files.map(scanFile);
const missingI18n = results.filter((r) => r.missingI18n);
const withHardcoded = results.filter((r) => r.hardcoded.length > 0);
const withPhysicalDirs = results.filter((r) => r.physicalDirs.length > 0);
const withUnrotatedIcons = results.filter((r) => r.unrotatedIcons.length > 0);
const missingNavSegs = areaFilter ? [] : checkNavSegments();

const totalHardcoded = withHardcoded.reduce((s, r) => s + r.hardcoded.length, 0);
const totalPhysicalDirs = withPhysicalDirs.reduce((s, r) => s + r.physicalDirs.length, 0);
const totalUnrotatedIcons = withUnrotatedIcons.reduce((s, r) => s + r.unrotatedIcons.length, 0);

console.log(`Scanned ${results.length} TSX files${areaFilter ? ` (area: ${areaFilter})` : ""}:`);
console.log(`  Missing useI18n():         ${missingI18n.length}`);
console.log(`  Files w/ hardcoded EN:     ${withHardcoded.length} (${totalHardcoded} hits)`);
console.log(`  Files w/ physical RTL CSS: ${withPhysicalDirs.length} (${totalPhysicalDirs} lines)`);
console.log(`  Files w/ unrotated icons:  ${withUnrotatedIcons.length} (${totalUnrotatedIcons} lines)`);
if (!areaFilter) {
  console.log(`  Missing nav.segment.*:     ${missingNavSegs.length}`);
}

if (!summaryOnly) {
  if (missingI18n.length) {
    console.log("\n[Missing useI18n()]");
    for (const r of missingI18n) console.log(`  - ${r.rel}`);
  }
  if (withHardcoded.length) {
    console.log("\n[Hardcoded EN]");
    for (const r of withHardcoded.sort((a, b) => b.hardcoded.length - a.hardcoded.length).slice(0, 40)) {
      console.log(`  - ${r.rel} (${r.hardcoded.length}): ${r.hardcoded.slice(0, 3).map((h) => `${h.line}:${h.kind}="${h.sample}"`).join(" | ")}`);
    }
    if (withHardcoded.length > 40) {
      console.log(`  ... and ${withHardcoded.length - 40} more files`);
    }
  }
  if (withPhysicalDirs.length) {
    console.log("\n[Physical RTL CSS]");
    for (const r of withPhysicalDirs) {
      console.log(`  - ${r.rel}: ${r.physicalDirs.map((d) => `L${d.line}(${d.matches.join(",")})`).join(", ")}`);
    }
  }
  if (withUnrotatedIcons.length) {
    console.log("\n[Unrotated Directional Icons]");
    for (const r of withUnrotatedIcons) {
      console.log(`  - ${r.rel}: ${r.unrotatedIcons.map((d) => `L${d.line}`).join(", ")}`);
    }
  }
  if (missingNavSegs.length) {
    console.log("\n[Missing nav.segment.*]");
    console.log(`  ${missingNavSegs.join(", ")}`);
  }
}

const hasFailures =
  missingI18n.length > 0 ||
  totalHardcoded > 0 ||
  totalPhysicalDirs > 0 ||
  totalUnrotatedIcons > 0 ||
  missingNavSegs.length > 0;

if (strict && hasFailures) {
  process.exit(1);
}
