/* ==========================================================================
   APPLICATION CONTROLLER — MP GAME HUB (HOME + CATÁLOGO COMPLETO + DISCOVERY)
   ========================================================================== */

import {
  escapeHtml,
  formatDatePtBr,
  getCompatibilityInfo,
  getGameBanner,
  getGameCover,
  renderCompatBadge,
  renderDesignSystemPreview,
  renderEmptyState,
  renderErrorAlert,
  renderGameCard,
  renderPagination,
  renderPortCard,
  renderRecentCard,
  renderSkeletonGrid,
  renderSourcesList,
  renderStatCard,
  renderWeeklyCard,
} from "./components.js";

import { renderAutoPublishPanel } from "./autopublish.js";
import { bindHubViewEvents, renderHubSection } from "./hub-views.js";
import { bindAdminEvents, renderAdminPanel } from "./admin-panel.js";
import { apiFetch, getClientId, loadMyDevice, showToast } from "./hub-client.js";
import {
  addBenchmarkForGame,
  addReviewForGame,
  loadLocalUser,
  renderGameDetailPage,
  reportReview,
  saveLocalUser,
} from "./game-detail.js";
const FAVORITES_KEY = "mp_game_hub_favorites_v1";
const DEVICES_KEY = "mp_game_hub_custom_devices_v1";
const SELECTED_DEVICE_KEY = "mp_game_hub_selected_device_v1";
const CACHE_KEY = "mp_game_hub_catalog_cache_v11";
const CACHE_TTL_MS = 5 * 60 * 1000;
const PAGE_SIZE = 16;

const DEFAULT_DEVICES = [
  { name: "Samsung Galaxy S24 Ultra (Snapdragon 8 Gen 3)", ram: "12 GB+", tier: "high" },
  { name: "POCO F6 (Snapdragon 8s Gen 3)", ram: "8 GB", tier: "high" },
  { name: "POCO X6 Pro (Dimensity 8300-Ultra)", ram: "8 GB", tier: "high" },
  { name: "Samsung Galaxy S23 (Snapdragon 8 Gen 2)", ram: "8 GB", tier: "high" },
  { name: "Samsung Galaxy A55 (Exynos 1480)", ram: "8 GB", tier: "mid" },
  { name: "Redmi Note 13 Pro 5G (Snapdragon 7s Gen 2)", ram: "8 GB", tier: "mid" },
  { name: "Motorola Edge 40 Neo (Dimensity 7030)", ram: "8 GB", tier: "mid" },
  { name: "Moto G54 5G (Dimensity 7020)", ram: "8 GB", tier: "mid" },
  { name: "Redmi Note 13 (Snapdragon 685)", ram: "6 GB", tier: "entry" },
  { name: "Samsung Galaxy A15 (Helio G99)", ram: "4 GB", tier: "entry" },
];

const TIER_RANK = { entry: 1, mid: 2, high: 3 };
const COMPAT_RANK = { otima: 3, boa: 2, experimental: 1 };
const TIER_LABEL = {
  entry: "Perfil Entrada — roda ports leves e decomps 2D/3D clássicos com folga",
  mid: "Perfil Intermediário — roda quase todo o catálogo em 60 FPS",
  high: "Perfil Topo de Linha — compatível com 100% do catálogo em resolução máxima",
};

const SIZE_LABELS = {
  under500: "Até 500 MB",
  "500to1000": "500 MB a 1 GB",
  "1000to3000": "1 GB a 3 GB",
  over3000: "Acima de 3 GB",
};

const SECTION_META = {
  inicio: { kind: "home" },
  autopublish: { kind: "autopublish" },
  explorar: {
    title: "JOGOS",
    subtitle: "Catálogo completo de jogos Android, ports, recomps e projetos open-source.",
    kind: "catalog",
  },
  ports: {
    title: "PORTS & RECOMPS",
    subtitle: "Ports nativos, decomps e recomps de PC e consoles rodando direto no celular.",
    kind: "catalog",
  },
  winlator: { title: "Winlator & GameHub", kind: "hub" },
  emuladores: { title: "Emuladores", kind: "hub" },
  drivers: { title: "Drivers GPU", kind: "hub" },
  lab: { title: "Game Test Lab", kind: "hub" },
  dispositivo: { title: "Meu Dispositivo", kind: "hub" },
  comunidade: { title: "Comunidade", kind: "hub" },
};

function createEmptyFilters() {
  return {
    gameType: [],
    genre: [],
    platformFamily: [],
    gpu: [],
    status: [],
    sizeRange: [],
    compatibleWithMyDevice: false,
  };
}

const state = {
  games: [],
  discoveryMeta: null,
  loading: true,
  error: null,
  activeSection: "inicio",
  // Home
  heroSlides: [],
  heroIndex: 0,
  heroTimer: null,
  homePlatform: "all",
  devices: loadDevices(),
  selectedDevice: loadSelectedDevice(),
  // Catalog
  search: "",
  catalogBucket: "available",
  activeTag: "all",
  filters: createEmptyFilters(),
  favoritesOnly: false,
  sort: "trending",
  page: 1,
  quickInfoOpenIds: new Set(),
  favorites: loadFavorites(),
  currentUser: loadLocalUser(),
  previousSection: "inicio",
  lightboxItems: [],
  lightboxIndex: 0,
  activeGameId: null,
  autoPublishData: null,
  autoPublishRunning: false,
  autoPublishFeedback: null,
};

const els = {
  navItems: document.querySelectorAll("[data-nav]"),
  headerSearch: document.getElementById("header-search-input"),
  headerSearchClear: document.getElementById("header-search-clear"),
  catalogSearch: document.getElementById("catalog-search-input"),
  catalogSearchClear: document.getElementById("catalog-search-clear"),
  catalogSuggestions: document.getElementById("catalog-suggestions"),
  mobileSearch: document.getElementById("mobile-search-input"),
  // Views
  homeView: document.getElementById("home-view"),
  catalogView: document.getElementById("catalog-view"),
  gameDetailView: document.getElementById("game-detail-view"),
  autopublishView: document.getElementById("autopublish-view"),
  upcomingView: document.getElementById("upcoming-view"),
  upcomingWorkspace: document.getElementById("upcoming-workspace"),
  profileUserName: document.getElementById("profile-user-name"),
  profileAuthLabel: document.getElementById("profile-auth-label"),
  lightboxModal: document.getElementById("lightbox-modal"),
  lightboxClose: document.getElementById("lightbox-close"),
  lightboxImg: document.getElementById("lightbox-img"),
  lightboxCaption: document.getElementById("lightbox-caption"),
  lightboxPrev: document.getElementById("lightbox-prev"),
  lightboxNext: document.getElementById("lightbox-next"),
  authModal: document.getElementById("auth-modal"),
  authModalClose: document.getElementById("auth-modal-close"),
  authForm: document.getElementById("auth-form"),
  authUsername: document.getElementById("auth-username"),
  authLogoutBtn: document.getElementById("auth-logout-btn"),
  // Home
  heroShowcase: document.getElementById("hero-showcase"),
  heroSlideBg: document.getElementById("hero-slide-bg"),
  heroBadges: document.getElementById("hero-badges"),
  heroTitle: document.getElementById("hero-game-title"),
  heroDesc: document.getElementById("hero-game-desc"),
  heroViewGame: document.getElementById("hero-view-game"),
  heroExplorePorts: document.getElementById("hero-explore-ports"),
  heroDots: document.getElementById("hero-dots"),
  heroPrev: document.getElementById("hero-prev"),
  heroNext: document.getElementById("hero-next"),
  weeklyTrack: document.getElementById("weekly-track"),
  homePlatformBtns: document.querySelectorAll("[data-home-platform]"),
  homePortsGrid: document.getElementById("home-ports-grid"),
  homePortsEmpty: document.getElementById("home-ports-empty"),
  recentGrid: document.getElementById("recent-grid"),
  // Device finder
  deviceSearchInput: document.getElementById("device-search-input"),
  deviceDatalist: document.getElementById("android-devices-list"),
  findDeviceBtn: document.getElementById("find-device-games-btn"),
  toggleCustomDeviceBtn: document.getElementById("toggle-custom-device-btn"),
  customDeviceForm: document.getElementById("custom-device-form"),
  customDeviceName: document.getElementById("custom-device-name"),
  customDeviceRam: document.getElementById("custom-device-ram"),
  customDeviceTier: document.getElementById("custom-device-tier"),
  deviceResults: document.getElementById("device-results"),
  deviceResultsTitle: document.getElementById("device-results-title"),
  deviceResultsSub: document.getElementById("device-results-sub"),
  deviceResultsGrid: document.getElementById("device-results-grid"),
  deviceClearBtn: document.getElementById("device-clear-btn"),
  profileDeviceLabel: document.getElementById("profile-device-label"),
  // Catalog
  sectionTitle: document.getElementById("section-title"),
  sectionSubtitle: document.getElementById("section-subtitle"),
  catalogKpis: document.getElementById("catalog-kpis"),
  catalogBucketBtns: document.querySelectorAll("[data-catalog-bucket]"),
  bucketCountAvailable: document.getElementById("bucket-count-available"),
  bucketCountWip: document.getElementById("bucket-count-ports_wip"),
  bucketCountExperimental: document.getElementById("bucket-count-experimental"),
  catalogSyncText: document.getElementById("catalog-sync-text"),
  sourceWarningContainer: document.getElementById("source-warning-container"),
  filterSidebar: document.getElementById("filter-sidebar"),
  filterBackdrop: document.getElementById("filter-backdrop"),
  filterDrawerClose: document.getElementById("filter-drawer-close"),
  mobileFilterTrigger: document.getElementById("mobile-filter-trigger"),
  activeFilterCount: document.getElementById("active-filter-count"),
  applyFiltersBtn: document.getElementById("apply-filters-btn"),
  sidebarClearBtn: document.getElementById("sidebar-clear-btn"),
  activeChips: document.getElementById("active-chips"),
  favoritesFilter: document.getElementById("filter-favorites"),
  sortSelect: document.getElementById("sort-select"),
  resultsCount: document.getElementById("results-count"),
  clearFiltersBtn: document.getElementById("clear-filters-btn"),
  errorContainer: document.getElementById("error-container"),
  gamesGrid: document.getElementById("games-grid"),
  emptyContainer: document.getElementById("empty-container"),
  pagination: document.getElementById("pagination"),
  // Profile & Mobile
  profileBtn: document.getElementById("profile-btn"),
  profileMenu: document.getElementById("profile-menu"),
  profileFavCount: document.getElementById("profile-fav-count"),
  mobileMenuBtn: document.getElementById("mobile-menu-btn"),
  mobileDrawerBackdrop: document.getElementById("mobile-drawer-backdrop"),
  mobileDrawerClose: document.getElementById("mobile-drawer-close"),
  // Modals
  gameModal: document.getElementById("game-modal"),
  gameModalClose: document.getElementById("game-modal-close"),
  modalHeroImg: document.getElementById("modal-hero-img"),
  modalBadges: document.getElementById("modal-badges"),
  modalTitle: document.getElementById("modal-title"),
  modalEngine: document.getElementById("modal-engine"),
  modalSummary: document.getElementById("modal-summary"),
  modalSpecs: document.getElementById("modal-specs"),
  modalDownloads: document.getElementById("modal-downloads"),
  modalTutorial: document.getElementById("modal-tutorial"),
  modalSources: document.getElementById("modal-sources"),
  modalFavBtn: document.getElementById("modal-fav-btn"),
  copyLinkBtn: document.getElementById("copy-link-btn"),
  dsModal: document.getElementById("ds-modal"),
  dsModalClose: document.getElementById("ds-modal-close"),
  dsModalBody: document.getElementById("ds-modal-body"),
  openDsButtons: document.querySelectorAll("[data-open-ds]"),
  hubView: document.getElementById("hub-view"),
};

