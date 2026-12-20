/* ==========================================================================
   REUSABLE UI COMPONENT FACTORY
   Projeto: MP Ports — Android Game Hub (Etapa 01)
   ========================================================================== */

export function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function formatDatePtBr(isoDate) {
  if (!isoDate) return "Recente";
  const parts = String(isoDate).split("-");
  if (parts.length !== 3) return isoDate;
  const months = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const m = months[Number(parts[1]) - 1] || parts[1];
  return `${parts[2]} ${m} ${parts[0]}`;
}

export function getGameCover(game) {
  return game?.media?.cover?.url || game?.cover || "assets/covers/neutral-port.svg";
}

export function getGameBanner(game) {
  return game?.media?.banner?.url || game?.media?.cover?.url || game?.cover || "assets/covers/neutral-port.svg";
}

export function getReleaseKindInfo(game) {
  if (game?.releaseKind === "official") return { label: "Oficial", cls: "badge--ok", isOfficial: true };
  if (game?.releaseKind === "unofficial") return { label: "Port Comunitário", cls: "badge--purple", isOfficial: false };
  const text = `${game?.portType || ""} ${game?.distributionType || ""} ${game?.author || ""}`.toLowerCase();
  const isCommunity = /port|recomp|decomp|comunidade|github|unofficial|open-source|builder/.test(text);
  return isCommunity
    ? { label: "Port Comunitário", cls: "badge--purple", isOfficial: false }
    : { label: "Oficial", cls: "badge--ok", isOfficial: true };
}

export function renderReleaseKindBadge(game) {
  const info = getReleaseKindInfo(game);
  return `<span class="badge ${info.cls}">${info.isOfficial ? "✓ " : "👥 "}${escapeHtml(info.label)}</span>`;
}

export function renderWeeklyCard(game) {
  const tag = game.weeklyTag || "Destaque";
  const cover = getGameCover(game);
  return `
    <button class="weekly-card" type="button" data-open-game="${escapeHtml(game.id)}">
      <div class="weekly-card__media">
        <img class="weekly-card__img" src="${escapeHtml(cover)}" alt="Capa de ${escapeHtml(game.title)}" loading="lazy" onerror="this.src='assets/covers/neutral-port.svg'" />
        <span class="weekly-card__tag">${escapeHtml(tag)}</span>
      </div>
      <div class="weekly-card__body">
        <h3 class="weekly-card__title">${escapeHtml(game.title)}</h3>
        <div class="weekly-card__meta">
          ${escapeHtml(game.genre)} • ${escapeHtml(game.platform || game.origin)}
        </div>
        <div style="margin-top:auto;">
          ${renderCompatBadge(game.compatibility)}
        </div>
      </div>
    </button>
  `;
}

export function renderPortCard(game) {
  const statusVariant = (game.projectStatus || "").toLowerCase().includes("beta") ? "warn" : "ok";
  const cover = getGameCover(game);
  const shots = game.media?.screenshots?.length || game.gallery?.length || 0;
  const videos = game.media?.videos?.length || 0;
  return `
    <article class="port-card">
      <div class="port-card__media" style="position:relative;">
        <img class="port-card__img" src="${escapeHtml(cover)}" alt="Capa de ${escapeHtml(game.title)}" loading="lazy" onerror="this.src='assets/covers/neutral-port.svg'" />
        ${
          shots || videos
            ? `<div class="game-card__media-badges"><span class="badge" style="background:rgba(16,17,22,0.82);">${shots ? `📷 ${shots}` : ""}${shots && videos ? " • " : ""}${videos ? `🎬 ${videos}` : ""}</span></div>`
            : ""
        }
      </div>
      <div class="port-card__body">
        <div class="port-card__row">
          <span class="badge">${escapeHtml(game.platform || game.origin)}</span>
          ${renderStatusIndicator(game.projectStatus || "Disponível", statusVariant)}
        </div>
        <h3 class="game-card__title">${escapeHtml(game.title)}</h3>
        <div class="port-card__row">
          ${renderCompatBadge(game.compatibility)}
          <span class="game-card__meta">${escapeHtml(game.portType || "Port")}</span>
        </div>
        <div class="game-card__actions-2">
          <button class="btn btn-primary btn-sm" type="button" data-open-game="${escapeHtml(game.id)}">
            EXPLORAR JOGO
          </button>
          <div class="game-card__actions-2-sub">
            <button class="btn btn-secondary btn-sm" type="button" data-open-game="${escapeHtml(game.id)}" data-scroll-sec="sec-gallery">
              VER GAMEPLAY
            </button>
            <button class="btn btn-ghost btn-sm" type="button" data-open-game="${escapeHtml(game.id)}" data-scroll-sec="sec-compat">
              VER COMPATIBILIDADE
            </button>
          </div>
        </div>
      </div>
    </article>
  `;
}

