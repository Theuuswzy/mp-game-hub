/* ==========================================================================
   MP GAME HUB — HUB STORE (persistência em JSON, gravação atômica)
   Coleções: socs, devices, emulators, drivers, tests, configs, reviews,
   comments, votes, suggestions, ops.
   - Primeira execução: semeia socs/devices/emulators/drivers a partir de
     server/seed/* (somente quando o arquivo ainda não existe).
   - Escritas são serializadas (fila) e atômicas (tmp + rename).
   ========================================================================== */

import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { SOCS } from "./seed/socs.mjs";
import { DEVICES } from "./seed/devices.mjs";
import { EMULATORS } from "./seed/emulators.mjs";
import { DRIVERS } from "./seed/drivers.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, "..");
export const HUB_DIR = path.join(ROOT, "data", "hub");
export const UPLOADS_DIR = path.join(ROOT, "uploads");

const SEEDS = {
  socs: () => SOCS,
  devices: () => DEVICES,
  emulators: () => EMULATORS.map((e) => ({ ...e, versions: [], images: [], maintenance: null, syncedAt: null, source: "seed" })),
  drivers: () => DRIVERS.map((d) => ({ ...d, versions: [], changelog: [], stability: d.stabilityOverride || "unrated", syncedAt: null, source: "seed" })),
};

export const COLLECTIONS = [
  "socs",
  "devices",
  "emulators",
  "drivers",
  "tests",
  "configs",
  "reviews",
  "comments",
  "votes",
  "suggestions",
  "content",
  "trash",
  "intelligence",
  "ops",
];

const OPS_LIMIT = 3000;
const cache = new Map();
let writeChain = Promise.resolve();

function fileOf(name) {
  return path.join(HUB_DIR, `${name}.json`);
}

async function load(name) {
  if (!COLLECTIONS.includes(name)) throw new Error(`Coleção desconhecida: ${name}`);
  if (cache.has(name)) return cache.get(name);
  await fs.mkdir(HUB_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(fileOf(name), "utf8");
    cache.set(name, JSON.parse(raw));
  } catch (err) {
    if (err.code !== "ENOENT") throw err;
    const seed = SEEDS[name] ? structuredClone(SEEDS[name]()) : [];
    cache.set(name, seed);
    await persist(name);
  }
  return cache.get(name);
}

function persist(name) {
  const snapshot = JSON.stringify(cache.get(name), null, 1);
  writeChain = writeChain
    .catch(() => {})
    .then(async () => {
      const target = fileOf(name);
      const tmp = `${target}.${process.pid}.tmp`;
      await fs.writeFile(tmp, snapshot, "utf8");
      await fs.rename(tmp, target);
    });
  return writeChain;
}

export function newId(prefix) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

export async function list(name) {
  return [...(await load(name))];
}

export async function get(name, id) {
  const items = await load(name);
  return items.find((x) => x.id === id) || null;
}

export async function insert(name, item) {
  const items = await load(name);
  if (item.id && items.some((x) => x.id === item.id)) {
    const err = new Error(`Já existe um registro com id "${item.id}" em ${name}.`);
    err.status = 409;
    throw err;
  }
  items.push(item);
  await persist(name);
  return item;
}

export async function update(name, id, patch) {
  const items = await load(name);
  const idx = items.findIndex((x) => x.id === id);
  if (idx === -1) return null;
  items[idx] = { ...items[idx], ...patch, id: items[idx].id, updatedAt: new Date().toISOString() };
  await persist(name);
  return items[idx];
}

export async function remove(name, id, { soft = true, actor = "admin" } = {}) {
  const items = await load(name);
  const idx = items.findIndex((x) => x.id === id);
  if (idx === -1) return false;
  const [removed] = items.splice(idx, 1);
  await persist(name);
  if (soft && name !== "trash" && name !== "ops") {
    const trash = await load("trash");
    trash.unshift({
      id: newId("tr"),
      collection: name,
      originalId: removed.id,
      label: removed.title || removed.name || `${removed.brand || ""} ${removed.model || ""}`.trim() || removed.id,
      deletedAt: new Date().toISOString(),
      deletedBy: actor,
      item: removed,
    });
    if (trash.length > 500) trash.length = 500;
    await persist("trash");
  }
  return true;
}

export async function restoreFromTrash(trashId) {
  const trash = await load("trash");
  const idx = trash.findIndex((t) => t.id === trashId);
  if (idx === -1) return null;
  const entry = trash[idx];
  if (entry.collection === "games") {
    trash.splice(idx, 1);
    await persist("trash");
    return entry;
  }
  const col = await load(entry.collection);
  if (!col.some((x) => x.id === entry.item.id)) {
    col.push(entry.item);
    await persist(entry.collection);
  }
  trash.splice(idx, 1);
  await persist("trash");
  return entry;
}

/** Atualiza uma coleção inteira por função (para sincronizações em lote). */
export async function mutate(name, fn) {
  const items = await load(name);
  const result = await fn(items);
  await persist(name);
  return result;
}

export async function logOp({ actor = "sistema", action, entity, entityId = null, summary, level = "info", meta = null }) {
  const ops = await load("ops");
  ops.unshift({
    id: newId("op"),
    at: new Date().toISOString(),
    actor,
    action,
    entity,
    entityId,
    summary,
    level,
    meta,
  });
  if (ops.length > OPS_LIMIT) ops.length = OPS_LIMIT;
  await persist("ops");
}

export async function flush() {
  await writeChain.catch(() => {});
}

export async function counts() {
  const out = {};
  for (const name of COLLECTIONS) out[name] = (await load(name)).length;
  return out;
}
