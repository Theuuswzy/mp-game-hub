/* ==========================================================================
   MP GAME HUB — HUB SYNC (releases reais do GitHub → emuladores e drivers)
   - Versões, datas, changelog e estado de manutenção vêm SEMPRE da API
     pública do GitHub. Nada é escrito à mão.
   - Imagens de emuladores: somente as que o próprio README do desenvolvedor
     publica (screenshots), com a fonte registrada.
   - Respeita rate limit (usa o token do admin, se configurado) e ETag para
     não gastar requisições. Se bloquear, mantém os dados anteriores.
   ========================================================================== */

import fs from "node:fs/promises";
import path from "node:path";
import * as store from "./hub-store.mjs";

const META_PATH = path.join(store.HUB_DIR, "sync-meta.json");
const API = "https://api.github.com";
const UA = "MP-GAME-HUB-Sync/1.0 (+https://github.com)";
const DAY = 86400000;

let meta = null;
let running = false;

async function loadMeta() {
  if (meta) return meta;
  try {
    meta = JSON.parse(await fs.readFile(META_PATH, "utf8"));
  } catch {
    meta = { etags: {}, lastRunAt: null, lastResult: null };
  }
  return meta;
}

async function saveMeta() {
  await fs.mkdir(store.HUB_DIR, { recursive: true });
  await fs.writeFile(META_PATH, JSON.stringify(meta), "utf8");
}

export async function getSyncStatus() {
  const m = await loadMeta();
  return { running, lastRunAt: m.lastRunAt, lastResult: m.lastResult };
}

class RateLimitError extends Error {
  constructor(resetAt) {
    super("Limite de requisições do GitHub atingido. Configure um token no painel AUTO PUBLISH para aumentar o limite.");
    this.resetAt = resetAt;
  }
}

async function gh(url, { token, accept = "application/vnd.github+json", transform }) {
  const m = await loadMeta();
  const cached = m.etags[url];
  const headers = { "User-Agent": UA, Accept: accept };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (cached?.etag) headers["If-None-Match"] = cached.etag;

  const res = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
  if (res.status === 304 && cached) return cached.data;
  if (res.status === 403 || res.status === 429) {
    const remaining = res.headers.get("x-ratelimit-remaining");
    if (remaining === "0" || res.status === 429) {
      const reset = Number(res.headers.get("x-ratelimit-reset") || 0) * 1000;
      throw new RateLimitError(reset ? new Date(reset).toISOString() : null);
    }
  }
  if (res.status === 404) {
    const err = new Error("Repositório ou recurso não encontrado (404).");
    err.status = 404;
    throw err;
  }
  if (!res.ok) throw new Error(`GitHub respondeu HTTP ${res.status}.`);

  const raw = accept.includes("raw") ? await res.text() : await res.json();
  const data = transform ? transform(raw) : raw;
  const etag = res.headers.get("etag");
  if (etag) m.etags[url] = { etag, data };
  return data;
}

function cleanNotes(body, max = 1800) {
  return String(body || "")
    .replace(/\r/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);
}

function trimRelease(r) {
  return {
    tag: r.tag_name,
    name: r.name || r.tag_name,
    publishedAt: r.published_at || r.created_at || null,
    prerelease: Boolean(r.prerelease),
    url: r.html_url,
    notes: cleanNotes(r.body),
    assetNames: (r.assets || []).slice(0, 8).map((a) => a.name),
  };
}

function repoInfo(r) {
  return {
    pushedAt: r.pushed_at,
    archived: Boolean(r.archived),
    stars: r.stargazers_count,
    description: r.description || "",
    license: r.license?.spdx_id && r.license.spdx_id !== "NOASSERTION" ? r.license.spdx_id : null,
    ownerAvatar: r.owner?.avatar_url || null,
    defaultBranch: r.default_branch || "HEAD",
    htmlUrl: r.html_url,
  };
}

