/* ==========================================================================
   GAME DETAIL PAGE RENDERER (PROMPT 04 — 14 SEÇÕES COMPLETAS)
   Projeto: MP GAME HUB
   ========================================================================== */

import {
  escapeHtml,
  formatDatePtBr,
  getGameBanner,
  getGameCover,
  renderCompatBadge,
  renderEmptyState,
  renderPortCard,
  renderReleaseKindBadge,
  renderSourcesList,
  renderStatusIndicator,
} from "./components.js";
import { STABILITY_LABELS, VERIFICATION_LABELS, performanceBucket } from "../shared/compat.mjs";

const BENCHMARKS_KEY = "mp_game_hub_benchmarks_v1";
const REVIEWS_KEY = "mp_game_hub_reviews_v1";
const USER_KEY = "mp_game_hub_local_user_v1";

export function loadLocalUser() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) || "null");
  } catch {
    return null;
  }
}

export function saveLocalUser(user) {
  try {
    if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
    else localStorage.removeItem(USER_KEY);
  } catch {
    // Ignore storage errors
  }
}

function loadStoreMap(key) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveStoreMap(key, map) {
  try {
    localStorage.setItem(key, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export function getBenchmarksForGame(gameId) {
  return loadStoreMap(BENCHMARKS_KEY)[gameId] || [];
}

export function addBenchmarkForGame(gameId, entry) {
  const map = loadStoreMap(BENCHMARKS_KEY);
  map[gameId] = [entry, ...(map[gameId] || [])];
  saveStoreMap(BENCHMARKS_KEY, map);
}

export function getReviewsForGame(gameId) {
  return loadStoreMap(REVIEWS_KEY)[gameId] || [];
}

export function addReviewForGame(gameId, review) {
  const map = loadStoreMap(REVIEWS_KEY);
  const existing = map[gameId] || [];
  if (existing.some((r) => r.author.toLowerCase() === review.author.toLowerCase())) {
    return { ok: false, reason: "Você já publicou uma avaliação para este jogo." };
  }
  map[gameId] = [review, ...existing];
  saveStoreMap(REVIEWS_KEY, map);
  return { ok: true };
}

export function reportReview(gameId, reviewId) {
  const map = loadStoreMap(REVIEWS_KEY);
  const list = map[gameId] || [];
  const target = list.find((r) => r.id === reviewId);
  if (target) {
    target.reported = true;
    saveStoreMap(REVIEWS_KEY, map);
  }
}

function getCompatRatingLabel(level) {
  const l = (level || "não testada").toLowerCase();
  if (l === "otima" || l === "excelente") return { label: "Excelente", cls: "otima", dot: "ok" };
  if (l === "boa") return { label: "Boa", cls: "boa", dot: "warn" };
  if (l === "limitada" || l === "experimental") return { label: "Limitada", cls: "experimental", dot: "error" };
  if (l === "incompativel") return { label: "Incompatível", cls: "experimental", dot: "error" };
  return { label: "Não testada", cls: "boa", dot: "warn" };
}

function getStatusDot(status) {
  const s = (status || "").toLowerCase();
  if (s === "disponível") return "ok";
  if (s === "beta" || s === "em desenvolvimento") return "warn";
  if (s === "experimental" || s === "descontinuado") return "error";
  return "purple";
}

const SHORTENER_DOMAINS = new Set([
  "bit.ly", "tinyurl.com", "t.co", "cutt.ly", "shorturl.at", "rb.gy", "is.gd", "v.gd",
  "ouo.io", "ouo.press", "shrinkme.io", "linkvertise.com", "adf.ly", "encurtanet.com",
  "seulink.net", "stfly.me", "exe.io", "bc.vc",
]);

function isValidHttpUrl(url) {
  try {
    const u = new URL(String(url || ""));
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

function normalizeDownloadEntry(dl) {
  const category = ["official", "data", "mirror", "previous", "tutorial"].includes(dl.category)
    ? dl.category
    : dl.type === "data"
    ? "data"
    : dl.type === "apk" || dl.primary
    ? "official"
    : "mirror";

  const hasValidUrl = isValidHttpUrl(dl.url);
  const available = dl.available === false ? false : hasValidUrl;

  let host = "";
  let isShortener = dl.originType === "shortener";
  if (hasValidUrl) {
    host = new URL(dl.url).hostname.replace(/^www\./, "").toLowerCase();
    if (SHORTENER_DOMAINS.has(host)) isShortener = true;
  }

  let originType = dl.originType;
  if (isShortener) originType = "shortener";
  else if (!["official", "mirror", "external", "shortener"].includes(originType)) {
    originType =
      host === "github.com" || host === "gitlab.com" || host === "codeberg.org" || host === "f-droid.org" || host === "store.steampowered.com"
        ? "official"
        : category === "mirror"
        ? "mirror"
        : "external";
  }

  const originBadge =
    originType === "shortener"
      ? { label: "⚠ Encurtador externo", cls: "badge--danger" }
      : originType === "official"
      ? { label: "✓ Link oficial", cls: "badge--ok" }
      : originType === "mirror"
      ? { label: "🔁 Espelho / Alternativo", cls: "badge--purple" }
      : { label: "🌐 Fonte externa", cls: "badge--warn" };

  const styleMap = {
    official: { icon: "⬇️", cls: "official", kindLabel: "Download Oficial (APK / Instalador)" },
    data: { icon: "📦", cls: "data", kindLabel: "Dados Adicionais (OBB / DATA)" },
    mirror: { icon: "🔁", cls: "mirror", kindLabel: "Download Alternativo" },
    previous: { icon: "🕒", cls: "previous", kindLabel: "Versão Anterior" },
    tutorial: { icon: "📖", cls: "tutorial", kindLabel: "Tutorial de Instalação" },
  };

  return {
    ...dl,
    category,
    available,
    hasValidUrl,
    originType,
    originBadge,
    sourceName: dl.sourceName || host || "Origem não informada",
    style: styleMap[category] || styleMap.official,
    verified: dl.verified === "verified",
  };
}

function renderDownloadCenter(game) {
  const rawList = Array.isArray(game.downloads) ? game.downloads : [];
  // Filtra itens sem URL válida que não foram explicitamente cadastrados como indisponíveis
  const items = rawList
    .map(normalizeDownloadEntry)
    .filter((d) => d.hasValidUrl || d.available === false);

  const hasTutorialLink = items.some((d) => d.category === "tutorial" && d.available);
  const hasInlineTutorial = Array.isArray(game.tutorial) && game.tutorial.length > 0;
  const devCredit = [
    ...(Array.isArray(game.developers) ? game.developers : []),
    game.author,
  ]
    .filter(Boolean)
    .filter((v, i, a) => a.indexOf(v) === i)
    .join(" • ");

  const renderItem = (d, idx) => {
    const isPrimary = idx === 0 && d.category === "official";
    const metaParts = [];
    if (d.version) metaParts.push(`<span class="badge">Versão: ${escapeHtml(d.version)}</span>`);
    if (d.size) metaParts.push(`<span class="badge">Tamanho: ${escapeHtml(d.size)}</span>`);
    if (d.architecture) metaParts.push(`<span class="badge">Arq: ${escapeHtml(d.architecture)}</span>`);
    if (d.updatedAt) metaParts.push(`<span class="badge">Atualizado: ${escapeHtml(formatDatePtBr(d.updatedAt))}</span>`);

    const verifyBadge = d.verified
      ? `<span class="badge badge--ok">✓ Arquivo verificado</span>`
      : `<span class="badge">Não verificado automaticamente</span>`;

    const btnHtml = d.available && d.hasValidUrl
      ? `
        <a
          class="dl-action-btn dl-action-btn--${d.style.cls}"
          href="${escapeHtml(d.url)}"
          target="_blank"
          rel="noopener noreferrer"
        >
          <span class="dl-action-btn__icon" aria-hidden="true">${d.style.icon}</span>
          <span class="dl-action-btn__text">
            <span class="dl-action-btn__label">${escapeHtml(d.label)}</span>
            <span class="dl-action-btn__sub">${escapeHtml(d.style.kindLabel)} • Origem: ${escapeHtml(d.sourceName)}</span>
          </span>
          <span class="dl-action-btn__arrow" aria-hidden="true">↗</span>
        </a>
      `
      : `
        <button type="button" class="dl-action-btn dl-action-btn--unavailable" disabled>
          <span class="dl-action-btn__icon" aria-hidden="true">${d.style.icon}</span>
          <span class="dl-action-btn__text">
            <span class="dl-action-btn__label">${escapeHtml(d.label)} — Indisponível</span>
            <span class="dl-action-btn__sub">${escapeHtml(d.style.kindLabel)} • Arquivo indisponível no momento</span>
          </span>
          <span class="dl-action-btn__arrow" aria-hidden="true">—</span>
        </button>
      `;

    return `
      <div class="dl-item ${isPrimary ? "dl-item--primary" : ""}">
        ${btnHtml}
        <div class="dl-item__meta">
          <span class="badge ${d.originBadge.cls}">${d.originBadge.label}</span>
          ${verifyBadge}
          ${metaParts.join("")}
        </div>
        ${d.notes ? `<div style="font-size:0.76rem;color:var(--text-secondary);padding:0 4px;">${escapeHtml(d.notes)}</div>` : ""}
      </div>
    `;
  };

  return `
    <section class="dl-center" id="sec-downloads" aria-labelledby="sec-downloads-title">
      <div class="dl-center__head">
        <div>
          <h2 class="dl-center__title" id="sec-downloads-title">⬇️ Downloads</h2>
          <div class="dl-center__credits">
            <span>Créditos do desenvolvedor: <strong>${escapeHtml(devCredit || "Não informado")}</strong></span>
            ${game.version ? `<span>• Versão catalogada: <strong>${escapeHtml(game.version)}</strong></span>` : ""}
            ${game.updatedAt || game.date ? `<span>• Atualizado em: <strong>${escapeHtml(formatDatePtBr(game.updatedAt || game.date))}</strong></span>` : ""}
          </div>
        </div>
        <span class="badge badge--purple">${items.filter((x) => x.available).length} link(s) disponível(is)</span>
      </div>

      ${
        game.dataRequirement
          ? `
        <div style="margin:0 0 14px;padding:12px 14px;border-radius:12px;border:1px solid ${game.requiresFiles ? "rgba(245,158,11,0.38)" : "rgba(16,185,129,0.35)"};background:${game.requiresFiles ? "rgba(245,158,11,0.09)" : "rgba(16,185,129,0.09)"};font-size:13px;line-height:1.5;">
          <div style="font-weight:700;color:${game.requiresFiles ? "#fcd34d" : "#6ee7b7"};margin-bottom:4px;">
            ${game.requiresFiles ? "📦 Dados do Jogo (DATA / OBB / ISO necessários)" : "✅ APK Completo (sem DATA/OBB ou ISO externo)"}
          </div>
          <div style="color:var(--text-muted);">${escapeHtml(game.dataRequirement)}</div>
          ${game.dataPath ? `<div style="margin-top:4px;color:var(--text-primary);font-size:12px;"><strong>📁 Onde colocar no Android:</strong> <code>${escapeHtml(game.dataPath)}</code></div>` : ""}
        </div>
      `
          : ""
      }

      ${
        items.length === 0
          ? `
        <div class="dl-item dl-item--primary">
          <button type="button" class="dl-action-btn dl-action-btn--unavailable" disabled>
            <span class="dl-action-btn__icon" aria-hidden="true">⬇️</span>
            <span class="dl-action-btn__text">
              <span class="dl-action-btn__label">Download Oficial — Indisponível</span>
              <span class="dl-action-btn__sub">Nenhum link válido cadastrado para este título no momento.</span>
            </span>
            <span class="dl-action-btn__arrow" aria-hidden="true">—</span>
          </button>
        </div>
      `
          : `
        <div class="dl-buttons-grid">
          ${items.map(renderItem).join("")}
          ${
            !hasTutorialLink && hasInlineTutorial
              ? `
            <div class="dl-item">
              <button type="button" class="dl-action-btn dl-action-btn--tutorial" data-scroll-install>
                <span class="dl-action-btn__icon" aria-hidden="true">📖</span>
                <span class="dl-action-btn__text">
                  <span class="dl-action-btn__label">Tutorial de Instalação</span>
                  <span class="dl-action-btn__sub">Ver passo a passo completo abaixo nesta página</span>
                </span>
                <span class="dl-action-btn__arrow" aria-hidden="true">↓</span>
              </button>
              <div class="dl-item__meta">
                <span class="badge badge--purple">Guia interno do MP GAME HUB</span>
              </div>
            </div>
          `
              : ""
          }
        </div>
      `
      }

      <div class="dl-transparency">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
          <strong>🛡️ Segurança e transparência</strong>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn btn-ghost btn-sm" data-report-attribution="${escapeHtml(game.id)}" data-game-title="${escapeHtml(game.title)}">✏️ Corrigir créditos / fonte</button>
            <button type="button" class="btn btn-ghost btn-sm" data-report-broken-link="${escapeHtml(game.id)}" data-game-title="${escapeHtml(game.title)}">🚩 Reportar link quebrado</button>
          </div>
        </div>
        <span>• Os links acima direcionam para as fontes externas/oficiais cadastradas. O MP GAME HUB não hospeda APKs nem arquivos protegidos (ROMs/OBB/DATA).</span>
        <span>• Links externos, espelhos e encurtadores são sempre sinalizados. Não afirmamos que um arquivo é seguro sem verificação explícita — confira sempre a procedência antes de instalar.</span>
      </div>
    </section>
  `;
}

function getDownloadDistType(dl) {
  const url = (dl.url || "").toLowerCase();
  if (url.includes("github.com") && url.includes("releases")) return "Download direto autorizado (GitHub Releases)";
  if (url.includes("github.com")) return "Repositório de código";
  if (url.includes("store.steampowered.com") || url.includes("gog.com")) return "Página de distribuição (Arquivos originais)";
  return "Página oficial do projeto";
}

function getRelatedGames(game, allGames) {
  const gameGenres = new Set(game.genres || [game.genre]);
  return allGames
    .filter((other) => other.id !== game.id)
    .map((other) => {
      let score = 0;
      if (other.platformFamily === game.platformFamily) score += 3;
      if (other.author === game.author) score += 3;
      if (other.portType === game.portType) score += 2;
      (other.genres || [other.genre]).forEach((g) => {
        if (gameGenres.has(g)) score += 2;
      });
      return { game: other, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map((item) => item.game);
}

export function renderGameDetailPage({
  game,
  allGames,
  isFavorite,
  previousSectionLabel,
  currentUser,
  selectedDevice,
  hubTests = [],
  hubConfigs = [],
  hubReviews = [],
}) {
  const status = game.status || game.projectStatus || "Disponível";
  const statusDot = getStatusDot(status);
  const compat = getCompatRatingLabel(game.compatibility);
  const localBenchmarks = getBenchmarksForGame(game.id);
  const localReviews = getReviewsForGame(game.id);
  const reviews = hubReviews.length ? hubReviews : localReviews;
  const related = getRelatedGames(game, allGames);

  const avgRating = reviews.length
    ? (reviews.reduce((sum, r) => sum + Number(r.rating || 0), 0) / reviews.length).toFixed(1)
    : null;

  const coverUrl = getGameCover(game);
  const bannerUrl = getGameBanner(game);
  const logoUrl = game.media?.logo?.url || null;
  const mediaShots = Array.isArray(game.media?.screenshots) ? game.media.screenshots : [];
  const mediaVideos = Array.isArray(game.media?.videos) ? game.media.videos : [];
  const completenessStatus = game.media?.status || "partial";
  const completenessBadge =
    completenessStatus === "complete"
      ? `<span class="badge badge--ok">✓ Ficha completa</span>`
      : completenessStatus === "minimal"
      ? `<span class="badge badge--warn">⚠ Ficha em construção (mídia mínima)</span>`
      : `<span class="badge">Mídia parcial</span>`;

  const galleryItems = [
    ...(mediaShots.length
      ? mediaShots.map((s, i) => ({
          src: s.url,
          caption: `Screenshot ${i + 1} — ${game.title}`,
          source: s.source || "Fonte oficial",
        }))
      : [
          { src: coverUrl, caption: `Capa — ${game.title}`, source: game.media?.cover?.source || "Catálogo" },
          ...(Array.isArray(game.gallery) ? game.gallery : []),
        ]),
  ].filter((item) => item.src);

  const reqMin = game.requirements?.min || {};
  const reqRec = game.requirements?.rec || {};
  const na = "Informação não fornecida";
  const cfg = game.recommendedConfig || null;

  const isPlayable = status === "Disponível" || status === "Beta";
  const isTesting = status === "Beta" || status === "Experimental" || status === "Em desenvolvimento";
  const devOriginal = Array.isArray(game.developers) && game.developers.length ? game.developers.join(", ") : null;

  return `
    <div class="container">
      <!-- Breadcrumb -->
      <div class="detail-breadcrumb">
        <button type="button" class="btn btn-secondary btn-sm" id="detail-back-btn">
          ← Voltar para ${escapeHtml(previousSectionLabel)}
        </button>
        <div class="detail-breadcrumb__trail">
          <button type="button" data-nav="inicio">Início</button>
          <span>/</span>
          <button type="button" data-nav="explorar">Jogos</button>
          <span>/</span>
          <span style="color:var(--text-primary);font-weight:600;">${escapeHtml(game.title)}</span>
        </div>
      </div>

      <!-- 1. HERO — BANNER CINEMATOGRÁFICO & LOGO -->
      <section class="detail-hero" aria-label="Apresentação do jogo">
        <img class="detail-hero__bg" src="${escapeHtml(bannerUrl)}" alt="" onerror="this.src='assets/covers/neutral-port.svg'" />
        <div class="detail-hero__scrim" aria-hidden="true"></div>

        <div class="detail-hero__inner">
          <img class="detail-hero__cover" src="${escapeHtml(game.media?.poster?.url || coverUrl)}" alt="Capa de ${escapeHtml(game.title)}" onerror="this.src='assets/covers/neutral-port.svg'" />
          <div class="detail-hero__info">
            <div class="detail-hero__badges">
              ${renderReleaseKindBadge(game)}
              <span class="badge badge--purple">${escapeHtml(game.portType || "Port Android")}</span>
              <span class="badge">${escapeHtml(game.platform || game.origin)}</span>
              ${renderCompatBadge(game.compatibility)}
              ${renderStatusIndicator(status, statusDot)}
              ${completenessBadge}
            </div>

            ${logoUrl ? `<img class="detail-hero__logo" src="${escapeHtml(logoUrl)}" alt="${escapeHtml(game.title)}" />` : ""}
            <h1 class="detail-hero__title">${escapeHtml(game.title)}</h1>
            ${
              game.originalTitle && game.originalTitle !== game.title
                ? `<div class="detail-hero__original">Título original: <strong>${escapeHtml(game.originalTitle)}</strong></div>`
                : ""
            }

            <div class="detail-hero__meta">
              <span>🏷️ ${escapeHtml(game.genre)}</span>
              ${devOriginal ? `<span>🏢 ${escapeHtml(devOriginal)}</span>` : ""}
              <span>👨‍💻 Port: ${escapeHtml(game.author)}</span>
              <span>⚙️ ${escapeHtml(game.engine)}</span>
              <span>📦 ${escapeHtml(game.size || "Tamanho variável")}</span>
            </div>

            <p class="detail-hero__desc">${escapeHtml(game.media?.officialDescription || game.summary)}</p>
            ${
              game.media?.cover?.source
                ? `<div style="font-size:0.74rem;color:var(--text-muted);margin-bottom:10px;">Fonte da arte: ${escapeHtml(game.media.cover.source)}</div>`
                : ""
            }

            <div class="detail-hero__actions">
              <button type="button" class="btn btn-primary btn-lg" id="detail-go-downloads">
                VER VERSÕES &amp; LINKS OFICIAIS
              </button>
              <button
                type="button"
                class="btn ${isFavorite ? "btn-compat" : "btn-secondary"} btn-lg"
                id="detail-fav-btn"
                data-toggle-fav="${escapeHtml(game.id)}"
              >
                ${isFavorite ? "★ NOS FAVORITOS" : "☆ FAVORITAR"}
              </button>
              <button type="button" class="btn btn-ghost btn-lg" id="detail-share-btn">
                🔗 COMPARTILHAR
              </button>
            </div>
          </div>
        </div>
      </section>

      <!-- CORPO PRINCIPAL EM 2 COLUNAS -->
      <div class="detail-body-grid">
        <div class="detail-main-col">
          <!-- 2. GALERIA DE IMAGENS & GAMEPLAY -->
          <section class="detail-card" id="sec-gallery" aria-labelledby="sec-gallery-title">
            <div class="detail-card__head">
              <h2 class="detail-card__title" id="sec-gallery-title">🖼️ Galeria &amp; Screenshots</h2>
              <span class="badge">${galleryItems.length} imagem(ns)</span>
            </div>
            <div class="gallery-grid">
              ${galleryItems
                .map(
                  (item, idx) => `
                <button
                  type="button"
                  class="gallery-thumb"
                  data-lightbox-idx="${idx}"
                  aria-label="Ampliar ${escapeHtml(item.caption)}"
                >
                  <img src="${escapeHtml(item.src)}" alt="${escapeHtml(item.caption)}" loading="lazy" onerror="this.src='assets/covers/neutral-port.svg'" />
                  <span class="gallery-thumb__label">🔍 Ampliar</span>
                  ${item.source ? `<span class="gallery-thumb__source">${escapeHtml(item.source)}</span>` : ""}
                </button>
              `
                )
                .join("")}
            </div>
          </section>

          <!-- 2B. VÍDEOS DEMONSTRATIVOS -->
          ${
            mediaVideos.length
              ? `
          <section class="detail-card" aria-labelledby="sec-videos-title">
            <div class="detail-card__head">
              <h2 class="detail-card__title" id="sec-videos-title">🎬 Vídeos Demonstrativos</h2>
              <span class="badge">${mediaVideos.length} vídeo(s)</span>
            </div>
            <div class="video-grid">
              ${mediaVideos
                .map((v) => {
                  const player =
                    v.provider === "steam"
                      ? `<video controls preload="none" poster="${escapeHtml(v.poster || "")}" src="${escapeHtml(v.url)}"></video>`
                      : v.provider === "youtube"
                      ? `<iframe src="${escapeHtml(v.url)}" title="${escapeHtml(v.title)}" loading="lazy" allow="accelerometer; encrypted-media; picture-in-picture" allowfullscreen></iframe>`
                      : `<div style="padding:18px;"><a class="btn btn-secondary btn-sm" href="${escapeHtml(v.watchUrl || v.url)}" target="_blank" rel="noopener noreferrer">Abrir vídeo externo ↗</a></div>`;
                  return `
                  <div class="video-card">
                    ${player}
                    <div class="video-card__foot">
                      <strong>${escapeHtml(v.title || "Vídeo")}</strong>
                      <span>${escapeHtml(v.source || "")}</span>
                    </div>
                  </div>
                `;
                })
                .join("")}
            </div>
          </section>
          `
              : ""
          }

          <!-- 4. STATUS DO PROJETO -->
          <section class="detail-card" aria-labelledby="sec-status-title">
            <div class="detail-card__head">
              <h2 class="detail-card__title" id="sec-status-title">🚦 Status do Projeto</h2>
              ${renderStatusIndicator(status, statusDot)}
            </div>
            <div class="status-checklist">
              <div class="status-check-item">
                <span style="color:var(--text-secondary);">Possui versão jogável?</span>
                <strong>${isPlayable ? "✅ Sim — versão jogável publicada" : "⏳ Ainda em fase experimental"}</strong>
              </div>
              <div class="status-check-item">
                <span style="color:var(--text-secondary);">Fase atual</span>
                <strong>${isTesting ? "🧪 Em fase de testes / atualizações ativas" : "🚀 Estável / Disponível"}</strong>
              </div>
              <div class="status-check-item">
                <span style="color:var(--text-secondary);">Versão pública</span>
                <strong>${escapeHtml(game.distributionType || "Disponível via fonte oficial")}</strong>
              </div>
              <div class="status-check-item">
                <span style="color:var(--text-secondary);">Arquivos originais (Data / ROM)</span>
                <strong>${game.requiresFiles ? "📁 Depende dos arquivos originais do jogo" : "📦 Não depende (pronto para jogar)"}</strong>
              </div>
            </div>
          </section>

          <!-- 8. CENTRAL DE DOWNLOADS -->
          ${renderDownloadCenter(game)}

          <!-- 10. COMO INSTALAR -->
          <section class="detail-card" id="sec-install" aria-labelledby="sec-install-title">
            <div class="detail-card__head">
              <h2 class="detail-card__title" id="sec-install-title">🛠️ COMO INSTALAR</h2>
              <span class="badge">${escapeHtml(game.portType || "Port Android")}</span>
            </div>

            ${
              game.requiresFiles
                ? `
              <div class="alert alert--warning">
                <div class="alert__content">
                  <span class="alert__title">Aviso importante sobre arquivos originais</span>
                  <span>Este projeto é um port/recomp nativo. O APK contém apenas a engine; você deve utilizar os arquivos de dados (Data/ROM) da sua própria cópia original do jogo.</span>
                </div>
              </div>
            `
                : ""
            }

            <ol class="tutorial-list">
              ${(game.tutorial || ["Baixe e instale a versão mais recente na fonte oficial."])
                .map((step) => `<li>${escapeHtml(step)}</li>`)
                .join("")}
            </ol>

            <details class="hub-details" style="margin-top:12px;">
              <summary>📖 Guia Rápido por Formato (APK, XAPK/APKS, OBB/DATA no Android 11–15) <span>▾</span></summary>
              <div style="font-size:0.82rem;color:var(--text-secondary);display:flex;flex-direction:column;gap:8px;line-height:1.5;">
                <div><strong>• APK padrão:</strong> toque no arquivo baixado, autorize "Instalar apps desconhecidos" para o gerenciador usado e conclua a instalação.</div>
                <div><strong>• XAPK / APKS (Split APK):</strong> utilize um instalador de pacotes divididos confiável (como SAI ou instalador open-source equivalente) para instalar todos os módulos juntos.</div>
                <div><strong>• Arquivos OBB / DATA (Android 11–15):</strong> copie os arquivos da sua cópia original para a pasta indicada pelo port (normalmente <code>Android/data/nome.do.pacote/</code> ou pasta dedicada no armazenamento interno, conforme o README do desenvolvedor).</div>
              </div>
            </details>
          </section>

          <!-- 7. REQUISITOS DO SISTEMA -->
          <section class="detail-card" aria-labelledby="sec-req-title">
            <div class="detail-card__head">
              <h2 class="detail-card__title" id="sec-req-title">📋 Requisitos do Sistema</h2>
            </div>
            <div class="req-columns">
              <div class="req-box">
                <div class="req-box__title">Requisitos Mínimos</div>
                <ul class="req-list">
                  <li><span>Android</span><strong>${escapeHtml(reqMin.android || na)}</strong></li>
                  <li><span>Processador</span><strong>${escapeHtml(reqMin.cpu || na)}</strong></li>
                  <li><span>GPU</span><strong>${escapeHtml(reqMin.gpu || na)}</strong></li>
                  <li><span>RAM</span><strong>${escapeHtml(reqMin.ram || na)}</strong></li>
                  <li><span>Armazenamento</span><strong>${escapeHtml(reqMin.storage || na)}</strong></li>
                </ul>
              </div>
              <div class="req-box">
                <div class="req-box__title">Requisitos Recomendados</div>
                <ul class="req-list">
                  <li><span>Android</span><strong>${escapeHtml(reqRec.android || na)}</strong></li>
                  <li><span>Processador</span><strong>${escapeHtml(reqRec.cpu || na)}</strong></li>
                  <li><span>GPU</span><strong>${escapeHtml(reqRec.gpu || na)}</strong></li>
                  <li><span>RAM</span><strong>${escapeHtml(reqRec.ram || na)}</strong></li>
                  <li><span>Armazenamento</span><strong>${escapeHtml(reqRec.storage || na)}</strong></li>
                </ul>
              </div>
            </div>
          </section>

          <!-- 11. CONFIGURAÇÕES RECOMENDADAS -->
          <section class="detail-card" aria-labelledby="sec-opt-title">
            <div class="detail-card__head">
              <h2 class="detail-card__title" id="sec-opt-title">⚙️ CONFIGURAÇÕES RECOMENDADAS</h2>
              ${
                selectedDevice
                  ? `<span class="badge badge--purple">📱 ${escapeHtml(selectedDevice.name)}</span>`
                  : ""
              }
            </div>
            ${
              cfg
                ? `
              <div class="info-kv-grid">
                <div class="info-kv"><span class="info-kv__label">Resolução</span><span class="info-kv__value">${escapeHtml(cfg.resolution)}</span></div>
                <div class="info-kv"><span class="info-kv__label">Qualidade gráfica</span><span class="info-kv__value">${escapeHtml(cfg.quality)}</span></div>
                <div class="info-kv"><span class="info-kv__label">FPS alvo</span><span class="info-kv__value">${escapeHtml(cfg.fps)}</span></div>
                <div class="info-kv"><span class="info-kv__label">Driver gráfico</span><span class="info-kv__value">${escapeHtml(cfg.driver)}</span></div>
                <div class="info-kv"><span class="info-kv__label">Ajustes para Mali</span><span class="info-kv__value">${escapeHtml(cfg.maliTips)}</span></div>
                <div class="info-kv"><span class="info-kv__label">Ajustes para Adreno</span><span class="info-kv__value">${escapeHtml(cfg.adrenoTips)}</span></div>
              </div>
            `
                : `<p style="color:var(--text-secondary);font-size:var(--text-sm);">Informação não fornecida para este título.</p>`
            }
          </section>

          <!-- 6. GAME TEST LAB + CONFIGURAÇÕES TESTADAS (BANCO REAL) -->
          <section class="detail-card" id="sec-lab" aria-labelledby="sec-bench-title">
            <div class="detail-card__head">
              <div>
                <h2 class="detail-card__title" id="sec-bench-title">🧪 Game Test Lab &amp; Configurações Testadas</h2>
                <span style="font-size:0.8rem;color:var(--text-secondary);">
                  ${hubTests.length} teste(s) no servidor • ${hubConfigs.length} configuração(ões) compartilhada(s)
                </span>
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <button type="button" class="btn btn-primary btn-sm" data-open-lab-game="${escapeHtml(game.id)}">
                  + Enviar teste no Lab
                </button>
                <button type="button" class="btn btn-secondary btn-sm" data-open-config-game="${escapeHtml(game.id)}">
                  + Compartilhar config
                </button>
              </div>
            </div>

            ${
              hubTests.length === 0 && localBenchmarks.length === 0
                ? renderEmptyState({
                    icon: "🧪",
                    title: "Nenhum teste real registrado para este jogo ainda",
                    description:
                      "Não apresentamos estimativas como testes reais. Envie o primeiro teste no Game Test Lab com seu smartphone, driver e FPS observado!",
                    statusLabel: "Sem dados fictícios",
                    statusVariant: "purple",
                  })
                : `
              <div class="community-list">
                ${hubTests
                  .map((t) => {
                    const bucket = performanceBucket(t.fpsAvg);
                    return `
                  <article class="community-item">
                    <div class="community-item__head">
                      <strong>📱 ${escapeHtml(t.brand)} ${escapeHtml(t.model)} ${t.ramGb ? `(${t.ramGb} GB)` : ""}</strong>
                      <span>Por ${escapeHtml(t.author)} • ${escapeHtml(formatDatePtBr((t.createdAt || "").slice(0, 10)))}</span>
                    </div>
                    <div class="community-item__metrics">
                      <span class="badge ${t.verification === "proven" ? "badge--ok" : "badge--purple"}">${escapeHtml(VERIFICATION_LABELS[t.verification] || t.verification)}</span>
                      <span class="fps-pill fps-pill--${bucket}">${t.fpsAvg} FPS médio${t.fpsMin != null ? ` (mín ${t.fpsMin})` : ""}${t.fpsMax != null ? ` (máx ${t.fpsMax})` : ""}</span>
                      <span class="badge">${escapeHtml(t.appName)}${t.appVersion ? ` ${escapeHtml(t.appVersion)}` : ""}</span>
                      <span class="badge">${escapeHtml(t.gpu)}</span>
                      ${t.driver ? `<span class="badge">Driver: ${escapeHtml(t.driver)}</span>` : ""}
                      ${t.dxWrapper ? `<span class="badge">${escapeHtml(t.dxWrapper)}</span>` : ""}
                      <span class="badge">${escapeHtml(t.resolution)} • ${escapeHtml(STABILITY_LABELS[t.stability] || t.stability)}</span>
                    </div>
                    ${t.notes ? `<p style="font-size:0.85rem;color:var(--text-secondary);">${escapeHtml(t.notes)}</p>` : ""}
                  </article>
                `;
                  })
                  .join("")}
              </div>
            `
            }

            ${
              hubConfigs.length
                ? `
              <div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--border-subtle);">
                <h3 style="font-size:0.95rem;margin-bottom:10px;">⚙️ Configurações Testadas pela Comunidade</h3>
                <div class="community-list">
                  ${hubConfigs
                    .map(
                      (c) => `
                    <article class="community-item">
                      <div class="community-item__head">
                        <strong>${escapeHtml(c.appName)} ${escapeHtml(c.appVersion || "")} — ${escapeHtml(c.brand)} ${escapeHtml(c.model)}</strong>
                        <span>${c.fps ? `${c.fps} FPS • ` : ""}👍 ${c.stats?.worked || 0} / 👎 ${c.stats?.failed || 0}</span>
                      </div>
                      <div class="community-item__metrics">
                        <span class="badge">${escapeHtml(c.gpu)}</span>
                        ${c.driver ? `<span class="badge">Driver: ${escapeHtml(c.driver)}</span>` : ""}
                        ${c.dxWrapper ? `<span class="badge">DX: ${escapeHtml(c.dxWrapper)}</span>` : ""}
                        ${c.box64Preset ? `<span class="badge">Box64: ${escapeHtml(c.box64Preset)}</span>` : ""}
                        <span class="badge">${escapeHtml(c.resolution)}</span>
                      </div>
                      <pre class="hub-code-box">${escapeHtml(c.settings)}</pre>
                    </article>
                  `
                    )
                    .join("")}
                </div>
              </div>
            `
                : ""
            }
          </section>

          <!-- 12. AVALIAÇÕES E COMENTÁRIOS -->
          <section class="detail-card" aria-labelledby="sec-reviews-title">
            <div class="detail-card__head">
              <div>
                <h2 class="detail-card__title" id="sec-reviews-title">⭐ Avaliações e Comentários</h2>
                <span style="font-size:0.8rem;color:var(--text-secondary);">
                  ${avgRating ? `Nota média: ${avgRating} / 5 (${reviews.length} avaliação(ões))` : "Sem avaliações publicadas ainda"}
                </span>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" id="toggle-review-form-btn">
                + Escrever avaliação
              </button>
            </div>

            <div id="review-form-slot" class="hidden">
              ${
                currentUser
                  ? `
                <form class="community-form" id="review-form">
                  <label class="field-label">Nota (1 a 5)
                    <select class="text-input" name="rating">
                      <option value="5">★★★★★ (5 — Excelente)</option>
                      <option value="4">★★★★☆ (4 — Muito bom)</option>
                      <option value="3">★★★☆☆ (3 — Bom)</option>
                      <option value="2">★★☆☆☆ (2 — Regular)</option>
                      <option value="1">★☆☆☆☆ (1 — Ruim)</option>
                    </select>
                  </label>
                  <label class="field-label">Aparelho utilizado
                    <input class="text-input" name="device" value="${escapeHtml(selectedDevice?.name || "")}" placeholder="Ex: Galaxy A55" required />
                  </label>
                  <label class="field-label community-form__full">Comentário
                    <textarea class="textarea-input" name="comment" placeholder="Conte sua experiência jogando no Android..." required></textarea>
                  </label>
                  <div id="review-form-error" class="community-form__full"></div>
                  <div class="community-form__full" style="display:flex;justify-content:flex-end;">
                    <button type="submit" class="btn btn-primary btn-sm">Publicar avaliação</button>
                  </div>
                </form>
              `
                  : `
                <div class="alert alert--warning">
                  <div class="alert__content">
                    <span class="alert__title">Autenticação obrigatória para avaliar</span>
                    <span>Faça login local para publicar uma avaliação (1 avaliação por usuário para evitar spam).</span>
                  </div>
                  <button type="button" class="btn btn-primary btn-sm" data-open-auth>Entrar</button>
                </div>
              `
              }
            </div>

            ${
              reviews.length === 0
                ? `<p style="color:var(--text-secondary);font-size:var(--text-sm);">Nenhuma avaliação registrada ainda. Seja o primeiro a avaliar este jogo!</p>`
                : `
              <div class="community-list">
                ${reviews
                  .map(
                    (r) => `
                  <article class="community-item">
                    <div class="community-item__head">
                      <strong>${escapeHtml(r.author)} • 📱 ${escapeHtml(r.device)}</strong>
                      <span>${"★".repeat(Number(r.rating))}${"☆".repeat(5 - Number(r.rating))} • ${escapeHtml(formatDatePtBr(r.date))}</span>
                    </div>
                    <p style="font-size:0.88rem;color:var(--text-secondary);">${escapeHtml(r.comment)}</p>
                    <div style="display:flex;justify-content:flex-end;">
                      ${
                        r.reported
                          ? `<span class="badge">🚩 Denúncia registrada</span>`
                          : `<button type="button" class="btn btn-ghost btn-sm" data-report-review="${escapeHtml(r.id)}">🚩 Denunciar</button>`
                      }
                    </div>
                  </article>
                `
                  )
                  .join("")}
              </div>
            `
            }
          </section>
        </div>

        <!-- COLUNA LATERAL (3. INFORMAÇÕES, 5. COMPATIBILIDADE, 9. HISTÓRICO, 14. FONTES) -->
        <aside class="detail-side-col">
          <!-- 5. COMPATIBILIDADE ANDROID -->
          <section class="detail-card compat-highlight" id="sec-compat" aria-labelledby="sec-compat-title">
            <div class="detail-card__head">
              <h2 class="detail-card__title" id="sec-compat-title">🤖 Compatibilidade Android</h2>
              <span class="compat-badge compat-badge--${compat.cls}">
                <span class="status-dot status-dot--${compat.dot}"></span>
                ${compat.label}
              </span>
            </div>
            <div class="badge" style="align-self:flex-start;">
              ${
                hubTests.some((t) => t.verification === "proven")
                  ? "✅ Confirmada por teste comprovado no Game Test Lab"
                  : hubTests.length > 0
                  ? "👥 Relatada pela comunidade no Game Test Lab"
                  : "📐 Estimativa técnica (aguardando testes reais)"
              }
            </div>
            <div class="info-kv-grid">
              <div class="info-kv"><span class="info-kv__label">Android mínimo</span><span class="info-kv__value">${escapeHtml(game.androidMin || na)}</span></div>
              <div class="info-kv"><span class="info-kv__label">Arquitetura</span><span class="info-kv__value">${escapeHtml(game.architecture || "ARM64-v8a")}</span></div>
              <div class="info-kv"><span class="info-kv__label">RAM recomendada</span><span class="info-kv__value">${escapeHtml(reqRec.ram || na)}</span></div>
              <div class="info-kv"><span class="info-kv__label">Espaço necessário</span><span class="info-kv__value">${escapeHtml(game.size || na)}</span></div>
              <div class="info-kv"><span class="info-kv__label">GPU Adreno</span><span class="info-kv__value">${escapeHtml(game.adrenoCompat || "Boa")}</span></div>
              <div class="info-kv"><span class="info-kv__label">GPU Mali</span><span class="info-kv__value">${escapeHtml(game.maliCompat || "Boa")}</span></div>
            </div>
          </section>

          <!-- 3. INFORMAÇÕES DO JOGO -->
          <section class="detail-card" aria-labelledby="sec-info-title">
            <div class="detail-card__head">
              <h2 class="detail-card__title" id="sec-info-title">ℹ️ Informações do Jogo</h2>
            </div>
            <div class="info-kv-grid">
              <div class="info-kv"><span class="info-kv__label">Desenvolvedor (Port)</span><span class="info-kv__value">${escapeHtml(game.author)}</span></div>
              <div class="info-kv"><span class="info-kv__label">Plataforma original</span><span class="info-kv__value">${escapeHtml(game.platform || game.origin)}</span></div>
              <div class="info-kv"><span class="info-kv__label">Gênero</span><span class="info-kv__value">${escapeHtml(game.genre)}</span></div>
              <div class="info-kv"><span class="info-kv__label">Categoria</span><span class="info-kv__value">${escapeHtml(game.portType || "Port Android")}</span></div>
              <div class="info-kv"><span class="info-kv__label">Modo</span><span class="info-kv__value">${escapeHtml(game.playMode || "Offline")}</span></div>
              <div class="info-kv"><span class="info-kv__label">Última atualização</span><span class="info-kv__value">${escapeHtml(formatDatePtBr(game.updatedAt))}</span></div>
              <div class="info-kv" style="grid-column:1 / -1;"><span class="info-kv__label">Idiomas</span><span class="info-kv__value">${escapeHtml(game.languages || na)}</span></div>
            </div>
          </section>

          <!-- 9. HISTÓRICO DE VERSÕES -->
          <section class="detail-card" aria-labelledby="sec-history-title">
            <div class="detail-card__head">
              <h2 class="detail-card__title" id="sec-history-title">🕒 Histórico de Versões</h2>
            </div>
            <div class="version-timeline">
              ${(game.versionHistory || [{ version: game.version, date: game.updatedAt, notes: "Versão atual catalogada." }])
                .map(
                  (h) => `
                <div class="timeline-entry">
                  <div class="timeline-entry__head">
                    <span>v${escapeHtml(h.version)}</span>
                    <span class="timeline-entry__date">• ${escapeHtml(formatDatePtBr(h.date))}</span>
                  </div>
                  <p class="timeline-entry__notes">${escapeHtml(h.notes)}</p>
                </div>
              `
                )
                .join("")}
            </div>
          </section>

          <!-- 14. FONTES DO PROJETO -->
          <section class="detail-card" aria-labelledby="sec-sources-title">
            <div class="detail-card__head">
              <h2 class="detail-card__title" id="sec-sources-title">🔍 FONTES DO PROJETO</h2>
            </div>
            ${renderSourcesList(game)}
          </section>
        </aside>
      </div>

      <!-- 13. VOCÊ TAMBÉM PODE GOSTAR (JOGOS RELACIONADOS) -->
      <section style="margin-top:36px;" aria-labelledby="sec-related-title">
        <div class="home-section__header">
          <div>
            <div class="home-section__eyebrow">✦ Recomendações por Similaridade</div>
            <h2 class="home-section__title" id="sec-related-title">VOCÊ TAMBÉM PODE GOSTAR</h2>
          </div>
        </div>
        <div class="related-grid">
          ${related.map(renderPortCard).join("")}
        </div>
      </section>
    </div>
  `;
}
