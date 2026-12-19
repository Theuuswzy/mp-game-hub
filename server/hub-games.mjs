/* ==========================================================================
   MP GAME HUB — GAMES (enriquecimento em lote + edição administrativa)
   Persistência: data/games.json (mesmo banco do catálogo).
   ========================================================================== */

import { readGames, writeGames, readState } from "./discovery-engine.mjs";
import { enrichGame, emptyMediaFor, evaluateCompleteness } from "./media-enricher.mjs";
import { locks } from "./locks.mjs";
import * as store from "./hub-store.mjs";

export const enrichProgress = { running: false, total: 0, done: 0, current: null, startedAt: null, finishedAt: null, lastReport: [] };

const SLOTS = ["cover", "poster", "banner", "logo"];

function mergeAdminMedia(oldMedia, fresh) {
  if (!oldMedia) return fresh;
  const merged = { ...fresh };
  for (const slot of SLOTS) {
    if (oldMedia[slot]?.trust === "admin") merged[slot] = oldMedia[slot];
  }
  const adminShots = (oldMedia.screenshots || []).filter((s) => s.trust === "admin");
  const adminVideos = (oldMedia.videos || []).filter((v) => v.trust === "admin");
  merged.screenshots = [...adminShots, ...(fresh.screenshots || [])].slice(0, 20);
  merged.videos = [...adminVideos, ...(fresh.videos || [])].slice(0, 8);
  return merged;
}

function recomputeStatus(game) {
  const media = game.media || emptyMediaFor(game);
  const forCompleteness = { ...media, cover: media.cover && media.cover.trust !== "unverified" ? media.cover : null };
  const comp = evaluateCompleteness(game, forCompleteness);
  media.status = comp.status;
  media.missing = comp.missing;
  media.optionalMissing = comp.optionalMissing;
  game.media = media;
  if (media.screenshots?.length) {
    game.gallery = media.screenshots.map((s, i) => ({ src: s.url, caption: `Screenshot ${i + 1} — ${s.source}` }));
  } else {
    delete game.gallery;
  }
  if (media.cover && media.cover.trust !== "unverified") game.cover = media.cover.url;
  return game;
}

export async function enrichGames({ ids = null, force = false, limit = 0, actor = "sistema" } = {}) {
  if (enrichProgress.running) return { skipped: true, reason: "Enriquecimento já em andamento." };
  if (locks.discovery) return { skipped: true, reason: "Descoberta em execução; tente novamente em instantes." };
  const apState = await readState();
  if (apState.running) return { skipped: true, reason: "Descoberta em execução; tente novamente em instantes." };

  locks.enrichment = true;
  enrichProgress.running = true;
  enrichProgress.startedAt = new Date().toISOString();
  enrichProgress.finishedAt = null;
  enrichProgress.lastReport = [];

  const summary = { total: 0, enriched: 0, complete: 0, partial: 0, minimal: 0, errors: 0 };
  try {
    const games = await readGames();
    let targets = games.filter((g) => (!ids || ids.includes(g.id)) && g.approved !== false);
    if (!force) targets = targets.filter((g) => !g.media?.fetchedAt);
    if (limit) targets = targets.slice(0, limit);
    enrichProgress.total = targets.length;
    enrichProgress.done = 0;
    summary.total = targets.length;

    const credentials = apState.credentials || {};
    const githubToken = credentials.githubToken || process.env.GITHUB_TOKEN || "";
    const patches = new Map();

    const flushPatches = async () => {
      if (!patches.size) return;
      const fresh = await readGames();
      for (const g of fresh) {
        const p = patches.get(g.id);
        if (p) Object.assign(g, p);
      }
      await writeGames(fresh);
      patches.clear();
    };

    for (const game of targets) {
      enrichProgress.current = game.title;
      try {
        const { patch, report } = await enrichGame(game, { credentials, githubToken });
        patch.media = mergeAdminMedia(game.media, patch.media);
        const tmp = { ...game, ...patch };
        recomputeStatus(tmp);
        patches.set(game.id, { media: tmp.media, cover: tmp.cover, gallery: tmp.gallery, developers: patch.developers, publishers: patch.publishers, steamAppId: patch.steamAppId });
        summary.enriched += 1;
        summary[tmp.media.status] += 1;
        enrichProgress.lastReport.push({ id: game.id, title: game.title, status: tmp.media.status, sources: report.sources, notes: report.notes, errors: report.errors });
      } catch (err) {
        summary.errors += 1;
        enrichProgress.lastReport.push({ id: game.id, title: game.title, status: "erro", errors: [err.message] });
      }
      enrichProgress.done += 1;
      if (patches.size >= 8) await flushPatches();
    }
    await flushPatches();
  } finally {
    locks.enrichment = false;
    enrichProgress.running = false;
    enrichProgress.current = null;
    enrichProgress.finishedAt = new Date().toISOString();
    await store.logOp({
      actor,
      action: "enrich-games",
      entity: "jogos",
      summary: `Enriquecimento de mídia: ${summary.enriched}/${summary.total} fichas (completas ${summary.complete || 0}, parciais ${summary.partial || 0}, mínimas ${summary.minimal || 0}, erros ${summary.errors}).`,
      level: summary.errors ? "warn" : "info",
      meta: summary,
    });
  }
  return { skipped: false, summary };
}

