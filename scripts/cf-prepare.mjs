#!/usr/bin/env node
/* ==========================================================================
   Prepara os arquivos estáticos públicos + seeds internos para Cloudflare Workers.
   Executa em ~1s via `npm run cf:prepare`.
   ========================================================================== */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PUB = path.join(ROOT, "cloudflare", "public");

async function copyDir(src, dest) {
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const e of entries) {
    const s = path.join(src, e.name);
    const d = path.join(dest, e.name);
    if (e.isDirectory()) await copyDir(s, d);
    else await fs.copyFile(s, d);
  }
}

async function copyIfExists(src, dest) {
  try {
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.copyFile(src, dest);
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
  }
}

await fs.rm(PUB, { recursive: true, force: true });
await fs.mkdir(PUB, { recursive: true });

await copyIfExists(path.join(ROOT, "index.html"), path.join(PUB, "index.html"));
await copyDir(path.join(ROOT, "css"), path.join(PUB, "css"));
await copyDir(path.join(ROOT, "js"), path.join(PUB, "js"));
await copyDir(path.join(ROOT, "shared"), path.join(PUB, "shared"));
await copyDir(path.join(ROOT, "assets"), path.join(PUB, "assets"));
await copyIfExists(path.join(ROOT, "data", "games.json"), path.join(PUB, "data", "games.json"));
await copyIfExists(path.join(ROOT, "data", "discovery-meta.json"), path.join(PUB, "data", "discovery-meta.json"));

// Seeds internos para fallback automático do KV (protegidos por run_worker_first)
await copyIfExists(path.join(ROOT, "data", "games.json"), path.join(PUB, "_seed", "games.json"));
for (const col of ["socs", "devices", "emulators", "drivers"]) {
  const hubFile = path.join(ROOT, "data", "hub", `${col}.json`);
  try {
    await fs.access(hubFile);
    await copyIfExists(hubFile, path.join(PUB, "_seed", `${col}.json`));
  } catch {
    // fallback: importa diretamente de server/seed/<col>.mjs
    const mod = await import(`../server/seed/${col}.mjs`);
    const key = col.toUpperCase();
    const data = mod[key] || [];
    await fs.mkdir(path.join(PUB, "_seed"), { recursive: true });
    await fs.writeFile(path.join(PUB, "_seed", `${col}.json`), JSON.stringify(data), "utf8");
  }
}

if (process.argv.includes("--pages")) {
  await copyIfExists(path.join(ROOT, "cloudflare", "worker.mjs"), path.join(PUB, "_worker.js"));
  console.log("[cf-prepare] _worker.js copiado para Cloudflare Pages");
}

console.log("[cf-prepare] Assets públicos + seeds preparados em cloudflare/public");