/* ==========================================================================
   PERSISTENCE & DISCOVERY CACHE
   ========================================================================== */

function loadFavorites() {
  try {
    const parsed = JSON.parse(localStorage.getItem(FAVORITES_KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveFavorites() {
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(state.favorites));
  } catch {
    // Ignore storage errors
  }
}

function loadDevices() {
  try {
    const custom = JSON.parse(localStorage.getItem(DEVICES_KEY) || "[]");
    return Array.isArray(custom) ? [...custom, ...DEFAULT_DEVICES] : [...DEFAULT_DEVICES];
  } catch {
    return [...DEFAULT_DEVICES];
  }
}

function saveCustomDevice(device) {
  try {
    const existing = JSON.parse(localStorage.getItem(DEVICES_KEY) || "[]");
    localStorage.setItem(
      DEVICES_KEY,
      JSON.stringify([device, ...(Array.isArray(existing) ? existing : [])])
    );
  } catch {
    // Ignore storage errors
  }
  state.devices = [device, ...state.devices];
}

function loadSelectedDevice() {
  try {
    return JSON.parse(localStorage.getItem(SELECTED_DEVICE_KEY) || "null");
  } catch {
    return null;
  }
}

function saveSelectedDevice(device) {
  state.selectedDevice = device;
  try {
    if (device) localStorage.setItem(SELECTED_DEVICE_KEY, JSON.stringify(device));
    else localStorage.removeItem(SELECTED_DEVICE_KEY);
  } catch {
    // Ignore storage errors
  }
  updateProfileInfo();
}

function readCatalogCache() {
  return null;
}

function writeCatalogCache(games, discoveryMeta) {
  try {
    sessionStorage.setItem(
      CACHE_KEY,
      JSON.stringify({ savedAt: Date.now(), games, discoveryMeta })
    );
  } catch {
    // Ignore quota errors
  }
}

function deduplicateAndFilterApproved(rawGames) {
  const seen = new Map();
  for (const game of rawGames || []) {
    if (game.approved === false) continue; // Jogos não aprovados ficam fora do catálogo público
    const key = (game.id || "").trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.set(key, game);
  }
  return Array.from(seen.values());
}

function updateProfileInfo() {
  if (els.profileFavCount) els.profileFavCount.textContent = String(state.favorites.length);
  if (els.profileUserName) {
    els.profileUserName.textContent = state.currentUser ? state.currentUser.name : "Sessão Local";
  }
  if (els.profileAuthLabel) {
    els.profileAuthLabel.textContent = state.currentUser
      ? `👤 Perfil: ${state.currentUser.name}`
      : "🔑 Entrar / Definir perfil";
  }
  if (els.profileDeviceLabel) {
    els.profileDeviceLabel.textContent = state.selectedDevice
      ? `📱 ${state.selectedDevice.name}`
      : "Nenhum aparelho selecionado";
  }
}

function toggleFavorite(gameId) {
  if (state.favorites.includes(gameId)) {
    state.favorites = state.favorites.filter((id) => id !== gameId);
  } else {
    state.favorites = [...state.favorites, gameId];
  }
  saveFavorites();
  updateProfileInfo();
  renderCatalog();
  if (state.activeGameId === gameId) {
    renderActiveGameDetail();
  }
}

/* ==========================================================================
   NAVIGATION
   ========================================================================== */

function setActiveSection(sectionKey, scrollTop = true, extra = {}) {
  const meta = SECTION_META[sectionKey] || SECTION_META.inicio;
  state.activeSection = sectionKey;

  els.navItems.forEach((item) => {
    const active = item.dataset.nav === sectionKey;
    item.classList.toggle("is-active", active);
    item.setAttribute("aria-current", active ? "page" : "false");
  });

  state.activeGameId = null;
  els.homeView.classList.toggle("hidden", meta.kind !== "home");
  els.catalogView.classList.toggle("hidden", meta.kind !== "catalog");
  els.gameDetailView.classList.add("hidden");
  els.autopublishView.classList.toggle("hidden", meta.kind !== "autopublish");
  els.hubView?.classList.toggle("hidden", meta.kind !== "hub");
  els.upcomingView.classList.toggle("hidden", meta.kind !== "upcoming");
  closeProfileMenu();
  if (location.hash.startsWith("#jogo/")) {
    history.replaceState(null, "", location.pathname + location.search);
  }

  if (meta.kind === "autopublish") {
    loadAutoPublishStatus();
  } else if (meta.kind === "hub" && els.hubView) {
    renderHubSection(sectionKey, els.hubView, {
      games: state.games,
      currentUser: state.currentUser,
      ...extra,
      onDeviceChanged: (dev) => {
        state.selectedDevice = dev;
        saveSelectedDevice(dev);
        updateProfileInfo();
      },
    });
  } else if (meta.kind === "catalog") {
    els.sectionTitle.textContent = meta.title;
    els.sectionSubtitle.textContent = meta.subtitle;
    if (sectionKey === "ports") {
      state.filters = createEmptyFilters();
      state.filters.gameType = ["Ports Android"];
      syncCheckboxesFromState();
    }
    state.page = 1;
    renderCatalogHeader();
    renderCatalog();
  } else if (meta.kind === "upcoming") {
    els.upcomingWorkspace.innerHTML = renderEmptyState({
      icon: meta.icon,
      title: `${meta.title} — Próxima etapa`,
      description: meta.description,
      statusLabel: "Módulo planejado no roadmap",
      statusVariant: "warn",
      primaryLabel: "Voltar à página inicial",
      primaryAction: "go-home",
      secondaryLabel: "Explorar catálogo",
      secondaryAction: "go-catalog",
    });
  }

  closeMobileDrawer();
  closeFilterDrawer();
  if (scrollTop) window.scrollTo({ top: 0, behavior: "smooth" });
}

/* ==========================================================================
   HOME RENDERERS (PROMPT 02 PRESERVADO)
   ========================================================================== */

function setupHero() {
  const preferredIds = [
    "source-hl2-android",
    "pr-gta-san-andreas-pc-recomp-para-android",
    "pr-resident-evil-4-dublado-brazilian-pt-br-port",
    "doom3-idtech4a",
    "openmw-morrowind",
    "sm64-android",
    "ship-of-harkinian",
  ];
  const preferred = preferredIds
    .map((id) => state.games.find((g) => g.id === id))
    .filter(Boolean);
  const adminFeatured = state.games
    .filter((g) => g.featured && !preferredIds.includes(g.id))
    .sort((a, b) => (Number(b.popularity) || 0) - (Number(a.popularity) || 0));

  const slides = [...preferred, ...adminFeatured].slice(0, 5);
  state.heroSlides = slides.length ? slides : state.games.slice(0, 5);
  state.heroIndex = 0;
  renderHeroSlide(false);
  startHeroAutoplay();
}

function renderHeroSlide(animate = true) {
  const game = state.heroSlides[state.heroIndex];
  if (!game) return;

  if (animate) {
    els.heroShowcase.classList.add("is-transitioning");
    setTimeout(() => els.heroShowcase.classList.remove("is-transitioning"), 280);
  }

  els.heroSlideBg.src = getGameBanner(game);
  els.heroSlideBg.alt = `Destaque: ${game.title}`;

  els.heroBadges.innerHTML = `
    <span class="badge badge--purple">${escapeHtml(game.portType || "Port Android")}</span>
    <span class="badge">${escapeHtml(game.genre)} • ${escapeHtml(game.platform || game.origin)}</span>
    ${renderCompatBadge(game.compatibility)}
  `;

  els.heroTitle.textContent = game.title;
  els.heroDesc.textContent = game.summary;
  els.heroViewGame.dataset.gameId = game.id;

  els.heroDots.innerHTML = state.heroSlides
    .map(
      (slide, i) => `
      <button
        type="button"
        class="hero-dot ${i === state.heroIndex ? "is-active" : ""}"
        data-hero-dot="${i}"
        role="tab"
        aria-selected="${i === state.heroIndex ? "true" : "false"}"
        aria-label="Destaque ${i + 1}: ${escapeHtml(slide.title)}"
      ></button>
    `
    )
    .join("");
}

function goToHeroSlide(idx) {
  if (!state.heroSlides.length) return;
  state.heroIndex = (idx + state.heroSlides.length) % state.heroSlides.length;
  renderHeroSlide(true);
}

function startHeroAutoplay() {
  stopHeroAutoplay();
  state.heroTimer = setInterval(() => {
    if (state.activeSection === "inicio" && !state.activeGameId) {
      goToHeroSlide(state.heroIndex + 1);
    }
  }, 6500);
}

function stopHeroAutoplay() {
  if (state.heroTimer) {
    clearInterval(state.heroTimer);
    state.heroTimer = null;
  }
}

function renderWeeklySection() {
  const weekly = state.games
    .filter((g) => g.weeklyTag || g.featured)
    .sort((a, b) => (Number(b.popularity) || 0) - (Number(a.popularity) || 0))
    .slice(0, 4);
  els.weeklyTrack.innerHTML = weekly.map(renderWeeklyCard).join("");
}

function renderHomePortsSection() {
  els.homePlatformBtns.forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.homePlatform === state.homePlatform);
  });

  const filtered = state.games
    .filter((g) => {
      if (state.homePlatform === "all") return true;
      return g.platformFamily === state.homePlatform;
    })
    .sort((a, b) => (Number(b.popularity) || 0) - (Number(a.popularity) || 0));

  if (filtered.length === 0) {
    els.homePortsGrid.innerHTML = "";
    els.homePortsEmpty.innerHTML = renderEmptyState({
      icon: "🔎",
      title: `Nenhum port verificado de ${state.homePlatform} cadastrado ainda`,
      description:
        "Não listamos ports ainda não confirmados para Android. Novos projetos verificados serão adicionados conforme ficarem disponíveis.",
      statusLabel: "Sem dados fictícios",
      statusVariant: "warn",
      primaryLabel: "Ver todos os ports disponíveis",
      primaryAction: "reset-home-ports",
    });
    return;
  }

  els.homePortsEmpty.innerHTML = "";
  els.homePortsGrid.innerHTML = filtered.slice(0, 6).map(renderPortCard).join("");
}

