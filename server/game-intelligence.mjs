/* ==========================================================================
   MP GAME INTELLIGENCE — IA DE DESCOBERTA, VALIDAÇÃO DE MÍDIA E DOWNLOADS
   Arquitetura híbrida:
     - Modo IA Local (Ollama / modelos abertos no backend) quando disponível
     - Modo Determinístico (regras rigorosas) como fallback automático
   Regra fundamental: NENHUM jogo entra no catálogo público automaticamente
   sem capa real válida, imagens adicionais reais e fonte de download válida.
   ========================================================================== */

import fs from "node:fs/promises";
import path from "node:path";
import * as store from "./hub-store.mjs";
import { classifyCandidate } from "./classifier.mjs";
import { enrichGame, validateImageUrl } from "./media-enricher.mjs";
import {
  LINK_TYPE_LABELS,
  discoverGitHubDirectAssets,
  prioritizeDownloads,
  validateDownloadLink,
} from "./download-validator.mjs";
import { readGames, readState, writeGames } from "./discovery-engine.mjs";

const CONFIG_PATH = path.join(store.HUB_DIR, "intelligence-config.json");

const DEFAULT_CONFIG = {
  ollamaUrl: process.env.OLLAMA_URL || "http://127.0.0.1:11434",
  textModel: process.env.OLLAMA_MODEL || "qwen2.5:7b",
  visionModel: process.env.OLLAMA_VISION_MODEL || "",
  geminiApiKey: process.env.GEMINI_API_KEY || "",
  geminiModel: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
  preferLocalAi: true,
  minPublishScore: 70,
  requireAdditionalImages: true,
  rawgApiKey: process.env.RAWG_API_KEY || "",
  lastVerifyAt: null,
  lastVerifyReport: null,
};

export async function readIntelConfig() {
  try {
    const raw = await fs.readFile(CONFIG_PATH, "utf8");
    return { ...DEFAULT_CONFIG, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export async function writeIntelConfig(patch) {
  const current = await readIntelConfig();
  const next = {
    ...current,
    ...(patch.ollamaUrl !== undefined ? { ollamaUrl: String(patch.ollamaUrl || DEFAULT_CONFIG.ollamaUrl).trim().replace(/\/+$/, "") } : {}),
    ...(patch.textModel !== undefined ? { textModel: String(patch.textModel || "").trim() } : {}),
    ...(patch.visionModel !== undefined ? { visionModel: String(patch.visionModel || "").trim() } : {}),
    ...(patch.geminiApiKey !== undefined ? { geminiApiKey: String(patch.geminiApiKey || "").trim() } : {}),
    ...(patch.geminiModel !== undefined ? { geminiModel: String(patch.geminiModel || "gemini-2.5-flash").trim() } : {}),
    ...(patch.preferLocalAi !== undefined ? { preferLocalAi: Boolean(patch.preferLocalAi) } : {}),
    ...(patch.minPublishScore !== undefined ? { minPublishScore: Math.max(40, Math.min(95, Number(patch.minPublishScore) || 70)) } : {}),
    ...(patch.requireAdditionalImages !== undefined ? { requireAdditionalImages: Boolean(patch.requireAdditionalImages) } : {}),
    ...(patch.rawgApiKey !== undefined ? { rawgApiKey: String(patch.rawgApiKey || "").trim() } : {}),
    ...(patch.lastVerifyAt !== undefined ? { lastVerifyAt: patch.lastVerifyAt } : {}),
    ...(patch.lastVerifyReport !== undefined ? { lastVerifyReport: patch.lastVerifyReport } : {}),
  };
  await fs.mkdir(store.HUB_DIR, { recursive: true });
  await fs.writeFile(CONFIG_PATH, JSON.stringify(next, null, 2), "utf8");
  return next;
}

/* ==========================================================================
   ADAPTADOR DE IA LOCAL (OLLAMA)
   ========================================================================== */

export async function checkOllamaStatus(cfg = null) {
  const config = cfg || (await readIntelConfig());
  try {
    const res = await fetch(`${config.ollamaUrl}/api/tags`, { signal: AbortSignal.timeout(2000) });
    if (!res.ok) return { available: false, url: config.ollamaUrl, models: [], mode: "deterministic" };
    const data = await res.json();
    const models = (data.models || []).map((m) => m.name);
    const hasText = models.includes(config.textModel) ? config.textModel : models[0] || null;
    return {
      available: Boolean(hasText),
      url: config.ollamaUrl,
      models,
      activeModel: hasText,
      visionModel: config.visionModel && models.includes(config.visionModel) ? config.visionModel : null,
      mode: config.preferLocalAi && hasText ? "ollama" : "deterministic",
    };
  } catch {
    return {
      available: false,
      url: config.ollamaUrl,
      models: [],
      activeModel: null,
      visionModel: null,
      mode: "deterministic",
    };
  }
}

async function runGeminiSemanticCheck(candidate, config) {
  const apiKey = config.geminiApiKey || process.env.GEMINI_API_KEY || "";
  if (!apiKey) return null;
  const model = config.geminiModel || "gemini-2.5-flash";
  const prompt = `Você é o agente MP GAME INTELLIGENCE de um catálogo de jogos Android (ports, recomps e jogos open-source).
Analise o projeto abaixo e responda SOMENTE em JSON válido com as chaves:
{
  "isRealGame": boolean,
  "hasAndroid": boolean,
  "officialTitle": "nome oficial limpo do jogo original (ex: 'Star Wars: Rogue Squadron', 'Halo 2', 'Need for Speed III: Hot Pursuit')",
  "wikipediaTitle": "título exato da página em inglês na Wikipedia se existir (ex: 'Halo 2')",
  "steamAppId": number ou null,
  "category": "available"|"ports_wip"|"recomp"|"experimental"|"not_game",
  "genre": "gênero principal em PT-BR",
  "summaryPtBr": "descrição curta e clara em PT-BR (1-2 frases)",
  "reason": "justificativa curta em PT-BR"
}

Dados do projeto:
Título: ${candidate.title || ""}
Descrição: ${(candidate.summary || "").slice(0, 450)}
Repositório: ${candidate.repoUrl || ""}
Plataforma: ${candidate.platform || ""}
Tipo: ${candidate.portType || ""}`;

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json", temperature: 0.1 },
        }),
        signal: AbortSignal.timeout(15000),
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    const txt = data?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
    return { ...JSON.parse(txt), _provider: `gemini:${model}` };
  } catch {
    return null;
  }
}

