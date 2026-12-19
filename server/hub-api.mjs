/* ==========================================================================
   MP GAME HUB — HUB API (/api/hub/* público • /api/admin/* administrativo)
   Segurança:
   - Rotas /api/admin/* e as POST de /api/autopublish/* exigem admin:
       • com ADMIN_KEY definida no ambiente → header `x-admin-key` correspondente
       • sem ADMIN_KEY → somente conexões de loopback (localhost), sem proxy
   - Entradas públicas são validadas, limitadas em tamanho e com rate limit.
   ========================================================================== */

import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import * as store from "./hub-store.mjs";
import { runHubSync, getSyncStatus } from "./hub-sync.mjs";
import {
  createGameManual,
  deleteGameSoft,
  enrichGames,
  enrichProgress,
  gameMediaOverview,
  getGameById,
  getGameDownloads,
  mutateGameDownloads,
  mutateGameMedia,
  restoreGameToCatalog,
  updateGameFields,
} from "./hub-games.mjs";
import {
  approveQueueItem,
  checkOllamaStatus,
  investigateManualInput,
  readIntelConfig,
  reprocessQueueItem,
  runContinuousVerification,
  writeIntelConfig,
} from "./game-intelligence.mjs";
import { readGames, readState, readLogs, readQuarantine } from "./discovery-engine.mjs";
import { slugify, STABILITY_LABELS, performanceBucket } from "../shared/compat.mjs";

const ADMIN_KEY = process.env.ADMIN_KEY || "";

/* ---------------- infraestrutura ---------------- */

function sendJson(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(payload));
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readBody(req, limit = 4 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, "Corpo da requisição grande demais.");
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, "JSON inválido.");
  }
}

function isLoopback(req) {
  const a = req.socket.remoteAddress || "";
  return a === "127.0.0.1" || a === "::1" || a === "::ffff:127.0.0.1";
}

export function isAdmin(req) {
  if (ADMIN_KEY) {
    const given = String(req.headers["x-admin-key"] || "");
    const a = Buffer.from(given);
    const b = Buffer.from(ADMIN_KEY);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  return isLoopback(req) && !req.headers["x-forwarded-for"];
}

export function requireAdmin(req) {
  if (!isAdmin(req)) {
    throw new HttpError(
      403,
      ADMIN_KEY
        ? "Acesso administrativo negado: informe a chave de administrador."
        : "Acesso administrativo permitido apenas em localhost. Defina ADMIN_KEY para uso remoto."
    );
  }
}

const rateBuckets = new Map();
function rateLimit(req, { max = 30, windowMs = 10 * 60 * 1000 } = {}) {
  const ip = req.socket.remoteAddress || "?";
  const now = Date.now();
  const arr = (rateBuckets.get(ip) || []).filter((t) => now - t < windowMs);
  if (arr.length >= max) throw new HttpError(429, "Muitas ações em pouco tempo. Aguarde alguns minutos.");
  arr.push(now);
  rateBuckets.set(ip, arr);
}

/* ---------------- validação ---------------- */

const CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const str = (v, max = 300) => String(v ?? "").replace(CTRL, "").trim().slice(0, max);

function reqStr(v, field, max = 300, min = 1) {
  const s = str(v, max);
  if (s.length < min) throw new HttpError(400, `Campo obrigatório ausente ou curto demais: ${field}.`);
  return s;
}

function optNum(v, field, { min = 0, max = 100000, int = false } = {}) {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max || (int && !Number.isInteger(n))) {
    throw new HttpError(400, `Valor inválido em ${field} (${min}–${max}).`);
  }
  return n;
}

function cleanUrl(u, { allowLocalUploads = false } = {}) {
  const s = str(u, 600);
  if (!s) return null;
  if (allowLocalUploads && /^\/uploads\/[\w.-]+$/.test(s)) return s;
  try {
    const x = new URL(s);
    if (x.protocol !== "https:" && x.protocol !== "http:") return null;
    return x.toString();
  } catch {
    return null;
  }
}

function cleanEvidence(list) {
  if (!Array.isArray(list)) return [];
  return list
    .slice(0, 6)
    .map((e) => {
      const url = cleanUrl(e?.url, { allowLocalUploads: true });
      if (!url) return null;
      const type = ["image", "video", "link"].includes(e?.type) ? e.type : /\.(png|jpe?g|webp|gif)$/i.test(url) ? "image" : /\.(mp4|webm)$/i.test(url) || /youtu/.test(url) ? "video" : "link";
      return { type, url };
    })
    .filter(Boolean);
}

const strList = (v, maxItems = 20, maxLen = 400) =>
  (Array.isArray(v) ? v : String(v ?? "").split("\n")).map((x) => str(x, maxLen)).filter(Boolean).slice(0, maxItems);

async function requireGame(gameId) {
  const games = await readGames();
  const game = games.find((g) => g.id === gameId && g.approved !== false);
  if (!game) throw new HttpError(400, "Jogo não encontrado no catálogo.");
  return game;
}

async function resolveDevice(body) {
  const out = { deviceId: null, brand: null, model: null, socId: null, cpu: null, gpu: null, gpuVendor: null, gpuFamily: null, soc: null };
  if (body.deviceId) {
    const device = await store.get("devices", str(body.deviceId, 120));
    if (!device) throw new HttpError(400, "Aparelho informado não existe no banco.");
    const socs = await store.list("socs");
    const socId = device.socIds.length === 1 ? device.socIds[0] : str(body.socId, 80);
    if (!device.socIds.includes(socId)) throw new HttpError(400, "Este aparelho tem variantes de chip: informe qual é o seu (socId).");
    const soc = socs.find((s) => s.id === socId);
    Object.assign(out, { deviceId: device.id, brand: device.brand, model: device.model, socId, soc: soc.name, cpu: soc.cpu, gpu: soc.gpu, gpuVendor: soc.gpuVendor, gpuFamily: soc.gpuFamily });
  } else {
    out.brand = reqStr(body.brand, "marca", 60);
    out.model = reqStr(body.model, "modelo", 80);
    out.soc = reqStr(body.soc, "processador", 80);
    out.cpu = str(body.cpu, 160) || out.soc;
    out.gpu = reqStr(body.gpu, "GPU", 80);
    const socs = await store.list("socs");
    const known = socs.find((s) => s.gpu.toLowerCase() === out.gpu.toLowerCase());
    out.gpuVendor = known?.gpuVendor || null;
    out.gpuFamily = known?.gpuFamily || null;
  }
  return out;
}

