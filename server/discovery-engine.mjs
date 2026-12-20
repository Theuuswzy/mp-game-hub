/* ==========================================================================
   MP GAME HUB — AUTO DISCOVERY + QUALITY CLASSIFIER + QUARANTINE ENGINE
   3 Categorias Independentes: available | ports_wip | experimental
   + Quarentena Administrativa (sem apagar dados)
   ========================================================================== */

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { classifyCandidate, resolveRealGameCover } from "./classifier.mjs";
import { CONNECTORS } from "./connectors.mjs";
import { enrichGame } from "./media-enricher.mjs";
import { analyzeCandidate, enqueueIncompleteDiscovery } from "./game-intelligence.mjs";
import { locks } from "./locks.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

export const GAMES_PATH = path.join(ROOT, "data", "games.json");
export const QUARANTINE_PATH = path.join(ROOT, "data", "quarantine.json");
export const STATE_PATH = path.join(ROOT, "data", "autopublish-state.json");
export const LOGS_PATH = path.join(ROOT, "data", "autopublish-logs.json");
export const DISCOVERY_META_PATH = path.join(ROOT, "data", "discovery-meta.json");

const DEFAULT_STATE = {
  enabled: true,
  running: false,
  goalInitial: 300,
  goalExpanded: 900,
  schedules: {
    discoveryHours: 24,
    versionCheckHours: 24,
    linkCheckHours: 24,
    metadataRefreshHours: 168,
    sourceScanHours: 168,
  },
  credentials: { githubToken: "", itchApiKey: "", gameJoltKey: "" },
  metrics: {
    gamesFound: 0,
    autoRegistered: 0,
    publishedCount: 0,
    verifiedAndroidGames: 0,
    playablePorts: 0,
    portsInDevelopment: 0,
    experimentalProjects: 0,
    rejectedProjects: 0,
    pendingVerification: 0,
    newPorts: 0,
    inDevelopmentCount: 0,
    updatesIdentified: 0,
    duplicatesAvoided: 0,
    errorsCount: 0,
  },
  lastRunAt: null,
  nextRunAt: null,
  sources: [
    { id: "ports_recomps_android", name: "PORTS & RECOMPS ANDROID", enabled: true, requiresCredential: false, status: "idle", lastCount: 0, lastError: null },
    { id: "github", name: "GitHub (Official Game Ports & Releases)", enabled: true, requiresCredential: false, status: "idle", lastCount: 0, lastError: null },
    { id: "github_direct_ports", name: "GitHub Direct APK Ports (Somente APK Direto)", enabled: true, requiresCredential: false, status: "idle", lastCount: 0, lastError: null },
    { id: "izzyondroid", name: "IzzyOnDroid Repo (Somente APK Direto)", enabled: true, requiresCredential: false, status: "idle", lastCount: 0, lastError: null },
    { id: "fdroid", name: "F-Droid (Open-Source Android Games)", enabled: true, requiresCredential: false, status: "idle", lastCount: 0, lastError: null },
    { id: "gitlab", name: "GitLab (Public API)", enabled: true, requiresCredential: false, status: "idle", lastCount: 0, lastError: null },
    { id: "codeberg", name: "Codeberg (Forgejo API)", enabled: true, requiresCredential: false, status: "idle", lastCount: 0, lastError: null },
    { id: "itchio", name: "itch.io (API Oficial)", enabled: false, requiresCredential: true, status: "needs_credential", lastCount: 0, lastError: "Requer ITCH_API_KEY" },
    { id: "gamejolt", name: "Game Jolt (API Oficial)", enabled: false, requiresCredential: true, status: "needs_credential", lastCount: 0, lastError: "Requer GAMEJOLT_API_KEY" },
  ],
};

function normalizeKey(str) {
  return String(str || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "")
    .trim();
}

function normalizeUrl(url) {
  return String(url || "")
    .trim()
    .toLowerCase()
    .replace(/\/+$/, "")
    .replace(/^https?:\/\/(www\.)?/, "");
}

export async function readGames() {
  const raw = await fs.readFile(GAMES_PATH, "utf8");
  return JSON.parse(raw);
}

export async function writeGames(games) {
  await fs.writeFile(GAMES_PATH, JSON.stringify(games, null, 2), "utf8");
}

