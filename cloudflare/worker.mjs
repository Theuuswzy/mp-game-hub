/* ==========================================================================
   MP GAME HUB 2.0 — CLOUDFLARE WORKER (Workers Static Assets + KV Storage)
   - 100% gratuito, sem hibernação, CDN global e persistência real em KV.
   - Serve todo o frontend via env.ASSETS e todas as APIs /api/hub/* e /api/admin/*
     via env.MP_HUB_KV.
   ========================================================================== */

const COLLECTIONS = [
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

const ADMIN_COLLECTIONS = [
  "emulators",
  "drivers",
  "devices",
  "socs",
  "tests",
  "configs",
  "reviews",
  "comments",
  "suggestions",
  "content",
];

const PUBLIC_STATIC = [
  /^\/$/,
  /^\/index\.html$/,
  /^\/favicon\.[a-z]+$/,
  /^\/css\/[\w.-]+\.css$/,
  /^\/js\/(?:[\w-]+\/)*[\w.-]+\.js$/,
  /^\/shared\/[\w.-]+\.mjs$/,
  /^\/assets\/(?:[\w-]+\/)*[\w.-]+$/,
  /^\/data\/discovery-meta\.json$/,
];

const EDITABLE_GAME_FIELDS = new Set([
  "title", "originalTitle", "summary", "genre", "genres", "author", "version",
  "compatibility", "projectStatus", "status", "catalogBucket", "releaseKind",
  "tags", "portType", "origin", "platform", "platformFamily", "engine", "size",
  "androidMin", "developers", "publishers", "steamAppId", "featured", "approved",
  "weeklyTag", "tutorial", "repoUrl",
]);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function jsonRes(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function slugify(s) {
  return String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 90);
}

function performanceBucket(fps) {
  const n = Number(fps);
  if (!Number.isFinite(n)) return "unknown";
  if (n >= 55) return "60+";
  if (n >= 28) return "30-59";
  return "<30";
}

function newId(prefix) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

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
      const type = ["image", "video", "link"].includes(e?.type)
        ? e.type
        : /\.(png|jpe?g|webp|gif)$/i.test(url)
          ? "image"
          : /\.(mp4|webm)$/i.test(url) || /youtu/.test(url)
            ? "video"
            : "link";
      return { type, url };
    })
    .filter(Boolean);
}

const strList = (v, maxItems = 20, maxLen = 400) =>
  (Array.isArray(v) ? v : String(v ?? "").split("\n"))
    .map((x) => str(x, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);

function matchText(hay, needle) {
  return String(hay || "").toLowerCase().includes(String(needle).toLowerCase());
}

async function readBody(request, limit = 4 * 1024 * 1024) {
  const text = await request.text();
  if (text.length > limit) throw new HttpError(413, "Corpo da requisição grande demais.");
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, "JSON inválido.");
  }
}