export function renderRecentCard(game) {
  const devVariant =
    (game.devState || "").toLowerCase() === "experimental"
      ? "error"
      : (game.devState || "").toLowerCase() === "ativo"
      ? "purple"
      : "ok";

  return `
    <button class="recent-card" type="button" data-open-game="${escapeHtml(game.id)}">
      <img class="recent-card__thumb" src="${escapeHtml(game.cover)}" alt="Capa de ${escapeHtml(game.title)}" loading="lazy" />
      <div class="recent-card__info">
        <span class="recent-card__date">${escapeHtml(formatDatePtBr(game.updatedAt))}</span>
        <h3 class="recent-card__title">${escapeHtml(game.title)}</h3>
        <div class="recent-card__meta">
          <span>${escapeHtml(game.portType || "Port")}</span>
          ${game.version ? `<span>• v${escapeHtml(game.version)}</span>` : ""}
        </div>
        <div>
          ${renderStatusIndicator(game.devState || "Estável", devVariant)}
        </div>
      </div>
    </button>
  `;
}

export function getCompatibilityInfo(level) {
  const normalized = (level || "otima").toLowerCase();
  if (normalized === "experimental") {
    return { label: "Experimental", modifier: "experimental", dot: "error" };
  }
  if (normalized === "boa") {
    return { label: "Compatibilidade Boa", modifier: "boa", dot: "warn" };
  }
  return { label: "Compatibilidade Ótima", modifier: "otima", dot: "ok" };
}

export function renderCompatBadge(level) {
  const info = getCompatibilityInfo(level);
  return `
    <span class="compat-badge compat-badge--${info.modifier}">
      <span class="status-dot status-dot--${info.dot}" aria-hidden="true"></span>
      ${escapeHtml(info.label)}
    </span>
  `;
}

export function renderStatusIndicator(label, variant = "ok") {
  return `
    <span class="status-indicator">
      <span class="status-dot status-dot--${escapeHtml(variant)}" aria-hidden="true"></span>
      ${escapeHtml(label)}
    </span>
  `;
}

export function renderStatCard({ label, value, hint, statusVariant = "purple" }) {
  return `
    <div class="stat-card">
      <div class="stat-card__top">
        <span>${escapeHtml(label)}</span>
        <span class="status-dot status-dot--${escapeHtml(statusVariant)}" aria-hidden="true"></span>
      </div>
      <div class="stat-card__value">${escapeHtml(value)}</div>
      <div class="stat-card__hint">${escapeHtml(hint)}</div>
    </div>
  `;
}

export function getPrimaryDownload(game) {
  if (!Array.isArray(game.downloads) || game.downloads.length === 0) return null;
  return game.downloads.find((d) => d.type === "apk" || d.primary) || game.downloads[0];
}

