/* ==========================================================================
   MP GAME HUB — MEDIA ENRICHER (capas, banners, logos, screenshots, vídeos)
   Fontes (em ordem de confiança), sempre registradas por imagem:
     1. Steam Store (loja oficial) — correspondência ESTRITA por título/AppID
     2. IGDB (serviço de metadados autorizado) — exige credenciais Twitch
     3. README do repositório do desenvolvedor do port (apenas screenshots)
     4. Imagem fornecida pelo catálogo de origem (portal) — confiança "catálogo"
   Nunca usa opengraph.githubassets.com nem avatars como capa de jogo.
   Se nada confiável existir, `media.cover` fica null e a interface mostra um
   placeholder profissional; a ficha é marcada como INCOMPLETA.
   ========================================================================== */

import { extractReadmeImages } from "./hub-sync.mjs";

const UA = "MP-GAME-HUB-Media/2.0 (+https://github.com)";
const STEAM_CDN = "https://cdn.cloudflare.steamstatic.com/steam/apps";
const BAD_COVER = /(opengraph\.githubassets\.com|avatars\.githubusercontent\.com|neutral-port\.svg|shields\.io|github\.githubassets\.com|badge|travis-ci|codecov)/i;

export async function validateImageUrl(url) {
  const checkedAt = new Date().toISOString();
  const raw = String(url || "").trim();
  if (!raw || BAD_COVER.test(raw)) {
    return { valid: false, reason: "Imagem genérica, placeholder ou badge proibida.", checkedAt };
  }
  if (/^\/uploads\/[\w.-]+$/.test(raw)) {
    return { valid: true, contentType: "image/local", checkedAt };
  }
  if (!/^https?:\/\//i.test(raw)) {
    return { valid: false, reason: "URL local sem procedência HTTP verificável.", checkedAt };
  }
  try {
    const res = await fetch(raw, { method: "HEAD", headers: { "User-Agent": UA }, signal: AbortSignal.timeout(6000) });
    if (!res.ok) return { valid: false, reason: `HTTP ${res.status}`, checkedAt };
    const ct = (res.headers.get("content-type") || "").toLowerCase();
    const len = Number(res.headers.get("content-length") || 0);
    if (ct && !ct.startsWith("image/")) {
      return { valid: false, reason: `Content-Type inválido (${ct})`, checkedAt };
    }
    if (len > 0 && len < 2500) {
      return { valid: false, reason: `Imagem pequena demais (${len} B)`, checkedAt };
    }
    return { valid: true, contentType: ct || "image/*", bytes: len || null, checkedAt };
  } catch {
    return { valid: false, reason: "Imagem inacessível ou timeout.", checkedAt };
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let lastSteamCall = 0;

function norm(str) {
  return String(str || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[™®©]/g, "")
    .replace(/\(android\)|\(pc\)|\bandroid\b|\bport\b/g, "")
    .replace(/[^a-z0-9]+/g, "");
}

async function steamThrottle() {
  const wait = 650 - (Date.now() - lastSteamCall);
  if (wait > 0) await sleep(wait);
  lastSteamCall = Date.now();
}

async function jget(url, { headers = {}, timeout = 15000 } = {}) {
  const res = await fetch(url, { headers: { "User-Agent": UA, ...headers }, signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new Error(`HTTP ${res.status} em ${new URL(url).host}`);
  return res.json();
}

async function exists(url) {
  try {
    const res = await fetch(url, { method: "HEAD", headers: { "User-Agent": UA }, signal: AbortSignal.timeout(8000) });
    return res.ok;
  } catch {
    return false;
  }
}

/* ---------------- Steam ---------------- */

function steamIdFromUrl(url) {
  const m = String(url || "").match(/\/steam\/apps\/(\d+)\//);
  return m ? Number(m[1]) : null;
}

function cleanRepoTitleForLookup(str) {
  return String(str || "")
    // Separa CamelCase e número colado: RogueSquadron64Recomp -> Rogue Squadron 64 Recomp
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/([a-zA-Z])(\d)/g, "$1 $2")
    .replace(/(\d)([a-zA-Z])/g, "$1 $2")
    // Expande abreviações famosas de ports/recomps
    .replace(/\bnfs\s*3\b/gi, "Need for Speed III: Hot Pursuit")
    .replace(/\bnfs\s*u\s*1?\b/gi, "Need for Speed: Underground")
    .replace(/\bgt\s*3\b/gi, "Gran Turismo 3")
    .replace(/\bgta\s*4\b/gi, "Grand Theft Auto IV")
    .replace(/\bgta\s*sa\b/gi, "Grand Theft Auto: San Andreas")
    .replace(/\bff\s*dimensions\b/gi, "Final Fantasy Dimensions")
    .replace(/\bhomm\s*5\b/gi, "Heroes of Might and Magic V")
    .replace(/\bhomm\s*3\b/gi, "Heroes of Might and Magic III")
    .replace(/\b(recompiled|recomp|decomp|android|linux|native|port|mobile|pc|64)\b/gi, " ")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stripEditions(str) {
  return cleanRepoTitleForLookup(str)
    .replace(/\b(game of the year edition|goty|complete edition|definitive edition|special edition|enhanced edition|remastered|a post nuclear role playing game|director'?s cut|the complete edition|anniversary edition|hd edition)\b/gi, "")
    .replace(/\b(unity|open|ce)\b/gi, "")
    .replace(/[:\-–—|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function titlesMatch(wantedTitle, steamName) {
  const a = norm(wantedTitle);
  const b = norm(steamName);
  if (!a || !b) return false;
  if (a === b) return true;
  const aClean = norm(stripEditions(wantedTitle));
  const bClean = norm(stripEditions(steamName));
  if (aClean && bClean && aClean === bClean) return true;
  // Permite subtítulo na Steam (ex.: "Fallout 2: A Post Nuclear..." ou "Morrowind GOTY")
  // desde que não seja DLC/Soundtrack/Demo
  if (aClean.length >= 6 && bClean.startsWith(aClean) && !/(soundtrack|ost|artbook|demo|dlc|pack|bundle)/i.test(steamName)) {
    const rest = bClean.slice(aClean.length);
    // Evita confundir "Half-Life" com "Half-Life 2"
    if (!/^[0-9ivx]/i.test(rest)) return true;
  }
  return false;
}

async function steamSearchStrict(title) {
  const cleaned = stripEditions(title);
  if (cleaned.length < 3) return null;
  await steamThrottle();
  const data = await jget(
    `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(cleaned)}&l=english&cc=US`
  );
  const hit = (data.items || []).find(
    (it) => it.type === "app" && (titlesMatch(title, it.name) || titlesMatch(cleaned, it.name))
  );
  return hit ? { id: hit.id, name: hit.name } : null;
}

async function steamDetails(appId) {
  await steamThrottle();
  const data = await jget(`https://store.steampowered.com/api/appdetails?appids=${appId}&l=brazilian&cc=br`);
  const entry = data?.[appId];
  if (!entry?.success) return null;
  return entry.data;
}

async function fromSteam(game, hints = {}) {
  const explicit = hints.steamAppId || game.steamAppId || null; // definido por admin: confiável
  const inferred = explicit ? null : steamIdFromUrl(game.cover); // vindo de capa antiga: precisa validar
  let appId = explicit || inferred || null;
  let d = null;
  let rejectedReason = null;

  if (appId) {
    d = await steamDetails(appId).catch(() => null);
    if (d && d.type === "game" && !explicit) {
      const nameOk = [game.title, game.originalTitle].filter(Boolean).some((t) => titlesMatch(t, d.name));
      if (!nameOk) {
        rejectedReason = `A capa antiga apontava para o AppID ${appId} (“${d.name}”), que não corresponde ao título “${game.title}”.`;
        d = null;
        appId = null;
      }
    } else if (!d || d.type !== "game") {
      d = null;
      appId = null;
    }
  }

  if (!d) {
    const hit = await steamSearchStrict(game.originalTitle || game.title).catch(() => null);
    if (hit) {
      appId = hit.id;
      d = await steamDetails(appId).catch(() => null);
      if (d && d.type !== "game") d = null;
    }
  }
  if (!d) return rejectedReason ? { rejected: true, reason: rejectedReason } : null;

  const src = `Steam Store — ${d.name} (AppID ${appId})`;
  const out = { steamAppId: appId, source: src, screenshots: [], videos: [] };

  out.cover = d.header_image ? { url: d.header_image.split("?")[0], source: src, trust: "official", kind: "header" } : null;

  const posterUrl = `${STEAM_CDN}/${appId}/library_600x900.jpg`;
  const heroUrl = `${STEAM_CDN}/${appId}/library_hero.jpg`;
  const logoUrl = `${STEAM_CDN}/${appId}/logo.png`;
  const [hasPoster, hasHero, hasLogo] = await Promise.all([exists(posterUrl), exists(heroUrl), exists(logoUrl)]);
  out.poster = hasPoster ? { url: posterUrl, source: src, trust: "official", kind: "poster-600x900" } : null;
  out.banner = hasHero
    ? { url: heroUrl, source: src, trust: "official", kind: "library-hero" }
    : d.background_raw
    ? { url: d.background_raw.split("?")[0], source: src, trust: "official", kind: "store-background" }
    : null;
  out.logo = hasLogo ? { url: logoUrl, source: src, trust: "official", kind: "logo" } : null;

  out.screenshots = (d.screenshots || []).slice(0, 12).map((s) => ({
    url: String(s.path_full || "").split("?")[0],
    thumb: String(s.path_thumbnail || "").split("?")[0],
    source: src,
    trust: "official",
  }));
  out.videos = (d.movies || []).slice(0, 4).map((m) => ({
    provider: "steam",
    title: m.name || "Trailer",
    url: m.mp4?.max || m.mp4?.["480"] || m.webm?.max || m.webm?.["480"] || null,
    poster: m.thumbnail ? m.thumbnail.split("?")[0] : null,
    source: src,
    trust: "official",
  })).filter((v) => v.url);

  out.developers = d.developers || [];
  out.publishers = d.publishers || [];
  out.genres = (d.genres || []).map((g) => g.description);
  out.releaseDate = d.release_date?.date || null;
  out.description = d.short_description || null;
  out.website = d.website || null;
  out.storeUrl = `https://store.steampowered.com/app/${appId}/`;
  return out;
}

/* ---------------- IGDB (opcional) ---------------- */

let igdbTokenCache = { token: null, exp: 0, key: "" };

async function igdbToken(clientId, secret) {
  const key = `${clientId}:${secret}`;
  if (igdbTokenCache.token && igdbTokenCache.key === key && Date.now() < igdbTokenCache.exp) return igdbTokenCache.token;
  const res = await fetch(
    `https://id.twitch.tv/oauth2/token?client_id=${encodeURIComponent(clientId)}&client_secret=${encodeURIComponent(secret)}&grant_type=client_credentials`,
    { method: "POST", signal: AbortSignal.timeout(15000) }
  );
  if (!res.ok) throw new Error(`Twitch OAuth HTTP ${res.status} — verifique Client ID/Secret.`);
  const j = await res.json();
  igdbTokenCache = { token: j.access_token, exp: Date.now() + (j.expires_in - 600) * 1000, key };
  return j.access_token;
}

const igdbImg = (id, size) => `https://images.igdb.com/igdb/image/upload/t_${size}/${id}.jpg`;

async function fromIgdb(game, creds) {
  if (!creds?.igdbClientId || !creds?.igdbClientSecret) return null;
  const token = await igdbToken(creds.igdbClientId, creds.igdbClientSecret);
  const title = String(game.originalTitle || game.title).replace(/"/g, "");
  const body = `search "${title}"; fields name,alternative_names.name,cover.image_id,artworks.image_id,screenshots.image_id,videos.video_id,videos.name,involved_companies.developer,involved_companies.company.name,summary,first_release_date,genres.name,url; limit 10;`;
  const res = await fetch("https://api.igdb.com/v4/games", {
    method: "POST",
    headers: { "Client-ID": creds.igdbClientId, Authorization: `Bearer ${token}`, Accept: "application/json", "User-Agent": UA },
    body,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`IGDB HTTP ${res.status}`);
  const rows = await res.json();
  const wanted = [norm(game.title), norm(game.originalTitle)].filter(Boolean);
  const hit = rows.find(
    (r) => wanted.includes(norm(r.name)) || (r.alternative_names || []).some((a) => wanted.includes(norm(a.name)))
  );
  if (!hit) return null;

  const src = `IGDB — ${hit.name} (id ${hit.id})`;
  const out = { igdbId: hit.id, source: src, screenshots: [], videos: [] };
  if (hit.cover?.image_id) {
    out.poster = { url: igdbImg(hit.cover.image_id, "1080p"), source: src, trust: "official", kind: "cover" };
    out.cover = { url: igdbImg(hit.cover.image_id, "720p"), source: src, trust: "official", kind: "cover" };
  }
  const art = hit.artworks?.[0]?.image_id;
  if (art) out.banner = { url: igdbImg(art, "1080p"), source: src, trust: "official", kind: "artwork" };
  out.screenshots = (hit.screenshots || []).slice(0, 12).map((s) => ({ url: igdbImg(s.image_id, "1080p"), thumb: igdbImg(s.image_id, "screenshot_med"), source: src, trust: "official" }));
  out.videos = (hit.videos || []).slice(0, 4).map((v) => ({
    provider: "youtube",
    title: v.name || "Vídeo",
    url: `https://www.youtube-nocookie.com/embed/${v.video_id}`,
    watchUrl: `https://www.youtube.com/watch?v=${v.video_id}`,
    poster: `https://i.ytimg.com/vi/${v.video_id}/hqdefault.jpg`,
    source: src,
    trust: "official",
  }));
  out.developers = (hit.involved_companies || []).filter((c) => c.developer).map((c) => c.company?.name).filter(Boolean);
  out.genres = (hit.genres || []).map((g) => g.name);
  out.releaseDate = hit.first_release_date ? new Date(hit.first_release_date * 1000).toISOString().slice(0, 10) : null;
  out.description = hit.summary || null;
  out.storeUrl = hit.url || null;
  return out;
}

/* ---------------- Wikipedia PageImages (público, sem chave — ótimo para jogos de console/clássicos) ---------------- */

async function fromWikipedia(game, hintTitle = "") {
  const rawTitle = cleanRepoTitleForLookup(hintTitle || game.originalTitle || game.title || "");
  if (rawTitle.length < 2) return null;

  const queries = [rawTitle + " (video game)", rawTitle];
  for (const q of queries) {
    try {
      const search = await jget(
        `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(q)}&limit=3&format=json`,
        { timeout: 7000 }
      );
      const titles = Array.isArray(search?.[1]) ? search[1] : [];
      for (const pageTitle of titles) {
        const sum = await jget(
          `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(pageTitle)}`,
          { timeout: 7000 }
        ).catch(() => null);
        if (!sum?.originalimage?.source && !sum?.thumbnail?.source) continue;
        const desc = `${sum.description || ""} ${sum.extract || ""}`.toLowerCase();
        if (!/(video game|game|platformer|shooter|rpg|racing|action|adventure|console|nintendo|playstation|xbox|sega|pc)/.test(desc)) {
          continue;
        }
        const img = sum.originalimage?.source || sum.thumbnail?.source;
        if (!img || BAD_COVER.test(img) || /\.svg(\?|$)/i.test(img)) continue;
        const src = `Wikipedia / Wikimedia (${sum.title})`;
        return {
          source: src,
          cover: { url: img, source: src, trust: "official", kind: "wikipedia-boxart" },
          screenshots: [],
          videos: [],
        };
      }
    } catch {
      // ignore
    }
  }
  return null;
}

/* ---------------- Wikidata / Wikimedia Commons (público, sem chave) ---------------- */

async function fromWikidata(game) {
  const title = String(game.originalTitle || game.title || "")
    .replace(/\b(android|port|recomp|decomp|mobile)\b/gi, "")
    .trim();
  if (title.length < 3) return null;
  try {
    const search = await jget(
      `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(title)}&language=en&format=json&limit=5`,
      { timeout: 8000 }
    );
    const wanted = norm(title);
    const hit = (search.search || []).find(
      (e) =>
        (norm(e.label) === wanted || (e.aliases || []).some((a) => norm(a) === wanted)) &&
        /video game|game/i.test(e.description || "")
    );
    if (!hit) return null;

    const entData = await jget(
      `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${hit.id}&props=claims&format=json`,
      { timeout: 8000 }
    );
    const claims = entData?.entities?.[hit.id]?.claims || {};
    const commonsUrl = (prop) => {
      const file = claims[prop]?.[0]?.mainsnak?.datavalue?.value;
      return file ? `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=1000` : null;
    };
    const logoUrl = commonsUrl("P154");
    const imgUrl = commonsUrl("P18");
    if (!logoUrl && !imgUrl) return null;
    const src = `Wikidata / Wikimedia Commons (${hit.id})`;
    return {
      source: src,
      cover: imgUrl ? { url: imgUrl, source: src, trust: "official", kind: "commons-image" } : null,
      logo: logoUrl ? { url: logoUrl, source: src, trust: "official", kind: "commons-logo" } : null,
      screenshots: [],
      videos: [],
    };
  } catch {
    return null;
  }
}

/* ---------------- RAWG (opcional, se rawgApiKey configurada) ---------------- */

async function fromRawg(game, creds) {
  if (!creds?.rawgApiKey) return null;
  const title = String(game.originalTitle || game.title || "")
    .replace(/\b(android|port|recomp|decomp|mobile)\b/gi, "")
    .trim();
  if (title.length < 3) return null;
  try {
    const res = await jget(
      `https://api.rawg.io/api/games?key=${encodeURIComponent(creds.rawgApiKey)}&search=${encodeURIComponent(title)}&page_size=5`,
      { timeout: 10000 }
    );
    const wanted = norm(title);
    const hit = (res.results || []).find((r) => norm(r.name) === wanted);
    if (!hit) return null;
    const src = `RAWG — ${hit.name} (id ${hit.id})`;
    return {
      source: src,
      cover: hit.background_image ? { url: hit.background_image, source: src, trust: "official", kind: "rawg-cover" } : null,
      banner: hit.background_image ? { url: hit.background_image, source: src, trust: "official", kind: "rawg-banner" } : null,
      screenshots: (hit.short_screenshots || [])
        .slice(1, 9)
        .map((s) => ({ url: s.image, thumb: s.image, source: src, trust: "official" })),
      videos: [],
      genres: (hit.genres || []).map((g) => g.name),
    };
  } catch {
    return null;
  }
}

/* ---------------- README do desenvolvedor do port ---------------- */

async function fromReadme(game, token) {
  const m = String(game.repoUrl || "").match(/github\.com\/([^/]+)\/([^/#?]+)/i);
  if (!m) return null;
  const repo = `${m[1]}/${m[2].replace(/\.git$/, "")}`;
  const headers = { "User-Agent": UA, Accept: "application/vnd.github.raw" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`https://api.github.com/repos/${repo}/readme`, { headers, signal: AbortSignal.timeout(15000) });
  if (!res.ok) return null;
  const md = await res.text();
  const urls = extractReadmeImages(md, repo, "HEAD", 6);
  if (!urls.length) return null;
  const src = `README do repositório do port — ${repo}`;
  return { screenshots: urls.map((url) => ({ url, source: src, trust: "developer" })), source: src };
}

/* ---------------- Composição ---------------- */

function cleanCoverUrl(url) {
  return url && !BAD_COVER.test(url) ? url : null;
}

export function evaluateCompleteness(game, media) {
  const checks = {
    cover: Boolean(media.cover),
    screenshots: media.screenshots.length >= 3,
    description: String(game.summary || "").trim().length >= 60,
    developer: Boolean((media.developers || []).length || (game.author && game.author !== "Desenvolvedor do Port")),
  };
  const optional = {
    banner: Boolean(media.banner),
    logo: Boolean(media.logo),
    video: media.videos.length > 0,
  };
  const missing = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
  const optionalMissing = Object.entries(optional).filter(([, ok]) => !ok).map(([k]) => k);
  const status = missing.length === 0 ? "complete" : media.cover || media.screenshots.length ? "partial" : "minimal";
  return { status, missing, optionalMissing };
}

/**
 * Enriquece UMA ficha. Retorna { patch, report } — o chamador grava.
 * `patch` contém apenas campos de mídia/metadados; nunca apaga dados existentes.
 */
export async function enrichGame(game, { credentials = {}, githubToken = "", hints = {} } = {}) {
  const report = { gameId: game.id, title: game.title, sources: [], notes: [], errors: [] };
  let steam = null;
  let igdb = null;
  let rawg = null;
  let wiki = null;
  let wikipedia = null;
  let readme = null;
  let dropSteamCover = false;

  try {
    steam = await fromSteam(game, hints);
    if (steam?.rejected) {
      report.notes.push(steam.reason);
      dropSteamCover = true;
      steam = null;
    }
    if (steam) report.sources.push("Steam");
  } catch (err) {
    report.errors.push(`Steam: ${err.message}`);
  }

  try {
    igdb = await fromIgdb(game, credentials);
    if (igdb) report.sources.push("IGDB");
  } catch (err) {
    report.errors.push(`IGDB: ${err.message}`);
  }

  if (!steam && !igdb) {
    try {
      rawg = await fromRawg(game, credentials);
      if (rawg) report.sources.push("RAWG");
    } catch (err) {
      report.errors.push(`RAWG: ${err.message}`);
    }
    if (!rawg) {
      try {
        wikipedia = await fromWikipedia(game, hints.wikipediaTitle || "");
        if (wikipedia) report.sources.push("Wikipedia");
      } catch (err) {
        report.errors.push(`Wikipedia: ${err.message}`);
      }
    }
    if (!rawg && !wikipedia) {
      try {
        wiki = await fromWikidata(game);
        if (wiki) report.sources.push("Wikidata/Commons");
      } catch (err) {
        report.errors.push(`Wikidata: ${err.message}`);
      }
    }
  }

  const best = (key) => steam?.[key] || igdb?.[key] || rawg?.[key] || wikipedia?.[key] || wiki?.[key] || null;
  const dedupShots = [];
  const seenShotUrls = new Set();
  for (const s of [...(steam?.screenshots || []), ...(igdb?.screenshots || []), ...(rawg?.screenshots || [])]) {
    if (s?.url && !seenShotUrls.has(s.url) && !BAD_COVER.test(s.url)) {
      seenShotUrls.add(s.url);
      dedupShots.push({ ...s, type: "screenshot", gameId: game.id, checkedAt: new Date().toISOString(), validationStatus: "verified" });
    }
  }
  const media = {
    steamAppId: steam?.steamAppId || null,
    igdbId: igdb?.igdbId || null,
    cover: best("cover") ? { ...best("cover"), type: "cover", gameId: game.id, checkedAt: new Date().toISOString(), validationStatus: "verified" } : null,
    poster: best("poster") ? { ...best("poster"), type: "poster", gameId: game.id, checkedAt: new Date().toISOString(), validationStatus: "verified" } : null,
    banner: best("banner") ? { ...best("banner"), type: "banner", gameId: game.id, checkedAt: new Date().toISOString(), validationStatus: "verified" } : null,
    logo: best("logo") ? { ...best("logo"), type: "logo", gameId: game.id, checkedAt: new Date().toISOString(), validationStatus: "verified" } : null,
    screenshots: dedupShots.slice(0, 14),
    videos: [...(steam?.videos || []), ...(igdb?.videos || [])].slice(0, 6),
    developers: steam?.developers?.length ? steam.developers : igdb?.developers || [],
    publishers: steam?.publishers || [],
    genres: steam?.genres?.length ? steam.genres : igdb?.genres || rawg?.genres || [],
    releaseDate: steam?.releaseDate || igdb?.releaseDate || null,
    storeUrl: steam?.storeUrl || igdb?.storeUrl || null,
    officialDescription: steam?.description || igdb?.description || null,
  };

  if (media.screenshots.length < 3) {
    try {
      readme = await fromReadme(game, githubToken);
      if (readme) {
        report.sources.push("README do port");
        media.screenshots = [...media.screenshots, ...readme.screenshots].slice(0, 14);
      }
    } catch (err) {
      report.errors.push(`README: ${err.message}`);
    }
  }

  // Capa do catálogo de origem (portal) — somente se ainda não há capa oficial
  let existing = cleanCoverUrl(game.media?.cover?.url) || cleanCoverUrl(game.cover);
  if (dropSteamCover && /steamstatic\.com/i.test(existing || "")) existing = null; // capa de jogo errado
  if (!media.cover && existing) {
    const isRemoteCatalog = /^https?:\/\//i.test(existing) && !/steamstatic\.com/i.test(existing);
    const isLocal = !/^https?:\/\//i.test(existing);
    media.cover = {
      url: existing,
      source: isLocal ? "Arquivo local do catálogo (origem não registrada)" : "Catálogo de origem (portal) — arte enviada à fonte",
      trust: isLocal ? "unverified" : "catalog",
      kind: "catalog",
    };
    if (isLocal) report.notes.push("Capa local sem origem registrada — considerada NÃO verificada.");
    else if (isRemoteCatalog) report.notes.push("Capa fornecida pelo catálogo de origem; sem confirmação oficial.");
  } else if (media.cover && existing && existing !== media.cover.url && !/steamstatic\.com/i.test(existing)) {
    report.notes.push("Capa anterior substituída por arte oficial.");
  }

  // Capas "não verificadas" não contam como capa para completude
  const forCompleteness = { ...media, cover: media.cover && media.cover.trust !== "unverified" ? media.cover : null };
  const completeness = evaluateCompleteness(game, forCompleteness);

  media.status = completeness.status;
  media.missing = completeness.missing;
  media.optionalMissing = completeness.optionalMissing;
  media.fetchedAt = new Date().toISOString();
  media.sourcesTried = report.sources;

  const patch = { media };
  if (media.cover && media.cover.trust !== "unverified") patch.cover = media.cover.url;
  else if (!media.cover && dropSteamCover) patch.cover = "assets/covers/neutral-port.svg";
  if (media.screenshots.length) {
    patch.gallery = media.screenshots.map((s, i) => ({ src: s.url, caption: `Screenshot ${i + 1} — ${s.source}` }));
  }
  if (media.developers.length) patch.developers = media.developers;
  if (media.publishers.length) patch.publishers = media.publishers;
  if (media.steamAppId) patch.steamAppId = media.steamAppId;

  report.status = media.status;
  report.missing = media.missing;
  return { patch, report };
}

export function emptyMediaFor(game) {
  const existing = cleanCoverUrl(game.cover);
  const isLocal = existing && !/^https?:\/\//i.test(existing);
  const cover = existing
    ? {
        url: existing,
        source: isLocal ? "Arquivo local do catálogo (origem não registrada)" : "Catálogo de origem (portal)",
        trust: isLocal ? "unverified" : "catalog",
        kind: "catalog",
      }
    : null;
  const media = { cover, poster: null, banner: null, logo: null, screenshots: [], videos: [], developers: [], publishers: [], genres: [] };
  const comp = evaluateCompleteness(game, { ...media, cover: cover && cover.trust !== "unverified" ? cover : null });
  return { ...media, status: comp.status, missing: comp.missing, optionalMissing: comp.optionalMissing, fetchedAt: null };
}