function timingSafeEqualStr(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function isAdmin(request, env) {
  const expected = String(env.ADMIN_KEY || "");
  if (!expected) return false;
  const given = String(request.headers.get("x-admin-key") || "");
  return timingSafeEqualStr(given, expected);
}

function requireAdmin(request, env) {
  if (!isAdmin(request, env)) {
    throw new HttpError(403, "Acesso administrativo negado: informe a chave ADMIN_KEY correta.");
  }
}

/* ---------------- KV Store (com seed automático via ASSETS/_seed) ---------------- */

const SEEDABLE = new Set(["games", "socs", "devices", "emulators", "drivers"]);

async function readSeed(env, name) {
  if (!SEEDABLE.has(name) || !env.ASSETS) return [];
  try {
    const res = await env.ASSETS.fetch(new Request(`https://assets.local/_seed/${name}.json`));
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

async function kvList(env, name) {
  const raw = await env.MP_HUB_KV.get(`col:${name}`, "json");
  if (Array.isArray(raw)) return raw;
  return readSeed(env, name);
}

async function kvSave(env, name, items) {
  await env.MP_HUB_KV.put(`col:${name}`, JSON.stringify(items));
}

async function kvGet(env, name, id) {
  const items = await kvList(env, name);
  return items.find((x) => x.id === id) || null;
}

async function kvInsert(env, name, item) {
  const items = await kvList(env, name);
  if (item.id && items.some((x) => x.id === item.id)) {
    throw new HttpError(409, `Já existe um registro com id "${item.id}" em ${name}.`);
  }
  items.push(item);
  await kvSave(env, name, items);
  return item;
}

async function kvUpdate(env, name, id, patch) {
  const items = await kvList(env, name);
  const idx = items.findIndex((x) => x.id === id);
  if (idx === -1) return null;
  items[idx] = { ...items[idx], ...patch, id: items[idx].id, updatedAt: new Date().toISOString() };
  await kvSave(env, name, items);
  return items[idx];
}

async function kvRemove(env, name, id, { soft = true, actor = "admin" } = {}) {
  const items = await kvList(env, name);
  const idx = items.findIndex((x) => x.id === id);
  if (idx === -1) return false;
  const [removed] = items.splice(idx, 1);
  await kvSave(env, name, items);
  if (soft && name !== "trash" && name !== "ops") {
    const trash = await kvList(env, "trash");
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
    await kvSave(env, "trash", trash);
  }
  return true;
}

async function kvLogOp(env, { actor = "sistema", action, entity, entityId = null, summary, level = "info", meta = null }) {
  const ops = await kvList(env, "ops");
  ops.unshift({ id: newId("op"), at: new Date().toISOString(), actor, action, entity, entityId, summary, level, meta });
  if (ops.length > 500) ops.length = 500;
  await kvSave(env, "ops", ops);
}

async function readGames(env) {
  return kvList(env, "games");
}

async function writeGames(env, games) {
  await kvSave(env, "games", games);
}

async function requireGame(env, gameId) {
  const games = await readGames(env);
  const game = games.find((g) => g.id === gameId && g.approved !== false);
  if (!game) throw new HttpError(400, "Jogo não encontrado no catálogo.");
  return game;
}

async function resolveDevice(env, body) {
  const out = { deviceId: null, brand: null, model: null, socId: null, cpu: null, gpu: null, gpuVendor: null, gpuFamily: null, soc: null };
  const socs = await kvList(env, "socs");
  if (body.deviceId) {
    const device = await kvGet(env, "devices", str(body.deviceId, 120));
    if (!device) throw new HttpError(400, "Aparelho informado não existe no banco.");
    const socId = device.socIds.length === 1 ? device.socIds[0] : str(body.socId, 80);
    if (!device.socIds.includes(socId)) throw new HttpError(400, "Este aparelho tem variantes de chip: informe qual é o seu (socId).");
    const soc = socs.find((s) => s.id === socId);
    Object.assign(out, {
      deviceId: device.id, brand: device.brand, model: device.model, socId,
      soc: soc?.name || null, cpu: soc?.cpu || null, gpu: soc?.gpu || null,
      gpuVendor: soc?.gpuVendor || null, gpuFamily: soc?.gpuFamily || null,
    });
  } else {
    out.brand = reqStr(body.brand, "marca", 60);
    out.model = reqStr(body.model, "modelo", 80);
    out.soc = reqStr(body.soc, "processador", 80);
    out.cpu = str(body.cpu, 160) || out.soc;
    out.gpu = reqStr(body.gpu, "GPU", 80);
    const known = socs.find((s) => String(s.gpu || "").toLowerCase() === out.gpu.toLowerCase());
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

async function configWithStats(env, cfg, allVotes, allComments) {
  const votes = (allVotes || (await kvList(env, "votes"))).filter((v) => v.target === `config:${cfg.id}`);
  const comments = (allComments || (await kvList(env, "comments"))).filter((c) => c.target === `config:${cfg.id}` && c.status !== "hidden");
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

/* ---------------- Schemas Admin ---------------- */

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
    gpuVendor: ["Qualcomm Adreno", "ARM Mali", "Samsung Xclipse", "Imagination PowerVR"].includes(b.gpuVendor)
      ? b.gpuVendor
      : (() => { throw new HttpError(400, "Fabricante de GPU inválido."); })(),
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

/* ---------------- Public Hub API ---------------- */

async function handlePublic(request, env, url, parts) {
  const method = request.method;
  const sub = parts[0];

  if (method === "GET" && sub === "reference") {
    const [socs, devices] = await Promise.all([kvList(env, "socs"), kvList(env, "devices")]);
    return jsonRes(200, { socs, devices });
  }

  if (method === "GET" && sub === "emulators") {
    const items = await kvList(env, "emulators");
    return jsonRes(200, { items, sync: { running: false, lastRunAt: null } });
  }

  if (method === "GET" && sub === "drivers") {
    const items = await kvList(env, "drivers");
    return jsonRes(200, { items, sync: { running: false, lastRunAt: null } });
  }

  if (method === "GET" && sub === "content") {
    const type = url.searchParams.get("type");
    let items = (await kvList(env, "content")).filter((c) => c.active !== false);
    if (type) items = items.filter((c) => c.type === type);
    items.sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || String(b.createdAt).localeCompare(String(a.createdAt)));
    return jsonRes(200, { items });
  }

  if (method === "GET" && sub === "notifications") {
    const [content, tests, suggestions] = await Promise.all([
      kvList(env, "content"),
      kvList(env, "tests"),
      kvList(env, "suggestions"),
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
    return jsonRes(200, { items: list.slice(0, 15) });
  }

  if (sub === "tests" && !parts[1]) {
    if (method === "GET") {
      const q = url.searchParams;
      let items = (await kvList(env, "tests")).filter((t) => t.status !== "hidden");
      const f = (key, fn) => { const val = q.get(key); if (val) items = items.filter((t) => fn(t, val)); };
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
      return jsonRes(200, { total, items: items.slice(offset, offset + limit) });
    }
    if (method === "POST") {
      const b = await readBody(request);
      const game = await requireGame(env, str(b.gameId, 160));
      const dev = await resolveDevice(env, b);
      const { author, clientId } = authorOf(b);
      const appId = str(b.appId, 80);
      let appName = str(b.appName, 120);
      if (appId && appId !== "other" && appId !== "native") {
        const emu = await kvGet(env, "emulators", appId);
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
        id: newId("t"), gameId: game.id, gameTitle: game.title, ...dev,
        ramGb: optNum(b.ramGb, "RAM", { min: 1, max: 64 }),
        androidVersion: str(b.androidVersion, 20) || null,
        appId: appId || "other", appName, appVersion: str(b.appVersion, 60) || null,
        driver: str(b.driver, 120) || null, dxWrapper: str(b.dxWrapper, 120) || null,
        box64Preset: str(b.box64Preset, 80) || null, resolution: reqStr(b.resolution, "resolução", 60),
        graphicsSettings: reqStr(b.graphicsSettings, "configurações gráficas", 600),
        fpsAvg, fpsMin, fpsMax, stability, tempC: optNum(b.tempC, "temperatura", { min: 0, max: 120 }),
        notes: str(b.notes, 1500), evidence: cleanEvidence(b.evidence),
        verification: "community", author, clientId, status: "published", createdAt: new Date().toISOString(),
      };
      await kvInsert(env, "tests", test);
      await kvLogOp(env, { actor: `usuário:${author}`, action: "test-created", entity: "testes", entityId: test.id, summary: `Teste enviado: ${game.title} em ${test.brand} ${test.model} (${fpsAvg} FPS).` });
      return jsonRes(201, { item: test });
    }
  }

  if (sub === "configs" && !parts[1]) {
    if (method === "GET") {
      const q = url.searchParams;
      const [allConfigs, allVotes, allComments] = await Promise.all([
        kvList(env, "configs"),
        kvList(env, "votes"),
        kvList(env, "comments"),
      ]);
      let items = allConfigs.filter((c) => c.status !== "hidden");
      const f = (key, fn) => { const val = q.get(key); if (val) items = items.filter((c) => fn(c, val)); };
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
      const page = await Promise.all(items.slice(offset, offset + limit).map((c) => configWithStats(env, c, allVotes, allComments)));
      return jsonRes(200, { total, items: page });
    }
    if (method === "POST") {
      const b = await readBody(request);
      const game = await requireGame(env, str(b.gameId, 160));
      const dev = await resolveDevice(env, b);
      const { author, clientId } = authorOf(b);
      const appId = reqStr(b.appId, "aplicativo", 80);
      const emu = await kvGet(env, "emulators", appId);
      if (!emu) throw new HttpError(400, "Aplicativo/emulador desconhecido.");
      let profileFile = null;
      if (b.profileFile?.content) {
        const content = String(b.profileFile.content);
        if (content.length > 20000) throw new HttpError(400, "Arquivo de perfil grande demais (máx. 20 KB).");
        try { JSON.parse(content); } catch { throw new HttpError(400, "O perfil deve ser um arquivo JSON válido."); }
        profileFile = { name: str(b.profileFile.name, 80).replace(/[^\w.-]+/g, "_") || "perfil.json", content };
      }
      const cfg = {
        id: newId("c"), gameId: game.id, gameTitle: game.title, ...dev,
        appId, appName: emu.name, appVersion: reqStr(b.appVersion, "versão do aplicativo", 60),
        driver: str(b.driver, 120) || null, dxWrapper: str(b.dxWrapper, 120) || null,
        box64Preset: str(b.box64Preset, 80) || null, resolution: reqStr(b.resolution, "resolução", 60),
        settings: reqStr(b.settings, "ajustes utilizados", 3000, 5),
        fps: optNum(b.fps, "FPS observado", { min: 1, max: 480 }),
        profileFile, author, clientId, status: "published", createdAt: new Date().toISOString(),
      };
      await kvInsert(env, "configs", cfg);
      await kvLogOp(env, { actor: `usuário:${author}`, action: "config-created", entity: "configurações", entityId: cfg.id, summary: `Configuração compartilhada: ${game.title} (${emu.name}).` });
      return jsonRes(201, { item: await configWithStats(env, cfg) });
    }
  }

  if (sub === "configs" && parts[1] && !parts[2] && method === "PUT") {
    const cfg = await kvGet(env, "configs", parts[1]);
    if (!cfg || cfg.status === "hidden") throw new HttpError(404, "Configuração não encontrada.");
    const b = await readBody(request);
    const { clientId } = authorOf(b);
    if (!isAdmin(request, env) && cfg.clientId !== clientId) {
      throw new HttpError(403, "Somente o autor ou um administrador pode editá-la.");
    }
    const updated = await kvUpdate(env, "configs", cfg.id, {
      appVersion: str(b.appVersion, 60) || cfg.appVersion,
      driver: str(b.driver, 120) || null,
      dxWrapper: str(b.dxWrapper, 120) || null,
      box64Preset: str(b.box64Preset, 80) || null,
      resolution: str(b.resolution, 60) || cfg.resolution,
      settings: reqStr(b.settings ?? cfg.settings, "ajustes utilizados", 3000, 5),
      fps: b.fps !== undefined ? optNum(b.fps, "FPS observado", { min: 1, max: 480 }) : cfg.fps,
    });
    return jsonRes(200, { item: await configWithStats(env, updated) });
  }

  if (sub === "configs" && parts[1] && parts[2] === "vote" && method === "POST") {
    const cfg = await kvGet(env, "configs", parts[1]);
    if (!cfg || cfg.status === "hidden") throw new HttpError(404, "Configuração não encontrada.");
    const b = await readBody(request);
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
    const votes = await kvList(env, "votes");
    const existing = votes.find((v) => v.target === target && v.kind === kind && v.clientId === clientId);
    if (existing) {
      existing.value = value;
      existing.updatedAt = new Date().toISOString();
    } else {
      votes.push({ id: newId("v"), target, kind, value, clientId, createdAt: new Date().toISOString() });
    }
    await kvSave(env, "votes", votes);
    return jsonRes(200, { item: await configWithStats(env, cfg, votes) });
  }

  if (sub === "comments" && !parts[1]) {
    if (method === "GET") {
      const target = str(url.searchParams.get("target"), 120);
      if (!target) throw new HttpError(400, "Informe o alvo (target).");
      const items = (await kvList(env, "comments"))
        .filter((c) => c.target === target && c.status !== "hidden")
        .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
      return jsonRes(200, { items });
    }
    if (method === "POST") {
      const b = await readBody(request);
      const target = reqStr(b.target, "alvo", 120);
      const m = target.match(/^(config|test):(.+)$/);
      if (!m) throw new HttpError(400, "Alvo inválido.");
      const exists = await kvGet(env, m[1] === "config" ? "configs" : "tests", m[2]);
      if (!exists) throw new HttpError(404, "Alvo não encontrado.");
      const { author, clientId } = authorOf(b);
      const comment = { id: newId("cm"), target, text: reqStr(b.text, "comentário", 800, 2), author, clientId, status: "published", createdAt: new Date().toISOString() };
      await kvInsert(env, "comments", comment);
      return jsonRes(201, { item: comment });
    }
  }

  if (sub === "reviews" && !parts[1]) {
    if (method === "GET") {
      const gameId = str(url.searchParams.get("game"), 160);
      const items = (await kvList(env, "reviews"))
        .filter((r) => r.status !== "hidden" && (!gameId || r.gameId === gameId))
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      const ratings = items.map((r) => r.rating);
      return jsonRes(200, { items, avg: ratings.length ? Number((ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(2)) : null, count: ratings.length });
    }
    if (method === "POST") {
      const b = await readBody(request);
      const game = await requireGame(env, str(b.gameId, 160));
      const { author, clientId } = authorOf(b);
      const rating = optNum(b.rating, "nota", { min: 1, max: 5, int: true });
      if (rating === null) throw new HttpError(400, "Informe uma nota de 1 a 5.");
      const reviews = await kvList(env, "reviews");
      const dup = reviews.find((r) => r.gameId === game.id && (r.clientId === clientId || r.author.toLowerCase() === author.toLowerCase()));
      if (dup) throw new HttpError(409, "Você já publicou uma avaliação para este jogo.");
      const review = { id: newId("r"), gameId: game.id, gameTitle: game.title, rating, device: str(b.device, 80), comment: reqStr(b.comment, "comentário", 1200, 3), author, clientId, reports: [], status: "published", createdAt: new Date().toISOString() };
      await kvInsert(env, "reviews", review);
      return jsonRes(201, { item: review });
    }
  }

  if (sub === "reviews" && parts[1] && parts[2] === "report" && method === "POST") {
    const b = await readBody(request);
    const { clientId } = authorOf(b);
    const r = await kvGet(env, "reviews", parts[1]);
    if (!r) throw new HttpError(404, "Avaliação não encontrada.");
    const reports = Array.from(new Set([...(r.reports || []), clientId]));
    await kvUpdate(env, "reviews", r.id, { reports });
    return jsonRes(200, { ok: true, reports: reports.length });
  }

  if (sub === "suggestions" && method === "POST") {
    const b = await readBody(request);
    const type = ["game", "emulator", "driver", "device", "correction", "broken_link", "attribution", "other"].includes(b.type) ? b.type : "other";
    const { author, clientId } = authorOf(b);
    const s = {
      id: newId("s"), type, title: reqStr(b.title, "título", 160, 3),
      url: cleanUrl(b.url), notes: str(b.notes, 1500),
      payload: type === "device" && b.payload ? { brand: str(b.payload.brand, 60), model: str(b.payload.model, 80), soc: str(b.payload.soc, 80), gpu: str(b.payload.gpu, 80), ramGb: optNum(b.payload.ramGb, "RAM", { min: 1, max: 64 }) } : null,
      author, clientId, status: "open", createdAt: new Date().toISOString(),
    };
    await kvInsert(env, "suggestions", s);
    await kvLogOp(env, { actor: `usuário:${author}`, action: "suggestion-created", entity: "sugestões", entityId: s.id, summary: `Sugestão (${type}): ${s.title}` });
    return jsonRes(201, { item: s });
  }

  if (sub === "uploads" && method === "POST") {
    const b = await readBody(request, 5 * 1024 * 1024);
    const m = String(b.dataBase64 || "").match(/^(?:data:[^;]+;base64,)?([A-Za-z0-9+/=]+)$/);
    if (!m) throw new HttpError(400, "Arquivo inválido.");
    const binStr = atob(m[1]);
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
    if (bytes.length < 100 || bytes.length > 3 * 1024 * 1024) throw new HttpError(400, "A imagem deve ter entre 100 B e 3 MB.");
    let ext = null;
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) ext = "png";
    else if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) ext = "jpg";
    else if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) ext = "webp";
    if (!ext) throw new HttpError(400, "Formato não aceito. Envie PNG, JPG ou WEBP.");
    const name = `${crypto.randomUUID().replace(/-/g, "")}.${ext}`;
    await env.MP_HUB_KV.put(`upload:${name}`, bytes.buffer);
    return jsonRes(201, { url: `/uploads/${name}`, type: "image" });
  }

  if (method === "GET" && sub === "stats") {
    const [games, tests, configs, reviews, devices, emulators, drivers] = await Promise.all([
      readGames(env), kvList(env, "tests"), kvList(env, "configs"), kvList(env, "reviews"),
      kvList(env, "devices"), kvList(env, "emulators"), kvList(env, "drivers"),
    ]);
    return jsonRes(200, {
      games: games.filter((g) => g.approved !== false).length,
      tests: tests.filter((t) => t.status !== "hidden").length,
      testsProven: tests.filter((t) => t.status !== "hidden" && t.verification === "proven").length,
      configs: configs.filter((c) => c.status !== "hidden").length,
      reviews: reviews.filter((r) => r.status !== "hidden").length,
      devices: devices.length, emulators: emulators.length, drivers: drivers.length,
      recentTests: tests.filter((t) => t.status !== "hidden").sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 5),
      recentConfigs: configs.filter((c) => c.status !== "hidden").sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 5),
    });
  }

  throw new HttpError(404, "Endpoint do hub não encontrado.");
}

/* ---------------- Admin Hub API ---------------- */

async function handleAdmin(request, env, url, parts) {
  const method = request.method;
  const sub = parts[0];

  if (method === "GET" && sub === "whoami") {
    return jsonRes(200, { admin: isAdmin(request, env), keyRequired: Boolean(env.ADMIN_KEY) });
  }
  requireAdmin(request, env);
  const actor = "admin";

  if (method === "GET" && sub === "dashboard") {
    const [games, tests, configs, reviews, suggestions, emulators, drivers, devices, socs, ops] = await Promise.all([
      readGames(env), kvList(env, "tests"), kvList(env, "configs"), kvList(env, "reviews"),
      kvList(env, "suggestions"), kvList(env, "emulators"), kvList(env, "drivers"),
      kvList(env, "devices"), kvList(env, "socs"), kvList(env, "ops"),
    ]);
    const published = games.filter((g) => g.approved !== false);
    const complete = published.filter((g) => g.media?.status === "complete").length;
    const partial = published.filter((g) => g.media?.status === "partial").length;
    const day = Date.now() - 86400000;
    return jsonRes(200, {
      counts: {
        socs: socs.length, devices: devices.length, emulators: emulators.length, drivers: drivers.length,
        tests: tests.length, configs: configs.length, reviews: reviews.length, suggestions: suggestions.length, ops: ops.length,
      },
      games: { published: published.length, quarantined: 0, media: { total: published.length, complete, partial, minimal: published.length - complete - partial, enriched: published.filter((g) => g.media?.fetchedAt).length } },
      tests: { total: tests.length, proven: tests.filter((t) => t.verification === "proven").length, community: tests.filter((t) => t.verification !== "proven").length, hidden: tests.filter((t) => t.status === "hidden").length, withEvidence: tests.filter((t) => t.evidence?.length).length },
      configs: { total: configs.length, hidden: configs.filter((c) => c.status === "hidden").length },
      reviews: { total: reviews.length, reported: reviews.filter((r) => (r.reports || []).length).length, hidden: reviews.filter((r) => r.status === "hidden").length },
      suggestions: { open: suggestions.filter((s) => s.status === "open").length, total: suggestions.length },
      emulators: { total: emulators.length, stale: 0, neverSynced: 0 },
      drivers: { total: drivers.length, neverSynced: 0 },
      sources: [],
      discovery: { lastRunAt: null, nextRunAt: null, running: false, enabled: false, metrics: { publishedCount: published.length } },
      credentials: { igdb: false, github: Boolean(env.GITHUB_TOKEN) },
      sync: { running: false, lastRunAt: null },
      enrich: { running: false, total: 0, done: 0, lastReport: [] },
      opsLast24h: ops.filter((o) => new Date(o.at).getTime() > day).length,
    });
  }

  if (method === "GET" && sub === "ops") {
    const limit = Math.min(500, Number(url.searchParams.get("limit")) || 100);
    const entity = url.searchParams.get("entity");
    let ops = await kvList(env, "ops");
    if (entity) ops = ops.filter((o) => o.entity === entity);
    return jsonRes(200, { items: ops.slice(0, limit), total: ops.length });
  }

  if (sub === "games") {
    if (method === "GET" && !parts[1]) {
      const games = await readGames(env);
      const items = games.map((g) => ({
        id: g.id, title: g.title, cover: g.cover || null,
        status: g.media?.status || (g.cover ? "partial" : "minimal"),
        approved: g.approved !== false, catalogBucket: g.catalogBucket || "available",
        downloadsCount: (g.downloads || []).length,
        screenshotsCount: (g.media?.screenshots || g.gallery || []).length,
        version: g.version || "", updatedAt: g.updatedAt || g.date || "",
      }));
      return jsonRes(200, {
        total: items.length,
        complete: items.filter((i) => i.status === "complete").length,
        partial: items.filter((i) => i.status === "partial").length,
        minimal: items.filter((i) => i.status === "minimal").length,
        enriched: games.filter((g) => g.media?.fetchedAt).length,
        items,
      });
    }
    if (method === "POST" && !parts[1]) {
      const b = await readBody(request);
      const title = reqStr(b.title, "nome do jogo", 180, 2);
      const games = await readGames(env);
      const slug = slugify(title) || newId("g");
      const id = games.some((g) => g.id === slug) ? `${slug}-${Date.now().toString(36)}` : slug;
      const today = new Date().toISOString().slice(0, 10);
      const coverUrl = cleanUrl(b.cover, { allowLocalUploads: true });
      const bannerUrl = cleanUrl(b.banner, { allowLocalUploads: true });
      const game = {
        id, title, summary: str(b.summary, 2000),
        genre: str(b.genre, 60) || "Ação",
        genres: Array.isArray(b.genres) ? b.genres : [str(b.genre, 60) || "Ação"],
        author: str(b.author, 120) || "Comunidade",
        version: str(b.version, 60) || "1.0",
        origin: str(b.origin, 60) || "PC",
        platform: str(b.platform, 60) || "Android",
        portType: str(b.portType, 60) || "Port Android",
        catalogBucket: ["available", "ports_wip", "recomp", "experimental"].includes(b.catalogBucket) ? b.catalogBucket : "available",
        compatibility: str(b.compatibility, 80) || "Android 10+",
        projectStatus: str(b.projectStatus, 60) || "Disponível",
        status: str(b.status, 60) || "Disponível",
        repoUrl: cleanUrl(b.repoUrl) || "",
        cover: coverUrl || "",
        featured: Boolean(b.featured),
        approved: b.approved === false ? false : true,
        date: today, updatedAt: today, dataOrigin: "manual",
        downloads: Array.isArray(b.downloads) ? b.downloads : [],
        media: {
          cover: coverUrl ? { url: coverUrl, source: "admin", trust: "admin" } : null,
          banner: bannerUrl ? { url: bannerUrl, source: "admin", trust: "admin" } : null,
          screenshots: [], videos: [], status: coverUrl ? "partial" : "minimal",
        },
      };
      games.unshift(game);
      await writeGames(env, games);
      await kvLogOp(env, { actor, action: "game-create", entity: "jogos", entityId: id, summary: `Jogo criado manualmente: ${title}` });
      return jsonRes(201, { item: game });
    }
    if (parts[1] && !parts[2] && method === "GET") {
      const games = await readGames(env);
      const game = games.find((g) => g.id === parts[1]);
      if (!game) throw new HttpError(404, "Jogo não encontrado.");
      return jsonRes(200, { item: game });
    }
    if (parts[1] && !parts[2] && method === "PUT") {
      const b = await readBody(request);
      const games = await readGames(env);
      const game = games.find((g) => g.id === parts[1]);
      if (!game) throw new HttpError(404, "Jogo não encontrado.");
      for (const [k, v] of Object.entries(b)) {
        if (EDITABLE_GAME_FIELDS.has(k)) game[k] = v;
      }
      game.dataOrigin = "manual";
      game.updatedAt = new Date().toISOString().slice(0, 10);
      await writeGames(env, games);
      await kvLogOp(env, { actor, action: "game-update", entity: "jogos", entityId: game.id, summary: `Jogo editado: ${game.title}` });
      return jsonRes(200, { item: game });
    }
    if (parts[1] && !parts[2] && method === "DELETE") {
      const games = await readGames(env);
      const idx = games.findIndex((g) => g.id === parts[1]);
      if (idx === -1) throw new HttpError(404, "Jogo não encontrado.");
      const [removed] = games.splice(idx, 1);
      await writeGames(env, games);
      const trash = await kvList(env, "trash");
      trash.unshift({ id: newId("tr"), collection: "games", originalId: removed.id, label: removed.title, deletedAt: new Date().toISOString(), deletedBy: actor, item: removed });
      await kvSave(env, "trash", trash.slice(0, 500));
      await kvLogOp(env, { actor, action: "game-delete", entity: "jogos", entityId: removed.id, summary: `Jogo movido para a lixeira: ${removed.title}` });
      return jsonRes(200, { ok: true });
    }
    if (parts[1] && parts[2] === "media" && method === "POST") {
      const b = await readBody(request);
      const games = await readGames(env);
      const game = games.find((g) => g.id === parts[1]);
      if (!game) throw new HttpError(404, "Jogo não encontrado.");
      game.media = game.media || { cover: null, banner: null, logo: null, screenshots: [], videos: [] };
      const urlClean = cleanUrl(b.url, { allowLocalUploads: true });
      if (b.action === "set-slot" && ["cover", "poster", "banner", "logo"].includes(b.slot)) {
        if (!urlClean) throw new HttpError(400, "URL de imagem inválida.");
        game.media[b.slot] = { url: urlClean, source: str(b.source, 60) || "admin", trust: "admin" };
        if (b.slot === "cover") game.cover = urlClean;
      } else if (b.action === "clear-slot" && ["cover", "poster", "banner", "logo"].includes(b.slot)) {
        game.media[b.slot] = null;
      } else if (b.action === "add-screenshot") {
        if (!urlClean) throw new HttpError(400, "URL inválida.");
        game.media.screenshots = [{ url: urlClean, source: "admin", trust: "admin" }, ...(game.media.screenshots || [])].slice(0, 20);
        game.gallery = game.media.screenshots.map((s, i) => ({ src: s.url, caption: `Screenshot ${i + 1}` }));
      } else if (b.action === "remove-screenshot") {
        game.media.screenshots = (game.media.screenshots || []).filter((s) => s.url !== b.url);
        game.gallery = game.media.screenshots.map((s, i) => ({ src: s.url, caption: `Screenshot ${i + 1}` }));
      } else if (b.action === "add-video") {
        if (!urlClean) throw new HttpError(400, "URL inválida.");
        game.media.videos = [{ url: urlClean, title: str(b.title, 120) || "Gameplay", source: "admin", trust: "admin" }, ...(game.media.videos || [])].slice(0, 8);
      } else if (b.action === "remove-video") {
        game.media.videos = (game.media.videos || []).filter((v) => v.url !== b.url);
      }
      await writeGames(env, games);
      return jsonRes(200, { item: game });
    }
    if (parts[1] && parts[2] === "downloads") {
      const games = await readGames(env);
      const game = games.find((g) => g.id === parts[1]);
      if (!game) throw new HttpError(404, "Jogo não encontrado.");
      if (method === "GET") return jsonRes(200, { gameId: game.id, title: game.title, downloads: game.downloads || [] });
      if (method === "POST") {
        const b = await readBody(request);
        game.downloads = Array.isArray(game.downloads) ? game.downloads : [];
        if (b.action === "add") {
          const item = {
            id: newId("dl"), type: str(b.type, 40) || "official", label: reqStr(b.label, "rótulo", 120),
            url: cleanUrl(b.url) || "", version: str(b.version, 40), size: str(b.size, 40),
            arch: str(b.arch, 40), origin: str(b.origin, 60) || "official",
            originLabel: str(b.originLabel, 120), available: b.available !== false && Boolean(cleanUrl(b.url)),
            isShortener: Boolean(b.isShortener), updatedAt: new Date().toISOString().slice(0, 10),
          };
          game.downloads.push(item);
        } else if (b.action === "update" && b.downloadId) {
          const dl = game.downloads.find((d) => d.id === b.downloadId);
          if (!dl) throw new HttpError(404, "Download não encontrado.");
          Object.assign(dl, {
            type: str(b.type, 40) || dl.type, label: str(b.label, 120) || dl.label,
            url: b.url !== undefined ? (cleanUrl(b.url) || "") : dl.url,
            version: b.version !== undefined ? str(b.version, 40) : dl.version,
            size: b.size !== undefined ? str(b.size, 40) : dl.size,
            arch: b.arch !== undefined ? str(b.arch, 40) : dl.arch,
            origin: b.origin !== undefined ? str(b.origin, 60) : dl.origin,
            originLabel: b.originLabel !== undefined ? str(b.originLabel, 120) : dl.originLabel,
            available: b.available !== undefined ? Boolean(b.available) : dl.available,
            isShortener: b.isShortener !== undefined ? Boolean(b.isShortener) : dl.isShortener,
            updatedAt: new Date().toISOString().slice(0, 10),
          });
        } else if (b.action === "remove" && b.downloadId) {
          game.downloads = game.downloads.filter((d) => d.id !== b.downloadId);
        } else if (b.action === "reorder" && Array.isArray(b.order)) {
          const map = new Map(game.downloads.map((d) => [d.id, d]));
          game.downloads = b.order.map((id) => map.get(id)).filter(Boolean);
        }
        await writeGames(env, games);
        return jsonRes(200, { item: game, downloads: game.downloads });
      }
    }
  }

  if (sub === "intelligence") {
    if (method === "GET" && parts[1] === "status") {
      const queue = await kvList(env, "intelligence");
      const hasGemini = Boolean(env.GEMINI_API_KEY);
      return jsonRes(200, {
        ollama: { available: false, mode: hasGemini ? "gemini" : "deterministic" },
        config: { geminiModel: env.GEMINI_MODEL || "gemini-3.5-flash-lite", geminiApiKey: hasGemini ? "configurada" : "", rawgApiKey: "" },
        hasRawgKey: false,
        hasGeminiKey: hasGemini,
        queue: queue.sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt))),
      });
    }
    if (parts[1] === "queue" && parts[2]) {
      if (method === "POST" && parts[3] === "draft") {
        const item = await kvUpdate(env, "intelligence", parts[2], { status: "draft" });
        if (!item) throw new HttpError(404, "Item não encontrado na fila.");
        return jsonRes(200, { ok: true, item });
      }
      if (method === "DELETE" && !parts[3]) {
        const ok = await kvRemove(env, "intelligence", parts[2], { soft: true, actor });
        if (!ok) throw new HttpError(404, "Item não encontrado na fila.");
        return jsonRes(200, { ok: true });
      }
    }
  }

  if (sub === "trash") {
    if (method === "GET" && !parts[1]) return jsonRes(200, { items: await kvList(env, "trash") });
    if (method === "POST" && parts[1] && parts[2] === "restore") {
      const trash = await kvList(env, "trash");
      const idx = trash.findIndex((t) => t.id === parts[1]);
      if (idx === -1) throw new HttpError(404, "Item não encontrado na lixeira.");
      const [entry] = trash.splice(idx, 1);
      await kvSave(env, "trash", trash);
      const colName = entry.collection === "games" ? "games" : entry.collection;
      const col = await kvList(env, colName);
      if (!col.some((x) => x.id === entry.item.id)) {
        col.unshift(entry.item);
        await kvSave(env, colName, col);
      }
      await kvLogOp(env, { actor, action: "restore", entity: colName, entityId: entry.originalId, summary: `Restaurado da lixeira: ${entry.label}` });
      return jsonRes(200, { ok: true, restored: entry });
    }
    if (method === "DELETE" && parts[1]) {
      const ok = await kvRemove(env, "trash", parts[1], { soft: false });
      if (!ok) throw new HttpError(404, "Item não encontrado na lixeira.");
      return jsonRes(200, { ok: true });
    }
  }

  if (sub === "tests" && parts[1] && parts[2] === "verify" && method === "POST") {
    const b = await readBody(request);
    const t = await kvGet(env, "tests", parts[1]);
    if (!t) throw new HttpError(404, "Teste não encontrado.");
    const verification = b.verification === "proven" ? "proven" : "community";
    if (verification === "proven" && !(t.evidence || []).length) {
      throw new HttpError(400, "Só é possível marcar como 'comprovado' um teste com prova.");
    }
    const item = await kvUpdate(env, "tests", t.id, { verification, verifiedAt: verification === "proven" ? new Date().toISOString() : null, verificationNote: str(b.note, 400) });
    return jsonRes(200, { item });
  }

  if (ADMIN_COLLECTIONS.includes(sub)) {
    if (method === "GET" && !parts[1]) return jsonRes(200, { items: await kvList(env, sub) });
    if (method === "POST" && !parts[1]) {
      if (!["emulators", "drivers", "devices", "socs", "content"].includes(sub)) throw new HttpError(405, "Esta coleção não aceita criação manual por esta rota.");
      const b = await readBody(request);
      const data = ADMIN_SCHEMAS[sub](b);
      const base = sub === "devices" ? `${data.brand}-${data.model}` : data.name || data.title;
      const id = sub === "content" ? newId("cnt") : slugify(str(b.id, 80) || base);
      if (!id) throw new HttpError(400, "Não foi possível gerar um identificador.");
      const defaults = sub === "emulators" ? { versions: [], images: [], maintenance: null, syncedAt: null } : sub === "drivers" ? { versions: [], changelog: [], stability: data.stabilityOverride || "unrated", syncedAt: null } : {};
      const item = await kvInsert(env, sub, { id, ...defaults, ...data, source: "admin", createdAt: new Date().toISOString() });
      await kvLogOp(env, { actor, action: "create", entity: sub, entityId: id, summary: `Criado em ${sub}: ${data.name || data.title || `${data.brand} ${data.model}`}` });
      return jsonRes(201, { item });
    }
    if (method === "PUT" && parts[1]) {
      const b = await readBody(request);
      const current = await kvGet(env, sub, parts[1]);
      if (!current) throw new HttpError(404, "Registro não encontrado.");
      const rawData = ADMIN_SCHEMAS[sub]({ ...current, ...b });
      const data = Object.fromEntries(Object.entries(rawData).filter(([, v]) => v !== undefined));
      const item = await kvUpdate(env, sub, parts[1], { ...data, dataOrigin: "manual" });
      await kvLogOp(env, { actor, action: "update", entity: sub, entityId: parts[1], summary: `Atualizado manualmente em ${sub}: ${parts[1]}` });
      return jsonRes(200, { item });
    }
    if (method === "DELETE" && parts[1]) {
      const ok = await kvRemove(env, sub, parts[1], { soft: true, actor });
      if (!ok) throw new HttpError(404, "Registro não encontrado.");
      await kvLogOp(env, { actor, action: "delete", entity: sub, entityId: parts[1], summary: `Removido de ${sub}: ${parts[1]}` });
      return jsonRes(200, { ok: true });
    }
  }

  throw new HttpError(404, "Endpoint administrativo não encontrado.");
}