/** Garante estrutura `media` mínima em fichas sem enriquecimento (somente memória/derivado). */
export function ensureMedia(game) {
  if (game.media) return game;
  const copy = { ...game };
  copy.media = emptyMediaFor(copy);
  return copy;
}

const EDITABLE = new Set([
  "title",
  "originalTitle",
  "summary",
  "genre",
  "genres",
  "author",
  "version",
  "compatibility",
  "projectStatus",
  "status",
  "catalogBucket",
  "releaseKind",
  "tags",
  "portType",
  "origin",
  "platform",
  "platformFamily",
  "engine",
  "size",
  "androidMin",
  "developers",
  "publishers",
  "steamAppId",
  "featured",
  "approved",
  "weeklyTag",
  "tutorial",
  "repoUrl",
]);

function cleanStr(v, max = 2000) {
  return String(v ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max);
}

function validUrl(u) {
  if (/^\/uploads\/[\w.-]+$/.test(String(u || ""))) return true;
  try {
    const x = new URL(u);
    return x.protocol === "https:" || x.protocol === "http:";
  } catch {
    return false;
  }
}

async function withGame(id, mutator, { actor, action, summary }) {
  if (locks.discovery || locks.enrichment) {
    const err = new Error("Operação em lote em andamento (descoberta/enriquecimento). Tente novamente em instantes.");
    err.status = 409;
    throw err;
  }
  const state = await readState();
  if (state.running) {
    const err = new Error("Descoberta em execução. Tente novamente em instantes.");
    err.status = 409;
    throw err;
  }
  const games = await readGames();
  const game = games.find((g) => g.id === id);
  if (!game) {
    const err = new Error("Jogo não encontrado.");
    err.status = 404;
    throw err;
  }
  await mutator(game);
  recomputeStatus(game);
  await writeGames(games);
  await store.logOp({ actor, action, entity: "jogos", entityId: id, summary: summary(game) });
  return game;
}

export async function getGameById(id) {
  const games = await readGames();
  const game = games.find((g) => g.id === id);
  if (!game) throw Object.assign(new Error("Jogo não encontrado."), { status: 404 });
  return game;
}