function renderHomeCollections() {
  const grid = document.getElementById("home-collections-grid");
  if (!grid) return;
  const pub = state.games.filter((g) => (g.catalogBucket || "available") === "available");
  const pcCount = pub.filter((g) => g.platformFamily === "PC" || g.origin === "PC").length;
  const fps60MidCount = pub.filter((g) => g.fps60 && g.minTier !== "high").length;
  const gamepadCount = pub.filter((g) => g.gamepad).length;

  const collections = [
    {
      id: "pc",
      icon: "🖥️",
      title: "Clássicos do PC no Bolso",
      desc: "Ports nativos e engines de jogos de PC rodando direto no Android.",
      count: `${pcCount} jogos`,
    },
    {
      id: "60fps",
      icon: "⚡",
      title: "60 FPS em Intermediários",
      desc: "Títulos otimizados que rodam fluidos sem exigir aparelho topo de linha.",
      count: `${fps60MidCount} jogos`,
    },
    {
      id: "gamepad",
      icon: "🎮",
      title: "Suporte Completo a Controle",
      desc: "Jogos prontos para jogar com gamepad Bluetooth ou USB-C.",
      count: `${gamepadCount} jogos`,
    },
  ];

  grid.innerHTML = collections
    .map(
      (c) => `
    <article class="hub-card hub-card--highlight">
      <div class="hub-card__head">
        <h3 class="hub-card__title">${c.icon} ${c.title}</h3>
        <span class="badge badge--purple">${c.count}</span>
      </div>
      <p class="hub-card__desc">${c.desc}</p>
      <div class="hub-card__actions">
        <button type="button" class="btn btn-secondary btn-sm" data-open-collection="${c.id}">Explorar coleção →</button>
      </div>
    </article>
  `
    )
    .join("");
}

function matchesTag(game, tag) {
  if (!tag || tag === "all") return true;
  if (tag === "60fps") return Boolean(game.fps60);
  if (tag === "gamepad") return Boolean(game.gamepad);
  const hay = `${game.title || ""} ${game.genre || ""} ${(game.genres || []).join(" ")} ${(game.tags || []).join(" ")} ${game.summary || ""}`.toLowerCase();
  if (tag === "rpg") return /rpg|role-playing|morrowind|fallout|diablo|zelda/.test(hay);
  if (tag === "fps") return /fps|shooter|tiro|half-life|doom|quake|perfect dark|halo/.test(hay);
  if (tag === "horror") return /horror|terror|survival|resident evil|silent hill|amnesia/.test(hay);
  if (tag === "metroidvania") return /metroidvania|hollow knight|castlevania|dead cells|blasphemous/.test(hay);
  if (tag === "roguelike") return /roguelike|roguelite|darkest dungeon|dead cells|hades|isaac/.test(hay);
  if (tag === "pixel") return /pixel|retro|16-bit|8-bit|celeste|stardew|sonic mania|terraria/.test(hay);
  if (tag === "coop") return /co-op|coop|multiplayer|cooperativo/.test(hay);
  if (tag === "sandbox") return /sandbox|mundo aberto|open world|minecraft|terraria|gta/.test(hay);
  return hay.includes(tag);
}

function renderRecentSection() {
  const sorted = [...state.games]
    .filter((g) => (g.catalogBucket || "available") === "available")
    .sort((a, b) => {
      const dateCmp = (b.discoveredAt || b.updatedAt || "").localeCompare(
        a.discoveredAt || a.updatedAt || ""
      );
      if (dateCmp !== 0) return dateCmp;
      return Number(Boolean(b.autoPublished)) - Number(Boolean(a.autoPublished));
    })
    .slice(0, 6);
  els.recentGrid.innerHTML = sorted.map(renderRecentCard).join("");
}

function populateDeviceList() {
  els.deviceDatalist.innerHTML = state.devices
    .map((d) => `<option value="${escapeHtml(d.name)}"></option>`)
    .join("");
}

function findMatchingDevice(query) {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  const exact = state.devices.find((d) => d.name.toLowerCase() === q);
  if (exact) return exact;
  const partial = state.devices.find((d) => d.name.toLowerCase().includes(q));
  if (partial) return partial;
  return { name: query.trim(), ram: "6–8 GB", tier: "mid" };
}

function renderDeviceCompatibility(device) {
  if (!device) {
    els.deviceResults.classList.add("hidden");
    return;
  }

  const rank = TIER_RANK[device.tier] || 2;
  const compatibleGames = state.games.filter(
    (g) => (TIER_RANK[g.minTier || "entry"] || 1) <= rank
  );

  els.deviceResultsTitle.textContent = `${compatibleGames.length} jogos compatíveis com ${device.name}`;
  els.deviceResultsSub.textContent = `${device.ram ? `${device.ram} • ` : ""}${TIER_LABEL[device.tier] || ""}`;
  els.deviceResultsGrid.innerHTML = compatibleGames.slice(0, 6).map(renderPortCard).join("");
  els.deviceResults.classList.remove("hidden");
}

/* ==========================================================================
   CATALOG VIEW — PROMPT 03 (KPIs, SUGGESTIONS, SIDEBAR FILTERS, SORT, STATES)
   ========================================================================== */

function isRecompGame(g) {
  return g.catalogBucket === "recomp" || /recomp|decomp/i.test(g.portType || "");
}