/* ---------------- Main Fetch Handler ---------------- */

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      const pathname = url.pathname;

      if (request.method === "GET" && pathname === "/api/health") {
        return jsonRes(200, {
          ok: true,
          service: "mp-game-hub",
          runtime: "cloudflare-workers",
          timestamp: new Date().toISOString(),
        });
      }

      if (request.method === "GET" && pathname === "/data/games.json") {
        const kvRaw = await env.MP_HUB_KV.get("col:games");
        if (kvRaw) {
          return new Response(kvRaw, {
            status: 200,
            headers: {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": "no-store",
            },
          });
        }
        return env.ASSETS.fetch(request);
      }

      if (request.method === "GET" && /^\/uploads\/[\w.-]+$/.test(pathname)) {
        const name = pathname.slice("/uploads/".length);
        const buf = await env.MP_HUB_KV.get(`upload:${name}`, "arrayBuffer");
        if (!buf) return new Response("Not Found", { status: 404 });
        const ext = name.split(".").pop()?.toLowerCase();
        const ct = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
        return new Response(buf, {
          status: 200,
          headers: { "Content-Type": ct, "Cache-Control": "public, max-age=86400" },
        });
      }

      if (pathname === "/api/autopublish/status" && request.method === "GET") {
        const games = await readGames(env);
        const published = games.filter((g) => g.approved !== false);
        return jsonRes(200, {
          state: {
            enabled: false,
            running: false,
            lastRunAt: null,
            nextRunAt: null,
            sources: [],
            metrics: {
              publishedCount: published.length,
              verifiedAndroidGames: published.filter((g) => (g.catalogBucket || "available") === "available").length,
              portsInDevelopment: published.filter((g) => g.catalogBucket === "ports_wip").length,
              experimentalProjects: published.filter((g) => g.catalogBucket === "experimental").length,
            },
            credentialStatus: { githubToken: Boolean(env.GITHUB_TOKEN), itchApiKey: false, gameJoltKey: false, igdb: false },
          },
          logs: [],
          quarantine: [],
        });
      }

      if (pathname.startsWith("/api/hub/") || pathname.startsWith("/api/admin/")) {
        const parts = pathname.split("/").filter(Boolean);
        const scope = parts[1];
        const rest = parts.slice(2);
        if (scope === "hub") return await handlePublic(request, env, url, rest);
        if (scope === "admin") return await handleAdmin(request, env, url, rest);
      }

      if (pathname.startsWith("/api/")) {
        return jsonRes(404, { error: "Endpoint não encontrado" });
      }

      if (!PUBLIC_STATIC.some((rx) => rx.test(pathname))) {
        return new Response("Not Found", { status: 404 });
      }

      return env.ASSETS.fetch(request);
    } catch (err) {
      const status = err.status || 500;
      if (status >= 500) console.error("[worker-error]", err);
      return jsonRes(status, { error: err.message || "Erro interno no servidor" });
    }
  },
};