export async function createGameManual(body, actor) {
  if (locks.discovery || locks.enrichment) {
    throw Object.assign(new Error("Operação em lote em andamento. Tente novamente em instantes."), { status: 409 });
  }
  const title = cleanStr(body.title, 180);
  if (title.length < 2) throw Object.assign(new Error("Informe o nome do jogo."), { status: 400 });
  const games = await readGames();
  const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "");
  if (games.some((g) => norm(g.title) === norm(title))) {
    throw Object.assign(new Error(`Já existe um jogo cadastrado com o nome "${title}".`), { status: 409 });
  }
  const slug = title.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const id = games.some((g) => g.id === slug) ? `${slug}-${Date.now().toString(36)}` : slug;
  const bucket = ["available", "ports_wip", "recomp", "experimental"].includes(body.catalogBucket) ? body.catalogBucket : "available";
  const coverUrl = cleanStr(body.cover, 600);
  const bannerUrl = cleanStr(body.banner, 600);
  const today = new Date().toISOString().slice(0, 10);

  const game = {
    id,
    title,
    originalTitle: cleanStr(body.originalTitle, 180) || title,
    origin: cleanStr(body.origin, 40) || "PC",
    platform: cleanStr(body.platform, 60) || "PC",
    platformFamily: cleanStr(body.platformFamily, 60) || "PC",
    portType: cleanStr(body.portType, 60) || (bucket === "recomp" ? "Decomp / Recomp" : "Port Android"),
    genre: cleanStr(body.genre, 80) || "Ação",
    genres: cleanStr(body.genre, 80) ? [cleanStr(body.genre, 80)] : ["Ação"],
    gameTypes: ["Ports Android"],
    engine: cleanStr(body.engine, 100) || "Port Android",
    author: cleanStr(body.author, 120) || "Cadastro Manual",
    developers: body.developers ? (Array.isArray(body.developers) ? body.developers : String(body.developers).split(",")).map((x) => cleanStr(x, 100)).filter(Boolean) : [],
    version: cleanStr(body.version, 60) || "1.0",
    size: cleanStr(body.size, 60) || "Não informado",
    androidMin: cleanStr(body.androidMin, 40) || "Android 8.0+",
    architecture: "ARM64-v8a",
    compatibility: ["otima", "boa", "experimental"].includes(body.compatibility) ? body.compatibility : "boa",
    projectStatus: bucket === "ports_wip" ? "Em desenvolvimento" : bucket === "experimental" ? "Experimental" : "Disponível",
    status: bucket === "ports_wip" ? "Em desenvolvimento" : bucket === "experimental" ? "Experimental" : "Disponível",
    catalogBucket: bucket,
    featured: Boolean(body.featured),
    weeklyTag: cleanStr(body.weeklyTag, 40) || "",
    approved: body.approved === false ? false : true,
    isNew: true,
    autoPublished: false,
    dataOrigin: "manual",
    manualLockedFields: ["title", "summary", "genre", "author", "version", "catalogBucket", "compatibility"],
    updatedAt: today,
    discoveredAt: today,
    cover: coverUrl || "assets/covers/neutral-port.svg",
    accent: "#8B5CF6",
    summary: cleanStr(body.summary, 3000) || `${title} cadastrado manualmente no MP GAME HUB.`,
    repoUrl: cleanStr(body.repoUrl, 600) || "",
    downloads: [],
    sources: body.repoUrl ? [{ name: "Fonte cadastrada manualmente", url: cleanStr(body.repoUrl, 600), type: "Cadastro manual" }] : [],
    tutorial: body.tutorial ? String(body.tutorial).split("\n").map((x) => cleanStr(x, 400)).filter(Boolean) : [],
    gpus: ["Adreno", "Mali"],
    media: {
      cover: coverUrl ? { url: coverUrl, source: "Cadastro manual (Admin)", trust: "admin", kind: "cover" } : null,
      poster: null,
      banner: bannerUrl ? { url: bannerUrl, source: "Cadastro manual (Admin)", trust: "admin", kind: "banner" } : null,
      logo: null,
      screenshots: [],
      videos: [],
      developers: [],
      publishers: [],
      genres: [],
      fetchedAt: null,
    },
  };
  recomputeStatus(game);
  games.unshift(game);
  await writeGames(games);
  await store.logOp({ actor, action: "create-game-manual", entity: "jogos", entityId: game.id, summary: `Jogo cadastrado manualmente: ${game.title}` });
  return game;
}

export async function deleteGameSoft(id, actor) {
  if (locks.discovery || locks.enrichment) {
    throw Object.assign(new Error("Operação em lote em andamento."), { status: 409 });
  }
  const games = await readGames();
  const idx = games.findIndex((g) => g.id === id);
  if (idx === -1) throw Object.assign(new Error("Jogo não encontrado."), { status: 404 });
  const [removed] = games.splice(idx, 1);
  await writeGames(games);
  await store.insert("trash", {
    id: store.newId("tr"),
    collection: "games",
    originalId: removed.id,
    label: removed.title,
    deletedAt: new Date().toISOString(),
    deletedBy: actor,
    item: removed,
  });
  await store.logOp({ actor, action: "delete-game-soft", entity: "jogos", entityId: id, summary: `Jogo movido para a lixeira: ${removed.title}` });
  return { ok: true, id };
}

export async function restoreGameToCatalog(item, actor) {
  const games = await readGames();
  if (!games.some((g) => g.id === item.id)) {
    games.unshift(item);
    await writeGames(games);
  }
  await store.logOp({ actor, action: "restore-game", entity: "jogos", entityId: item.id, summary: `Jogo restaurado da lixeira: ${item.title}` });
  return item;
}

export async function updateGameFields(id, body, actor) {
  return withGame(
    id,
    (game) => {
      if (body.unlockManualFields) {
        game.manualLockedFields = [];
      }
      const locked = new Set(Array.isArray(game.manualLockedFields) ? game.manualLockedFields : []);
      for (const [k, v] of Object.entries(body || {})) {
        if (!EDITABLE.has(k)) continue;
        if (["genres", "developers", "publishers", "tutorial", "tags"].includes(k)) {
          game[k] = (Array.isArray(v) ? v : String(v).split(/[\n,]+/)).map((x) => cleanStr(x, 400)).filter(Boolean);
        } else if (["featured", "approved"].includes(k)) {
          game[k] = Boolean(v);
        } else if (k === "steamAppId") {
          const n = Number(v);
          game.steamAppId = Number.isInteger(n) && n > 0 ? n : undefined;
        } else {
          game[k] = cleanStr(v, k === "summary" ? 3000 : 300);
        }
        locked.add(k);
      }
      game.manualLockedFields = Array.from(locked);
      game.dataOrigin = game.autoPublished ? "hybrid" : "manual";
      game.updatedAt = new Date().toISOString().slice(0, 10);
    },
    { actor, action: "edit-game", summary: (g) => `Ficha editada manualmente: ${g.title}` }
  );
}