function renderCatalogHeader() {
  const available = state.games.filter((g) => (g.catalogBucket || "available") === "available");
  const portsWip = state.games.filter((g) => g.catalogBucket === "ports_wip");
  const recomps = state.games.filter(isRecompGame);
  const experimental = state.games.filter((g) => g.catalogBucket === "experimental");

  if (els.bucketCountAvailable) els.bucketCountAvailable.textContent = String(available.length);
  if (els.bucketCountWip) els.bucketCountWip.textContent = String(portsWip.length);
  const recompBadge = document.getElementById("bucket-count-recomp");
  if (recompBadge) recompBadge.textContent = String(recomps.length);
  if (els.bucketCountExperimental) els.bucketCountExperimental.textContent = String(experimental.length);

  els.catalogBucketBtns.forEach((btn) => {
    const active = btn.dataset.catalogBucket === state.catalogBucket;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-selected", String(active));
  });

  const total = state.games.length;
  const novos = available.filter((g) => g.isNew).length;
  const portsDisponiveis = available.length;
  const emDev = portsWip.length + experimental.length;

  els.catalogKpis.innerHTML = [
    renderStatCard({
      label: "Jogos cadastrados",
      value: total,
      hint: "Aprovados no catálogo público",
      statusVariant: "purple",
    }),
    renderStatCard({
      label: "Novos encontrados",
      value: novos,
      hint: "Descobertas recentes",
      statusVariant: "ok",
    }),
    renderStatCard({
      label: "Ports disponíveis",
      value: portsDisponiveis,
      hint: "Prontos para instalar",
      statusVariant: "ok",
    }),
    renderStatCard({
      label: "Em desenvolvimento",
      value: emDev,
      hint: "Beta, experimental ou WIP",
      statusVariant: "warn",
    }),
  ].join("");

  if (state.discoveryMeta?.lastSyncAt) {
    const syncDate = formatDatePtBr(state.discoveryMeta.lastSyncAt.slice(0, 10));
    els.catalogSyncText.textContent = `Última sincronização: ${syncDate}`;
  }

  const unavailable = state.discoveryMeta?.unavailableSources || [];
  if (unavailable.length > 0) {
    els.sourceWarningContainer.innerHTML = `
      <div class="alert alert--warning" role="status">
        <div class="alert__content">
          <span class="alert__title">Fonte temporariamente indisponível</span>
          <span>${escapeHtml(unavailable.map((u) => u.name).join(", "))} não respondeu na última sincronização do backend. Os dados mais recentes em cache continuam disponíveis.</span>
        </div>
      </div>
    `;
  } else {
    els.sourceWarningContainer.innerHTML = "";
  }
}

function syncSearchInputs(value) {
  state.search = value;
  state.page = 1;
  [els.headerSearch, els.catalogSearch, els.mobileSearch].forEach((input) => {
    if (input && input.value !== value) input.value = value;
  });
  els.headerSearchClear?.classList.toggle("hidden", !value);
  els.catalogSearchClear?.classList.toggle("hidden", !value);
}

function matchesSearch(game, query) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const fields = [
    game.title,
    game.originalTitle,
    game.author,
    game.genre,
    ...(game.genres || []),
    game.engine,
    game.platform,
    game.platformFamily,
    game.portType,
    game.origin,
  ];
  return fields.join(" ").toLowerCase().includes(q);
}

function renderSearchSuggestions(query) {
  const q = query.trim();
  if (!q || state.games.length === 0) {
    els.catalogSuggestions.classList.add("hidden");
    els.catalogSuggestions.innerHTML = "";
    return;
  }

  const matches = state.games.filter((g) => matchesSearch(g, q)).slice(0, 5);
  if (matches.length === 0) {
    els.catalogSuggestions.classList.add("hidden");
    return;
  }

  els.catalogSuggestions.innerHTML = matches
    .map(
      (g) => `
      <button type="button" class="suggestion-item" data-suggestion-id="${escapeHtml(g.id)}" role="option">
        <img class="suggestion-item__thumb" src="${escapeHtml(g.cover)}" alt="" />
        <div>
          <div class="suggestion-item__title">${escapeHtml(g.title)}</div>
          <div class="suggestion-item__meta">${escapeHtml(g.author)} • ${escapeHtml(g.platform || g.origin)} • ${escapeHtml(g.engine)}</div>
        </div>
        <span class="badge badge--purple">${escapeHtml(g.status || "Disponível")}</span>
      </button>
    `
    )
    .join("");
  els.catalogSuggestions.classList.remove("hidden");
}

function matchesSizeRange(sizeMb, ranges) {
  if (!ranges.length) return true;
  const mb = Number(sizeMb) || 0;
  return ranges.some((r) => {
    if (r === "under500") return mb < 500;
    if (r === "500to1000") return mb >= 500 && mb < 1000;
    if (r === "1000to3000") return mb >= 1000 && mb <= 3000;
    if (r === "over3000") return mb > 3000;
    return true;
  });
}

function readFiltersFromSidebar() {
  const next = createEmptyFilters();
  els.filterSidebar.querySelectorAll("[data-filter-group]").forEach((groupEl) => {
    const key = groupEl.dataset.filterGroup;
    groupEl.querySelectorAll("input[type='checkbox']:checked").forEach((cb) => {
      if (cb.value === "__my_device__") {
        next.compatibleWithMyDevice = true;
      } else if (Array.isArray(next[key])) {
        next[key].push(cb.value);
      }
    });
  });
  return next;
}

function syncCheckboxesFromState() {
  els.filterSidebar.querySelectorAll("[data-filter-group]").forEach((groupEl) => {
    const key = groupEl.dataset.filterGroup;
    groupEl.querySelectorAll("input[type='checkbox']").forEach((cb) => {
      if (cb.value === "__my_device__") {
        cb.checked = state.filters.compatibleWithMyDevice;
      } else {
        cb.checked = Array.isArray(state.filters[key]) && state.filters[key].includes(cb.value);
      }
    });
  });
}

function countActiveFilters() {
  const f = state.filters;
  return (
    f.gameType.length +
    f.genre.length +
    f.platformFamily.length +
    f.gpu.length +
    f.status.length +
    f.sizeRange.length +
    (f.compatibleWithMyDevice ? 1 : 0) +
    (state.favoritesOnly ? 1 : 0)
  );
}

function renderActiveChips() {
  const chips = [];
  const f = state.filters;

  const pushGroup = (group, values, labelFn = (v) => v) => {
    values.forEach((v) => chips.push({ group, value: v, label: labelFn(v) }));
  };

  pushGroup("gameType", f.gameType);
  pushGroup("genre", f.genre);
  pushGroup("platformFamily", f.platformFamily);
  pushGroup("gpu", f.gpu);
  pushGroup("status", f.status);
  pushGroup("sizeRange", f.sizeRange, (v) => SIZE_LABELS[v] || v);
  if (f.compatibleWithMyDevice) {
    chips.push({
      group: "compatibleWithMyDevice",
      value: "true",
      label: state.selectedDevice
        ? `Aparelho: ${state.selectedDevice.name}`
        : "Compatível com meu aparelho",
    });
  }
  if (state.favoritesOnly) {
    chips.push({ group: "favoritesOnly", value: "true", label: "★ Favoritos" });
  }

  els.activeFilterCount.textContent = String(chips.length);

  if (chips.length === 0) {
    els.activeChips.classList.add("hidden");
    els.activeChips.innerHTML = "";
    return;
  }

  els.activeChips.classList.remove("hidden");
  els.activeChips.innerHTML = chips
    .map(
      (c) => `
      <button
        type="button"
        class="active-chip"
        data-remove-chip="${escapeHtml(c.group)}"
        data-chip-value="${escapeHtml(c.value)}"
      >
        ${escapeHtml(c.label)} ✕
      </button>
    `
    )
    .join("");
}

function getFilteredCatalogGames() {
  const f = state.filters;
  const deviceRank = state.selectedDevice ? TIER_RANK[state.selectedDevice.tier] || 2 : 2;

  const filtered = state.games.filter((game) => {
    if (state.catalogBucket === "recomp") {
      if (!isRecompGame(game)) return false;
    } else if ((game.catalogBucket || "available") !== state.catalogBucket) {
      return false;
    }
    if (!matchesTag(game, state.activeTag)) return false;
    if (!matchesSearch(game, state.search)) return false;

    if (f.gameType.length) {
      const types = game.gameTypes || [];
      if (!f.gameType.some((t) => types.includes(t))) return false;
    }

    if (f.genre.length) {
      const genres = game.genres || [game.genre];
      if (!f.genre.some((g) => genres.includes(g))) return false;
    }

    if (f.platformFamily.length) {
      if (!f.platformFamily.includes(game.platformFamily || "Outros")) return false;
    }

    if (f.gpu.length) {
      const gpus = game.gpus || ["Adreno", "Mali"];
      if (!f.gpu.some((gpu) => gpus.includes(gpu))) return false;
    }

    if (f.compatibleWithMyDevice) {
      const req = TIER_RANK[game.minTier || "entry"] || 1;
      if (req > deviceRank) return false;
    }

    if (f.status.length) {
      const st = game.status || game.projectStatus || "Disponível";
      if (!f.status.includes(st)) return false;
    }

    if (!matchesSizeRange(game.sizeMb, f.sizeRange)) return false;
    if (state.favoritesOnly && !state.favorites.includes(game.id)) return false;

    return true;
  });

  // 5. Ordenação
  switch (state.sort) {
    case "trending":
      filtered.sort((a, b) => {
        const score = (g) =>
          (Number(g.popularity) || 55) +
          (g.featured ? 20 : 0) +
          (g.isNew ? 15 : 0) +
          (state.favorites.includes(g.id) ? 25 : 0) +
          (g.media?.status === "complete" ? 10 : 0);
        return score(b) - score(a);
      });
      break;
    case "updated":
      filtered.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
      break;
    case "popular":
      filtered.sort((a, b) => {
        const popA = (a.popularity || 50) + (state.favorites.includes(a.id) ? 10 : 0);
        const popB = (b.popularity || 50) + (state.favorites.includes(b.id) ? 10 : 0);
        return popB - popA;
      });
      break;
    case "az":
      filtered.sort((a, b) => a.title.localeCompare(b.title, "pt-BR"));
      break;
    case "compat":
      filtered.sort(
        (a, b) =>
          (COMPAT_RANK[b.compatibility || "otima"] || 0) -
          (COMPAT_RANK[a.compatibility || "otima"] || 0)
      );
      break;
    case "size-desc":
      filtered.sort((a, b) => (Number(b.sizeMb) || 0) - (Number(a.sizeMb) || 0));
      break;
    case "size-asc":
      filtered.sort((a, b) => (Number(a.sizeMb) || 0) - (Number(b.sizeMb) || 0));
      break;
    case "recent":
    default:
      filtered.sort((a, b) => {
        const dateCmp = (b.discoveredAt || b.updatedAt || "").localeCompare(
          a.discoveredAt || a.updatedAt || ""
        );
        if (dateCmp !== 0) return dateCmp;
        return Number(Boolean(b.autoPublished)) - Number(Boolean(a.autoPublished));
      });
      break;
  }

  return filtered;
}