async function runOllamaSemanticCheck(candidate, ollama, config) {
  if (!ollama.available || !config.preferLocalAi || !ollama.activeModel) return null;
  const prompt = `Analise este projeto para um catálogo de jogos Android (ports, recomps, jogos nativos).
Responda SOMENTE em JSON válido com as chaves:
{"isRealGame": boolean, "hasAndroid": boolean, "category": "available"|"ports_wip"|"recomp"|"experimental"|"not_game", "confidence": 0-100, "reason": "frase curta em PT-BR"}

Dados:
Título: ${candidate.title || ""}
Descrição: ${(candidate.summary || "").slice(0, 400)}
Repositório: ${candidate.repoUrl || ""}
Plataforma: ${candidate.platform || ""}
Tipo: ${candidate.portType || ""}`;

  try {
    const res = await fetch(`${config.ollamaUrl}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: ollama.activeModel, prompt, stream: false, format: "json" }),
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return JSON.parse(data.response || "{}");
  } catch {
    return null;
  }
}

/* ==========================================================================
   PONTUAÇÃO DE QUALIDADE (0 A 100) — TRANSPARENTE E AUDITÁVEL
   ========================================================================== */

export function computeQualityScore({
  isRealGame,
  hasAndroid,
  coverValid,
  additionalImagesCount,
  bestLinkType,
  hasDeveloperAndSource,
  hasTechInfo,
  isRecentlyUpdated,
  hasShortenerOnly,
  isDuplicate,
}) {
  const breakdown = {
    gameExistence: isRealGame ? 15 : 0,
    androidAvailability: hasAndroid ? 15 : 0,
    validCover: coverValid ? 20 : 0,
    additionalImages: additionalImagesCount >= 3 ? 15 : additionalImagesCount >= 1 ? 10 : 0,
    downloadQuality:
      bestLinkType === "direct_download"
        ? 20
        : bestLinkType === "official_page"
        ? 14
        : bestLinkType === "external_host"
        ? 8
        : bestLinkType === "shortener"
        ? 2
        : 0,
    sourceProvenance: hasDeveloperAndSource ? 5 : 0,
    technicalInfo: hasTechInfo ? 5 : 0,
    freshness: isRecentlyUpdated ? 5 : 0,
  };

  const score = Object.values(breakdown).reduce((a, b) => a + b, 0);
  const missing = [];
  const problems = [];

  if (!isRealGame) problems.push("Projeto não confirmado como jogo real (possível ferramenta/biblioteca).");
  if (!hasAndroid) missing.push("Evidência de versão Android disponível");
  if (!coverValid) missing.push("Capa oficial/real válida (sem placeholder ou OpenGraph do GitHub)");
  if (additionalImagesCount < 1) missing.push("Imagens adicionais reais (screenshots/banner)");
  if (!bestLinkType || bestLinkType === "unavailable") missing.push("Link de download válido e acessível");
  if (hasShortenerOnly) problems.push("Apenas link encurtado encontrado — necessário localizar fonte oficial direta.");
  if (bestLinkType === "suspicious") problems.push("Link de download suspeito ou não verificável.");
  if (isDuplicate) problems.push("Possível duplicidade detectada no catálogo existente.");
  if (!hasDeveloperAndSource) missing.push("Identificação do desenvolvedor/fonte original");
  if (!hasTechInfo) missing.push("Descrição técnica e metadados mínimos");

  return { score, breakdown, missing, problems };
}

/* ==========================================================================
   PIPELINE PRINCIPAL DE 13 ETAPAS — MP GAME INTELLIGENCE
   ========================================================================== */

function normKey(s) {
  return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "");
}

export async function analyzeCandidate(rawCandidate, { existingGames = null, checkNetwork = true } = {}) {
  const config = await readIntelConfig();
  const apState = await readState();
  const ollama = await checkOllamaStatus(config);
  const games = existingGames || (await readGames());

  const candidate = structuredClone(rawCandidate);
  candidate.title = String(candidate.title || "").trim();
  const creds = { ...(apState.credentials || {}), rawgApiKey: config.rawgApiKey || "" };
  const githubToken = creds.githubToken || process.env.GITHUB_TOKEN || "";

  // 1-3. Classificação determinística + Gemini API (se configurado) ou Ollama local (se online)
  const detVerdict = classifyCandidate(candidate);
  const geminiVerdict = await runGeminiSemanticCheck(candidate, config);
  const ollamaVerdict = !geminiVerdict ? await runOllamaSemanticCheck(candidate, ollama, config) : null;
  const aiVerdict = geminiVerdict || ollamaVerdict;

  if (aiVerdict?.officialTitle && aiVerdict.officialTitle.length >= 2) {
    candidate.originalTitle = aiVerdict.officialTitle;
  }
  if (aiVerdict?.summaryPtBr && (!candidate.summary || candidate.summary.length < 40)) {
    candidate.summary = aiVerdict.summaryPtBr;
  }
  if (aiVerdict?.genre && (!candidate.genre || candidate.genre === "Ação / Aventura")) {
    candidate.genre = aiVerdict.genre;
  }

  const isRealGame = aiVerdict ? Boolean(aiVerdict.isRealGame && detVerdict.approved) : detVerdict.approved;
  const hasAndroid = aiVerdict ? Boolean(aiVerdict.hasAndroid) : detVerdict.approved;
  const isRecomp = /recomp|decomp/i.test(`${candidate.title} ${candidate.portType || ""} ${candidate.summary || ""}`);
  const category = isRecomp
    ? "recomp"
    : aiVerdict?.category && ["available", "ports_wip", "recomp", "experimental"].includes(aiVerdict.category)
    ? aiVerdict.category
    : detVerdict.bucket || "available";

  // 4. Duplicidade
  const tKey = normKey(candidate.title);
  const rUrl = String(candidate.repoUrl || "").toLowerCase().replace(/\/+$/, "");
  const dupMatch = games.find(
    (g) => (tKey && normKey(g.title) === tKey) || (rUrl && String(g.repoUrl || "").toLowerCase().replace(/\/+$/, "") === rUrl)
  );
  const isDuplicate = Boolean(dupMatch);

  // 5-7. Busca e validação avançada de capas e imagens
  let mediaPatch = {};
  let mediaReport = { sources: [], notes: [], errors: [] };
  try {
    const hints = {};
    if (aiVerdict?.steamAppId && Number.isInteger(Number(aiVerdict.steamAppId))) hints.steamAppId = Number(aiVerdict.steamAppId);
    if (aiVerdict?.wikipediaTitle) hints.wikipediaTitle = aiVerdict.wikipediaTitle;
    const res = await enrichGame(candidate, { credentials: creds, githubToken, hints });
    mediaPatch = res.patch;
    mediaReport = res.report;
    Object.assign(candidate, mediaPatch);
  } catch (err) {
    mediaReport.errors.push(err.message);
  }

  const coverUrl = candidate.media?.cover?.url || candidate.cover || "";
  const coverTrust = candidate.media?.cover?.trust || "unverified";
  let coverValidation = { valid: false, reason: "Sem capa" };
  if (coverUrl && coverTrust !== "unverified") {
    coverValidation = checkNetwork ? await validateImageUrl(coverUrl) : { valid: true, checkedAt: new Date().toISOString() };
  }
  const coverValid = Boolean(coverValidation.valid);

  const rawShots = Array.isArray(candidate.media?.screenshots) ? candidate.media.screenshots : [];
  const hasBanner = Boolean(candidate.media?.banner?.url);
  const additionalImagesCount = rawShots.length + (hasBanner ? 1 : 0);

  // 8-10. Descoberta de downloads diretos no GitHub + validação de links + detecção de encurtadores
  const discoveredAssets = candidate.repoUrl
    ? await discoverGitHubDirectAssets(candidate.repoUrl, { githubToken })
    : [];

  const combinedRawDownloads = [...discoveredAssets, ...(Array.isArray(candidate.downloads) ? candidate.downloads : [])];
  const seenUrls = new Set();
  const validatedDownloads = [];

  for (const dl of combinedRawDownloads) {
    if (!dl?.url || seenUrls.has(dl.url)) continue;
    seenUrls.add(dl.url);
    const v = dl.linkType === "direct_download" && dl.id?.startsWith("gh_asset_")
      ? { linkType: "direct_download", available: true, isShortener: false, reason: "Asset binário direto de GitHub Release oficial." }
      : await validateDownloadLink(dl.url, { checkNetwork });

    validatedDownloads.push({
      ...dl,
      linkType: v.linkType,
      available: v.available,
      originType: v.isShortener ? "shortener" : dl.originType || (v.linkType === "direct_download" || v.linkType === "official_page" ? "official" : "external"),
      validationReason: v.reason,
      checkedAt: v.checkedAt || new Date().toISOString(),
    });
  }

  const orderedDownloads = prioritizeDownloads(validatedDownloads);
  candidate.downloads = orderedDownloads;

  const validDownloads = orderedDownloads.filter((d) => d.available && d.linkType !== "unavailable" && d.linkType !== "suspicious");
  const bestDownload = validDownloads[0] || null;
  const bestLinkType = bestDownload?.linkType || (orderedDownloads[0]?.linkType || "unavailable");
  const hasShortenerOnly = validDownloads.length > 0 && validDownloads.every((d) => d.linkType === "shortener");
  const shortenersFound = orderedDownloads.filter((d) => d.linkType === "shortener").length;

  // 11-12. Quality Score (0–100) + Regra de Publicação
  const hasDeveloperAndSource = Boolean(
    (candidate.developers?.length || (candidate.author && candidate.author !== "Desenvolvedor do Port")) &&
    (candidate.repoUrl || (candidate.sources || []).length)
  );
  const hasTechInfo = Boolean(String(candidate.summary || "").trim().length >= 35 && candidate.genre && (candidate.platform || candidate.origin));
  const isRecentlyUpdated = Boolean(candidate.updatedAt && Date.now() - new Date(candidate.updatedAt).getTime() < 730 * 86400000);

  const quality = computeQualityScore({
    isRealGame,
    hasAndroid,
    coverValid,
    additionalImagesCount,
    bestLinkType,
    hasDeveloperAndSource,
    hasTechInfo,
    isRecentlyUpdated,
    hasShortenerOnly,
    isDuplicate,
  });

  const canAutoPublish =
    isRealGame &&
    hasAndroid &&
    !isDuplicate &&
    coverValid &&
    (!config.requireAdditionalImages || additionalImagesCount >= 1) &&
    Boolean(bestDownload) &&
    !hasShortenerOnly &&
    quality.score >= config.minPublishScore;

  const publicationStatus = canAutoPublish
    ? "ready_to_publish"
    : !isRealGame
    ? "rejected"
    : isDuplicate
    ? "duplicate"
    : "draft";

  const analysis = {
    analyzedAt: new Date().toISOString(),
    aiMode: geminiVerdict ? geminiVerdict._provider : ollamaVerdict ? `ollama:${ollama.activeModel}` : "deterministic",
    aiReason: aiVerdict?.reason || detVerdict.reason,
    isRealGame,
    hasAndroid,
    category,
    isDuplicate,
    duplicateOf: dupMatch ? { id: dupMatch.id, title: dupMatch.title } : null,
    coverValid,
    coverReason: coverValidation.reason || "Capa verificada",
    imagesCount: (coverValid ? 1 : 0) + additionalImagesCount,
    bestLinkType,
    bestLinkLabel: LINK_TYPE_LABELS[bestLinkType] || bestLinkType,
    directDownloadsCount: orderedDownloads.filter((d) => d.linkType === "direct_download").length,
    shortenersFound,
    score: quality.score,
    breakdown: quality.breakdown,
    missing: quality.missing,
    problems: quality.problems,
    canAutoPublish,
    publicationStatus,
    mediaSources: mediaReport.sources,
  };

  candidate.catalogBucket = category;
  candidate.intelligence = analysis;
  return { candidate, analysis };
}

/**
 * Investiga um jogo/repositório/URL informado manualmente pelo Admin
 * e adiciona o resultado à Fila de Revisão do MP GAME INTELLIGENCE.
 */
export async function investigateManualInput({ title = "", repoUrl = "", downloadUrl = "" }, actor = "admin") {
  let resolvedTitle = String(title || "").trim();
  const cleanRepo = String(repoUrl || "").trim();
  const cleanDl = String(downloadUrl || "").trim();

  if (!resolvedTitle && cleanRepo) {
    const m = cleanRepo.match(/github\.com\/[^/]+\/([^/#?]+)/i);
    if (m) resolvedTitle = m[1].replace(/[-_]+/g, " ");
  }
  if (!resolvedTitle) {
    throw Object.assign(new Error("Informe pelo menos o nome do jogo ou a URL do repositório GitHub."), { status: 400 });
  }

  const seed = {
    id: `intel-${resolvedTitle.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")}-${Date.now().toString(36)}`,
    title: resolvedTitle,
    originalTitle: resolvedTitle,
    origin: "PC",
    platform: "PC",
    platformFamily: "PC",
    portType: "Port Android",
    genre: "Ação",
    genres: ["Ação"],
    gameTypes: ["Ports Android"],
    engine: "Port Android",
    author: cleanRepo.match(/github\.com\/([^/]+)/i)?.[1] || "Desenvolvedor",
    version: "Última",
    size: "Ver fonte",
    androidMin: "Android 8.0+",
    architecture: "ARM64-v8a",
    compatibility: "boa",
    projectStatus: "Disponível",
    status: "Disponível",
    hasPublicApk: Boolean(cleanDl || cleanRepo),
    isPort: true,
    updatedAt: new Date().toISOString().slice(0, 10),
    discoveredAt: new Date().toISOString().slice(0, 10),
    cover: "assets/covers/neutral-port.svg",
    summary: `Projeto ${resolvedTitle} investigado pelo MP GAME INTELLIGENCE para Android.`,
    repoUrl: cleanRepo,
    downloads: cleanDl
      ? [{ category: "official", type: "apk", primary: true, label: "Download informado", url: cleanDl, available: true }]
      : cleanRepo
      ? [{ category: "official", type: "apk", primary: true, label: "Acessar página oficial", url: cleanRepo, available: true }]
      : [],
    sources: cleanRepo ? [{ name: "Repositório oficial", url: cleanRepo, type: "Oficial" }] : [],
    gpus: ["Adreno", "Mali"],
  };

  const { candidate, analysis } = await analyzeCandidate(seed, { checkNetwork: true });
  const queueItem = {
    id: store.newId("iq"),
    status: analysis.publicationStatus === "rejected" ? "rejected" : "draft",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    candidate,
    analysis,
  };
  await store.insert("intelligence", queueItem);
  await store.logOp({
    actor,
    action: "intel-investigate",
    entity: "intelligence",
    entityId: queueItem.id,
    summary: `MP Game Intelligence analisou "${candidate.title}" — Score ${analysis.score}/100 (${analysis.bestLinkLabel}, modo ${analysis.aiMode}).`,
  });
  return queueItem;
}

/**
 * Adiciona um candidato incompleto vindo do Auto-Discovery à Fila de Revisão
 * (sem duplicar na fila e sem publicar incompleto no catálogo público).
 */
export async function enqueueIncompleteDiscovery(candidate, analysis) {
  const queue = await store.list("intelligence");
  const key = normKey(candidate.title);
  const exists = queue.find((q) => normKey(q.candidate?.title) === key);
  if (exists) {
    return store.update("intelligence", exists.id, { candidate, analysis, status: exists.status === "discarded" ? "discarded" : "draft" });
  }
  const item = {
    id: store.newId("iq"),
    status: "draft",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    candidate,
    analysis,
  };
  await store.insert("intelligence", item);
  return item;
}

/**
 * Aprova um item da Fila de Revisão e publica no catálogo real (games.json).
 */
export async function approveQueueItem(queueId, actor = "admin") {
  const qItem = await store.get("intelligence", queueId);
  if (!qItem) throw Object.assign(new Error("Item não encontrado na fila de revisão."), { status: 404 });
  const games = await readGames();
  const cand = structuredClone(qItem.candidate);
  const key = normKey(cand.title);
  if (games.some((g) => normKey(g.title) === key)) {
    throw Object.assign(new Error(`Já existe um jogo publicado com o título "${cand.title}".`), { status: 409 });
  }
  cand.approved = true;
  cand.dataOrigin = "hybrid";
  games.unshift(cand);
  await writeGames(games);
  await store.update("intelligence", queueId, { status: "published", publishedGameId: cand.id });
  await store.logOp({
    actor,
    action: "intel-approve",
    entity: "jogos",
    entityId: cand.id,
    summary: `Aprovado da fila MP Game Intelligence e publicado: ${cand.title} (Score ${qItem.analysis?.score ?? "—"}/100).`,
  });
  return cand;
}

export async function reprocessQueueItem(queueId, actor = "admin") {
  const qItem = await store.get("intelligence", queueId);
  if (!qItem) throw Object.assign(new Error("Item não encontrado na fila."), { status: 404 });
  const { candidate, analysis } = await analyzeCandidate(qItem.candidate, { checkNetwork: true });
  const updated = await store.update("intelligence", queueId, { candidate, analysis });
  await store.logOp({
    actor,
    action: "intel-reprocess",
    entity: "intelligence",
    entityId: queueId,
    summary: `Reprocessado "${candidate.title}": Score ${analysis.score}/100 (${analysis.aiMode}).`,
  });
  return updated;
}

/**
 * Verificação contínua do catálogo: links quebrados, capas inacessíveis e
 * novos releases diretos no GitHub (nunca apaga jogos automaticamente).
 */
export async function runContinuousVerification({ limit = 12, actor = "admin" } = {}) {
  const games = await readGames();
  const apState = await readState();
  const githubToken = apState.credentials?.githubToken || process.env.GITHUB_TOKEN || "";
  const published = games.filter((g) => g.approved !== false).slice(0, limit);

  const report = {
    checkedAt: new Date().toISOString(),
    checkedGames: published.length,
    brokenLinks: [],
    brokenCovers: [],
    directAssetsFound: [],
  };

  for (const g of published) {
    const cover = g.media?.cover?.url || g.cover;
    if (cover && /^https?:\/\//i.test(cover)) {
      const cv = await validateImageUrl(cover);
      if (!cv.valid) report.brokenCovers.push({ id: g.id, title: g.title, url: cover, reason: cv.reason });
    }
    for (const dl of (g.downloads || []).slice(0, 2)) {
      if (!dl?.url) continue;
      const lv = await validateDownloadLink(dl.url, { checkNetwork: true });
      if (lv.linkType === "unavailable") {
        report.brokenLinks.push({ id: g.id, title: g.title, label: dl.label, url: dl.url, reason: lv.reason });
      }
    }
    if (g.repoUrl && g.repoUrl.includes("github.com")) {
      const assets = await discoverGitHubDirectAssets(g.repoUrl, { githubToken });
      if (assets.length) {
        report.directAssetsFound.push({ id: g.id, title: g.title, count: assets.length, latest: assets[0].version || assets[0].label });
      }
    }
  }

  await writeIntelConfig({ lastVerifyAt: report.checkedAt, lastVerifyReport: report });
  await store.logOp({
    actor,
    action: "continuous-verify",
    entity: "intelligence",
    summary: `Verificação contínua (${report.checkedGames} jogos): ${report.brokenLinks.length} link(s) quebrado(s), ${report.brokenCovers.length} capa(s) quebrada(s), ${report.directAssetsFound.length} com APK direto no GitHub.`,
    level: report.brokenLinks.length || report.brokenCovers.length ? "warn" : "info",
    meta: report,
  });
  return report;
}