export async function mutateGameMedia(id, op, actor) {
  return withGame(
    id,
    (game) => {
      game.media = game.media || emptyMediaFor(game);
      const m = game.media;
      const source = cleanStr(op.source, 200);
      if (["set-slot", "add-screenshot", "add-video"].includes(op.action)) {
        if (!validUrl(op.url)) throw Object.assign(new Error("URL inválida (use http/https)."), { status: 400 });
        if (!source) throw Object.assign(new Error("Informe a fonte/autorização da mídia (obrigatório)."), { status: 400 });
      }
      if (op.action === "set-slot") {
        if (!SLOTS.includes(op.slot)) throw Object.assign(new Error("Slot inválido."), { status: 400 });
        m[op.slot] = { url: op.url, source, trust: "admin", kind: op.slot };
      } else if (op.action === "clear-slot") {
        if (!SLOTS.includes(op.slot)) throw Object.assign(new Error("Slot inválido."), { status: 400 });
        m[op.slot] = null;
      } else if (op.action === "add-screenshot") {
        m.screenshots = [{ url: op.url, source, trust: "admin" }, ...(m.screenshots || [])].slice(0, 20);
      } else if (op.action === "remove-screenshot") {
        m.screenshots = (m.screenshots || []).filter((_, i) => i !== Number(op.index));
      } else if (op.action === "add-video") {
        const yt = String(op.url).match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([\w-]{11})/);
        const video = yt
          ? { provider: "youtube", title: cleanStr(op.title, 120) || "Vídeo", url: `https://www.youtube-nocookie.com/embed/${yt[1]}`, watchUrl: `https://www.youtube.com/watch?v=${yt[1]}`, poster: `https://i.ytimg.com/vi/${yt[1]}/hqdefault.jpg`, source, trust: "admin" }
          : { provider: "link", title: cleanStr(op.title, 120) || "Vídeo", url: op.url, watchUrl: op.url, poster: null, source, trust: "admin" };
        m.videos = [video, ...(m.videos || [])].slice(0, 8);
      } else if (op.action === "remove-video") {
        m.videos = (m.videos || []).filter((_, i) => i !== Number(op.index));
      } else {
        throw Object.assign(new Error("Ação de mídia desconhecida."), { status: 400 });
      }
    },
    { actor, action: `media:${op.action}`, summary: (g) => `Mídia (${op.action}) em ${g.title}` }
  );
}

const SHORTENER_HOSTS = new Set([
  "bit.ly",
  "tinyurl.com",
  "t.co",
  "cutt.ly",
  "shorturl.at",
  "rb.gy",
  "is.gd",
  "v.gd",
  "ouo.io",
  "ouo.press",
  "shrinkme.io",
  "linkvertise.com",
  "adf.ly",
  "encurtanet.com",
  "seulink.net",
  "stfly.me",
  "exe.io",
  "bc.vc",
]);

function detectOriginType(url, requestedOrigin) {
  if (url) {
    try {
      const host = new URL(url).hostname.replace(/^www\./, "").toLowerCase();
      if (SHORTENER_HOSTS.has(host)) return "shortener";
      if (requestedOrigin) return requestedOrigin;
      if (host === "github.com" || host === "gitlab.com" || host === "codeberg.org" || host === "f-droid.org") {
        return "official";
      }
      return "external";
    } catch {
      // ignore
    }
  }
  return ["official", "mirror", "external", "shortener"].includes(requestedOrigin) ? requestedOrigin : "external";
}