function renderCatalog() {
  renderActiveChips();

  // Estado: Carregamento
  if (state.loading) {
    els.errorContainer.innerHTML = "";
    els.emptyContainer.innerHTML = "";
    els.pagination.innerHTML = "";
    els.resultsCount.textContent = "Carregando catálogo...";
    els.gamesGrid.innerHTML = renderSkeletonGrid(PAGE_SIZE);
    return;
  }

  // Estado: Erro na busca / API
  if (state.error) {
    els.gamesGrid.innerHTML = "";
    els.emptyContainer.innerHTML = "";
    els.pagination.innerHTML = "";
    els.resultsCount.textContent = "Erro ao carregar catálogo";
    els.errorContainer.innerHTML = renderErrorAlert({
      title: "Erro na busca do catálogo",
      message: state.error,
      retryAction: "retry-load",
    });
    return;
  }

  els.errorContainer.innerHTML = "";

  // Estado: Nenhum jogo cadastrado no catálogo público
  if (state.games.length === 0) {
    els.gamesGrid.innerHTML = "";
    els.pagination.innerHTML = "";
    els.resultsCount.textContent = "0 jogos cadastrados";
    els.emptyContainer.innerHTML = renderEmptyState({
      icon: "📦",
      title: "Nenhum jogo cadastrado ainda",
      description:
        "O catálogo público está pronto para receber registros aprovados pelo Game Discovery Engine.",
      statusLabel: "Aguardando sincronização",
      statusVariant: "purple",
      primaryLabel: "Recarregar catálogo",
      primaryAction: "retry-load",
    });
    return;
  }

  const filtered = getFilteredCatalogGames();
  const activeCount = countActiveFilters();
  const hasSearch = state.search.trim().length > 0;
  els.clearFiltersBtn.classList.toggle("hidden", activeCount === 0 && !hasSearch);

  // Estados vazios específicos (Pesquisa vs Filtros sem correspondência vs Favoritos)
  if (filtered.length === 0) {
    els.resultsCount.textContent = "0 resultados encontrados";
    els.gamesGrid.innerHTML = "";
    els.pagination.innerHTML = "";

    if (state.favoritesOnly && state.favorites.length === 0) {
      els.emptyContainer.innerHTML = renderEmptyState({
        icon: "★",
        title: "Nenhum jogo salvo nos favoritos",
        description:
          "Clique na estrela (☆) em qualquer card para salvar seus jogos favoritos nesta sessão.",
        primaryLabel: "Ver todos os jogos",
        primaryAction: "reset-filters",
      });
    } else if (activeCount > 0) {
      els.emptyContainer.innerHTML = renderEmptyState({
        icon: "🎛️",
        title: "Filtros sem correspondência",
        description:
          "Nenhum jogo aprovado atende a todos os filtros combinados no momento. Remova alguns filtros para ampliar a descoberta.",
        statusLabel: `${activeCount} filtro(s) ativo(s)`,
        statusVariant: "warn",
        primaryLabel: "Limpar filtros",
        primaryAction: "reset-filters",
      });
    } else {
      els.emptyContainer.innerHTML = renderEmptyState({
        icon: "🔍",
        title: "Nenhum resultado encontrado",
        description: `Não encontramos nenhum jogo para "${state.search.trim()}". Tente buscar por gênero, engine ou plataforma.`,
        primaryLabel: "Limpar pesquisa",
        primaryAction: "reset-filters",
      });
    }
    return;
  }

  els.emptyContainer.innerHTML = "";
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  if (state.page > totalPages) state.page = totalPages;

  const start = (state.page - 1) * PAGE_SIZE;
  const pageItems = filtered.slice(start, start + PAGE_SIZE);

  els.resultsCount.textContent = `Mostrando ${start + 1}–${start + pageItems.length} de ${filtered.length} resultados`;
  els.gamesGrid.innerHTML = pageItems
    .map((game) =>
      renderGameCard(
        game,
        state.favorites.includes(game.id),
        state.quickInfoOpenIds.has(game.id)
      )
    )
    .join("");
  els.pagination.innerHTML = renderPagination(state.page, totalPages);
}

function resetAllFilters() {
  syncSearchInputs("");
  state.filters = createEmptyFilters();
  state.favoritesOnly = false;
  state.page = 1;
  els.favoritesFilter.checked = false;
  syncCheckboxesFromState();
  renderCatalog();
}

function openFilterDrawer() {
  els.filterSidebar.classList.add("is-open");
  els.filterBackdrop.classList.remove("hidden");
  document.body.style.overflow = "hidden";
}

function closeFilterDrawer() {
  els.filterSidebar.classList.remove("is-open");
  els.filterBackdrop.classList.add("hidden");
  if (!state.activeGameId && els.dsModal.classList.contains("hidden")) {
    document.body.style.overflow = "";
  }
}

/* ==========================================================================
   MODALS, DRAWER & PROFILE
   ========================================================================== */

function updateModalFavButton(gameId) {
  const saved = state.favorites.includes(gameId);
  els.modalFavBtn.textContent = saved ? "★ Salvo nos favoritos" : "☆ Salvar nos favoritos";
  els.modalFavBtn.classList.toggle("btn-primary", saved);
  els.modalFavBtn.classList.toggle("btn-secondary", !saved);
}

async function renderActiveGameDetail(scrollSec = null) {
  const game = state.games.find((g) => g.id === state.activeGameId);
  if (!game) return;

  const prevLabel =
    state.previousSection === "explorar"
      ? "Jogos"
      : state.previousSection === "ports"
      ? "Ports & Recomps"
      : "Início";

  const mediaShots = Array.isArray(game.media?.screenshots) ? game.media.screenshots : [];
  state.lightboxItems = mediaShots.length
    ? mediaShots.map((s, i) => ({ src: s.url, caption: `Screenshot ${i + 1} — ${game.title} (${s.source || "Oficial"})` }))
    : [
        { src: getGameCover(game), caption: `Capa — ${game.title}` },
        ...(Array.isArray(game.gallery) ? game.gallery : []),
      ].filter((item) => item.src);

  const [testsRes, configsRes, reviewsRes] = await Promise.all([
    apiFetch(`/api/hub/tests?game=${encodeURIComponent(game.id)}&limit=20`).catch(() => ({ items: [] })),
    apiFetch(`/api/hub/configs?game=${encodeURIComponent(game.id)}&limit=20`).catch(() => ({ items: [] })),
    apiFetch(`/api/hub/reviews?game=${encodeURIComponent(game.id)}`).catch(() => ({ items: [] })),
  ]);

  if (state.activeGameId !== game.id) return;

  els.gameDetailView.innerHTML = renderGameDetailPage({
    game,
    allGames: state.games,
    isFavorite: state.favorites.includes(game.id),
    previousSectionLabel: prevLabel,
    currentUser: state.currentUser,
    selectedDevice: loadMyDevice() || state.selectedDevice,
    hubTests: testsRes.items || [],
    hubConfigs: configsRes.items || [],
    hubReviews: reviewsRes.items || [],
  });

  if (scrollSec) {
    setTimeout(() => document.getElementById(scrollSec)?.scrollIntoView({ behavior: "smooth" }), 80);
  } else {
    window.scrollTo(0, 0);
  }
}

function openGameModal(gameId, updateHash = true, scrollSec = null) {
  const game = state.games.find((g) => g.id === gameId);
  if (!game) return;

  if (state.activeSection !== "detail") {
    state.previousSection = state.activeSection;
  }
  state.activeSection = "detail";
  state.activeGameId = game.id;

  els.homeView.classList.add("hidden");
  els.catalogView.classList.add("hidden");
  els.autopublishView.classList.add("hidden");
  els.hubView?.classList.add("hidden");
  els.upcomingView.classList.add("hidden");
  els.gameDetailView.classList.remove("hidden");

  renderActiveGameDetail(scrollSec);
  closeMobileDrawer();
  closeFilterDrawer();
  if (!scrollSec) window.scrollTo(0, 0);

  if (updateHash) {
    history.replaceState(null, "", `#jogo/${encodeURIComponent(game.id)}`);
  }
}

function openLightbox(idx) {
  if (!state.lightboxItems.length) return;
  state.lightboxIndex = (idx + state.lightboxItems.length) % state.lightboxItems.length;
  const item = state.lightboxItems[state.lightboxIndex];
  els.lightboxImg.src = item.src;
  els.lightboxImg.alt = item.caption;
  els.lightboxCaption.textContent = item.caption;
  els.lightboxModal.classList.remove("hidden");
  document.body.style.overflow = "hidden";
}