function authorOf(body) {
  return {
    author: str(body.author, 40) || "Anônimo",
    clientId: reqStr(body.clientId, "clientId", 64, 8),
  };
}

/* ---------------- agregações ---------------- */

async function configWithStats(cfg) {
  const votes = (await store.list("votes")).filter((v) => v.target === `config:${cfg.id}`);
  const comments = (await store.list("comments")).filter((c) => c.target === `config:${cfg.id}` && c.status !== "hidden");
  const worked = votes.filter((v) => v.kind === "worked" && v.value === "yes").length;
  const failed = votes.filter((v) => v.kind === "worked" && v.value === "no").length;
  const ratings = votes.filter((v) => v.kind === "rating").map((v) => Number(v.value));
  return {
    ...cfg,
    stats: {
      worked,
      failed,
      ratingAvg: ratings.length ? Number((ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(2)) : null,
      ratingCount: ratings.length,
      comments: comments.length,
    },
  };
}

function matchText(hay, needle) {
  return String(hay || "").toLowerCase().includes(String(needle).toLowerCase());
}

/* ---------------- rotas públicas ---------------- */

async function handlePublic(req, res, url, parts) {
  const method = req.method;
  const sub = parts[0];

  if (method === "GET" && sub === "reference") {
    return sendJson(res, 200, { socs: await store.list("socs"), devices: await store.list("devices") });
  }

  if (method === "GET" && sub === "emulators") {
    const items = await store.list("emulators");
    return sendJson(res, 200, { items, sync: await getSyncStatus() });
  }

  if (method === "GET" && sub === "drivers") {
    const items = await store.list("drivers");
    return sendJson(res, 200, { items, sync: await getSyncStatus() });
  }

  if (method === "GET" && sub === "content") {
    const type = url.searchParams.get("type");
    let items = (await store.list("content")).filter((c) => c.active !== false);
    if (type) items = items.filter((c) => c.type === type);
    items.sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || String(b.createdAt).localeCompare(String(a.createdAt)));
    return sendJson(res, 200, { items });
  }

  if (method === "GET" && sub === "notifications") {
    const [content, tests, suggestions] = await Promise.all([
      store.list("content"),
      store.list("tests"),
      store.list("suggestions"),
    ]);
    const list = [
      ...content
        .filter((c) => c.active !== false && ["notice", "news", "banner"].includes(c.type))
        .slice(0, 8)
        .map((c) => ({ id: `n_${c.id}`, kind: c.type, title: c.title, body: (c.body || "").slice(0, 140), at: c.updatedAt || c.createdAt })),
      ...tests
        .filter((t) => t.status !== "hidden" && t.verification === "proven")
        .slice(0, 5)
        .map((t) => ({ id: `nt_${t.id}`, kind: "test", title: `Teste comprovado: ${t.gameTitle}`, body: `${t.brand} ${t.model} — ${t.fpsAvg} FPS (${t.appName})`, at: t.verifiedAt || t.createdAt })),
      ...suggestions
        .filter((s) => s.status === "done")
        .slice(0, 5)
        .map((s) => ({ id: `ns_${s.id}`, kind: "suggestion", title: `Sugestão atendida: ${s.title}`, body: s.adminNote || "Atualização aplicada pela curadoria.", at: s.updatedAt || s.createdAt })),
    ].sort((a, b) => String(b.at).localeCompare(String(a.at)));
    return sendJson(res, 200, { items: list.slice(0, 15) });
  }

  /* ---- tests ---- */
  if (sub === "tests" && !parts[1]) {
    if (method === "GET") {
      const q = url.searchParams;
      let items = (await store.list("tests")).filter((t) => t.status !== "hidden");
      const f = (key, fn) => {
        const val = q.get(key);
        if (val) items = items.filter((t) => fn(t, val));
      };
      f("game", (t, v) => t.gameId === v);
      f("q", (t, v) => matchText(`${t.gameTitle} ${t.brand} ${t.model} ${t.soc} ${t.gpu} ${t.appName || ""}`, v));
      f("brand", (t, v) => t.brand === v);
      f("model", (t, v) => matchText(t.model, v));
      f("device", (t, v) => t.deviceId === v);
      f("gpu", (t, v) => matchText(t.gpu, v));
      f("gpuVendor", (t, v) => t.gpuVendor === v);
      f("soc", (t, v) => matchText(t.soc, v));
      f("app", (t, v) => t.appId === v || matchText(t.appName, v));
      f("driver", (t, v) => matchText(t.driver, v));
      f("version", (t, v) => matchText(t.appVersion, v));
      f("perf", (t, v) => performanceBucket(t.fpsAvg) === v);
      f("verification", (t, v) => t.verification === v);
      items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      const total = items.length;
      const offset = Math.max(0, Number(q.get("offset")) || 0);
      const limit = Math.min(100, Math.max(1, Number(q.get("limit")) || 30));
      return sendJson(res, 200, { total, items: items.slice(offset, offset + limit) });
    }
    if (method === "POST") {
      rateLimit(req);
      const b = await readBody(req);
      const game = await requireGame(str(b.gameId, 160));
      const dev = await resolveDevice(b);
      const { author, clientId } = authorOf(b);
      const appId = str(b.appId, 80);
      let appName = str(b.appName, 120);
      if (appId && appId !== "other" && appId !== "native") {
        const emu = await store.get("emulators", appId);
        if (!emu) throw new HttpError(400, "Aplicativo/emulador desconhecido.");
        appName = emu.name;
      } else if (!appName) {
        appName = appId === "native" ? "Port nativo (APK)" : reqStr(b.appName, "aplicativo", 120);
      }
      const fpsAvg = optNum(b.fpsAvg, "FPS médio", { min: 1, max: 480 });
      const fpsMin = optNum(b.fpsMin, "FPS mínimo", { min: 0, max: 480 });
      const fpsMax = optNum(b.fpsMax, "FPS máximo", { min: 0, max: 480 });
      if (fpsAvg === null) throw new HttpError(400, "Informe o FPS médio.");
      if ((fpsMin !== null && fpsMin > fpsAvg) || (fpsMax !== null && fpsMax < fpsAvg)) {
        throw new HttpError(400, "Os valores de FPS são incoerentes (mínimo ≤ médio ≤ máximo).");
      }
      const stability = ["estavel", "quedas", "instavel", "crash", "nao_inicia"].includes(b.stability) ? b.stability : null;
      if (!stability) throw new HttpError(400, "Informe a estabilidade.");
      const test = {
        id: store.newId("t"),
        gameId: game.id,
        gameTitle: game.title,
        ...dev,
        ramGb: optNum(b.ramGb, "RAM", { min: 1, max: 64 }),
        androidVersion: str(b.androidVersion, 20) || null,
        appId: appId || "other",
        appName,
        appVersion: str(b.appVersion, 60) || null,
        driver: str(b.driver, 120) || null,
        dxWrapper: str(b.dxWrapper, 120) || null,
        box64Preset: str(b.box64Preset, 80) || null,
        resolution: reqStr(b.resolution, "resolução", 60),
        graphicsSettings: reqStr(b.graphicsSettings, "configurações gráficas", 600),
        fpsAvg,
        fpsMin,
        fpsMax,
        stability,
        tempC: optNum(b.tempC, "temperatura", { min: 0, max: 120 }),
        notes: str(b.notes, 1500),
        evidence: cleanEvidence(b.evidence),
        verification: "community", // "proven" só pode ser definido por um administrador após revisar a prova
        author,
        clientId,
        status: "published",
        createdAt: new Date().toISOString(),
      };
      await store.insert("tests", test);
      await store.logOp({ actor: `usuário:${author}`, action: "test-created", entity: "testes", entityId: test.id, summary: `Teste enviado: ${game.title} em ${test.brand} ${test.model} (${fpsAvg} FPS).` });
      return sendJson(res, 201, { item: test });
    }
  }

  /* ---- configs ---- */
  if (sub === "configs" && !parts[1]) {
    if (method === "GET") {
      const q = url.searchParams;
      let items = (await store.list("configs")).filter((c) => c.status !== "hidden");
      const f = (key, fn) => {
        const val = q.get(key);
        if (val) items = items.filter((c) => fn(c, val));
      };
      f("game", (c, v) => c.gameId === v);
      f("q", (c, v) => matchText(`${c.gameTitle} ${c.brand} ${c.model} ${c.gpu} ${c.appName} ${c.driver || ""}`, v));
      f("app", (c, v) => c.appId === v);
      f("gpuVendor", (c, v) => c.gpuVendor === v);
      f("gpu", (c, v) => matchText(c.gpu, v));
      f("device", (c, v) => c.deviceId === v);
      items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      const total = items.length;
      const limit = Math.min(100, Math.max(1, Number(q.get("limit")) || 30));
      const offset = Math.max(0, Number(q.get("offset")) || 0);
      const page = await Promise.all(items.slice(offset, offset + limit).map(configWithStats));
      return sendJson(res, 200, { total, items: page });
    }
    if (method === "POST") {
      rateLimit(req);
      const b = await readBody(req);
      const game = await requireGame(str(b.gameId, 160));
      const dev = await resolveDevice(b);
      const { author, clientId } = authorOf(b);
      const appId = reqStr(b.appId, "aplicativo", 80);
      const emu = await store.get("emulators", appId);
      if (!emu) throw new HttpError(400, "Aplicativo/emulador desconhecido.");
      let profileFile = null;
      if (b.profileFile?.content) {
        const content = String(b.profileFile.content);
        if (content.length > 20000) throw new HttpError(400, "Arquivo de perfil grande demais (máx. 20 KB).");
        try {
          JSON.parse(content);
        } catch {
          throw new HttpError(400, "O perfil deve ser um arquivo JSON válido (texto). Executáveis/binários não são aceitos.");
        }
        profileFile = { name: str(b.profileFile.name, 80).replace(/[^\w.-]+/g, "_") || "perfil.json", content };
      }
      const cfg = {
        id: store.newId("c"),
        gameId: game.id,
        gameTitle: game.title,
        ...dev,
        appId,
        appName: emu.name,
        appVersion: reqStr(b.appVersion, "versão do aplicativo", 60),
        driver: str(b.driver, 120) || null,
        dxWrapper: str(b.dxWrapper, 120) || null,
        box64Preset: str(b.box64Preset, 80) || null,
        resolution: reqStr(b.resolution, "resolução", 60),
        settings: reqStr(b.settings, "ajustes utilizados", 3000, 5),
        fps: optNum(b.fps, "FPS observado", { min: 1, max: 480 }),
        profileFile,
        author,
        clientId,
        status: "published",
        createdAt: new Date().toISOString(),
      };
      await store.insert("configs", cfg);
      await store.logOp({ actor: `usuário:${author}`, action: "config-created", entity: "configurações", entityId: cfg.id, summary: `Configuração compartilhada: ${game.title} (${emu.name}) em ${cfg.brand} ${cfg.model}.` });
      return sendJson(res, 201, { item: await configWithStats(cfg) });
    }
  }

  if (sub === "configs" && parts[1] && !parts[2] && method === "PUT") {
    rateLimit(req, { max: 30 });
    const cfg = await store.get("configs", parts[1]);
    if (!cfg || cfg.status === "hidden") throw new HttpError(404, "Configuração não encontrada.");
    const b = await readBody(req);
    const { clientId } = authorOf(b);
    if (!isAdmin(req) && cfg.clientId !== clientId) {
      throw new HttpError(403, "Somente o autor da configuração ou um administrador pode editá-la.");
    }
    const updated = await store.update("configs", cfg.id, {
      appVersion: str(b.appVersion, 60) || cfg.appVersion,
      driver: str(b.driver, 120) || null,
      dxWrapper: str(b.dxWrapper, 120) || null,
      box64Preset: str(b.box64Preset, 80) || null,
      resolution: str(b.resolution, 60) || cfg.resolution,
      settings: reqStr(b.settings ?? cfg.settings, "ajustes utilizados", 3000, 5),
      fps: b.fps !== undefined ? optNum(b.fps, "FPS observado", { min: 1, max: 480 }) : cfg.fps,
    });
    return sendJson(res, 200, { item: await configWithStats(updated) });
  }

  if (sub === "configs" && parts[1] && parts[2] === "vote" && method === "POST") {
    rateLimit(req, { max: 60 });
    const cfg = await store.get("configs", parts[1]);
    if (!cfg || cfg.status === "hidden") throw new HttpError(404, "Configuração não encontrada.");
    const b = await readBody(req);
    const { clientId } = authorOf(b);
    const kind = b.kind === "rating" ? "rating" : "worked";
    let value;
    if (kind === "rating") {
      value = optNum(b.value, "nota", { min: 1, max: 5, int: true });
      if (value === null) throw new HttpError(400, "Informe uma nota de 1 a 5.");
    } else {
      value = b.value === "yes" ? "yes" : b.value === "no" ? "no" : null;
      if (!value) throw new HttpError(400, "Valor inválido (yes/no).");
    }
    const target = `config:${cfg.id}`;
    await store.mutate("votes", (votes) => {
      const existing = votes.find((v) => v.target === target && v.kind === kind && v.clientId === clientId);
      if (existing) {
        existing.value = value;
        existing.updatedAt = new Date().toISOString();
      } else {
        votes.push({ id: store.newId("v"), target, kind, value, clientId, createdAt: new Date().toISOString() });
      }
    });
    return sendJson(res, 200, { item: await configWithStats(cfg) });
  }

  /* ---- comments ---- */
  if (sub === "comments" && !parts[1]) {
    if (method === "GET") {
      const target = str(url.searchParams.get("target"), 120);
      if (!target) throw new HttpError(400, "Informe o alvo (target).");
      const items = (await store.list("comments"))
        .filter((c) => c.target === target && c.status !== "hidden")
        .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
      return sendJson(res, 200, { items });
    }
    if (method === "POST") {
      rateLimit(req, { max: 20 });
      const b = await readBody(req);
      const target = reqStr(b.target, "alvo", 120);
      const m = target.match(/^(config|test):(.+)$/);
      if (!m) throw new HttpError(400, "Alvo inválido.");
      const exists = await store.get(m[1] === "config" ? "configs" : "tests", m[2]);
      if (!exists) throw new HttpError(404, "Alvo não encontrado.");
      const { author, clientId } = authorOf(b);
      const comment = { id: store.newId("cm"), target, text: reqStr(b.text, "comentário", 800, 2), author, clientId, status: "published", createdAt: new Date().toISOString() };
      await store.insert("comments", comment);
      return sendJson(res, 201, { item: comment });
    }
  }

  /* ---- reviews (avaliações de jogos) ---- */
  if (sub === "reviews" && !parts[1]) {
    if (method === "GET") {
      const gameId = str(url.searchParams.get("game"), 160);
      const items = (await store.list("reviews"))
        .filter((r) => r.status !== "hidden" && (!gameId || r.gameId === gameId))
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      const ratings = items.map((r) => r.rating);
      return sendJson(res, 200, { items, avg: ratings.length ? Number((ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(2)) : null, count: ratings.length });
    }
    if (method === "POST") {
      rateLimit(req, { max: 15 });
      const b = await readBody(req);
      const game = await requireGame(str(b.gameId, 160));
      const { author, clientId } = authorOf(b);
      const rating = optNum(b.rating, "nota", { min: 1, max: 5, int: true });
      if (rating === null) throw new HttpError(400, "Informe uma nota de 1 a 5.");
      const dup = (await store.list("reviews")).find((r) => r.gameId === game.id && (r.clientId === clientId || r.author.toLowerCase() === author.toLowerCase()));
      if (dup) throw new HttpError(409, "Você já publicou uma avaliação para este jogo.");
      const review = { id: store.newId("r"), gameId: game.id, gameTitle: game.title, rating, device: str(b.device, 80), comment: reqStr(b.comment, "comentário", 1200, 3), author, clientId, reports: [], status: "published", createdAt: new Date().toISOString() };
      await store.insert("reviews", review);
      return sendJson(res, 201, { item: review });
    }
  }
  if (sub === "reviews" && parts[1] && parts[2] === "report" && method === "POST") {
    rateLimit(req, { max: 30 });
    const b = await readBody(req);
    const { clientId } = authorOf(b);
    const r = await store.get("reviews", parts[1]);
    if (!r) throw new HttpError(404, "Avaliação não encontrada.");
    const reports = Array.from(new Set([...(r.reports || []), clientId]));
    await store.update("reviews", r.id, { reports });
    return sendJson(res, 200, { ok: true, reports: reports.length });
  }

  /* ---- suggestions (inclui denúncia de link quebrado) ---- */
  if (sub === "suggestions" && method === "POST") {
    rateLimit(req, { max: 10 });
    const b = await readBody(req);
    const type = ["game", "emulator", "driver", "device", "correction", "broken_link", "attribution", "other"].includes(b.type) ? b.type : "other";
    const { author, clientId } = authorOf(b);
    const s = {
      id: store.newId("s"),
      type,
      title: reqStr(b.title, "título", 160, 3),
      url: cleanUrl(b.url),
      notes: str(b.notes, 1500),
      payload: type === "device" && b.payload ? { brand: str(b.payload.brand, 60), model: str(b.payload.model, 80), soc: str(b.payload.soc, 80), gpu: str(b.payload.gpu, 80), ramGb: optNum(b.payload.ramGb, "RAM", { min: 1, max: 64 }) } : null,
      author,
      clientId,
      status: "open",
      createdAt: new Date().toISOString(),
    };
    await store.insert("suggestions", s);
    await store.logOp({ actor: `usuário:${author}`, action: "suggestion-created", entity: "sugestões", entityId: s.id, summary: `Sugestão (${type}): ${s.title}` });
    return sendJson(res, 201, { item: s });
  }

  /* ---- uploads (prova de teste) ---- */
  if (sub === "uploads" && method === "POST") {
    rateLimit(req, { max: 10 });
    const b = await readBody(req, 5 * 1024 * 1024);
    const m = String(b.dataBase64 || "").match(/^(?:data:[^;]+;base64,)?([A-Za-z0-9+/=]+)$/);
    if (!m) throw new HttpError(400, "Arquivo inválido.");
    const buf = Buffer.from(m[1], "base64");
    if (buf.length < 100 || buf.length > 3 * 1024 * 1024) throw new HttpError(400, "A imagem deve ter entre 100 B e 3 MB.");
    let ext = null;
    if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) ext = "png";
    else if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) ext = "jpg";
    else if (buf.subarray(0, 4).toString() === "RIFF" && buf.subarray(8, 12).toString() === "WEBP") ext = "webp";
    if (!ext) throw new HttpError(400, "Formato não aceito. Envie PNG, JPG ou WEBP (verificado pelo conteúdo).");
    await fs.mkdir(store.UPLOADS_DIR, { recursive: true });
    const name = `${crypto.randomUUID().replace(/-/g, "")}.${ext}`;
    await fs.writeFile(path.join(store.UPLOADS_DIR, name), buf);
    return sendJson(res, 201, { url: `/uploads/${name}`, type: "image" });
  }

  /* ---- stats públicas ---- */
  if (method === "GET" && sub === "stats") {
    const [tests, configs, reviews, devices, emulators, drivers] = await Promise.all(["tests", "configs", "reviews", "devices", "emulators", "drivers"].map((n) => store.list(n)));
    const games = await readGames();
    return sendJson(res, 200, {
      games: games.filter((g) => g.approved !== false).length,
      tests: tests.filter((t) => t.status !== "hidden").length,
      testsProven: tests.filter((t) => t.status !== "hidden" && t.verification === "proven").length,
      configs: configs.filter((c) => c.status !== "hidden").length,
      reviews: reviews.filter((r) => r.status !== "hidden").length,
      devices: devices.length,
      emulators: emulators.length,
      drivers: drivers.length,
      recentTests: tests.filter((t) => t.status !== "hidden").sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 5),
      recentConfigs: configs.filter((c) => c.status !== "hidden").sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 5),
    });
  }

  throw new HttpError(404, "Endpoint do hub não encontrado.");
}