function normalizeDownloadInput(op, existing = null) {
  const category = ["official", "data", "mirror", "previous", "tutorial"].includes(op.category)
    ? op.category
    : existing?.category || "official";
  const label = cleanStr(op.label, 140);
  if (!label) throw Object.assign(new Error("Informe o título do botão de download."), { status: 400 });

  const available = op.available === false || op.available === "false" ? false : true;
  const rawUrl = cleanStr(op.url, 600);
  if (available) {
    if (!rawUrl || !validUrl(rawUrl)) {
      throw Object.assign(new Error("Informe uma URL válida (http/https) ou marque o arquivo como Indisponível."), { status: 400 });
    }
  } else if (rawUrl && !validUrl(rawUrl)) {
    throw Object.assign(new Error("A URL informada é inválida (use http/https ou deixe em branco)."), { status: 400 });
  }

  const originType = detectOriginType(rawUrl, op.originType);
  const sourceName = cleanStr(op.sourceName, 160);
  const version = cleanStr(op.version, 60);
  const size = cleanStr(op.size, 60);
  const architecture = cleanStr(op.architecture, 60);
  const updatedAt = cleanStr(op.updatedAt, 30);
  const notes = cleanStr(op.notes, 300);
  const verified = op.verified === "verified" ? "verified" : "unverified";

  return {
    id: existing?.id || `dl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    category,
    type: category === "official" ? "apk" : category === "data" ? "data" : "site",
    primary: category === "official",
    label,
    url: rawUrl || "",
    available,
    originType,
    sourceName: sourceName || (rawUrl ? new URL(rawUrl).hostname : "Não informada"),
    version: version || undefined,
    size: size || undefined,
    architecture: architecture || undefined,
    updatedAt: updatedAt || undefined,
    verified,
    notes: notes || undefined,
  };
}

export async function getGameDownloads(id) {
  const games = await readGames();
  const game = games.find((g) => g.id === id);
  if (!game) throw Object.assign(new Error("Jogo não encontrado."), { status: 404 });
  return {
    id: game.id,
    title: game.title,
    author: game.author || "",
    downloads: Array.isArray(game.downloads) ? game.downloads : [],
  };
}

export async function mutateGameDownloads(id, op, actor) {
  return withGame(
    id,
    (game) => {
      game.downloads = Array.isArray(game.downloads) ? [...game.downloads] : [];
      const findIdx = () => {
        if (op.downloadId) {
          const i = game.downloads.findIndex((d) => d.id === op.downloadId);
          if (i !== -1) return i;
        }
        const n = Number(op.index);
        if (Number.isInteger(n) && n >= 0 && n < game.downloads.length) return n;
        return -1;
      };

      if (op.action === "add") {
        const item = normalizeDownloadInput(op);
        game.downloads.push(item);
      } else if (op.action === "update") {
        const idx = findIdx();
        if (idx === -1) throw Object.assign(new Error("Item de download não encontrado."), { status: 404 });
        game.downloads[idx] = normalizeDownloadInput(op, game.downloads[idx]);
      } else if (op.action === "remove") {
        const idx = findIdx();
        if (idx === -1) throw Object.assign(new Error("Item de download não encontrado."), { status: 404 });
        game.downloads.splice(idx, 1);
      } else if (op.action === "reorder") {
        const idx = findIdx();
        if (idx === -1) throw Object.assign(new Error("Item de download não encontrado."), { status: 404 });
        const target = op.direction === "up" ? idx - 1 : idx + 1;
        if (target >= 0 && target < game.downloads.length) {
          const [moved] = game.downloads.splice(idx, 1);
          game.downloads.splice(target, 0, moved);
        }
      } else {
        throw Object.assign(new Error("Ação de download desconhecida."), { status: 400 });
      }
    },
    { actor, action: `downloads:${op.action}`, summary: (g) => `Central de Downloads (${op.action}) em ${g.title}` }
  );
}

export async function gameMediaOverview() {
  const games = await readGames();
  const rows = games.map((g) => {
    const media = g.media || emptyMediaFor(g);
    return {
      id: g.id,
      title: g.title,
      platform: g.platform || g.origin,
      genre: g.genre || "",
      author: g.author || "",
      version: g.version || "",
      catalogBucket: g.catalogBucket || "available",
      approved: g.approved !== false,
      featured: Boolean(g.featured),
      dataOrigin: g.dataOrigin || (g.autoPublished ? "auto" : "manual"),
      manualLockedFields: g.manualLockedFields || [],
      status: media.status,
      enriched: Boolean(g.media?.fetchedAt),
      missing: media.missing,
      shots: media.screenshots?.length || 0,
      videos: media.videos?.length || 0,
      downloadsCount: Array.isArray(g.downloads) ? g.downloads.length : 0,
      coverTrust: media.cover?.trust || null,
      coverSource: media.cover?.source || null,
    };
  });
  const pub = rows.filter((r) => r.approved);
  const by = (s) => pub.filter((r) => r.status === s).length;
  return { total: pub.length, allCount: rows.length, complete: by("complete"), partial: by("partial"), minimal: by("minimal"), enriched: pub.filter((r) => r.enriched).length, rows };
}
