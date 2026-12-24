import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { build } from "vite";

const rootDir = process.cwd();
const clientDistDir = path.resolve(rootDir, "dist/client");
const swEntry = path.resolve(rootDir, "src/sw.ts");
const swOutPath = path.resolve(clientDistDir, "sw.js");

function collectAssetUrls(dir, prefix = "") {
  if (!existsSync(dir)) return [];
  const results = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const rel = `${prefix}/${entry}`;
    if (statSync(full).isDirectory()) {
      results.push(...collectAssetUrls(full, rel));
    } else if (/\.(js|css|woff2?)$/i.test(entry)) {
      results.push(rel);
    }
  }
  return results;
}

async function run() {
  if (!existsSync(clientDistDir)) {
    throw new Error(`Client build directory not found: ${clientDistDir}. Run vite build first.`);
  }

  const assets = collectAssetUrls(path.join(clientDistDir, "assets"), "/assets").slice(0, 120);
  const hash = createHash("sha256")
    .update(assets.join("|"))
    .update(readFileSync(swEntry, "utf8"))
    .digest("hex")
    .slice(0, 10);

  await build({
    configFile: false,
    publicDir: false,
    define: {
      "self.__GYM_SW_VERSION__": JSON.stringify(hash),
      "self.__GYM_PRECACHE_URLS__": JSON.stringify(assets),
    },
    build: {
      outDir: clientDistDir,
      emptyOutDir: false,
      minify: true,
      lib: {
        entry: swEntry,
        formats: ["iife"],
        name: "GymServiceWorker",
        fileName: () => "sw.js",
      },
      rollupOptions: {
        output: {
          entryFileNames: "sw.js",
        },
      },
    },
  });

  if (!existsSync(swOutPath)) {
    throw new Error(`Service worker output missing at ${swOutPath}`);
  }
  const sizeKb = (statSync(swOutPath).size / 1024).toFixed(1);
  console.log(`Built ${swOutPath} (${sizeKb} KB, version ${hash}, ${assets.length} precached assets)`);
}

run().catch((err) => {
  console.error("[build-sw] Failed:", err);
  process.exit(1);
});