export function computeMaintenance({ archived, override, lastReleaseAt, pushedAt, now = Date.now() }) {
  if (override === "discontinued") {
    return { state: "discontinued", label: "Descontinuado", detail: "Projeto declarado descontinuado." };
  }
  if (archived) {
    return { state: "archived", label: "Arquivado", detail: "Repositório arquivado pelo mantenedor (somente leitura)." };
  }
  const ref = lastReleaseAt || pushedAt;
  if (!ref) return { state: "unknown", label: "Sem dados", detail: "Não foi possível determinar a atividade." };
  const days = Math.floor((now - new Date(ref).getTime()) / DAY);
  const basis = lastReleaseAt ? "última release" : "último commit";
  if (days <= 180) return { state: "active", label: "Ativo", detail: `${basis} há ${days} dia(s).` };
  if (days <= 540) return { state: "slow", label: "Poucas atualizações", detail: `${basis} há ${days} dia(s).` };
  return {
    state: "stale",
    label: "Sem atualizações recentes",
    detail: `${basis} há ${days} dia(s) — pode estar abandonado. Não trate como atualizado.`,
  };
}

const BAD_IMG = /(shields\.io|badge|badges|buymeacoffee|patreon|ko-fi|discord\.com|opencollective|sponsor|status\.svg|travis-ci|codecov|\.svg(\?|$)|\/workflows\/|crowdin|weblate|translate)/i;

export function extractReadmeImages(markdown, repo, branch = "HEAD", max = 6) {
  const urls = [];
  const push = (u) => {
    if (!u) return;
    let url = u.trim();
    if (!/^https?:\/\//i.test(url)) {
      url = `https://raw.githubusercontent.com/${repo}/${branch}/${url.replace(/^\.?\//, "")}`;
    }
    if (BAD_IMG.test(url)) return;
    if (!urls.includes(url)) urls.push(url);
  };
  for (const m of markdown.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) push(m[1]);
  for (const m of markdown.matchAll(/<img[^>]+src=["']([^"']+)["']/gi)) push(m[1]);
  return urls.slice(0, max);
}

async function syncRepo(repo, { token, wantReadme }) {
  const info = await gh(`${API}/repos/${repo}`, { token, transform: repoInfo });
  const releases = await gh(`${API}/repos/${repo}/releases?per_page=12`, {
    token,
    transform: (list) => (Array.isArray(list) ? list.filter((r) => !r.draft).map(trimRelease) : []),
  });
  let readmeImages = [];
  if (wantReadme) {
    try {
      const md = await gh(`${API}/repos/${repo}/readme`, { token, accept: "application/vnd.github.raw", transform: (t) => t });
      readmeImages = extractReadmeImages(md, repo, info.defaultBranch);
    } catch (err) {
      if (err instanceof RateLimitError) throw err;
    }
  }
  return { info, releases, readmeImages };
}

function pickCurrent(releases) {
  return releases.find((r) => !r.prerelease) || releases[0] || null;
}