/* ---------------- rotas administrativas ---------------- */

const ADMIN_COLLECTIONS = ["emulators", "drivers", "devices", "socs", "tests", "configs", "reviews", "comments", "suggestions", "content"];

const ADMIN_SCHEMAS = {
  emulators: (b) => ({
    name: reqStr(b.name, "nome", 120),
    kind: ["official", "fork", "community", "closed-source", "discontinued"].includes(b.kind) ? b.kind : "community",
    category: ["windows-layer", "console", "retro", "launcher"].includes(b.category) ? b.category : "console",
    emulates: str(b.emulates, 200),
    developer: str(b.developer, 160),
    repo: /^[\w.-]+\/[\w.-]+$/.test(str(b.repo, 120)) ? str(b.repo, 120) : null,
    upstream: str(b.upstream, 80) || undefined,
    site: cleanUrl(b.site),
    downloadPage: cleanUrl(b.downloadPage),
    currentVersion: str(b.currentVersion, 60) || undefined,
    description: str(b.description, 1500),
    requirements: strList(b.requirements),
    tutorial: strList(b.tutorial, 30, 500),
    notice: str(b.notice, 500),
    maintenanceOverride: b.maintenanceOverride === "discontinued" ? "discontinued" : undefined,
    manualLockedFields: Array.isArray(b.manualLockedFields) ? b.manualLockedFields : b.currentVersion ? ["currentVersion", "description"] : undefined,
  }),
  drivers: (b) => ({
    name: reqStr(b.name, "nome", 120),
    type: ["turnip", "vortek", "virgl", "zink", "dx-wrapper", "system", "other"].includes(b.type) ? b.type : "other",
    category: str(b.category, 120),
    vendors: strList(b.vendors, 4, 60).filter((v) => ["Qualcomm Adreno", "ARM Mali", "Samsung Xclipse", "Imagination PowerVR"].includes(v)),
    families: Array.isArray(b.families) && b.families.length ? strList(b.families, 12, 60) : null,
    apps: strList(b.apps, 20, 80),
    developer: str(b.developer, 160),
    repo: /^[\w.-]+\/[\w.-]+$/.test(str(b.repo, 120)) ? str(b.repo, 120) : null,
    site: cleanUrl(b.site),
    originalSource: cleanUrl(b.originalSource),
    currentVersion: str(b.currentVersion, 60) || undefined,
    description: str(b.description, 1500),
    requirements: strList(b.requirements),
    tutorial: strList(b.tutorial, 30, 500),
    notice: str(b.notice, 500),
    stabilityOverride: ["stable", "beta", "experimental", "unstable", "unrated"].includes(b.stabilityOverride) ? b.stabilityOverride : undefined,
    stability: ["stable", "beta", "experimental", "unstable", "unrated"].includes(b.stabilityOverride) ? b.stabilityOverride : undefined,
    manualLockedFields: Array.isArray(b.manualLockedFields) ? b.manualLockedFields : b.currentVersion ? ["currentVersion", "description"] : undefined,
  }),
  devices: (b) => ({
    brand: reqStr(b.brand, "marca", 60),
    model: reqStr(b.model, "modelo", 80),
    socIds: strList(b.socIds, 4, 80),
    aliases: strList(b.aliases, 6, 120),
    ramGb: optNum(b.ramGb, "RAM", { min: 1, max: 64 }),
    resolution: str(b.resolution, 40) || null,
    androidLaunch: optNum(b.androidLaunch, "Android", { min: 1, max: 30, int: true }),
    availableMemory: str(b.availableMemory, 40) || null,
  }),
  socs: (b) => ({
    vendor: reqStr(b.vendor, "fabricante", 40),
    name: reqStr(b.name, "nome", 80),
    cpu: str(b.cpu, 200) || null,
    gpu: reqStr(b.gpu, "GPU", 80),
    gpuVendor: ["Qualcomm Adreno", "ARM Mali", "Samsung Xclipse", "Imagination PowerVR"].includes(b.gpuVendor) ? b.gpuVendor : (() => { throw new HttpError(400, "Fabricante de GPU inválido."); })(),
    gpuFamily: reqStr(b.gpuFamily, "família da GPU", 60),
    vulkan: str(b.vulkan, 20) || null,
    arch: str(b.arch, 40) || "ARM64-v8a",
    tier: ["entry", "mid", "high"].includes(b.tier) ? b.tier : "mid",
  }),
  tests: (b) => ({
    status: b.status === "hidden" ? "hidden" : "published",
    fpsAvg: b.fpsAvg !== undefined ? optNum(b.fpsAvg, "FPS médio", { min: 1, max: 480 }) : undefined,
    fpsMin: b.fpsMin !== undefined ? optNum(b.fpsMin, "FPS mínimo", { min: 0, max: 480 }) : undefined,
    fpsMax: b.fpsMax !== undefined ? optNum(b.fpsMax, "FPS máximo", { min: 1, max: 480 }) : undefined,
    driver: b.driver !== undefined ? str(b.driver, 120) || null : undefined,
    dxWrapper: b.dxWrapper !== undefined ? str(b.dxWrapper, 120) || null : undefined,
    box64Preset: b.box64Preset !== undefined ? str(b.box64Preset, 80) || null : undefined,
    resolution: b.resolution !== undefined ? str(b.resolution, 60) : undefined,
    graphicsSettings: b.graphicsSettings !== undefined ? str(b.graphicsSettings, 600) : undefined,
    stability: ["estavel", "quedas", "instavel", "crash", "nao_inicia"].includes(b.stability) ? b.stability : undefined,
    notes: b.notes !== undefined ? str(b.notes, 1500) : undefined,
  }),
  configs: (b) => ({ status: b.status === "hidden" ? "hidden" : "published" }),
  reviews: (b) => ({ status: b.status === "hidden" ? "hidden" : "published" }),
  comments: (b) => ({ status: b.status === "hidden" ? "hidden" : "published" }),
  suggestions: (b) => ({ status: ["open", "accepted", "rejected", "done"].includes(b.status) ? b.status : "open", adminNote: str(b.adminNote, 500) }),
  content: (b) => ({
    type: ["banner", "news", "tutorial", "notice", "category"].includes(b.type) ? b.type : "news",
    title: reqStr(b.title, "título", 180, 2),
    body: str(b.body, 4000),
    url: cleanUrl(b.url),
    imageUrl: cleanUrl(b.imageUrl, { allowLocalUploads: true }),
    active: b.active === false ? false : true,
    pinned: Boolean(b.pinned),
  }),
};