export async function readQuarantine() {
  try {
    const raw = await fs.readFile(QUARANTINE_PATH, "utf8");
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

export async function writeQuarantine(items) {
  await fs.writeFile(QUARANTINE_PATH, JSON.stringify(items, null, 2), "utf8");
}

export async function readState() {
  try {
    const raw = await fs.readFile(STATE_PATH, "utf8");
    const parsed = JSON.parse(raw);
    const existingSources = parsed.sources || [];
    const mergedSources = [...existingSources];
    for (const defSrc of DEFAULT_STATE.sources) {
      if (!mergedSources.some((s) => s.id === defSrc.id)) {
        mergedSources.unshift(structuredClone(defSrc));
      }
    }
    return {
      ...DEFAULT_STATE,
      ...parsed,
      sources: mergedSources,
      metrics: { ...DEFAULT_STATE.metrics, ...(parsed.metrics || {}) },
    };
  } catch {
    await fs.writeFile(STATE_PATH, JSON.stringify(DEFAULT_STATE, null, 2), "utf8");
    return structuredClone(DEFAULT_STATE);
  }
}

export async function writeState(state) {
  await fs.writeFile(STATE_PATH, JSON.stringify(state, null, 2), "utf8");
}

export async function readLogs() {
  try {
    const raw = await fs.readFile(LOGS_PATH, "utf8");
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

async function appendLog(entry) {
  const logs = await readLogs();
  const updated = [entry, ...logs].slice(0, 50);
  await fs.writeFile(LOGS_PATH, JSON.stringify(updated, null, 2), "utf8");
  return updated;
}

function findDuplicate(existingGames, candidate) {
  const candId = normalizeKey(candidate.id);
  const candTitle = normalizeKey(candidate.title);
  const candOrig = normalizeKey(candidate.originalTitle || candidate.title);
  const candRepo = normalizeUrl(candidate.repoUrl);
  const candAuthorTitle = `${normalizeKey(candidate.author)}::${candTitle}`;
  const isProjectSource = (s) => s && s.url && s.type !== "Descoberta de Catálogo";
  const candSourceUrls = new Set(
    (candidate.sources || []).filter(isProjectSource).map((s) => normalizeUrl(s.url))
  );

  return existingGames.find((g) => {
    if (normalizeKey(g.id) === candId) return true;
    if (candTitle && normalizeKey(g.title) === candTitle) return true;
    if (candOrig && normalizeKey(g.originalTitle || g.title) === candOrig) return true;
    if (candRepo && normalizeUrl(g.repoUrl) === candRepo) return true;
    if (`${normalizeKey(g.author)}::${normalizeKey(g.title)}` === candAuthorTitle) return true;
    const existingUrls = (g.sources || []).filter(isProjectSource).map((s) => normalizeUrl(s.url));
    if (existingUrls.some((u) => u && candSourceUrls.has(u))) return true;
    return false;
  });
}

function mergeSources(existingSources = [], newSources = []) {
  const merged = [...existingSources, ...newSources];
  const seen = new Map();
  for (const s of merged) {
    const key = normalizeUrl(s.url);
    if (key && !seen.has(key)) seen.set(key, s);
  }
  return Array.from(seen.values());
}

function pushToQuarantine(quarantineList, candidate, reason) {
  const key = normalizeKey(candidate.id || candidate.title);
  const exists = quarantineList.find((q) => normalizeKey(q.id || q.title) === key);
  if (exists) {
    exists.rejectionReason = reason;
    exists.auditedAt = new Date().toISOString();
    return;
  }
  quarantineList.unshift({
    id: candidate.id,
    title: candidate.title,
    author: candidate.author,
    repoUrl: candidate.repoUrl || candidate.downloads?.[0]?.url || "",
    rejectionReason: reason,
    auditedAt: new Date().toISOString(),
    originalRecord: candidate,
  });
}

function computeRealMetrics(games, quarantine, prevMetrics) {
  const published = games.filter((g) => g.approved !== false);
  const available = published.filter((g) => (g.catalogBucket || "available") === "available");
  const portsWip = published.filter((g) => g.catalogBucket === "ports_wip");
  const experimental = published.filter((g) => g.catalogBucket === "experimental");
  const playablePorts = available.filter(
    (g) => (g.gameTypes || []).includes("Ports Android") || g.origin === "PC" || g.origin === "Console"
  );

  return {
    ...prevMetrics,
    autoRegistered: published.filter((g) => g.autoPublished).length,
    publishedCount: published.length,
    verifiedAndroidGames: available.length,
    playablePorts: playablePorts.length,
    portsInDevelopment: portsWip.length,
    experimentalProjects: experimental.length,
    rejectedProjects: quarantine.length,
    pendingVerification: games.filter((g) => g.approved === false).length,
    newPorts: published.filter((g) => g.isNew).length,
    inDevelopmentCount: portsWip.length + experimental.length,
  };
}

/**
 * Audita registros já existentes no catálogo:
 * - Preserva os 16 jogos curados atribuindo `catalogBucket` correto
 * - Audita todos os registros `autoPublished`:
 *   - Move não-jogos, ferramentas, engines e projetos sem evidência Android para `data/quarantine.json` (SEM apagar!)
 *   - Substitui qualquer capa `opengraph.githubassets.com` por capa real Steam ou capa neutra padronizada
 */
export async function auditExistingCatalog() {
  const games = await readGames();
  const quarantine = await readQuarantine();
  const kept = [];
  const auditReport = { kept: 0, quarantined: 0, coversFixed: 0, details: [] };

  for (const game of games) {
    // Jogos curados manualmente: apenas garante catalogBucket consistente
    if (!game.autoPublished) {
      if (!game.catalogBucket) {
        if (game.status === "Experimental") game.catalogBucket = "experimental";
        else if (game.status === "Em desenvolvimento") game.catalogBucket = "ports_wip";
        else game.catalogBucket = "available";
      }
      if (!game.approvalReason) {
        game.approvalReason = "Curadoria verificada (versão Android identificada)";
      }
      kept.push(game);
      auditReport.kept += 1;
      continue;
    }

    // Reclassifica rigorosamente registros auto-importados
    const verdict = classifyCandidate(game);
    if (!verdict.approved) {
      pushToQuarantine(quarantine, game, verdict.reason);
      auditReport.quarantined += 1;
      auditReport.details.push({ title: game.title, action: "quarantined", reason: verdict.reason });
      continue;
    }

    // Corrige capa de repositório GitHub OpenGraph se existir
    if (!game.cover || game.cover.includes("opengraph.githubassets.com")) {
      game.cover = await resolveRealGameCover(game.title, "");
      auditReport.coversFixed += 1;
    }

    game.catalogBucket = verdict.bucket;
    game.status = verdict.status;
    game.approvalReason = verdict.reason;
    kept.push(game);
    auditReport.kept += 1;
    auditReport.details.push({ title: game.title, action: `approved:${verdict.bucket}`, reason: verdict.reason });
  }

  await writeGames(kept);
  await writeQuarantine(quarantine);

  const state = await readState();
  state.metrics = computeRealMetrics(kept, quarantine, state.metrics);
  await writeState(state);

  return auditReport;
}

export async function runAutoDiscovery({ trigger = "manual", onlySourceId = null } = {}) {
  const state = await readState();
  if (state.running || locks.discovery) {
    return { skipped: true, reason: "Descoberta já está em execução." };
  }
  if (locks.enrichment) {
    return { skipped: true, reason: "Enriquecimento de mídia está em execução; aguarde finalizar." };
  }

  locks.discovery = true;
  state.running = true;
  await writeState(state);

  const startedAt = new Date().toISOString();
  const runSummary = {
    id: `run_${Date.now()}`,
    trigger,
    startedAt,
    finishedAt: null,
    found: 0,
    imported: 0,
    rejected: 0,
    updated: 0,
    duplicatesAvoided: 0,
    errors: [],
    decisions: [],
  };

  try {
    const games = await readGames();
    const quarantine = await readQuarantine();

    for (const source of state.sources) {
      if (onlySourceId && source.id !== onlySourceId) {
        continue;
      }
      if (!source.enabled && !onlySourceId) {
        source.status = source.requiresCredential ? "needs_credential" : "disabled";
        continue;
      }

      const connector = CONNECTORS[source.id];
      if (!connector) {
        source.status = "error";
        source.lastError = "Conector não encontrado";
        continue;
      }

      try {
        const discovered = await connector(state.credentials || {});
        source.status = "online";
        source.lastCount = discovered.length;
        source.lastError = null;
        runSummary.found += discovered.length;

        for (const candidate of discovered) {
          const verdict = classifyCandidate(candidate);

          if (!verdict.approved) {
            pushToQuarantine(quarantine, candidate, verdict.reason);
            runSummary.rejected += 1;
            runSummary.decisions.push({
              title: candidate.title || "Sem título",
              status: "rejeitado",
              bucket: "quarantine",
              reason: verdict.reason,
            });
            continue;
          }

          const existing = findDuplicate(games, candidate);
          if (existing) {
            runSummary.duplicatesAvoided += 1;
            let changed = false;
            const mergedSources = mergeSources(existing.sources, candidate.sources);
            if (mergedSources.length > (existing.sources || []).length) {
              existing.sources = mergedSources;
              changed = true;
            }
            const locked = new Set(Array.isArray(existing.manualLockedFields) ? existing.manualLockedFields : []);
            if (
              !locked.has("version") &&
              candidate.version &&
              candidate.version !== "source" &&
              candidate.version !== existing.version
            ) {
              existing.version = candidate.version;
              existing.updatedAt = candidate.updatedAt || existing.updatedAt;
              changed = true;
            }
            if (changed) runSummary.updated += 1;
            continue;
          }

          // Pipeline MP GAME INTELLIGENCE: valida capa real, imagens adicionais, downloads diretos e Quality Score
          candidate.cover = await resolveRealGameCover(candidate.title, candidate.cover);
          let intel = null;
          try {
            intel = await analyzeCandidate(candidate, { existingGames: games, checkNetwork: true });
            Object.assign(candidate, intel.candidate);
          } catch {
            // Fallback seguro
          }

          if (intel && !intel.analysis.canAutoPublish) {
            // Regra fundamental: NÃO publicar registros incompletos no catálogo público — enviar para a Fila de Revisão!
            await enqueueIncompleteDiscovery(candidate, intel.analysis);
            runSummary.decisions.push({
              title: candidate.title,
              status: "rascunho_revisao",
              bucket: "intelligence_queue",
              reason: `Score ${intel.analysis.score}/100 — faltando: ${intel.analysis.missing.join(", ") || intel.analysis.problems.join(", ")}`,
            });
            continue;
          }

          candidate.approved = true;
          candidate.autoPublished = true;
          candidate.catalogBucket = intel?.analysis?.category || verdict.bucket;
          candidate.status = verdict.status;
          candidate.approvalReason = intel ? `MP Game Intelligence (Score ${intel.analysis.score}/100 — ${intel.analysis.bestLinkLabel})` : verdict.reason;

          games.push(candidate);
          runSummary.imported += 1;
          runSummary.decisions.push({
            title: candidate.title,
            status: "aprovado",
            bucket: candidate.catalogBucket,
            reason: candidate.approvalReason,
          });
        }
      } catch (err) {
        source.status = "error";
        source.lastError = err.message;
        runSummary.errors.push({ source: source.name, message: err.message });
      }
    }

    await writeGames(games);
    await writeQuarantine(quarantine);

    state.metrics.gamesFound += runSummary.found;
    state.metrics.updatesIdentified += runSummary.updated;
    state.metrics.duplicatesAvoided += runSummary.duplicatesAvoided;
    state.metrics.errorsCount += runSummary.errors.length;
    state.metrics = computeRealMetrics(games, quarantine, state.metrics);

    const now = new Date();
    const intervalMs = (state.schedules.discoveryHours || 24) * 3600 * 1000;
    state.lastRunAt = now.toISOString();
    state.nextRunAt = state.enabled ? new Date(now.getTime() + intervalMs).toISOString() : null;
    state.running = false;
    await writeState(state);

    const unavailableSources = state.sources
      .filter((s) => s.enabled && s.status === "error")
      .map((s) => ({ id: s.id, name: s.name, error: s.lastError }));

    await fs.writeFile(
      DISCOVERY_META_PATH,
      JSON.stringify(
        {
          lastSyncAt: state.lastRunAt,
          engineVersion: "3.0.0-quality-autopublish",
          mode: "backend-auto-publish",
          pendingApprovalCount: state.metrics.pendingVerification,
          unavailableSources,
        },
        null,
        2
      ),
      "utf8"
    );

    runSummary.finishedAt = new Date().toISOString();
    await appendLog(runSummary);
    return { skipped: false, summary: runSummary, state };
  } catch (err) {
    state.running = false;
    await writeState(state);
    throw err;
  } finally {
    locks.discovery = false;
  }
}