function closeLightbox() {
  els.lightboxModal.classList.add("hidden");
  document.body.style.overflow = "";
}

function openAuthModal() {
  els.authUsername.value = state.currentUser?.name || "";
  els.authLogoutBtn.classList.toggle("hidden", !state.currentUser);
  els.authModal.classList.remove("hidden");
  document.body.style.overflow = "hidden";
  closeProfileMenu();
}

function closeAuthModal() {
  els.authModal.classList.add("hidden");
  document.body.style.overflow = "";
}

function closeGameModal() {
  state.activeGameId = null;
  els.gameModal.classList.add("hidden");
  document.body.style.overflow = "";
  if (location.hash) {
    history.replaceState(null, "", location.pathname + location.search);
  }
}

function openDsModal() {
  els.dsModalBody.innerHTML = renderDesignSystemPreview();
  els.dsModal.classList.remove("hidden");
  document.body.style.overflow = "hidden";
  closeProfileMenu();
  closeMobileDrawer();
}

function closeDsModal() {
  els.dsModal.classList.add("hidden");
  if (!state.activeGameId) document.body.style.overflow = "";
}

function openMobileDrawer() {
  els.mobileDrawerBackdrop.classList.remove("hidden");
  els.mobileMenuBtn.setAttribute("aria-expanded", "true");
  document.body.style.overflow = "hidden";
}

function closeMobileDrawer() {
  els.mobileDrawerBackdrop.classList.add("hidden");
  els.mobileMenuBtn.setAttribute("aria-expanded", "false");
  if (!state.activeGameId && els.dsModal.classList.contains("hidden")) {
    document.body.style.overflow = "";
  }
}

function toggleProfileMenu() {
  const isOpen = !els.profileMenu.classList.contains("hidden");
  els.profileMenu.classList.toggle("hidden", isOpen);
  els.profileBtn.setAttribute("aria-expanded", String(!isOpen));
}

function closeProfileMenu() {
  els.profileMenu.classList.add("hidden");
  els.profileBtn.setAttribute("aria-expanded", "false");
}