async function dashboard() {
  const [counts, games, apState, quarantine, tests, configs, reviews, suggestions, emulators, drivers, ops, mediaOv] = await Promise.all([
    store.counts(),
    readGames(),
    readState(),
    readQuarantine(),
    store.list("tests"),
    store.list("configs"),
    store.list("reviews"),
    store.list("suggestions"),
    store.list("emulators"),
    store.list("drivers"),
    store.list("ops"),
    gameMediaOverview(),
  ]);
  const day = Date.now() - 86400000;
  const staleEmu = emulators.filter((e) => ["stale", "archived", "discontinued"].includes(e.maintenance?.state));
  return {
    counts,
    games: { published: games.filter((g) => g.approved !== false).length, quarantined: quarantine.length, media: { total: mediaOv.total, complete: mediaOv.complete, partial: mediaOv.partial, minimal: mediaOv.minimal, enriched: mediaOv.enriched } },
    tests: { total: tests.length, proven: tests.filter((t) => t.verification === "proven").length, community: tests.filter((t) => t.verification !== "proven").length, hidden: tests.filter((t) => t.status === "hidden").length, withEvidence: tests.filter((t) => t.evidence?.length).length },
    configs: { total: configs.length, hidden: configs.filter((c) => c.status === "hidden").length },
    reviews: { total: reviews.length, reported: reviews.filter((r) => (r.reports || []).length).length, hidden: reviews.filter((r) => r.status === "hidden").length },
    suggestions: { open: suggestions.filter((s) => s.status === "open").length, total: suggestions.length },
    emulators: { total: emulators.length, stale: staleEmu.length, neverSynced: emulators.filter((e) => e.repo && !e.syncedAt).length },
    drivers: { total: drivers.length, neverSynced: drivers.filter((d) => (d.repo || d.versionsFrom) && !d.syncedAt).length },
    sources: (apState.sources || []).map((s) => ({ id: s.id, name: s.name, enabled: s.enabled, status: s.status, lastCount: s.lastCount, lastError: s.lastError })),
    discovery: { lastRunAt: apState.lastRunAt, nextRunAt: apState.nextRunAt, running: apState.running, enabled: apState.enabled, metrics: apState.metrics },
    credentials: { igdb: Boolean(apState.credentials?.igdbClientId && apState.credentials?.igdbClientSecret), github: Boolean(apState.credentials?.githubToken || process.env.GITHUB_TOKEN) },
    sync: await getSyncStatus(),
    enrich: { ...enrichProgress, lastReport: enrichProgress.lastReport.slice(-20) },
    opsLast24h: ops.filter((o) => new Date(o.at).getTime() > day).length,
  };
}