export async function runHubSync({ token = "", onlyIds = null, maxAgeHours = 0, actor = "sistema" } = {}) {
  if (running) return { skipped: true, reason: "Sincronização já em andamento." };
  running = true;
  await loadMeta();
  const summary = { startedAt: new Date().toISOString(), finishedAt: null, updated: 0, skipped: 0, notFound: [], errors: [], rateLimited: false, resetAt: null };

  try {
    const emulators = await store.list("emulators");
    const drivers = await store.list("drivers");
    const jobs = [
      ...emulators.filter((e) => e.repo).map((e) => ({ kind: "emulators", item: e, repo: e.repo, wantReadme: true })),
      ...drivers.filter((d) => d.repo).map((d) => ({ kind: "drivers", item: d, repo: d.repo, wantReadme: false })),
      ...drivers
        .filter((d) => d.versionsFrom?.repo)
        .map((d) => ({ kind: "drivers", item: d, repo: d.versionsFrom.repo, wantReadme: false, filter: d.versionsFrom.filter })),
    ]
      .filter((j) => !onlyIds || onlyIds.includes(j.item.id))
      .sort((a, b) => new Date(a.item.syncedAt || 0) - new Date(b.item.syncedAt || 0));

    for (const job of jobs) {
      const { item, repo } = job;
      if (maxAgeHours && item.syncedAt && Date.now() - new Date(item.syncedAt).getTime() < maxAgeHours * 3600 * 1000) {
        summary.skipped += 1;
        continue;
      }
      try {
        const { info, releases, readmeImages } = await syncRepo(repo, { token, wantReadme: job.wantReadme });
        const syncedAt = new Date().toISOString();
        const patch = { syncedAt, syncError: null };

        if (job.kind === "emulators") {
          const current = pickCurrent(releases);
          const lastRelease = releases[0];
          patch.versions = releases;
          patch.currentVersion = current ? current.tag : null;
          patch.currentVersionDate = current ? current.publishedAt : null;
          patch.repoInfo = { stars: info.stars, license: info.license, pushedAt: info.pushedAt, archived: info.archived, description: info.description };
          patch.maintenance = computeMaintenance({
            archived: info.archived,
            override: item.maintenanceOverride,
            lastReleaseAt: lastRelease?.publishedAt || null,
            pushedAt: info.pushedAt,
          });
          const images = readmeImages.map((url) => ({ url, kind: "screenshot", source: `README oficial — ${repo}` }));
          patch.images = images;
          patch.logo = { url: info.ownerAvatar, source: `Avatar do mantenedor no GitHub (${repo.split("/")[0]})` };
        } else if (job.filter) {
          const rx = new RegExp(job.filter, "i");
          const withHits = releases
            .map((r) => ({ ...r, notes: r.notes.split("\n").filter((l) => rx.test(l)).join("\n") }))
            .filter((r) => r.notes);
          patch.versions = releases.map((r) => ({ tag: r.tag, name: r.name, publishedAt: r.publishedAt, prerelease: r.prerelease, url: r.url, notes: "" }));
          patch.changelog = withHits.map((r) => ({ tag: r.tag, publishedAt: r.publishedAt, url: r.url, notes: r.notes }));
          patch.currentVersion = pickCurrent(releases)?.tag || null;
          patch.currentVersionDate = pickCurrent(releases)?.publishedAt || null;
          patch.maintenance = computeMaintenance({ archived: info.archived, lastReleaseAt: releases[0]?.publishedAt, pushedAt: info.pushedAt });
          patch.stability = item.stabilityOverride || (releases[0]?.prerelease ? "beta" : "stable");
        } else {
          const current = pickCurrent(releases);
          patch.versions = releases;
          patch.changelog = releases.map((r) => ({ tag: r.tag, publishedAt: r.publishedAt, url: r.url, notes: r.notes }));
          patch.currentVersion = current?.tag || null;
          patch.currentVersionDate = current?.publishedAt || null;
          patch.repoInfo = { stars: info.stars, license: info.license, pushedAt: info.pushedAt, archived: info.archived, description: info.description };
          patch.maintenance = computeMaintenance({
            archived: info.archived,
            override: item.maintenanceOverride,
            lastReleaseAt: releases[0]?.publishedAt || null,
            pushedAt: info.pushedAt,
          });
          patch.stability = item.stabilityOverride || (releases[0]?.prerelease ? "beta" : releases.length ? "stable" : "unrated");
        }

        // Respeita travas manuais: nunca sobrescreve campos editados manualmente pelo admin
        const locked = new Set(Array.isArray(item.manualLockedFields) ? item.manualLockedFields : []);
        for (const key of locked) {
          if (key in patch) delete patch[key];
        }
        await store.update(job.kind, item.id, patch);
        summary.updated += 1;
      } catch (err) {
        if (err instanceof RateLimitError) {
          summary.rateLimited = true;
          summary.resetAt = err.resetAt;
          summary.errors.push({ id: item.id, message: err.message });
          break;
        }
        if (err.status === 404) summary.notFound.push(item.id);
        summary.errors.push({ id: item.id, message: err.message });
        await store.update(job.kind, item.id, { syncError: err.message, syncErrorAt: new Date().toISOString() });
      }
    }
  } finally {
    running = false;
    summary.finishedAt = new Date().toISOString();
    meta.lastRunAt = summary.finishedAt;
    meta.lastResult = summary;
    await saveMeta();
    await store.logOp({
      actor,
      action: "hub-sync",
      entity: "emuladores/drivers",
      summary: `Sincronização GitHub: ${summary.updated} atualizado(s), ${summary.skipped} ignorado(s), ${summary.errors.length} erro(s)${summary.rateLimited ? " — limite de API atingido" : ""}.`,
      level: summary.errors.length ? "warn" : "info",
      meta: summary,
    });
  }
  return { skipped: false, summary };
}