async function loadAutoPublishStatus() {
  try {
    const res = await fetch("/api/autopublish/status", { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state.autoPublishData = await res.json();
  } catch {
    state.autoPublishData = null;
  }
  await renderAdminPanel(els.autopublishView, {
    autoPublishProps: {
      data: state.autoPublishData,
      running: state.autoPublishRunning,
      feedback: state.autoPublishFeedback,
    },
    onCatalogMutated: () => {
      sessionStorage.removeItem(CACHE_KEY);
      loadGames(true);
    },
  });
}

async function triggerAutoPublishRun(sourceId = null) {
  if (state.autoPublishRunning) return;
  state.autoPublishRunning = true;
  state.autoPublishFeedback = null;
  await renderAdminPanel(els.autopublishView, {
    autoPublishProps: {
      data: state.autoPublishData,
      running: true,
      feedback: null,
    },
  });

  try {
    const res = await fetch("/api/autopublish/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(sourceId ? { sourceId } : {}),
    });
    const payload = await res.json();
    state.autoPublishRunning = false;
    state.autoPublishData = {
      state: payload.state,
      logs: payload.logs,
      quarantine: payload.quarantine || [],
    };
    if (payload.skipped) {
      state.autoPublishFeedback = { type: "warning", text: payload.reason };
    } else {
      const s = payload.summary;
      state.autoPublishFeedback = {
        type: "success",
        text: `Importação concluída! Encontrados: ${s.found} • Aprovados e publicados: +${s.imported} • Rejeitados (quarentena): ${s.rejected || 0} • Duplicidades evitadas: ${s.duplicatesAvoided}.`,
      };
      sessionStorage.removeItem(CACHE_KEY);
      await loadGames(true);
    }
  } catch (err) {
    state.autoPublishRunning = false;
    state.autoPublishFeedback = {
      type: "error",
      text: `Falha ao executar descoberta: ${err.message}`,
    };
  }

  await renderAdminPanel(els.autopublishView, {
    autoPublishProps: {
      data: state.autoPublishData,
      running: false,
      feedback: state.autoPublishFeedback,
    },
  });
}

/* ==========================================================================
   LOAD DATA (CACHE + STATIC BACKEND SNAPSHOT)
   ========================================================================== */

async function loadGames(forceRefresh = false) {
  state.loading = true;
  state.error = null;
  renderCatalog();

  try {
    const cached = !forceRefresh ? readCatalogCache() : null;
    if (cached) {
      state.games = deduplicateAndFilterApproved(cached.games);
      state.discoveryMeta = cached.discoveryMeta;
    } else {
      const [gamesRes, metaRes] = await Promise.all([
        fetch("data/games.json", { cache: "no-store" }),
        fetch("data/discovery-meta.json", { cache: "no-store" }).catch(() => null),
      ]);
      if (!gamesRes.ok) throw new Error(`HTTP ${gamesRes.status} ao carregar o catálogo.`);
      const rawGames = await gamesRes.json();
      const meta = metaRes && metaRes.ok ? await metaRes.json() : null;

      state.games = deduplicateAndFilterApproved(rawGames);
      state.discoveryMeta = meta;
      writeCatalogCache(state.games, meta);
    }

    state.loading = false;

    setupHero();
    renderWeeklySection();
    renderHomePortsSection();
    renderRecentSection();
    renderHomeCollections();
    populateDeviceList();
    if (state.selectedDevice) {
      els.deviceSearchInput.value = state.selectedDevice.name;
      renderDeviceCompatibility(state.selectedDevice);
    }
    renderCatalogHeader();
    renderCatalog();

    const rawHash = decodeURIComponent(location.hash.replace(/^#/, ""));
    const hashId = rawHash.startsWith("jogo/") ? rawHash.slice(5) : rawHash;
    if (hashId && state.games.some((g) => g.id === hashId)) {
      openGameModal(hashId, false);
    }
  } catch (err) {
    state.loading = false;
    state.error =
      "Não foi possível consultar o catálogo agora. Verifique a conexão ou o servidor local e tente novamente.";
    renderCatalog();
    console.error("Erro ao carregar catálogo:", err);
  }
}

/* ==========================================================================
   EVENTS
   ========================================================================== */

function bindEvents() {
  els.navItems.forEach((item) => {
    item.addEventListener("click", (e) => {
      e.preventDefault();
      setActiveSection(item.dataset.nav, true);
    });
  });

  // Hero controls
  els.heroViewGame?.addEventListener("click", () => {
    if (els.heroViewGame.dataset.gameId) openGameModal(els.heroViewGame.dataset.gameId);
  });
  els.heroExplorePorts?.addEventListener("click", () => setActiveSection("ports", true));
  els.heroPrev?.addEventListener("click", () => {
    goToHeroSlide(state.heroIndex - 1);
    startHeroAutoplay();
  });
  els.heroNext?.addEventListener("click", () => {
    goToHeroSlide(state.heroIndex + 1);
    startHeroAutoplay();
  });
  els.heroDots?.addEventListener("click", (e) => {
    const dot = e.target.closest("[data-hero-dot]");
    if (!dot) return;
    goToHeroSlide(Number(dot.dataset.heroDot));
    startHeroAutoplay();
  });
  els.heroShowcase?.addEventListener("mouseenter", stopHeroAutoplay);
  els.heroShowcase?.addEventListener("mouseleave", startHeroAutoplay);

  // Home Ports platform filters
  els.homePlatformBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      state.homePlatform = btn.dataset.homePlatform;
      renderHomePortsSection();
    });
  });

  // Device Finder
  els.findDeviceBtn?.addEventListener("click", () => {
    const match = findMatchingDevice(els.deviceSearchInput.value);
    if (!match) {
      els.deviceSearchInput.focus();
      return;
    }
    saveSelectedDevice(match);
    renderDeviceCompatibility(match);
  });

  els.deviceSearchInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      els.findDeviceBtn.click();
    }
  });

  els.toggleCustomDeviceBtn?.addEventListener("click", () => {
    els.customDeviceForm.classList.toggle("hidden");
    if (!els.customDeviceForm.classList.contains("hidden")) els.customDeviceName.focus();
  });

  els.customDeviceForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = els.customDeviceName.value.trim();
    if (!name) return;
    const customDevice = {
      name,
      ram: els.customDeviceRam.value,
      tier: els.customDeviceTier.value,
    };
    saveCustomDevice(customDevice);
    populateDeviceList();
    els.deviceSearchInput.value = customDevice.name;
    saveSelectedDevice(customDevice);
    renderDeviceCompatibility(customDevice);
    els.customDeviceForm.reset();
    els.customDeviceForm.classList.add("hidden");
  });

  els.deviceClearBtn?.addEventListener("click", () => {
    els.deviceSearchInput.value = "";
    saveSelectedDevice(null);
    renderDeviceCompatibility(null);
  });

  // Abas das 3 categorias independentes do catálogo
  els.catalogBucketBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      state.catalogBucket = btn.dataset.catalogBucket;
      state.page = 1;
      renderCatalogHeader();
      renderCatalog();
    });
  });

  // Pesquisa sincronizada + sugestões em tempo real
  const handleSearchInput = (e) => {
    syncSearchInputs(e.target.value);
    if (state.activeSection !== "explorar" && state.activeSection !== "ports") {
      setActiveSection("explorar", false);
    } else {
      renderCatalog();
    }
    if (e.target === els.catalogSearch) {
      renderSearchSuggestions(e.target.value);
    }
  };

  els.headerSearch?.addEventListener("input", handleSearchInput);
  els.catalogSearch?.addEventListener("input", handleSearchInput);
  els.mobileSearch?.addEventListener("input", handleSearchInput);

  els.catalogSuggestions?.addEventListener("click", (e) => {
    const item = e.target.closest("[data-suggestion-id]");
    if (!item) return;
    els.catalogSuggestions.classList.add("hidden");
    openGameModal(item.dataset.suggestionId);
  });

  els.headerSearchClear?.addEventListener("click", () => {
    syncSearchInputs("");
    renderSearchSuggestions("");
    renderCatalog();
  });

  els.catalogSearchClear?.addEventListener("click", () => {
    syncSearchInputs("");
    renderSearchSuggestions("");
    renderCatalog();
  });

  // Sidebar filtros (desktop aplica ao clicar "Aplicar filtros" ou ao marcar checkbox)
  els.applyFiltersBtn?.addEventListener("click", () => {
    state.filters = readFiltersFromSidebar();
    state.page = 1;
    renderCatalog();
    closeFilterDrawer();
  });

  els.filterSidebar?.addEventListener("change", () => {
    if (window.innerWidth > 1024) {
      state.filters = readFiltersFromSidebar();
      state.page = 1;
      renderCatalog();
    }
  });

  els.sidebarClearBtn?.addEventListener("click", () => {
    resetAllFilters();
    closeFilterDrawer();
  });

  els.clearFiltersBtn?.addEventListener("click", resetAllFilters);

  els.mobileFilterTrigger?.addEventListener("click", openFilterDrawer);
  els.filterDrawerClose?.addEventListener("click", closeFilterDrawer);
  els.filterBackdrop?.addEventListener("click", closeFilterDrawer);

  // Remover chips ativos
  els.activeChips?.addEventListener("click", (e) => {
    const chip = e.target.closest("[data-remove-chip]");
    if (!chip) return;
    const group = chip.dataset.removeChip;
    const val = chip.dataset.chipValue;
    if (group === "compatibleWithMyDevice") {
      state.filters.compatibleWithMyDevice = false;
    } else if (group === "favoritesOnly") {
      state.favoritesOnly = false;
      els.favoritesFilter.checked = false;
    } else if (Array.isArray(state.filters[group])) {
      state.filters[group] = state.filters[group].filter((item) => item !== val);
    }
    state.page = 1;
    syncCheckboxesFromState();
    renderCatalog();
  });

  els.favoritesFilter?.addEventListener("change", (e) => {
    state.favoritesOnly = e.target.checked;
    state.page = 1;
    renderCatalog();
  });

  els.sortSelect?.addEventListener("change", (e) => {
    state.sort = e.target.value;
    state.page = 1;
    renderCatalog();
  });

  els.pagination?.addEventListener("click", (e) => {
    const pageBtn = e.target.closest("[data-page]");
    if (!pageBtn || pageBtn.disabled) return;
    state.page = Number(pageBtn.dataset.page);
    renderCatalog();
    els.catalogView.scrollIntoView({ behavior: "smooth" });
  });

  // Delegação global
  document.addEventListener("click", (e) => {
    const authTrigger = e.target.closest("[data-open-auth]");
    if (authTrigger) {
      openAuthModal();
      return;
    }

    const lightboxBtn = e.target.closest("[data-lightbox-idx]");
    if (lightboxBtn) {
      openLightbox(Number(lightboxBtn.dataset.lightboxIdx));
      return;
    }

    if (e.target.closest("#detail-back-btn")) {
      setActiveSection(state.previousSection || "inicio", true);
      return;
    }

    if (e.target.closest("#detail-go-downloads")) {
      document.getElementById("sec-downloads")?.scrollIntoView({ behavior: "smooth" });
      return;
    }

    if (e.target.closest("[data-scroll-install]")) {
      document.getElementById("sec-install")?.scrollIntoView({ behavior: "smooth" });
      return;
    }

    if (e.target.closest("#detail-share-btn")) {
      const shareBtn = e.target.closest("#detail-share-btn");
      const url = `${location.origin}${location.pathname}#jogo/${encodeURIComponent(state.activeGameId || "")}`;
      navigator.clipboard?.writeText(url).catch(() => {});
      shareBtn.textContent = "✅ LINK COPIADO!";
      return;
    }

    if (e.target.closest("#toggle-bench-form-btn")) {
      document.getElementById("bench-form-slot")?.classList.toggle("hidden");
      return;
    }

    if (e.target.closest("#toggle-review-form-btn")) {
      document.getElementById("review-form-slot")?.classList.toggle("hidden");
      return;
    }

    const reportBtn = e.target.closest("[data-report-review]");
    if (reportBtn && state.activeGameId) {
      reportReview(state.activeGameId, reportBtn.dataset.reportReview);
      renderActiveGameDetail();
      return;
    }

    const favBtn = e.target.closest("[data-toggle-fav]");
    if (favBtn) {
      toggleFavorite(favBtn.dataset.toggleFav);
      return;
    }

    const quickBtn = e.target.closest("[data-toggle-quick]");
    if (quickBtn) {
      const id = quickBtn.dataset.toggleQuick;
      if (state.quickInfoOpenIds.has(id)) state.quickInfoOpenIds.delete(id);
      else state.quickInfoOpenIds.add(id);
      renderCatalog();
      return;
    }

    const navDynamic = e.target.closest("[data-nav]");
    if (navDynamic && !navDynamic.closest("header, .mobile-drawer, footer")) {
      e.preventDefault();
      setActiveSection(navDynamic.dataset.nav, true);
      return;
    }

    const tagBtn = e.target.closest("[data-catalog-tag]");
    if (tagBtn) {
      state.activeTag = tagBtn.dataset.catalogTag || "all";
      document.querySelectorAll("[data-catalog-tag]").forEach((b) => b.classList.toggle("is-active", b === tagBtn));
      state.page = 1;
      renderCatalog();
      return;
    }

    const colBtn = e.target.closest("[data-open-collection]");
    if (colBtn) {
      const cid = colBtn.dataset.openCollection;
      state.filters = createEmptyFilters();
      state.catalogBucket = "available";
      state.activeTag = "all";
      if (cid === "pc") state.filters.platformFamily = ["PC"];
      else if (cid === "60fps") state.activeTag = "60fps";
      else if (cid === "gamepad") state.activeTag = "gamepad";
      syncCheckboxesFromState();
      document.querySelectorAll("[data-catalog-tag]").forEach((b) => b.classList.toggle("is-active", b.dataset.catalogTag === state.activeTag));
      setActiveSection("explorar", true);
      return;
    }

    const attrBtn = e.target.closest("[data-report-attribution]");
    if (attrBtn) {
      const gTitle = attrBtn.dataset.gameTitle || attrBtn.dataset.reportAttribution;
      const note = prompt(`Informe a correção de créditos, autor ou fonte oficial para "${gTitle}":`);
      if (note === null || !note.trim()) return;
      apiFetch("/api/hub/suggestions", {
        method: "POST",
        body: {
          type: "attribution",
          title: `Correção de créditos: ${gTitle}`,
          url: location.href,
          notes: note.trim(),
          author: state.currentUser?.name || "Comunidade",
          clientId: getClientId(),
        },
      })
        .then(() => showToast("Solicitação de correção de créditos enviada para o Painel Admin!"))
        .catch((err) => showToast(err.message, true));
      return;
    }

    const brokenBtn = e.target.closest("[data-report-broken-link]");
    if (brokenBtn) {
      const gTitle = brokenBtn.dataset.gameTitle || brokenBtn.dataset.reportBrokenLink;
      const note = prompt(`Qual link de "${gTitle}" está quebrado ou fora do ar? (Opcional: informe detalhes)`);
      if (note === null) return;
      apiFetch("/api/hub/suggestions", {
        method: "POST",
        body: {
          type: "broken_link",
          title: `Link quebrado: ${gTitle}`,
          url: location.href,
          notes: note.trim() || "Usuário reportou link quebrado na Central de Downloads.",
          author: state.currentUser?.name || "Comunidade",
          clientId: getClientId(),
        },
      })
        .then(() => showToast("Denúncia de link quebrado enviada para o Painel Admin!"))
        .catch((err) => showToast(err.message, true));
      return;
    }

    const openLabGame = e.target.closest("[data-open-lab-game]");
    if (openLabGame) {
      setActiveSection("lab", true, { prefillGameId: openLabGame.dataset.openLabGame, openForm: true });
      return;
    }

    const openCfgGame = e.target.closest("[data-open-config-game]");
    if (openCfgGame) {
      setActiveSection("comunidade", true, { prefillGameId: openCfgGame.dataset.openConfigGame, openForm: true });
      return;
    }

    const openBtn = e.target.closest("[data-open-game]");
    if (openBtn) {
      openGameModal(openBtn.dataset.openGame, true, openBtn.dataset.scrollSec || null);
      return;
    }

    const emptyAct = e.target.closest("[data-empty-action]");
    if (emptyAct) {
      const action = emptyAct.dataset.emptyAction;
      if (action === "reset-filters") resetAllFilters();
      if (action === "retry-load") loadGames(true);
      if (action === "go-catalog") setActiveSection("explorar", true);
      if (action === "go-home") setActiveSection("inicio", true);
      if (action === "go-dispositivo") setActiveSection("dispositivo", true);
      if (action === "open-ds") openDsModal();
      if (action === "reset-home-ports") {
        state.homePlatform = "all";
        renderHomePortsSection();
      }
      return;
    }

    const errAct = e.target.closest("[data-error-action]");
    if (errAct && errAct.dataset.errorAction === "retry-load") {
      loadGames(true);
      return;
    }

    if (
      !els.profileMenu.classList.contains("hidden") &&
      !e.target.closest("#profile-dropdown")
    ) {
      closeProfileMenu();
    }

    if (
      !els.catalogSuggestions.classList.contains("hidden") &&
      !e.target.closest("#catalog-search-wrap")
    ) {
      els.catalogSuggestions.classList.add("hidden");
    }
  });

  // Eventos do painel AUTO PUBLISH
  els.autopublishView?.addEventListener("click", async (e) => {
    const runSrcBtn = e.target.closest("[data-run-source]");
    if (runSrcBtn) {
      triggerAutoPublishRun(runSrcBtn.dataset.runSource);
      return;
    }

    if (e.target.closest("#ap-run-now-btn")) {
      triggerAutoPublishRun();
      return;
    }

    if (e.target.closest("#ap-sync-catalog-btn")) {
      sessionStorage.removeItem(CACHE_KEY);
      await loadGames(true);
      state.autoPublishFeedback = {
        type: "success",
        text: `Catálogo sincronizado com ${state.games.length} jogos publicados.`,
      };
      await loadAutoPublishStatus();
      return;
    }

    const toggleBtn = e.target.closest("#ap-toggle-enabled-btn");
    if (toggleBtn) {
      const enabled = toggleBtn.dataset.nextEnabled === "true";
      await fetch("/api/autopublish/toggle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled }),
      });
      state.autoPublishFeedback = {
        type: "success",
        text: enabled ? "Publicação automática ativada." : "Automação pausada.",
      };
      await loadAutoPublishStatus();
      return;
    }

    const srcToggle = e.target.closest("[data-toggle-source]");
    if (srcToggle) {
      const id = srcToggle.dataset.toggleSource;
      const enabled = srcToggle.dataset.sourceNext === "true";
      await fetch(`/api/autopublish/sources/${encodeURIComponent(id)}/toggle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled }),
      });
      await loadAutoPublishStatus();
    }
  });

  els.autopublishView?.addEventListener("submit", async (e) => {
    if (e.target.id === "ap-schedule-form") {
      e.preventDefault();
      const fd = new FormData(e.target);
      await fetch("/api/autopublish/schedules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          discoveryHours: Number(fd.get("discoveryHours")),
          versionCheckHours: Number(fd.get("versionCheckHours")),
          linkCheckHours: Number(fd.get("linkCheckHours")),
          metadataRefreshHours: Number(fd.get("metadataRefreshHours")),
          sourceScanHours: Number(fd.get("metadataRefreshHours")),
        }),
      });
      state.autoPublishFeedback = {
        type: "success",
        text: "Intervalos do agendador atualizados com sucesso.",
      };
      await loadAutoPublishStatus();
    }

    if (e.target.id === "ap-credentials-form") {
      e.preventDefault();
      const fd = new FormData(e.target);
      await fetch("/api/autopublish/credentials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          githubToken: String(fd.get("githubToken") || ""),
          itchApiKey: String(fd.get("itchApiKey") || ""),
          gameJoltKey: String(fd.get("gameJoltKey") || ""),
        }),
      });
      state.autoPublishFeedback = {
        type: "success",
        text: "Credenciais salvas no backend.",
      };
      await loadAutoPublishStatus();
    }
  });

  // Submissão de Avaliação (persistida no backend /api/hub/reviews)
  els.gameDetailView?.addEventListener("submit", async (e) => {
    if (e.target.id === "review-form" && state.activeGameId && state.currentUser) {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await apiFetch("/api/hub/reviews", {
          method: "POST",
          body: {
            gameId: state.activeGameId,
            rating: Number(fd.get("rating") || 5),
            device: String(fd.get("device") || "").trim(),
            comment: String(fd.get("comment") || "").trim(),
            author: state.currentUser.name,
            clientId: getClientId(),
          },
        });
        showToast("Avaliação publicada!");
        renderActiveGameDetail();
      } catch (err) {
        const errBox = document.getElementById("review-form-error");
        if (errBox) {
          errBox.innerHTML = `<div class="alert alert--error"><span>${escapeHtml(err.message)}</span></div>`;
        }
      }
    }
  });

  // Lightbox & Auth Modal
  els.lightboxClose?.addEventListener("click", closeLightbox);
  els.lightboxModal?.addEventListener("click", (e) => {
    if (e.target === els.lightboxModal) closeLightbox();
  });
  els.lightboxPrev?.addEventListener("click", () => openLightbox(state.lightboxIndex - 1));
  els.lightboxNext?.addEventListener("click", () => openLightbox(state.lightboxIndex + 1));

  els.authModalClose?.addEventListener("click", closeAuthModal);
  els.authModal?.addEventListener("click", (e) => {
    if (e.target === els.authModal) closeAuthModal();
  });
  els.authForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = els.authUsername.value.trim();
    if (!name) return;
    state.currentUser = { name };
    saveLocalUser(state.currentUser);
    updateProfileInfo();
    closeAuthModal();
    if (state.activeGameId) renderActiveGameDetail();
  });
  els.authLogoutBtn?.addEventListener("click", () => {
    state.currentUser = null;
    saveLocalUser(null);
    updateProfileInfo();
    closeAuthModal();
    if (state.activeGameId) renderActiveGameDetail();
  });

  // Perfil dropdown
  els.profileBtn?.addEventListener("click", toggleProfileMenu);

  document.getElementById("profile-view-favs")?.addEventListener("click", () => {
    state.favoritesOnly = true;
    els.favoritesFilter.checked = true;
    closeProfileMenu();
    setActiveSection("explorar", true);
  });

  document.getElementById("profile-clear-favs")?.addEventListener("click", () => {
    state.favorites = [];
    saveFavorites();
    updateProfileInfo();
    renderCatalog();
    closeProfileMenu();
  });

  // Mobile drawer
  els.mobileMenuBtn?.addEventListener("click", openMobileDrawer);
  els.mobileDrawerClose?.addEventListener("click", closeMobileDrawer);
  els.mobileDrawerBackdrop?.addEventListener("click", (e) => {
    if (e.target === els.mobileDrawerBackdrop) closeMobileDrawer();
  });

  // Modals
  els.gameModalClose?.addEventListener("click", closeGameModal);
  els.gameModal?.addEventListener("click", (e) => {
    if (e.target === els.gameModal) closeGameModal();
  });

  els.modalFavBtn?.addEventListener("click", () => {
    if (state.activeGameId) toggleFavorite(state.activeGameId);
  });

  els.copyLinkBtn?.addEventListener("click", async () => {
    if (!state.activeGameId) return;
    const url = `${location.origin}${location.pathname}#${encodeURIComponent(state.activeGameId)}`;
    try {
      await navigator.clipboard.writeText(url);
      els.copyLinkBtn.textContent = "✅ Link copiado!";
    } catch {
      els.copyLinkBtn.textContent = "Link na barra do navegador";
    }
  });

  els.openDsButtons.forEach((btn) => btn.addEventListener("click", openDsModal));
  els.dsModalClose?.addEventListener("click", closeDsModal);
  els.dsModal?.addEventListener("click", (e) => {
    if (e.target === els.dsModal) closeDsModal();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (state.activeGameId) closeGameModal();
    else if (!els.dsModal.classList.contains("hidden")) closeDsModal();
    else if (els.filterSidebar.classList.contains("is-open")) closeFilterDrawer();
    else if (!els.mobileDrawerBackdrop.classList.contains("hidden")) closeMobileDrawer();
    else closeProfileMenu();
  });
  bindHubViewEvents(els.hubView);
  bindAdminEvents(els.autopublishView);

  window.addEventListener("hashchange", () => {
    const rawHash = decodeURIComponent(location.hash.replace(/^#/, ""));
    const hashId = rawHash.startsWith("jogo/") ? rawHash.slice(5) : "";
    if (hashId && state.games.some((g) => g.id === hashId)) {
      openGameModal(hashId, false);
    }
  });
}

async function renderHomeEditorialContent() {
  const slot = document.getElementById("home-editorial-slot");
  if (!slot) return;
  try {
    const res = await apiFetch("/api/hub/content");
    const banners = (res.items || []).filter((c) => c.type === "banner" || c.type === "notice").slice(0, 3);
    if (!banners.length) {
      slot.innerHTML = "";
      return;
    }
    slot.innerHTML = banners
      .map(
        (b) => `
      <div class="alert ${b.type === "notice" ? "alert--warning" : ""}" style="margin-bottom:14px;border-color:var(--purple-border);background:var(--bg-secondary);">
        <div class="alert__content">
          <span class="alert__title">${b.type === "banner" ? "📢" : "⚠️"} ${escapeHtml(b.title)}</span>
          ${b.body ? `<span>${escapeHtml(b.body)}</span>` : ""}
        </div>
        ${b.url ? `<a class="btn btn-primary btn-sm" href="${escapeHtml(b.url)}" target="_blank" rel="noopener noreferrer">Acessar ↗</a>` : ""}
      </div>
    `
      )
      .join("");
  } catch {
    // ignore
  }
}

updateProfileInfo();
bindEvents();
loadGames();
renderHomeEditorialContent();