async function handleAdmin(req, res, url, parts) {
  const method = req.method;
  const sub = parts[0];

  if (method === "GET" && sub === "whoami") {
    return sendJson(res, 200, { admin: isAdmin(req), keyRequired: Boolean(ADMIN_KEY) });
  }
  requireAdmin(req);
  const actor = "admin";

  if (method === "GET" && sub === "dashboard") return sendJson(res, 200, await dashboard());

  if (method === "GET" && sub === "ops") {
    const limit = Math.min(500, Number(url.searchParams.get("limit")) || 100);
    const entity = url.searchParams.get("entity");
    let ops = await store.list("ops");
    if (entity) ops = ops.filter((o) => o.entity === entity);
    return sendJson(res, 200, { items: ops.slice(0, limit), total: ops.length });
  }

  if (method === "POST" && sub === "sync") {
    const b = await readBody(req);
    const apState = await readState();
    const token = apState.credentials?.githubToken || process.env.GITHUB_TOKEN || "";
    // Executa em segundo plano para não bloquear a requisição; progresso via /dashboard
    runHubSync({ token, onlyIds: Array.isArray(b.ids) ? b.ids : null, actor }).catch((e) => console.error("[hub-sync]", e.message));
    return sendJson(res, 202, { started: true });
  }

  if (sub === "games") {
    if (method === "GET" && !parts[1]) return sendJson(res, 200, await gameMediaOverview());
    if (method === "POST" && !parts[1]) {
      const b = await readBody(req);
      const item = await createGameManual(b, actor);
      return sendJson(res, 201, { item });
    }
    if (method === "POST" && parts[1] === "enrich") {
      const b = await readBody(req);
      enrichGames({ ids: Array.isArray(b.ids) ? b.ids : null, force: Boolean(b.force), limit: Number(b.limit) || 0, actor }).catch((e) => console.error("[enrich]", e.message));
      return sendJson(res, 202, { started: true });
    }
    if (parts[1] && !parts[2] && method === "GET") {
      return sendJson(res, 200, { item: await getGameById(parts[1]) });
    }
    if (parts[1] && !parts[2] && method === "DELETE") {
      return sendJson(res, 200, await deleteGameSoft(parts[1], actor));
    }
    if (parts[1] && parts[2] === "media" && method === "POST") {
      const b = await readBody(req);
      const game = await mutateGameMedia(parts[1], b, actor);
      return sendJson(res, 200, { item: game });
    }
    if (parts[1] && parts[2] === "downloads") {
      if (method === "GET") return sendJson(res, 200, await getGameDownloads(parts[1]));
      if (method === "POST") {
        const b = await readBody(req);
        const game = await mutateGameDownloads(parts[1], b, actor);
        return sendJson(res, 200, { item: game, downloads: game.downloads || [] });
      }
    }
    if (parts[1] && !parts[2] && method === "PUT") {
      const b = await readBody(req);
      const game = await updateGameFields(parts[1], b, actor);
      return sendJson(res, 200, { item: game });
    }
    if (parts[1] && parts[2] === "enrich" && method === "POST") {
      const b = await readBody(req);
      const r = await enrichGames({ ids: [parts[1]], force: true, actor });
      if (r.skipped) throw new HttpError(409, r.reason);
      return sendJson(res, 200, r);
    }
  }

  /* ---- MP GAME INTELLIGENCE (IA local + fila de descoberta e revisão + verificação contínua) ---- */
  if (sub === "intelligence") {
    if (method === "GET" && parts[1] === "status") {
      const config = await readIntelConfig();
      const [ollama, queue] = await Promise.all([checkOllamaStatus(config), store.list("intelligence")]);
      return sendJson(res, 200, {
        ollama,
        config: {
          ...config,
          rawgApiKey: config.rawgApiKey ? "configurada" : "",
          geminiApiKey: config.geminiApiKey ? "configurada" : "",
        },
        hasRawgKey: Boolean(config.rawgApiKey),
        hasGeminiKey: Boolean(config.geminiApiKey || process.env.GEMINI_API_KEY),
        queue: queue.sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt))),
      });
    }
    if (method === "POST" && parts[1] === "config") {
      const b = await readBody(req);
      const next = await writeIntelConfig(b);
      const ollama = await checkOllamaStatus(next);
      const activeMode = next.geminiApiKey ? `gemini:${next.geminiModel}` : ollama.mode;
      await store.logOp({ actor, action: "intel-config", entity: "intelligence", summary: `Configuração MP Game Intelligence atualizada (modo ${activeMode}).` });
      return sendJson(res, 200, {
        config: { ...next, rawgApiKey: next.rawgApiKey ? "configurada" : "", geminiApiKey: next.geminiApiKey ? "configurada" : "" },
        hasGeminiKey: Boolean(next.geminiApiKey),
        ollama,
      });
    }
    if (method === "POST" && parts[1] === "analyze") {
      const b = await readBody(req);
      const item = await investigateManualInput(b, actor);
      return sendJson(res, 201, { item });
    }
    if (method === "POST" && parts[1] === "verify-catalog") {
      const b = await readBody(req);
      const report = await runContinuousVerification({ limit: Math.min(30, Number(b.limit) || 12), actor });
      return sendJson(res, 200, { report });
    }
    if (parts[1] === "queue" && parts[2]) {
      if (method === "POST" && parts[3] === "approve") {
        const game = await approveQueueItem(parts[2], actor);
        return sendJson(res, 200, { ok: true, game });
      }
      if (method === "POST" && parts[3] === "reprocess") {
        const item = await reprocessQueueItem(parts[2], actor);
        return sendJson(res, 200, { ok: true, item });
      }
      if (method === "POST" && parts[3] === "draft") {
        const item = await store.update("intelligence", parts[2], { status: "draft" });
        if (!item) throw new HttpError(404, "Item não encontrado na fila.");
        return sendJson(res, 200, { ok: true, item });
      }
      if (method === "DELETE" && !parts[3]) {
        const ok = await store.remove("intelligence", parts[2], { soft: true, actor });
        if (!ok) throw new HttpError(404, "Item não encontrado na fila.");
        return sendJson(res, 200, { ok: true });
      }
    }
  }

  /* ---- Lixeira (recuperação de exclusões) ---- */
  if (sub === "trash") {
    if (method === "GET" && !parts[1]) return sendJson(res, 200, { items: await store.list("trash") });
    if (method === "POST" && parts[1] && parts[2] === "restore") {
      const entry = await store.restoreFromTrash(parts[1]);
      if (!entry) throw new HttpError(404, "Item não encontrado na lixeira.");
      if (entry.collection === "games") await restoreGameToCatalog(entry.item, actor);
      else await store.logOp({ actor, action: "restore", entity: entry.collection, entityId: entry.originalId, summary: `Restaurado da lixeira: ${entry.label}` });
      return sendJson(res, 200, { ok: true, restored: entry });
    }
    if (method === "DELETE" && parts[1]) {
      const ok = await store.remove("trash", parts[1], { soft: false });
      if (!ok) throw new HttpError(404, "Item não encontrado na lixeira.");
      return sendJson(res, 200, { ok: true });
    }
  }

  if (sub === "tests" && parts[1] && parts[2] === "verify" && method === "POST") {
    const b = await readBody(req);
    const t = await store.get("tests", parts[1]);
    if (!t) throw new HttpError(404, "Teste não encontrado.");
    const verification = b.verification === "proven" ? "proven" : "community";
    if (verification === "proven" && !(t.evidence || []).length) {
      throw new HttpError(400, "Só é possível marcar como 'comprovado' um teste com prova (screenshot/vídeo).");
    }
    const item = await store.update("tests", t.id, { verification, verifiedAt: verification === "proven" ? new Date().toISOString() : null, verificationNote: str(b.note, 400) });
    await store.logOp({ actor, action: "test-verify", entity: "testes", entityId: t.id, summary: `Teste ${t.id} marcado como ${verification}.` });
    return sendJson(res, 200, { item });
  }

  if (ADMIN_COLLECTIONS.includes(sub)) {
    if (method === "GET" && !parts[1]) return sendJson(res, 200, { items: await store.list(sub) });
    if (method === "POST" && !parts[1]) {
      if (!["emulators", "drivers", "devices", "socs", "content"].includes(sub)) throw new HttpError(405, "Esta coleção não aceita criação manual por esta rota.");
      const b = await readBody(req);
      const data = ADMIN_SCHEMAS[sub](b);
      const base = sub === "devices" ? `${data.brand}-${data.model}` : data.name || data.title;
      const id = sub === "content" ? store.newId("cnt") : slugify(str(b.id, 80) || base);
      if (!id) throw new HttpError(400, "Não foi possível gerar um identificador.");
      if (sub === "devices") {
        if (!data.socIds.length) throw new HttpError(400, "Informe ao menos um chip (socIds).");
        const socs = await store.list("socs");
        for (const sid of data.socIds) if (!socs.some((s) => s.id === sid)) throw new HttpError(400, `Chip inexistente: ${sid}.`);
      }
      const defaults = sub === "emulators" ? { versions: [], images: [], maintenance: null, syncedAt: null } : sub === "drivers" ? { versions: [], changelog: [], stability: data.stabilityOverride || "unrated", syncedAt: null } : {};
      const item = await store.insert(sub, { id, ...defaults, ...data, source: "admin", createdAt: new Date().toISOString() });
      await store.logOp({ actor, action: "create", entity: sub, entityId: id, summary: `Criado em ${sub}: ${data.name || `${data.brand} ${data.model}`}` });
      return sendJson(res, 201, { item });
    }
    if (method === "PUT" && parts[1]) {
      const b = await readBody(req);
      const current = await store.get(sub, parts[1]);
      if (!current) throw new HttpError(404, "Registro não encontrado.");
      const rawData = ADMIN_SCHEMAS[sub]({ ...current, ...b });
      const data = Object.fromEntries(Object.entries(rawData).filter(([, v]) => v !== undefined));
      if (sub === "devices" && data.socIds) {
        const socs = await store.list("socs");
        for (const sid of data.socIds) if (!socs.some((s) => s.id === sid)) throw new HttpError(400, `Chip inexistente: ${sid}.`);
      }
      const item = await store.update(sub, parts[1], { ...data, dataOrigin: "manual" });
      await store.logOp({ actor, action: "update", entity: sub, entityId: parts[1], summary: `Atualizado manualmente em ${sub}: ${parts[1]}` });
      return sendJson(res, 200, { item });
    }
    if (method === "DELETE" && parts[1]) {
      if (sub === "socs") {
        const devices = await store.list("devices");
        if (devices.some((d) => d.socIds.includes(parts[1]))) throw new HttpError(409, "Há aparelhos usando este chip; remova/edite-os antes.");
      }
      const ok = await store.remove(sub, parts[1]);
      if (!ok) throw new HttpError(404, "Registro não encontrado.");
      await store.logOp({ actor, action: "delete", entity: sub, entityId: parts[1], summary: `Removido de ${sub}: ${parts[1]}` });
      return sendJson(res, 200, { ok: true });
    }
  }

  throw new HttpError(404, "Endpoint administrativo não encontrado.");
}

/* ---------------- entrada ---------------- */

export async function handleHubApi(req, res, urlObj) {
  const parts = urlObj.pathname.split("/").filter(Boolean); // ["api","hub"|"admin", ...]
  const scope = parts[1];
  const rest = parts.slice(2);
  try {
    if (scope === "hub") return await handlePublic(req, res, urlObj, rest);
    if (scope === "admin") return await handleAdmin(req, res, urlObj, rest);
    return sendJson(res, 404, { error: "Endpoint não encontrado" });
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error("[hub-api]", err);
    return sendJson(res, status, { error: err.message || "Erro interno" });
  }
}

export { STABILITY_LABELS };