export function renderGameCard(game, isFavorite = false, showQuickInfo = false) {
  const platformLabel = game.platform || game.origin || "Android";
  const portLabel = game.portType || "Port";
  const versionLabel = game.version ? `v${game.version}` : "Versão atual";
  const cover = getGameCover(game);
  const shots = game.media?.screenshots?.length || game.gallery?.length || 0;
  const videos = game.media?.videos?.length || 0;
  const devLabel = (game.developers && game.developers[0]) || game.author || "Comunidade";
  const hasDirectApk = Boolean(
    game.hasDirectApk ||
    (Array.isArray(game.downloads) && game.downloads.some((d) => d.available !== false && (/\.apk(\?|$)/i.test(String(d.url || "")) || /\/releases\/download\//i.test(String(d.url || "")))))
  );
  const dateLabel = formatDatePtBr(game.updatedAt || game.date);

  const quickInfoHtml = showQuickInfo
    ? `
      <div class="quick-info-panel">
        <div><strong>Desenvolvedor:</strong> ${escapeHtml(devLabel)}</div>
        <div><strong>Tamanho:</strong> ${escapeHtml(game.size || "Não informado")}</div>
        <div><strong>Status:</strong> ${escapeHtml(game.status || game.projectStatus || "Disponível")}</div>
        <div><strong>GPUs:</strong> ${escapeHtml((game.gpus || ["Adreno", "Mali"]).join(", "))}</div>
        <div><strong>Atualizado:</strong> ${escapeHtml(formatDatePtBr(game.updatedAt))}</div>
      </div>
    `
    : "";

  return `
    <article class="game-card" data-game-id="${escapeHtml(game.id)}">
      <div class="game-card__media">
        <img
          class="game-card__img"
          src="${escapeHtml(cover)}"
          alt="Capa de ${escapeHtml(game.title)}"
          loading="lazy"
          onerror="this.src='assets/covers/neutral-port.svg'"
        />
        <div class="game-card__scrim" aria-hidden="true"></div>
        <div class="game-card__overlay-top">
          <div style="display:flex;gap:5px;flex-wrap:wrap;">
            ${game.isNew ? '<span class="badge badge-new">NOVO</span>' : ""}
            ${hasDirectApk ? '<span class="badge badge--ok" style="background:rgba(16,185,129,0.22);border-color:rgba(16,185,129,0.45);color:#6ee7b7;">⚡ APK Direto</span>' : ""}
            <span class="badge">${escapeHtml(platformLabel)}</span>
            ${renderReleaseKindBadge(game)}
          </div>
          <button
            class="game-card__fav ${isFavorite ? "is-saved" : ""}"
            type="button"
            data-toggle-fav="${escapeHtml(game.id)}"
            aria-label="${isFavorite ? "Remover dos favoritos" : "Salvar nos favoritos"}"
            aria-pressed="${isFavorite ? "true" : "false"}"
            title="${isFavorite ? "Salvo nos favoritos" : "Salvar nos favoritos"}"
          >
            ${isFavorite ? "★" : "☆"}
          </button>
        </div>
        <div class="game-card__media-badges">
          ${
            shots || videos
              ? `<span class="badge" style="background:rgba(16,17,22,0.82);">${shots ? `📷 ${shots}` : ""}${shots && videos ? " • " : ""}${videos ? `🎬 ${videos}` : ""}</span>`
              : "<span></span>"
          }
          ${
            game.media?.status === "complete"
              ? '<span class="badge badge--ok" style="background:rgba(16,17,22,0.86);">✓ Ficha completa</span>'
              : ""
          }
        </div>
      </div>

      <div class="game-card__body">
        <div class="game-card__header">
          <h3 class="game-card__title">${escapeHtml(game.title)}</h3>
          <div class="game-card__subtitle">
            <span>${escapeHtml(game.genre)}</span>
            <span aria-hidden="true">•</span>
            <span>${escapeHtml(devLabel)}</span>
            <span aria-hidden="true">•</span>
            <span>${escapeHtml(versionLabel)}</span>
          </div>
        </div>

        <div class="game-card__compat-row">
          ${renderCompatBadge(game.compatibility)}
          <span class="game-card__meta">📅 ${escapeHtml(dateLabel)}</span>
        </div>

        <p class="game-card__summary">${escapeHtml(game.summary)}</p>
        ${quickInfoHtml}

        <div class="game-card__actions-2">
          <button class="btn btn-primary btn-sm" type="button" data-open-game="${escapeHtml(game.id)}">
            EXPLORAR JOGO
          </button>
          <div class="game-card__actions-2-sub">
            <button class="btn btn-secondary btn-sm" type="button" data-open-game="${escapeHtml(game.id)}" data-scroll-sec="sec-gallery">
              VER GAMEPLAY
            </button>
            <button class="btn btn-ghost btn-sm" type="button" data-open-game="${escapeHtml(game.id)}" data-scroll-sec="sec-compat">
              VER COMPATIBILIDADE
            </button>
          </div>
        </div>
      </div>
    </article>
  `;
}

export function renderSourcesList(game) {
  const sources = Array.isArray(game.sources) && game.sources.length
    ? game.sources
    : [
        {
          name: game.author || "Fonte Oficial",
          url: game.repoUrl || (game.downloads?.[0]?.url ?? "#"),
          type: game.distributionType || "Repositório",
        },
      ];

  return `
    <div class="sources-list">
      ${sources
        .map(
          (src) => `
        <div class="source-item">
          <div class="source-item__meta">
            <span class="source-item__name">${escapeHtml(src.name)}</span>
            <span class="source-item__sub">
              ${escapeHtml(src.type || "Fonte")} • Desenvolvedor: ${escapeHtml(game.author || "Comunidade")} • Versão: ${escapeHtml(game.version || "—")}
            </span>
            <span class="source-item__sub">
              Distribuição: ${escapeHtml(game.distributionType || "Open-source")} • Última atualização: ${escapeHtml(formatDatePtBr(game.updatedAt))}
            </span>
          </div>
          <a
            class="btn btn-ghost btn-sm"
            href="${escapeHtml(src.url)}"
            target="_blank"
            rel="noopener noreferrer"
          >
            Abrir fonte ↗
          </a>
        </div>
      `
        )
        .join("")}
    </div>
  `;
}

export function renderSkeletonGrid(count = 6) {
  return Array.from({ length: count })
    .map(
      () => `
      <div class="skeleton-card" aria-hidden="true">
        <div class="skeleton skeleton-card__media"></div>
        <div class="skeleton-card__body">
          <div class="skeleton skeleton-line skeleton-line--title"></div>
          <div class="skeleton skeleton-line skeleton-line--short"></div>
          <div class="skeleton skeleton-line"></div>
          <div class="skeleton skeleton-btn"></div>
        </div>
      </div>
    `
    )
    .join("");
}

export function renderPagination(currentPage, totalPages) {
  if (totalPages <= 1) return "";

  const pages = Array.from({ length: totalPages }, (_, idx) => idx + 1);
  return `
    <button
      class="pagination__btn"
      type="button"
      data-page="${currentPage - 1}"
      ${currentPage <= 1 ? "disabled" : ""}
      aria-label="Página anterior"
    >
      ← Anterior
    </button>
    ${pages
      .map(
        (page) => `
      <button
        class="pagination__btn ${page === currentPage ? "is-active" : ""}"
        type="button"
        data-page="${page}"
        aria-current="${page === currentPage ? "page" : "false"}"
      >
        ${page}
      </button>
    `
      )
      .join("")}
    <button
      class="pagination__btn"
      type="button"
      data-page="${currentPage + 1}"
      ${currentPage >= totalPages ? "disabled" : ""}
      aria-label="Próxima página"
    >
      Próxima →
    </button>
  `;
}

export function renderEmptyState({
  icon = "🎮",
  title,
  description,
  statusLabel = "",
  statusVariant = "purple",
  primaryLabel = "",
  primaryAction = "",
  secondaryLabel = "",
  secondaryAction = "",
}) {
  return `
    <div class="empty-state">
      <div class="empty-state__icon" aria-hidden="true">${icon}</div>
      ${statusLabel ? renderStatusIndicator(statusLabel, statusVariant) : ""}
      <h3 class="empty-state__title">${escapeHtml(title)}</h3>
      <p class="empty-state__desc">${escapeHtml(description)}</p>
      <div class="empty-state__actions">
        ${
          primaryLabel
            ? `<button class="btn btn-primary" type="button" data-empty-action="${escapeHtml(primaryAction)}">${escapeHtml(primaryLabel)}</button>`
            : ""
        }
        ${
          secondaryLabel
            ? `<button class="btn btn-secondary" type="button" data-empty-action="${escapeHtml(secondaryAction)}">${escapeHtml(secondaryLabel)}</button>`
            : ""
        }
      </div>
    </div>
  `;
}

export function renderErrorAlert({ title, message, retryAction = "retry-load" }) {
  return `
    <div class="alert alert--error" role="alert">
      <div class="alert__content">
        <span class="alert__title">${escapeHtml(title)}</span>
        <span>${escapeHtml(message)}</span>
      </div>
      <button class="btn btn-danger btn-sm" type="button" data-error-action="${escapeHtml(retryAction)}">
        Tentar novamente
      </button>
    </div>
  `;
}

export function renderDesignSystemPreview() {
  const swatches = [
    { name: "Fundo Principal", hex: "#101116" },
    { name: "Fundo Secundário", hex: "#171923" },
    { name: "Superfície / Card", hex: "#20212B" },
    { name: "Roxo Principal", hex: "#8B5CF6" },
    { name: "Roxo Secundário", hex: "#A78BFA" },
    { name: "Compatibilidade", hex: "#34D399" },
    { name: "Alertas", hex: "#FBBF24" },
    { name: "Erros", hex: "#F87171" },
    { name: "Texto Principal", hex: "#F8FAFC" },
    { name: "Texto Secundário", hex: "#A1A1AA" },
  ];

  return `
    <div style="display:flex;flex-direction:column;gap:20px;">
      <div>
        <h3 style="font-size:1rem;margin-bottom:10px;">Paleta de Cores Oficial</h3>
        <div class="ds-grid">
          ${swatches
            .map(
              (s) => `
            <div class="swatch">
              <div class="swatch__color" style="background:${s.hex};"></div>
              <div class="swatch__info">
                <strong>${s.name}</strong>
                <span>${s.hex}</span>
              </div>
            </div>
          `
            )
            .join("")}
        </div>
      </div>

      <div>
        <h3 style="font-size:1rem;margin-bottom:10px;">Botões &amp; Badges</h3>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
          <button class="btn btn-primary btn-sm" type="button">Primário</button>
          <button class="btn btn-secondary btn-sm" type="button">Secundário</button>
          <button class="btn btn-compat btn-sm" type="button">Compatível</button>
          <button class="btn btn-ghost btn-sm" type="button">Ghost</button>
          <button class="btn btn-danger btn-sm" type="button">Erro</button>
          ${renderCompatBadge("otima")}
          ${renderCompatBadge("boa")}
          ${renderCompatBadge("experimental")}
        </div>
      </div>

      <div>
        <h3 style="font-size:1rem;margin-bottom:10px;">Indicadores de Status &amp; Alertas</h3>
        <div style="display:flex;flex-wrap:wrap;gap:14px;margin-bottom:12px;">
          ${renderStatusIndicator("Catálogo ativo", "ok")}
          ${renderStatusIndicator("Em expansão", "warn")}
          ${renderStatusIndicator("Offline / Erro", "error")}
          ${renderStatusIndicator("Etapa 01 concluída", "purple")}
        </div>
        <div class="alert alert--warning">
          <div class="alert__content">
            <span class="alert__title">Exemplo de alerta do sistema</span>
            <span>Utilizado para avisos de compatibilidade, requisitos de ROM/Data ou avisos de drivers.</span>
          </div>
        </div>
      </div>
    </div>
  `;
}
