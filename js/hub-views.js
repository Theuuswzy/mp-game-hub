/* ==========================================================================
   MP GAME HUB 2.0 — MÓDULOS INTERATIVOS
   - Emuladores | Winlator & GameHub | Drivers GPU | Game Test Lab
   - Meu Dispositivo | Comunidade (Configurações Testadas + Sugestões)
   Todos os dados vêm da API (/api/hub/*) com persistência real no servidor.
   ========================================================================== */

import { escapeHtml, renderEmptyState, renderCompatBadge } from "./components.js";
import {
  apiFetch,
  formatIsoDate,
  getClientId,
  getDrivers,
  getEmulators,
  getReference,
  loadMyDevice,
  saveMyDevice,
  showToast,
} from "./hub-client.js";
import {
  DRIVER_STABILITY_LABELS,
  GPU_VENDORS,
  PERFORMANCE_LABELS,
  STABILITY_LABELS,
  VERIFICATION_LABELS,
  driverCompatibleWithSoc,
  estimateForGame,
  performanceBucket,
  resolveDeviceSoc,
} from "../shared/compat.mjs";

const EMU_KIND_LABEL = {
  official: { text: "Oficial", cls: "badge--ok" },
  fork: { text: "Fork comunitário", cls: "badge--purple" },
  community: { text: "Comunitário", cls: "" },
  "closed-source": { text: "Oficial (código fechado)", cls: "badge--warn" },
  discontinued: { text: "Descontinuado", cls: "badge--danger" },
};

const MAINT_BADGE = {
  active: { text: "Ativo", cls: "badge--ok" },
  slow: { text: "Poucas atualizações", cls: "badge--warn" },
  stale: { text: "Sem atualizações recentes", cls: "badge--danger" },
  archived: { text: "Arquivado", cls: "badge--danger" },
  discontinued: { text: "Descontinuado", cls: "badge--danger" },
  unknown: { text: "Sem rastreamento automático", cls: "" },
};

const viewState = {
  section: null,
  container: null,
  games: [],
  currentUser: null,
  onDeviceChanged: null,
  // Filters
  emuCategory: "all",
  emuKind: "all",
  emuSearch: "",
  driverVendor: "all",
  driverType: "all",
  driverCompatOnly: false,
  driverSearch: "",
  labTab: "proven", // proven | community | estimate | compare
  labCompareGameId: "",
  labQuery: "",
  labApp: "",
  labGpu: "",
  labDriver: "",
  labPerf: "",
  labShowForm: false,
  labPrefillGameId: "",
  labUploadedEvidence: [],
  commTab: "configs", // configs | suggest | notifications | content
  cfgQuery: "",
  cfgApp: "",
  cfgGpu: "",
  cfgShowForm: false,
  cfgEditingId: null,
  cfgPrefillGameId: "",
  openCommentsFor: new Set(),
  commentsCache: {},
  // My Device builder
  devBrand: "",
  devModelId: "",
  devSocId: "",
  devSearch: "",
  devEditing: false,
  devManualMode: false,
};

function formatDeviceName(brand, model) {
  const b = String(brand || "").trim();
  const m = String(model || "").trim();
  if (!b) return m;
  if (m.toLowerCase().startsWith(b.toLowerCase())) return m;
  return `${b} ${m}`;
}

function currentAuthor() {
  return viewState.currentUser?.name || "Comunidade";
}

function getSavedDeviceResolved(ref) {
  const saved = loadMyDevice();
  if (!saved) return { saved: null, device: null, soc: null };
  if (saved.manual) {
    const device = {
      id: saved.deviceId || "manual",
      brand: saved.brand || "Personalizado",
      model: saved.model || "Meu Aparelho",
      ramGb: saved.ramGb || null,
      androidLaunch: saved.android || null,
      storage: saved.storage || null,
    };
    const soc = {
      id: "manual",
      name: saved.socName || "Não informado",
      cpu: saved.socName || "Não informado",
      gpu: saved.gpu || "Não informada",
      gpuVendor: saved.gpuVendor || "Qualcomm Adreno",
      gpuFamily: saved.gpuFamily || (saved.gpuVendor === "Qualcomm Adreno" ? "Adreno 7xx" : "Mali Valhall"),
      vulkan: saved.vulkan || "Não informado",
      arch: saved.arch || "ARM64-v8a",
      tier: saved.tier || "mid",
    };
    return { saved, device, soc };
  }
  const device = ref.devices.find((d) => d.id === saved.deviceId) || null;
  const soc = device ? resolveDeviceSoc(device, ref.socs, saved.socId) : ref.socs.find((s) => s.id === saved.socId) || null;
  return { saved, device, soc };
}

/* ==========================================================================
   1. CENTRAL DE EMULADORES
   ========================================================================== */

function renderEmulatorCard(e) {
  const kind = EMU_KIND_LABEL[e.kind] || { text: e.kind, cls: "" };
  const maint = e.maintenance ? MAINT_BADGE[e.maintenance.state] || MAINT_BADGE.unknown : MAINT_BADGE.unknown;
  const isStale = e.kind === "discontinued" || ["stale", "archived", "discontinued"].includes(e.maintenance?.state);
  const avatar = e.logo?.url
    ? `<img class="hub-avatar" src="${escapeHtml(e.logo.url)}" alt="${escapeHtml(e.name)}" loading="lazy" />`
    : `<div class="hub-avatar">${escapeHtml(e.name.slice(0, 2).toUpperCase())}</div>`;

  return `
    <article class="hub-card ${isStale ? "hub-card--danger" : e.kind === "official" ? "hub-card--highlight" : ""}">
      <div class="hub-card__head">
        <div style="display:flex;gap:12px;align-items:center;">
          ${avatar}
          <div>
            <h3 class="hub-card__title">${escapeHtml(e.name)}</h3>
            <div class="hub-card__meta">${escapeHtml(e.developer)} • ${escapeHtml(e.emulates)}</div>
          </div>
        </div>
      </div>

      <div style="display:flex;flex-wrap:wrap;gap:6px;">
        <span class="badge ${kind.cls}">${escapeHtml(kind.text)}</span>
        <span class="badge ${maint.cls}" title="${escapeHtml(e.maintenance?.detail || "")}">${escapeHtml(maint.text)}</span>
        <span class="badge">Versão: ${escapeHtml(e.currentVersion || (e.repo ? "Ver releases" : "Site oficial"))}</span>
        ${e.currentVersionDate ? `<span class="badge">${escapeHtml(formatIsoDate(e.currentVersionDate))}</span>` : ""}
      </div>

      <p class="hub-card__desc">${escapeHtml(e.description)}</p>
      ${e.notice ? `<div style="font-size:0.78rem;color:var(--alert-yellow);">⚠ ${escapeHtml(e.notice)}</div>` : ""}

      ${
        e.images?.length
          ? `<div class="evidence-row">${e.images
              .slice(0, 3)
              .map((img) => `<a href="${escapeHtml(img.url)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(img.source)}"><img class="evidence-thumb" src="${escapeHtml(img.url)}" alt="Screenshot ${escapeHtml(e.name)}" loading="lazy" /></a>`)
              .join("")}</div>`
          : ""
      }

      ${
        e.requirements?.length
          ? `<details class="hub-details"><summary>Requisitos &amp; Tutorial <span>▾</span></summary>
              <div style="font-size:0.82rem;color:var(--text-secondary);display:flex;flex-direction:column;gap:8px;">
                <div><strong>Requisitos:</strong><ul style="margin:4px 0 0 18px;">${e.requirements.map((r) => `<li>${escapeHtml(r)}</li>`).join("")}</ul></div>
                ${e.tutorial?.length ? `<div><strong>Como instalar:</strong><ol style="margin:4px 0 0 18px;">${e.tutorial.map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ol></div>` : ""}
              </div>
            </details>`
          : ""
      }

      ${
        e.versions?.length
          ? `<details class="hub-details"><summary>Histórico de versões (${e.versions.length}) <span>▾</span></summary>
              <div style="display:flex;flex-direction:column;gap:8px;max-height:220px;overflow-y:auto;">
                ${e.versions
                  .slice(0, 6)
                  .map(
                    (v) => `
                  <div style="font-size:0.8rem;border-bottom:1px solid var(--border-subtle);padding-bottom:6px;">
                    <div style="display:flex;justify-content:space-between;gap:8px;">
                      <strong>${escapeHtml(v.tag)} ${v.prerelease ? "(Pré-release)" : ""}</strong>
                      <span style="color:var(--text-muted);">${escapeHtml(formatIsoDate(v.publishedAt))}</span>
                    </div>
                    ${v.notes ? `<div style="color:var(--text-secondary);margin-top:3px;">${escapeHtml(v.notes.slice(0, 220))}${v.notes.length > 220 ? "…" : ""}</div>` : ""}
                  </div>
                `
                  )
                  .join("")}
              </div>
            </details>`
          : ""
      }

      <div class="hub-card__actions">
        ${e.downloadPage ? `<a class="btn btn-primary btn-sm" href="${escapeHtml(e.downloadPage)}" target="_blank" rel="noopener noreferrer">Download / Releases Oficiais ↗</a>` : ""}
        ${e.site && e.site !== e.downloadPage ? `<a class="btn btn-secondary btn-sm" href="${escapeHtml(e.site)}" target="_blank" rel="noopener noreferrer">Site Oficial ↗</a>` : ""}
        ${e.repo ? `<a class="btn btn-ghost btn-sm" href="https://github.com/${escapeHtml(e.repo)}" target="_blank" rel="noopener noreferrer">GitHub ↗</a>` : ""}
        ${(e.compatLinks || []).map((c) => `<a class="btn btn-ghost btn-sm" href="${escapeHtml(c.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(c.label)} ↗</a>`).join("")}
      </div>
    </article>
  `;
}

async function renderEmulatorsView() {
  const data = await getEmulators();
  const all = data.items || [];
  const filtered = all.filter((e) => {
    if (viewState.emuCategory !== "all" && e.category !== viewState.emuCategory) return false;
    if (viewState.emuKind !== "all" && e.kind !== viewState.emuKind) return false;
    if (viewState.emuSearch) {
      const q = viewState.emuSearch.toLowerCase();
      if (!`${e.name} ${e.emulates} ${e.developer} ${e.description}`.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  return `
    <div class="container">
      <div class="hub-header">
        <div>
          <div class="hub-eyebrow">✦ Central de Emulação Android</div>
          <h1 class="hub-title">EMULADORES &amp; CAMADAS DE COMPATIBILIDADE</h1>
          <p class="hub-subtitle">Projetos oficiais, forks comunitários e alternativas ativas com versões sincronizadas diretamente das releases públicas do GitHub. Projetos descontinuados são sinalizados explicitamente.</p>
        </div>
        <span class="badge badge--purple">${all.length} projetos catalogados</span>
      </div>

      <div class="hub-tabs">
        ${[
          ["all", "Todos"],
          ["windows-layer", "PC / Windows (Winlator, GameHub, GameNative)"],
          ["console", "Consoles (Dolphin, PPSSPP, Vita3K, Azahar, PS2)"],
          ["retro", "Multi-sistema / Retro"],
        ]
          .map(([val, lbl]) => `<button type="button" class="hub-tab ${viewState.emuCategory === val ? "is-active" : ""}" data-emu-cat="${val}">${lbl}</button>`)
          .join("")}
      </div>

      <div class="hub-filter-bar">
        <input class="text-input" id="emu-search" placeholder="Buscar por nome, console ou desenvolvedor..." value="${escapeHtml(viewState.emuSearch)}" />
        <select class="text-input" id="emu-kind">
          <option value="all" ${viewState.emuKind === "all" ? "selected" : ""}>Todos os tipos</option>
          <option value="official" ${viewState.emuKind === "official" ? "selected" : ""}>Apenas oficiais</option>
          <option value="fork" ${viewState.emuKind === "fork" ? "selected" : ""}>Forks comunitários</option>
          <option value="community" ${viewState.emuKind === "community" ? "selected" : ""}>Projetos comunitários</option>
          <option value="closed-source" ${viewState.emuKind === "closed-source" ? "selected" : ""}>Código fechado</option>
          <option value="discontinued" ${viewState.emuKind === "discontinued" ? "selected" : ""}>Descontinuados (histórico)</option>
        </select>
      </div>

      ${filtered.length ? `<div class="hub-grid-2">${filtered.map(renderEmulatorCard).join("")}</div>` : renderEmptyState({ icon: "🕹️", title: "Nenhum emulador encontrado", description: "Ajuste os filtros ou a busca para visualizar os projetos." })}
    </div>
  `;
}

/* ==========================================================================
   2. WINLATOR & GAMEHUB (HUB PC-NO-ANDROID)
   ========================================================================== */

async function renderWinlatorHubView() {
  const [emuRes, drvRes, cfgRes, testRes] = await Promise.all([
    getEmulators(),
    getDrivers(),
    apiFetch("/api/hub/configs?limit=6"),
    apiFetch("/api/hub/tests?limit=6"),
  ]);
  const pcApps = (emuRes.items || []).filter((e) => e.category === "windows-layer");
  const pcDrivers = (drvRes.items || []).filter((d) => ["turnip", "vortek", "dx-wrapper", "virgl", "zink"].includes(d.type));

  return `
    <div class="container">
      <div class="hub-header">
        <div>
          <div class="hub-eyebrow">✦ Jogos de PC no Android</div>
          <h1 class="hub-title">WINLATOR, GAMEHUB &amp; GAMENATIVE</h1>
          <p class="hub-subtitle">Central dedicada às camadas de execução de jogos de PC no Android (Wine, Box64, DXVK, VKD3D), com projetos oficiais, forks, drivers gráficos compatíveis e configurações testadas pela comunidade.</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-primary btn-sm" data-nav="lab">Abrir Game Test Lab</button>
          <button type="button" class="btn btn-secondary btn-sm" data-nav="comunidade">Configurações Testadas</button>
        </div>
      </div>

      <h2 style="font-size:1.15rem;margin-bottom:12px;">🖥️ Aplicativos &amp; Forks</h2>
      <div class="hub-grid-2" style="margin-bottom:28px;">
        ${pcApps.map(renderEmulatorCard).join("")}
      </div>

      <h2 style="font-size:1.15rem;margin-bottom:12px;">⚙️ Drivers &amp; Wrappers DirectX</h2>
      <div class="hub-grid-3" style="margin-bottom:28px;">
        ${pcDrivers
          .map(
            (d) => `
          <article class="hub-card">
            <h3 class="hub-card__title">${escapeHtml(d.name)}</h3>
            <div style="display:flex;flex-wrap:wrap;gap:6px;">
              <span class="badge badge--purple">${escapeHtml(d.category)}</span>
              ${d.currentVersion ? `<span class="badge">${escapeHtml(d.currentVersion)}</span>` : ""}
            </div>
            <p class="hub-card__desc">${escapeHtml(d.description)}</p>
            <div class="hub-card__actions">
              <button type="button" class="btn btn-secondary btn-sm" data-nav="drivers">Ver na Central de Drivers</button>
              <a class="btn btn-ghost btn-sm" href="${escapeHtml(d.originalSource || d.site)}" target="_blank" rel="noopener noreferrer">Fonte ↗</a>
            </div>
          </article>
        `
          )
          .join("")}
      </div>

      <div class="hub-grid-2">
        <div class="hub-card">
          <div class="hub-card__head">
            <h3 class="hub-card__title">🧪 Últimos testes no Game Test Lab</h3>
            <button type="button" class="btn btn-ghost btn-sm" data-nav="lab">Ver todos →</button>
          </div>
          ${
            (testRes.items || []).length
              ? testRes.items
                  .map(
                    (t) => `<div style="font-size:0.84rem;border-bottom:1px solid var(--border-subtle);padding-bottom:8px;">
                    <strong>${escapeHtml(t.gameTitle)}</strong> • ${escapeHtml(t.brand)} ${escapeHtml(t.model)}
                    <div style="color:var(--text-secondary);">${escapeHtml(t.appName)} • <strong>${t.fpsAvg} FPS</strong> • ${escapeHtml(VERIFICATION_LABELS[t.verification] || t.verification)}</div>
                  </div>`
                  )
                  .join("")
              : `<p class="hub-card__desc">Nenhum teste enviado ainda. Seja o primeiro no Game Test Lab!</p>`
          }
        </div>
        <div class="hub-card">
          <div class="hub-card__head">
            <h3 class="hub-card__title">📋 Últimas Configurações Testadas</h3>
            <button type="button" class="btn btn-ghost btn-sm" data-nav="comunidade">Ver todas →</button>
          </div>
          ${
            (cfgRes.items || []).length
              ? cfgRes.items
                  .map(
                    (c) => `<div style="font-size:0.84rem;border-bottom:1px solid var(--border-subtle);padding-bottom:8px;">
                    <strong>${escapeHtml(c.gameTitle)}</strong> (${escapeHtml(c.appName)})
                    <div style="color:var(--text-secondary);">${escapeHtml(c.brand)} ${escapeHtml(c.model)} • ${escapeHtml(c.gpu)} • 👍 ${c.stats?.worked || 0}</div>
                  </div>`
                  )
                  .join("")
              : `<p class="hub-card__desc">Nenhuma configuração compartilhada ainda. Compartilhe a sua na aba Comunidade!</p>`
          }
        </div>
      </div>
    </div>
  `;
}

/* ==========================================================================
   3. CENTRAL DE DRIVERS GPU (COM BLOQUEIO DE INCOMPATÍVEIS)
   ========================================================================== */

function renderDriverCard(d, userSoc) {
  const compat = userSoc ? driverCompatibleWithSoc(d, userSoc) : null;
  const stabLabel = DRIVER_STABILITY_LABELS[d.stability] || d.stability || "Sem classificação";
  const stabCls = d.stability === "stable" ? "badge--ok" : d.stability === "unstable" ? "badge--danger" : "badge--warn";

  return `
    <article class="hub-card ${compat === true ? "hub-card--highlight" : compat === false ? "hub-card--danger" : ""}">
      <div class="hub-card__head">
        <div>
          <h3 class="hub-card__title">${escapeHtml(d.name)}</h3>
          <div class="hub-card__meta">${escapeHtml(d.developer)} • ${escapeHtml(d.category)}</div>
        </div>
        <span class="badge ${stabCls}">${escapeHtml(stabLabel)}</span>
      </div>

      ${
        compat === true
          ? `<div class="badge badge--ok" style="align-self:flex-start;">✅ Compatível com sua GPU (${escapeHtml(userSoc.gpu)})</div>`
          : compat === false
          ? `<div class="alert alert--warning" style="padding:8px 12px;font-size:0.8rem;">🚫 <strong>NÃO compatível</strong> com sua GPU cadastrada (${escapeHtml(userSoc.gpu)} — ${escapeHtml(userSoc.gpuVendor)}). Não instale este driver no seu aparelho.</div>`
          : ""
      }

      <div style="display:flex;flex-wrap:wrap;gap:6px;">
        <span class="badge badge--purple">Versão: ${escapeHtml(d.currentVersion || (d.type === "system" ? "Firmware do aparelho" : "Ver fonte"))}</span>
        ${d.currentVersionDate ? `<span class="badge">Atualizado: ${escapeHtml(formatIsoDate(d.currentVersionDate))}</span>` : ""}
        <span class="badge">GPUs: ${escapeHtml((d.vendors || []).join(", "))}${d.families ? ` (${escapeHtml(d.families.join(", "))})` : ""}</span>
      </div>

      <p class="hub-card__desc">${escapeHtml(d.description)}</p>
      ${d.notice ? `<div style="font-size:0.78rem;color:var(--alert-yellow);">⚠ ${escapeHtml(d.notice)}</div>` : ""}

      ${
        d.apps?.length
          ? `<div style="font-size:0.8rem;color:var(--text-secondary);"><strong>Apps compatíveis:</strong> ${escapeHtml(d.apps.join(", "))}</div>`
          : ""
      }

      ${
        d.tutorial?.length || d.requirements?.length
          ? `<details class="hub-details"><summary>Requisitos &amp; Tutorial de instalação <span>▾</span></summary>
              <div style="font-size:0.82rem;color:var(--text-secondary);display:flex;flex-direction:column;gap:8px;">
                ${d.requirements?.length ? `<div><strong>Requisitos:</strong><ul style="margin:4px 0 0 18px;">${d.requirements.map((r) => `<li>${escapeHtml(r)}</li>`).join("")}</ul></div>` : ""}
                ${d.tutorial?.length ? `<div><strong>Instalação:</strong><ol style="margin:4px 0 0 18px;">${d.tutorial.map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ol></div>` : ""}
              </div>
            </details>`
          : ""
      }

      ${
        d.changelog?.length
          ? `<details class="hub-details"><summary>Changelog oficial (${d.changelog.length}) <span>▾</span></summary>
              <div style="display:flex;flex-direction:column;gap:8px;max-height:200px;overflow-y:auto;">
                ${d.changelog
                  .slice(0, 6)
                  .map(
                    (c) => `<div style="font-size:0.8rem;border-bottom:1px solid var(--border-subtle);padding-bottom:6px;">
                      <strong>${escapeHtml(c.tag)}</strong> <span style="color:var(--text-muted);">• ${escapeHtml(formatIsoDate(c.publishedAt))}</span>
                      ${c.notes ? `<div style="color:var(--text-secondary);margin-top:3px;">${escapeHtml(c.notes.slice(0, 260))}${c.notes.length > 260 ? "…" : ""}</div>` : ""}
                    </div>`
                  )
                  .join("")}
              </div>
            </details>`
          : ""
      }

      <div class="hub-card__actions">
        ${d.originalSource ? `<a class="btn btn-primary btn-sm" href="${escapeHtml(d.originalSource)}" target="_blank" rel="noopener noreferrer">Fonte Original ↗</a>` : ""}
        ${d.repo ? `<a class="btn btn-ghost btn-sm" href="https://github.com/${escapeHtml(d.repo)}" target="_blank" rel="noopener noreferrer">GitHub ↗</a>` : ""}
      </div>
    </article>
  `;
}

async function renderDriversView() {
  const [drvRes, ref] = await Promise.all([getDrivers(), getReference()]);
  const { saved, soc } = getSavedDeviceResolved(ref);
  const all = drvRes.items || [];

  const filtered = all.filter((d) => {
    if (viewState.driverCompatOnly && soc && !driverCompatibleWithSoc(d, soc)) return false;
    if (viewState.driverVendor !== "all" && !(d.vendors || []).includes(viewState.driverVendor)) return false;
    if (viewState.driverType !== "all" && d.type !== viewState.driverType) return false;
    if (viewState.driverSearch) {
      const q = viewState.driverSearch.toLowerCase();
      if (!`${d.name} ${d.category} ${d.developer} ${d.description} ${(d.families || []).join(" ")}`.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  return `
    <div class="container">
      <div class="hub-header">
        <div>
          <div class="hub-eyebrow">✦ Otimização Gráfica Android</div>
          <h1 class="hub-title">CENTRAL DE DRIVERS GPU</h1>
          <p class="hub-subtitle">Drivers Vulkan, Mesa Turnip, Vortek, VirGL, Zink e wrappers DirectX organizados por fabricante de GPU. Nunca recomendamos drivers incompatíveis com a GPU do seu aparelho.</p>
        </div>
        ${
          soc
            ? `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                <span class="badge badge--ok">📱 Sua GPU: ${escapeHtml(soc.gpu)} (${escapeHtml(soc.gpuVendor)})</span>
                <label class="hub-tab ${viewState.driverCompatOnly ? "is-active" : ""}" style="cursor:pointer;">
                  <input type="checkbox" id="driver-compat-only" ${viewState.driverCompatOnly ? "checked" : ""} style="accent-color:var(--purple-primary);" />
                  Só compatíveis com minha GPU
                </label>
              </div>`
            : `<button type="button" class="btn btn-secondary btn-sm" data-nav="dispositivo">📱 Cadastrar meu celular para filtrar GPU</button>`
        }
      </div>

      <div class="hub-tabs">
        <button type="button" class="hub-tab ${viewState.driverVendor === "all" ? "is-active" : ""}" data-drv-vendor="all">Todas as GPUs</button>
        ${GPU_VENDORS.map(
          (v) => `<button type="button" class="hub-tab ${viewState.driverVendor === v ? "is-active" : ""}" data-drv-vendor="${escapeHtml(v)}">${escapeHtml(v)}</button>`
        ).join("")}
      </div>

      <div class="hub-filter-bar">
        <input class="text-input" id="drv-search" placeholder="Buscar driver, versão, família (ex: Turnip, Adreno 7xx, Vortek)..." value="${escapeHtml(viewState.driverSearch)}" />
        <select class="text-input" id="drv-type">
          <option value="all" ${viewState.driverType === "all" ? "selected" : ""}>Todos os tipos</option>
          <option value="turnip" ${viewState.driverType === "turnip" ? "selected" : ""}>Mesa Turnip / AdrenoTools</option>
          <option value="vortek" ${viewState.driverType === "vortek" ? "selected" : ""}>Vortek</option>
          <option value="virgl" ${viewState.driverType === "virgl" ? "selected" : ""}>VirGL</option>
          <option value="zink" ${viewState.driverType === "zink" ? "selected" : ""}>Zink</option>
          <option value="dx-wrapper" ${viewState.driverType === "dx-wrapper" ? "selected" : ""}>Wrappers DirectX (DXVK / VKD3D)</option>
          <option value="system" ${viewState.driverType === "system" ? "selected" : ""}>Drivers do sistema</option>
        </select>
      </div>

      ${
        filtered.length
          ? `<div class="hub-grid-2">${filtered.map((d) => renderDriverCard(d, soc)).join("")}</div>`
          : renderEmptyState({ icon: "⚙️", title: "Nenhum driver encontrado para este filtro", description: saved ? "Nenhum driver corresponde ao filtro e à sua GPU. Lembre-se: drivers Turnip são exclusivos para Qualcomm Adreno." : "Ajuste os filtros acima." })
      }
    </div>
  `;
}

/* ==========================================================================
   4. GAME TEST LAB — BANCO DE TESTES REAIS
   ========================================================================== */

function renderTestCard(t) {
  const bucket = performanceBucket(t.fpsAvg);
  return `
    <article class="hub-card ${t.verification === "proven" ? "hub-card--highlight" : ""}">
      <div class="hub-card__head">
        <div>
          <h3 class="hub-card__title">${escapeHtml(t.gameTitle)}</h3>
          <div class="hub-card__meta">📱 ${escapeHtml(t.brand)} ${escapeHtml(t.model)} ${t.ramGb ? `• ${t.ramGb} GB RAM` : ""} • ${escapeHtml(t.soc)} / ${escapeHtml(t.gpu)}</div>
        </div>
        <span class="fps-pill fps-pill--${bucket}">${t.fpsAvg} FPS</span>
      </div>

      <div style="display:flex;flex-wrap:wrap;gap:6px;">
        <span class="badge ${t.verification === "proven" ? "badge--ok" : "badge--purple"}">${escapeHtml(VERIFICATION_LABELS[t.verification] || t.verification)}</span>
        <span class="badge">${escapeHtml(t.appName)}${t.appVersion ? ` ${escapeHtml(t.appVersion)}` : ""}</span>
        ${t.driver ? `<span class="badge">Driver: ${escapeHtml(t.driver)}</span>` : ""}
        ${t.dxWrapper ? `<span class="badge">DX: ${escapeHtml(t.dxWrapper)}</span>` : ""}
        ${t.box64Preset ? `<span class="badge">Box64: ${escapeHtml(t.box64Preset)}</span>` : ""}
        <span class="badge">${escapeHtml(t.resolution)}</span>
        <span class="badge">${escapeHtml(STABILITY_LABELS[t.stability] || t.stability)}</span>
        ${t.fpsMin != null || t.fpsMax != null ? `<span class="badge">Mín ${t.fpsMin ?? "—"} / Máx ${t.fpsMax ?? "—"}</span>` : ""}
        ${t.tempC != null ? `<span class="badge">🌡️ ${t.tempC}°C</span>` : ""}
      </div>

      <div style="font-size:0.84rem;color:var(--text-secondary);"><strong>Gráficos:</strong> ${escapeHtml(t.graphicsSettings)}</div>
      ${t.notes ? `<p class="hub-card__desc">${escapeHtml(t.notes)}</p>` : ""}

      ${
        t.evidence?.length
          ? `<div class="evidence-row">${t.evidence
              .map((ev) =>
                ev.type === "image"
                  ? `<a href="${escapeHtml(ev.url)}" target="_blank" rel="noopener noreferrer"><img class="evidence-thumb" src="${escapeHtml(ev.url)}" alt="Comprovação" loading="lazy" /></a>`
                  : `<a class="btn btn-secondary btn-sm" href="${escapeHtml(ev.url)}" target="_blank" rel="noopener noreferrer">🎬 Ver comprovação ↗</a>`
              )
              .join("")}</div>`
          : ""
      }

      <div class="hub-card__actions" style="justify-content:space-between;align-items:center;">
        <span style="font-size:0.76rem;color:var(--text-muted);">Por ${escapeHtml(t.author)} • ${escapeHtml(formatIsoDate(t.createdAt))}</span>
        <button type="button" class="btn btn-ghost btn-sm" data-open-game="${escapeHtml(t.gameId)}">Explorar jogo →</button>
      </div>
    </article>
  `;
}

async function renderLabView() {
  const [ref, emuRes] = await Promise.all([getReference(), getEmulators()]);
  const { saved, soc } = getSavedDeviceResolved(ref);
  const params = new URLSearchParams({ limit: "60" });
  if (viewState.labQuery) params.set("q", viewState.labQuery);
  if (viewState.labApp) params.set("app", viewState.labApp);
  if (viewState.labGpu) params.set("gpu", viewState.labGpu);
  if (viewState.labDriver) params.set("driver", viewState.labDriver);
  if (viewState.labPerf) params.set("perf", viewState.labPerf);
  if (viewState.labTab === "proven" || viewState.labTab === "community") {
    params.set("verification", viewState.labTab);
  }

  const testsRes = viewState.labTab === "estimate" ? { items: [], total: 0 } : await apiFetch(`/api/hub/tests?${params.toString()}`);

  const formHtml = viewState.labShowForm
    ? `
    <form class="hub-form-card" id="lab-submit-form">
      <div class="hub-card__head" style="margin-bottom:14px;">
        <h2 class="hub-card__title">🧪 Registrar Teste Real no Game Test Lab</h2>
        <button type="button" class="btn btn-ghost btn-sm" id="lab-cancel-form">Cancelar</button>
      </div>
      <div class="hub-form-grid">
        <label class="field-label">Jogo *
          <select class="text-input" name="gameId" required>
            <option value="">Selecione o jogo...</option>
            ${viewState.games
              .slice()
              .sort((a, b) => a.title.localeCompare(b.title))
              .map((g) => `<option value="${escapeHtml(g.id)}" ${viewState.labPrefillGameId === g.id ? "selected" : ""}>${escapeHtml(g.title)}</option>`)
              .join("")}
          </select>
        </label>
        <label class="field-label">Smartphone (do banco) *
          <select class="text-input" name="deviceId" id="lab-device-select" required>
            <option value="">Selecione o aparelho...</option>
            ${ref.devices
              .map((d) => `<option value="${escapeHtml(d.id)}" ${saved?.deviceId === d.id ? "selected" : ""}>${escapeHtml(d.brand)} — ${escapeHtml(d.model)}</option>`)
              .join("")}
          </select>
        </label>
        <label class="field-label">Variante de Chip (se aplicável)
          <select class="text-input" name="socId" id="lab-soc-select">
            <option value="">Automático pelo aparelho</option>
            ${ref.socs.map((s) => `<option value="${escapeHtml(s.id)}" ${saved?.socId === s.id ? "selected" : ""}>${escapeHtml(s.name)} (${escapeHtml(s.gpu)})</option>`).join("")}
          </select>
        </label>
        <label class="field-label">RAM (GB)
          <input class="text-input" name="ramGb" type="number" min="2" max="32" value="${escapeHtml(saved?.ramGb || "")}" placeholder="Ex: 8" />
        </label>
        <label class="field-label">Aplicativo / Emulador *
          <select class="text-input" name="appId" required>
            <option value="native">Port nativo (APK Android)</option>
            ${(emuRes.items || []).map((e) => `<option value="${escapeHtml(e.id)}">${escapeHtml(e.name)}</option>`).join("")}
          </select>
        </label>
        <label class="field-label">Versão do aplicativo
          <input class="text-input" name="appVersion" placeholder="Ex: v11.3.0" />
        </label>
        <label class="field-label">Driver gráfico
          <input class="text-input" name="driver" placeholder="Ex: Turnip v27.0.0 / Vortek / Nativo" />
        </label>
        <label class="field-label">DX Wrapper
          <input class="text-input" name="dxWrapper" placeholder="Ex: DXVK 2.4 / VKD3D / N/A" />
        </label>
        <label class="field-label">Box64 Preset
          <input class="text-input" name="box64Preset" placeholder="Ex: Performance / Compatibility" />
        </label>
        <label class="field-label">Resolução *
          <input class="text-input" name="resolution" placeholder="Ex: 1280x720" required />
        </label>
        <label class="field-label">FPS médio *
          <input class="text-input" name="fpsAvg" type="number" min="1" max="480" placeholder="60" required />
        </label>
        <label class="field-label">FPS mínimo
          <input class="text-input" name="fpsMin" type="number" min="0" max="480" placeholder="45" />
        </label>
        <label class="field-label">FPS máximo
          <input class="text-input" name="fpsMax" type="number" min="1" max="480" placeholder="60" />
        </label>
        <label class="field-label">Estabilidade *
          <select class="text-input" name="stability" required>
            ${Object.entries(STABILITY_LABELS).map(([k, v]) => `<option value="${k}">${escapeHtml(v)}</option>`).join("")}
          </select>
        </label>
        <label class="field-label">Temperatura (°C, opcional)
          <input class="text-input" name="tempC" type="number" min="15" max="100" placeholder="Ex: 39" />
        </label>
        <label class="field-label hub-form-full">Configurações gráficas *
          <input class="text-input" name="graphicsSettings" placeholder="Ex: Texturas Alto, Sombras Médio, FSR Qualidade" required />
        </label>
        <label class="field-label hub-form-full">Observações
          <textarea class="textarea-input" name="notes" placeholder="Detalhes sobre travamentos, shader cache, controle, etc."></textarea>
        </label>
        <label class="field-label">Link de vídeo/screenshot de comprovação (opcional)
          <input class="text-input" name="evidenceUrl" type="url" placeholder="https://youtube.com/... ou imagem" />
        </label>
        <label class="field-label">Enviar screenshot (PNG/JPG/WEBP, máx. 3 MB)
          <input class="text-input" type="file" id="lab-evidence-file" accept="image/png,image/jpeg,image/webp" />
        </label>
      </div>
      ${
        viewState.labUploadedEvidence.length
          ? `<div class="evidence-row" style="margin-top:10px;">${viewState.labUploadedEvidence.map((u) => `<img class="evidence-thumb" src="${escapeHtml(u.url)}" alt="Anexo" />`).join("")}</div>`
          : ""
      }
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:14px;flex-wrap:wrap;gap:10px;">
        <span style="font-size:0.78rem;color:var(--text-muted);">Testes entram como "Teste informado pela comunidade" e podem ser promovidos a "Teste comprovado" após verificação da prova pelo admin.</span>
        <button type="submit" class="btn btn-primary btn-sm">Publicar teste real</button>
      </div>
    </form>
  `
    : "";

  let contentHtml = "";
  if (viewState.labTab === "compare") {
    const cmpGameId = viewState.labCompareGameId || viewState.games[0]?.id || "";
    const cmpRes = cmpGameId ? await apiFetch(`/api/hub/tests?game=${encodeURIComponent(cmpGameId)}&limit=50`) : { items: [] };
    const cmpTests = cmpRes.items || [];
    contentHtml = `
      <div class="hub-card">
        <div class="hub-card__head" style="margin-bottom:12px;">
          <h2 class="hub-card__title">⚖️ Comparar Desempenho Entre Dispositivos</h2>
          <select class="text-input" id="lab-compare-game" style="max-width:340px;">
            ${viewState.games
              .slice()
              .sort((a, b) => a.title.localeCompare(b.title))
              .map((g) => `<option value="${escapeHtml(g.id)}" ${g.id === cmpGameId ? "selected" : ""}>${escapeHtml(g.title)}</option>`)
              .join("")}
          </select>
        </div>
        ${
          cmpTests.length
            ? `<div class="hub-table-wrap"><table class="hub-table">
                <thead><tr><th>Smartphone</th><th>Chip / GPU</th><th>App &amp; Driver</th><th>Resolução</th><th>FPS (Mín/Méd/Máx)</th><th>Estabilidade</th><th>Tipo</th></tr></thead>
                <tbody>
                  ${cmpTests
                    .map(
                      (t) => `<tr>
                    <td><strong>${escapeHtml(formatDeviceName(t.brand, t.model))}</strong></td>
                    <td>${escapeHtml(t.soc)}<div style="font-size:0.74rem;color:var(--text-muted);">${escapeHtml(t.gpu)}</div></td>
                    <td>${escapeHtml(t.appName)}<div style="font-size:0.74rem;color:var(--text-muted);">${escapeHtml(t.driver || "Padrão")}</div></td>
                    <td>${escapeHtml(t.resolution)}</td>
                    <td><span class="fps-pill fps-pill--${performanceBucket(t.fpsAvg)}">${t.fpsMin ?? "—"} / ${t.fpsAvg} / ${t.fpsMax ?? "—"}</span></td>
                    <td>${escapeHtml(STABILITY_LABELS[t.stability] || t.stability)}</td>
                    <td><span class="badge ${t.verification === "proven" ? "badge--ok" : ""}">${escapeHtml(VERIFICATION_LABELS[t.verification] || t.verification)}</span></td>
                  </tr>`
                    )
                    .join("")}
                </tbody>
              </table></div>`
            : `<p class="hub-card__desc">Nenhum teste real registrado para este jogo ainda. Envie o primeiro teste acima para iniciar o comparativo!</p>`
        }
      </div>
    `;
  } else if (viewState.labTab === "estimate") {
    if (!soc) {
      contentHtml = renderEmptyState({
        icon: "📐",
        title: "Cadastre seu dispositivo para ver estimativas técnicas",
        description: "Estimativas técnicas cruzam as especificações do seu chip (SoC/GPU) com os requisitos mínimos do catálogo. Nunca são misturadas com testes reais.",
        primaryLabel: "Ir para Meu Dispositivo",
        primaryAction: "go-dispositivo",
      });
    } else {
      const q = viewState.labQuery.toLowerCase();
      const rows = viewState.games
        .filter((g) => !q || g.title.toLowerCase().includes(q))
        .slice(0, 24)
        .map((g) => ({ game: g, est: estimateForGame(g, soc) }));
      contentHtml = `
        <div class="alert alert--warning" style="margin-bottom:16px;">
          <div class="alert__content">
            <span class="alert__title">📐 Estimativa Técnica — NÃO é um teste real</span>
            <span>Baseada nas especificações do chip <strong>${escapeHtml(soc.name)} (${escapeHtml(soc.gpu)})</strong> comparadas ao perfil mínimo do catálogo.</span>
          </div>
        </div>
        <div class="hub-grid-3">
          ${rows
            .map(
              ({ game, est }) => `
            <article class="hub-card">
              <div class="hub-card__head">
                <h3 class="hub-card__title">${escapeHtml(game.title)}</h3>
                <span class="badge ${est.level === "provavel" ? "badge--ok" : est.level === "possivel" ? "badge--warn" : "badge--danger"}">${escapeHtml(est.label)}</span>
              </div>
              <div class="hub-card__meta">${escapeHtml(game.platform || game.origin)} • ${escapeHtml(game.genre)}</div>
              <p class="hub-card__desc">${escapeHtml(est.reasons.join(" "))}</p>
              <div class="hub-card__actions">
                <button type="button" class="btn btn-secondary btn-sm" data-open-game="${escapeHtml(game.id)}">Explorar jogo</button>
              </div>
            </article>
          `
            )
            .join("")}
        </div>
      `;
    }
  } else {
    contentHtml = (testsRes.items || []).length
      ? `<div class="hub-grid-2">${testsRes.items.map(renderTestCard).join("")}</div>`
      : renderEmptyState({
          icon: "🧪",
          title: viewState.labTab === "proven" ? "Nenhum teste comprovado com esses filtros" : "Nenhum teste da comunidade encontrado",
          description: "Não criamos testes fictícios. Envie um resultado real do seu smartphone com FPS, driver e configurações!",
          statusLabel: "Banco real",
          statusVariant: "purple",
        });
  }

  return `
    <div class="container">
      <div class="hub-header">
        <div>
          <div class="hub-eyebrow">✦ Banco de Testes Reais</div>
          <h1 class="hub-title">GAME TEST LAB</h1>
          <p class="hub-subtitle">Descubra como cada jogo realmente roda em smartphones Android específicos, com driver, DX Wrapper, Box64, resolução e FPS. Testes comprovados, relatos da comunidade e estimativas técnicas ficam sempre separados.</p>
        </div>
        <button type="button" class="btn btn-primary" id="lab-open-form">+ Enviar teste real</button>
      </div>

      ${formHtml}

      <div class="hub-tabs">
        <button type="button" class="hub-tab ${viewState.labTab === "proven" ? "is-active" : ""}" data-lab-tab="proven">✅ Testes Comprovados</button>
        <button type="button" class="hub-tab ${viewState.labTab === "community" ? "is-active" : ""}" data-lab-tab="community">👥 Testes da Comunidade</button>
        <button type="button" class="hub-tab ${viewState.labTab === "compare" ? "is-active" : ""}" data-lab-tab="compare">⚖️ Comparar Dispositivos</button>
        <button type="button" class="hub-tab ${viewState.labTab === "estimate" ? "is-active" : ""}" data-lab-tab="estimate">📐 Estimativas Técnicas</button>
      </div>

      <div class="hub-filter-bar">
        <input class="text-input" id="lab-q" placeholder="Pesquisar por jogo, modelo ou processador..." value="${escapeHtml(viewState.labQuery)}" />
        <input class="text-input" id="lab-gpu" placeholder="Filtrar GPU (ex: Adreno 735, Mali)" value="${escapeHtml(viewState.labGpu)}" />
        <select class="text-input" id="lab-app">
          <option value="">Todos os emuladores/apps</option>
          <option value="native" ${viewState.labApp === "native" ? "selected" : ""}>Port nativo (APK)</option>
          ${(emuRes.items || []).map((e) => `<option value="${escapeHtml(e.id)}" ${viewState.labApp === e.id ? "selected" : ""}>${escapeHtml(e.name)}</option>`).join("")}
        </select>
        <input class="text-input" id="lab-driver" placeholder="Filtrar driver (ex: Turnip, Vortek)" value="${escapeHtml(viewState.labDriver)}" />
        <select class="text-input" id="lab-perf">
          <option value="">Qualquer desempenho</option>
          ${Object.entries(PERFORMANCE_LABELS)
            .filter(([k]) => k !== "unknown")
            .map(([k, v]) => `<option value="${k}" ${viewState.labPerf === k ? "selected" : ""}>${escapeHtml(v)}</option>`)
            .join("")}
        </select>
      </div>

      ${contentHtml}
    </div>
  `;
}

/* ==========================================================================
   5. MEU DISPOSITIVO
   ========================================================================== */

async function renderMyDeviceView() {
  const [ref, emuRes, drvRes] = await Promise.all([getReference(), getEmulators(), getDrivers()]);
  const { saved, device, soc } = getSavedDeviceResolved(ref);
  const brands = Array.from(new Set(ref.devices.map((d) => d.brand))).sort();

  const selectedBrand = viewState.devBrand || device?.brand || "";
  const brandModels = selectedBrand ? ref.devices.filter((d) => d.brand === selectedBrand) : [];
  const selectedModel = ref.devices.find((d) => d.id === (viewState.devModelId || device?.id)) || null;
  const searchResults = viewState.devSearch.trim().length >= 2
    ? ref.devices
        .filter((d) => {
          const sNames = d.socIds.map((id) => ref.socs.find((s) => s.id === id)).filter(Boolean);
          const hay = `${d.brand} ${d.model} ${sNames.map((s) => `${s.name} ${s.gpu} ${s.gpuVendor}`).join(" ")}`.toLowerCase();
          return hay.includes(viewState.devSearch.trim().toLowerCase());
        })
        .slice(0, 12)
    : [];

  let personalizedHtml = "";
  if (saved && device && soc && !viewState.devEditing) {
    const [testsRes, cfgsRes] = await Promise.all([
      apiFetch(`/api/hub/tests?device=${encodeURIComponent(device.id)}&limit=12`),
      apiFetch(`/api/hub/configs?gpu=${encodeURIComponent(soc.gpu)}&limit=12`),
    ]);
    const compatDrivers = (drvRes.items || []).filter((d) => driverCompatibleWithSoc(d, soc));
    const activeEmus = (emuRes.items || []).filter((e) => e.kind !== "discontinued" && !["archived", "stale"].includes(e.maintenance?.state));
    const estGames = viewState.games.map((g) => ({ game: g, est: estimateForGame(g, soc) })).filter((x) => x.est.level !== "improvavel");

    personalizedHtml = `
      <div class="hub-card hub-card--highlight" style="margin-bottom:24px;">
        <div class="hub-card__head">
          <div>
            <div class="hub-eyebrow">📱 Aparelho Cadastrado</div>
            <h2 style="font-size:1.45rem;font-family:var(--font-display);">${escapeHtml(formatDeviceName(device.brand, device.model))}</h2>
            <div class="hub-card__meta">Especificações verificadas pelo chip — campos não informados pelo fabricante permanecem em aberto.</div>
          </div>
          <div style="display:flex;gap:8px;">
            <button type="button" class="btn btn-secondary btn-sm" id="mydev-edit-btn">Alterar aparelho</button>
            <button type="button" class="btn btn-ghost btn-sm" id="mydev-clear-btn">Remover</button>
          </div>
        </div>
        <div class="info-kv-grid">
          <div class="info-kv"><span class="info-kv__label">Processador (SoC)</span><span class="info-kv__value">${escapeHtml(soc.name)}</span></div>
          <div class="info-kv"><span class="info-kv__label">GPU</span><span class="info-kv__value">${escapeHtml(soc.gpu)} (${escapeHtml(soc.gpuVendor)})</span></div>
          <div class="info-kv"><span class="info-kv__label">CPU</span><span class="info-kv__value">${escapeHtml(soc.cpu || "Não informado")}</span></div>
          <div class="info-kv"><span class="info-kv__label">Arquitetura / Vulkan</span><span class="info-kv__value">${escapeHtml(soc.arch)} • Vulkan ${escapeHtml(soc.vulkan || "Não informado")}</span></div>
          <div class="info-kv"><span class="info-kv__label">RAM informada</span><span class="info-kv__value">${saved.ramGb ? `${escapeHtml(saved.ramGb)} GB` : device.ramGb ? `${device.ramGb} GB` : "Não informado"}</span></div>
          <div class="info-kv"><span class="info-kv__label">Android informado</span><span class="info-kv__value">${saved.android ? `Android ${escapeHtml(saved.android)}` : device.androidLaunch ? `Android ${device.androidLaunch} (lançamento)` : "Não informado"}</span></div>
        </div>
      </div>

      <div class="hub-grid-2" style="margin-bottom:24px;">
        <section class="hub-card">
          <div class="hub-card__head">
            <h3 class="hub-card__title">🧪 Testes reais no ${escapeHtml(device.model)} (${testsRes.total || 0})</h3>
            <button type="button" class="btn btn-primary btn-sm" data-nav="lab">+ Enviar teste</button>
          </div>
          ${
            (testsRes.items || []).length
              ? testsRes.items
                  .map(
                    (t) => `<div style="font-size:0.84rem;border-bottom:1px solid var(--border-subtle);padding-bottom:8px;">
                    <strong>${escapeHtml(t.gameTitle)}</strong> • <span class="badge">${t.fpsAvg} FPS</span> • ${escapeHtml(t.appName)}
                    <div style="color:var(--text-secondary);">${escapeHtml(t.resolution)} • ${escapeHtml(t.driver || "Driver padrão")}</div>
                  </div>`
                  )
                  .join("")
              : `<p class="hub-card__desc">Ainda não há testes enviados para este modelo específico no Game Test Lab.</p>`
          }
        </section>

        <section class="hub-card">
          <div class="hub-card__head">
            <h3 class="hub-card__title">⚙️ Drivers GPU compatíveis (${compatDrivers.length})</h3>
            <button type="button" class="btn btn-ghost btn-sm" data-nav="drivers">Ver todos →</button>
          </div>
          <p class="hub-card__meta">Filtrado estritamente para <strong>${escapeHtml(soc.gpuVendor)} (${escapeHtml(soc.gpuFamily)})</strong>. Drivers incompatíveis foram ocultados.</p>
          ${compatDrivers
            .map(
              (d) => `<div style="font-size:0.84rem;border-bottom:1px solid var(--border-subtle);padding-bottom:8px;display:flex;justify-content:space-between;gap:8px;align-items:center;">
              <div><strong>${escapeHtml(d.name)}</strong><div style="color:var(--text-secondary);font-size:0.78rem;">${escapeHtml(d.currentVersion || d.category)}</div></div>
              <a class="btn btn-ghost btn-sm" href="${escapeHtml(d.originalSource || d.site)}" target="_blank" rel="noopener noreferrer">Fonte ↗</a>
            </div>`
            )
            .join("")}
        </section>
      </div>

      <div class="hub-grid-2" style="margin-bottom:24px;">
        <section class="hub-card">
          <div class="hub-card__head">
            <h3 class="hub-card__title">📋 Configurações recomendadas para ${escapeHtml(soc.gpu)} (${cfgsRes.total || 0})</h3>
            <button type="button" class="btn btn-ghost btn-sm" data-nav="comunidade">Comunidade →</button>
          </div>
          ${
            (cfgsRes.items || []).length
              ? cfgsRes.items
                  .map(
                    (c) => `<div style="font-size:0.84rem;border-bottom:1px solid var(--border-subtle);padding-bottom:8px;">
                    <strong>${escapeHtml(c.gameTitle)}</strong> (${escapeHtml(c.appName)}) — 👍 ${c.stats?.worked || 0}
                    <div style="color:var(--text-secondary);">${escapeHtml(c.resolution)} • ${escapeHtml(c.driver || "Driver padrão")}</div>
                  </div>`
                  )
                  .join("")
              : `<p class="hub-card__desc">Nenhuma configuração específica para ${escapeHtml(soc.gpu)} publicada ainda.</p>`
          }
        </section>

        <section class="hub-card">
          <div class="hub-card__head">
            <h3 class="hub-card__title">🕹️ Emuladores recomendados (ativos)</h3>
            <button type="button" class="btn btn-ghost btn-sm" data-nav="emuladores">Central →</button>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;">
            ${activeEmus.slice(0, 10).map((e) => `<a class="badge badge--purple" href="${escapeHtml(e.downloadPage || e.site || "#")}" target="_blank" rel="noopener noreferrer">${escapeHtml(e.name)} (${escapeHtml(e.emulates.split(" ")[0])}) ↗</a>`).join("")}
          </div>
        </section>
      </div>

      <section class="hub-card">
        <div class="hub-card__head">
          <div>
            <h3 class="hub-card__title">🎮 Jogos compatíveis — Estimativa Técnica (${estGames.length} títulos)</h3>
            <div class="hub-card__meta">Estimativa baseada nas especificações do ${escapeHtml(soc.name)}. Confira o Game Test Lab para resultados reais.</div>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" data-nav="explorar">Ver catálogo completo</button>
        </div>
        <div class="hub-grid-4">
          ${estGames
            .slice(0, 8)
            .map(
              ({ game, est }) => `
            <div class="hub-card" style="padding:12px;">
              <strong style="font-size:0.9rem;">${escapeHtml(game.title)}</strong>
              <span class="badge ${est.level === "provavel" ? "badge--ok" : "badge--warn"}" style="align-self:flex-start;">${escapeHtml(est.label)}</span>
              <button type="button" class="btn btn-secondary btn-sm" data-open-game="${escapeHtml(game.id)}">Explorar jogo</button>
            </div>
          `
            )
            .join("")}
        </div>
      </section>
    `;
  } else {
    personalizedHtml = `
      <div class="hub-tabs">
        <button type="button" class="hub-tab ${!viewState.devManualMode ? "is-active" : ""}" data-dev-mode="db">📱 Selecionar do banco (${ref.devices.length} aparelhos)</button>
        <button type="button" class="hub-tab ${viewState.devManualMode ? "is-active" : ""}" data-dev-mode="manual">✍️ Cadastrar meu aparelho manualmente</button>
      </div>
      ${
        viewState.devManualMode
          ? `
      <form class="hub-form-card" id="mydev-manual-form">
        <h2 class="hub-card__title" style="margin-bottom:12px;">✍️ Cadastro Manual do Meu Dispositivo</h2>
        <div class="hub-form-grid">
          <label class="field-label">Fabricante *<input class="text-input" name="brand" value="${escapeHtml(saved?.brand || "")}" placeholder="Ex: Xiaomi, Samsung, Motorola" required /></label>
          <label class="field-label">Modelo *<input class="text-input" name="model" value="${escapeHtml(saved?.model || "")}" placeholder="Ex: POCO F6" required /></label>
          <label class="field-label">Processador (SoC) *<input class="text-input" name="socName" value="${escapeHtml(saved?.socName || "")}" placeholder="Ex: Snapdragon 8s Gen 3" required /></label>
          <label class="field-label">GPU *<input class="text-input" name="gpu" value="${escapeHtml(saved?.gpu || "")}" placeholder="Ex: Adreno 735 / Mali-G615" required /></label>
          <label class="field-label">Fabricante da GPU *
            <select class="text-input" name="gpuVendor" required>
              ${GPU_VENDORS.map((v) => `<option value="${escapeHtml(v)}" ${saved?.gpuVendor === v ? "selected" : ""}>${escapeHtml(v)}</option>`).join("")}
            </select>
          </label>
          <label class="field-label">Memória RAM (GB)<input class="text-input" name="ramGb" type="number" min="2" max="32" value="${escapeHtml(saved?.ramGb || "")}" placeholder="Ex: 8" /></label>
          <label class="field-label">Armazenamento<input class="text-input" name="storage" value="${escapeHtml(saved?.storage || "")}" placeholder="Ex: 256 GB" /></label>
          <label class="field-label">Versão do Android<input class="text-input" name="android" value="${escapeHtml(saved?.android || "")}" placeholder="Ex: 14" /></label>
          <label class="field-label">Arquitetura<input class="text-input" name="arch" value="${escapeHtml(saved?.arch || "ARM64-v8a")}" placeholder="ARM64-v8a" /></label>
          <label class="field-label">Suporte Vulkan<input class="text-input" name="vulkan" value="${escapeHtml(saved?.vulkan || "")}" placeholder="Ex: 1.3" /></label>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px;">
          ${saved ? `<button type="button" class="btn btn-secondary btn-sm" id="mydev-cancel-edit">Cancelar</button>` : ""}
          <button type="submit" class="btn btn-primary">Salvar aparelho manual</button>
        </div>
      </form>
          `
          : `
      <form class="hub-form-card" id="mydev-form">
        <h2 class="hub-card__title" style="margin-bottom:12px;">📱 Cadastrar ou Selecionar Meu Smartphone</h2>
        <div class="hub-form-grid">
          <label class="field-label hub-form-full">Busca rápida no banco (${ref.devices.length} aparelhos • ${brands.length} marcas)
            <input class="text-input" id="mydev-quick-search" placeholder="Digite modelo, marca, processador ou GPU (ex: POCO F6, Snapdragon 8 Gen 3, Adreno 740)..." value="${escapeHtml(viewState.devSearch)}" />
          </label>
        </div>
        ${
          searchResults.length
            ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 14px;">
                ${searchResults.map((d) => `<button type="button" class="hub-tab" data-pick-device="${escapeHtml(d.id)}">${escapeHtml(d.brand)} ${escapeHtml(d.model)}</button>`).join("")}
              </div>`
            : ""
        }
        <div class="hub-form-grid" style="margin-top:8px;">
          <label class="field-label">1. Marca *
            <select class="text-input" id="mydev-brand" required>
              <option value="">Selecione a marca...</option>
              ${brands.map((b) => `<option value="${escapeHtml(b)}" ${selectedBrand === b ? "selected" : ""}>${escapeHtml(b)}</option>`).join("")}
            </select>
          </label>
          <label class="field-label">2. Modelo *
            <select class="text-input" id="mydev-model" required>
              <option value="">Selecione o modelo...</option>
              ${brandModels.map((d) => `<option value="${escapeHtml(d.id)}" ${selectedModel?.id === d.id ? "selected" : ""}>${escapeHtml(d.model)}</option>`).join("")}
            </select>
          </label>
          ${
            selectedModel && selectedModel.socIds.length > 1
              ? `<label class="field-label">3. Variante de Processador (SoC) *
                  <select class="text-input" id="mydev-soc" required>
                    <option value="">Escolha a variante do seu aparelho...</option>
                    ${selectedModel.socIds
                      .map((sid) => {
                        const s = ref.socs.find((x) => x.id === sid);
                        return s ? `<option value="${escapeHtml(s.id)}" ${viewState.devSocId === s.id ? "selected" : ""}>${escapeHtml(s.name)} (${escapeHtml(s.gpu)})</option>` : "";
                      })
                      .join("")}
                  </select>
                </label>`
              : selectedModel
              ? (() => {
                  const s = ref.socs.find((x) => x.id === selectedModel.socIds[0]);
                  return `<div class="field-label">3. Processador &amp; GPU detectados
                    <div class="text-input" style="display:flex;align-items:center;opacity:0.9;">${escapeHtml(s ? `${s.name} • ${s.gpu}` : "—")}</div>
                  </div>`;
                })()
              : ""
          }
          <label class="field-label">4. Memória RAM do seu aparelho (GB)
            <select class="text-input" name="ramGb">
              <option value="">Não informar</option>
              ${[4, 6, 8, 12, 16, 24].map((r) => `<option value="${r}" ${Number(saved?.ramGb) === r ? "selected" : ""}>${r} GB</option>`).join("")}
            </select>
          </label>
          <label class="field-label">5. Versão do Android
            <select class="text-input" name="android">
              <option value="">Não informar</option>
              ${[10, 11, 12, 13, 14, 15, 16].map((v) => `<option value="${v}" ${Number(saved?.android) === v ? "selected" : ""}>Android ${v}</option>`).join("")}
            </select>
          </label>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:16px;flex-wrap:wrap;gap:10px;">
          <button type="button" class="btn btn-ghost btn-sm" data-open-suggest-device>Não encontrou seu celular? Sugerir ao catálogo →</button>
          <div style="display:flex;gap:8px;">
            ${saved ? `<button type="button" class="btn btn-secondary btn-sm" id="mydev-cancel-edit">Cancelar</button>` : ""}
            <button type="submit" class="btn btn-primary">Salvar meu dispositivo</button>
          </div>
        </div>
      </form>`
      }
    `;
  }

  return `
    <div class="container">
      <div class="hub-header">
        <div>
          <div class="hub-eyebrow">✦ Perfil de Hardware Pessoal</div>
          <h1 class="hub-title">MEU DISPOSITIVO ANDROID</h1>
          <p class="hub-subtitle">Cadastre seu smartphone para filtrar automaticamente drivers GPU seguros, testes reais no seu aparelho, configurações da comunidade e estimativas técnicas.</p>
        </div>
        <span class="badge badge--purple">${ref.devices.length} smartphones • ${ref.socs.length} chipsets</span>
      </div>
      ${personalizedHtml}
    </div>
  `;
}

/* ==========================================================================
   6. COMUNIDADE (CONFIGURAÇÕES TESTADAS + SUGESTÕES)
   ========================================================================== */

function renderConfigCard(c) {
  const commentsOpen = viewState.openCommentsFor.has(c.id);
  const comments = viewState.commentsCache[c.id] || [];

  return `
    <article class="hub-card">
      <div class="hub-card__head">
        <div>
          <h3 class="hub-card__title">${escapeHtml(c.gameTitle)} — ${escapeHtml(c.appName)} ${escapeHtml(c.appVersion || "")}</h3>
          <div class="hub-card__meta">📱 ${escapeHtml(c.brand)} ${escapeHtml(c.model)} • ${escapeHtml(c.gpu)} • Por ${escapeHtml(c.author)}</div>
        </div>
        ${c.fps ? `<span class="fps-pill fps-pill--${performanceBucket(c.fps)}">${c.fps} FPS</span>` : ""}
      </div>

      <div style="display:flex;flex-wrap:wrap;gap:6px;">
        ${c.driver ? `<span class="badge badge--purple">Driver: ${escapeHtml(c.driver)}</span>` : ""}
        ${c.dxWrapper ? `<span class="badge">DX: ${escapeHtml(c.dxWrapper)}</span>` : ""}
        ${c.box64Preset ? `<span class="badge">Box64: ${escapeHtml(c.box64Preset)}</span>` : ""}
        <span class="badge">${escapeHtml(c.resolution)}</span>
        ${c.stats?.ratingAvg ? `<span class="badge badge--ok">★ ${c.stats.ratingAvg} (${c.stats.ratingCount})</span>` : ""}
      </div>

      <pre class="hub-code-box">${escapeHtml(c.settings)}</pre>

      <div class="hub-card__actions">
        <button type="button" class="btn btn-secondary btn-sm" data-copy-config="${escapeHtml(c.id)}">📋 Copiar config</button>
        <button type="button" class="btn btn-ghost btn-sm" data-share-config="${escapeHtml(c.id)}">🔗 Compartilhar</button>
        <button type="button" class="btn btn-ghost btn-sm" data-vote-cfg="${escapeHtml(c.id)}" data-vote-val="yes">👍 Funcionou (${c.stats?.worked || 0})</button>
        <button type="button" class="btn btn-ghost btn-sm" data-vote-cfg="${escapeHtml(c.id)}" data-vote-val="no">👎 Não funcionou (${c.stats?.failed || 0})</button>
        <select class="text-input" style="width:auto;height:32px;padding:0 8px;font-size:0.78rem;" data-rate-cfg="${escapeHtml(c.id)}" aria-label="Avaliar configuração">
          <option value="">★ Avaliar</option>
          <option value="5">★★★★★ (5)</option>
          <option value="4">★★★★☆ (4)</option>
          <option value="3">★★★☆☆ (3)</option>
          <option value="2">★★☆☆☆ (2)</option>
          <option value="1">★☆☆☆☆ (1)</option>
        </select>
        <button type="button" class="btn btn-ghost btn-sm" data-toggle-comments="${escapeHtml(c.id)}">💬 Comentários (${c.stats?.comments || 0})</button>
        ${c.profileFile ? `<button type="button" class="btn btn-compat btn-sm" data-download-profile="${escapeHtml(c.id)}">⬇️ Perfil JSON</button>` : ""}
      </div>

      ${
        commentsOpen
          ? `
        <div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border-subtle);display:flex;flex-direction:column;gap:8px;">
          ${
            comments.length
              ? comments.map((cm) => `<div style="font-size:0.82rem;background:var(--bg-secondary);padding:8px 10px;border-radius:var(--radius-sm);"><strong>${escapeHtml(cm.author)}</strong> <span style="color:var(--text-muted);">• ${escapeHtml(formatIsoDate(cm.createdAt))}</span><div style="color:var(--text-secondary);margin-top:2px;">${escapeHtml(cm.text)}</div></div>`).join("")
              : `<span style="font-size:0.8rem;color:var(--text-muted);">Sem comentários ainda.</span>`
          }
          <form class="cfg-comment-form" data-comment-target="config:${escapeHtml(c.id)}" style="display:flex;gap:8px;">
            <input class="text-input" name="text" placeholder="Escreva um comentário sobre esta configuração..." required minlength="2" style="flex:1;" />
            <button type="submit" class="btn btn-primary btn-sm">Enviar</button>
          </form>
        </div>
      `
          : ""
      }
    </article>
  `;
}

async function renderCommunityView() {
  const [ref, emuRes] = await Promise.all([getReference(), getEmulators()]);
  const { saved } = getSavedDeviceResolved(ref);

  let bodyHtml = "";
  if (viewState.commTab === "notifications") {
    const nRes = await apiFetch("/api/hub/notifications");
    const items = nRes.items || [];
    bodyHtml = items.length
      ? `<div class="hub-grid-2">${items
          .map(
            (n) => `
          <article class="hub-card">
            <div class="hub-card__head">
              <h3 class="hub-card__title">${escapeHtml(n.title)}</h3>
              <span class="badge">${escapeHtml(formatIsoDate(n.at))}</span>
            </div>
            <p class="hub-card__desc">${escapeHtml(n.body)}</p>
          </article>
        `
          )
          .join("")}</div>`
      : renderEmptyState({ icon: "🔔", title: "Nenhuma notificação recente", description: "Avisos, notícias publicadas, testes comprovados e sugestões atendidas aparecerão aqui." });
  } else if (viewState.commTab === "content") {
    const cRes = await apiFetch("/api/hub/content");
    const items = (cRes.items || []).filter((c) => c.type === "news" || c.type === "tutorial" || c.type === "notice");
    const formatGuidesHtml = `
      <div class="hub-card hub-card--highlight" style="margin-bottom:18px;">
        <h3 class="hub-card__title">📖 Guias Rápidos de Instalação no Android (APK, XAPK/APKS e OBB/DATA)</h3>
        <div class="hub-grid-3">
          <div style="font-size:0.82rem;color:var(--text-secondary);"><strong>1. APK Padrão</strong><p style="margin-top:4px;">Baixe na fonte oficial, permita instalação de fontes desconhecidas no gerenciador de arquivos e instale normalmente.</p></div>
          <div style="font-size:0.82rem;color:var(--text-secondary);"><strong>2. XAPK / APKS (Split)</strong><p style="margin-top:4px;">Pacotes divididos exigem um instalador de Split APKs (como SAI) para instalar arquitetura + recursos juntos.</p></div>
          <div style="font-size:0.82rem;color:var(--text-secondary);"><strong>3. OBB / DATA (Android 11–15)</strong><p style="margin-top:4px;">Coloque os arquivos da sua cópia original na pasta solicitada pelo port (<code>Android/data/</code> ou pasta dedicada).</p></div>
        </div>
      </div>
    `;
    bodyHtml =
      formatGuidesHtml +
      (items.length
        ? `<div class="hub-grid-2">${items
            .map(
              (c) => `
            <article class="hub-card">
              <div class="hub-card__head">
                <h3 class="hub-card__title">${escapeHtml(c.title)}</h3>
                <span class="badge badge--purple">${escapeHtml(c.type)}</span>
              </div>
              ${c.imageUrl ? `<img src="${escapeHtml(c.imageUrl)}" alt="${escapeHtml(c.title)}" style="width:100%;max-height:180px;object-fit:cover;border-radius:var(--radius-sm);" loading="lazy" />` : ""}
              <p class="hub-card__desc">${escapeHtml(c.body)}</p>
              ${c.url ? `<div class="hub-card__actions"><a class="btn btn-secondary btn-sm" href="${escapeHtml(c.url)}" target="_blank" rel="noopener noreferrer">Acessar ↗</a></div>` : ""}
            </article>
          `
            )
            .join("")}</div>`
        : `<p class="hub-card__desc">Nenhuma notícia adicional publicada pelo administrador ainda.</p>`);
  } else if (viewState.commTab === "suggest") {
    bodyHtml = `
      <form class="hub-form-card" id="suggestion-form">
        <h2 class="hub-card__title" style="margin-bottom:12px;">💡 Enviar Sugestão para a Curadoria</h2>
        <p class="hub-card__desc" style="margin-bottom:14px;">Sugira um novo jogo/port, emulador, driver GPU, smartphone ausente ou correção. Todas as sugestões ficam salvas no servidor e aparecem no Painel Administrativo.</p>
        <div class="hub-form-grid">
          <label class="field-label">Tipo de sugestão *
            <select class="text-input" name="type" required>
              <option value="game">Novo jogo / port / recomp</option>
              <option value="device">Smartphone ausente no banco</option>
              <option value="emulator">Emulador / Fork</option>
              <option value="driver">Driver GPU</option>
              <option value="correction">Correção de dados / link</option>
              <option value="other">Outro</option>
            </select>
          </label>
          <label class="field-label">Título / Nome *
            <input class="text-input" name="title" placeholder="Ex: Xiaomi 15T Pro ou Port do jogo X" required minlength="3" />
          </label>
          <label class="field-label hub-form-full">Link oficial (opcional)
            <input class="text-input" name="url" type="url" placeholder="https://github.com/..." />
          </label>
          <label class="field-label hub-form-full">Detalhes / Especificações
            <textarea class="textarea-input" name="notes" placeholder="Informe detalhes relevantes (SoC, GPU, repositório oficial, etc.)"></textarea>
          </label>
        </div>
        <div style="display:flex;justify-content:flex-end;margin-top:14px;">
          <button type="submit" class="btn btn-primary">Enviar sugestão</button>
        </div>
      </form>
    `;
  } else {
    const params = new URLSearchParams({ limit: "40" });
    if (viewState.cfgQuery) params.set("q", viewState.cfgQuery);
    if (viewState.cfgApp) params.set("app", viewState.cfgApp);
    if (viewState.cfgGpu) params.set("gpu", viewState.cfgGpu);
    const cfgsRes = await apiFetch(`/api/hub/configs?${params.toString()}`);
    viewState._lastConfigs = cfgsRes.items || [];

    const formHtml = viewState.cfgShowForm
      ? `
      <form class="hub-form-card" id="cfg-submit-form">
        <div class="hub-card__head" style="margin-bottom:14px;">
          <h2 class="hub-card__title">⚙️ Compartilhar Configuração Testada</h2>
          <button type="button" class="btn btn-ghost btn-sm" id="cfg-cancel-form">Cancelar</button>
        </div>
        <div class="hub-form-grid">
          <label class="field-label">Jogo *
            <select class="text-input" name="gameId" required>
              <option value="">Selecione o jogo...</option>
              ${viewState.games
                .slice()
                .sort((a, b) => a.title.localeCompare(b.title))
                .map((g) => `<option value="${escapeHtml(g.id)}" ${viewState.cfgPrefillGameId === g.id ? "selected" : ""}>${escapeHtml(g.title)}</option>`)
                .join("")}
            </select>
          </label>
          <label class="field-label">Smartphone *
            <select class="text-input" name="deviceId" required>
              <option value="">Selecione o aparelho...</option>
              ${ref.devices.map((d) => `<option value="${escapeHtml(d.id)}" ${saved?.deviceId === d.id ? "selected" : ""}>${escapeHtml(d.brand)} — ${escapeHtml(d.model)}</option>`).join("")}
            </select>
          </label>
          <label class="field-label">Variante de chip (se aplicável)
            <select class="text-input" name="socId">
              <option value="">Automático</option>
              ${ref.socs.map((s) => `<option value="${escapeHtml(s.id)}" ${saved?.socId === s.id ? "selected" : ""}>${escapeHtml(s.name)}</option>`).join("")}
            </select>
          </label>
          <label class="field-label">Aplicativo *
            <select class="text-input" name="appId" required>
              ${(emuRes.items || []).map((e) => `<option value="${escapeHtml(e.id)}">${escapeHtml(e.name)}</option>`).join("")}
            </select>
          </label>
          <label class="field-label">Versão do aplicativo *
            <input class="text-input" name="appVersion" placeholder="Ex: v11.3.0" required />
          </label>
          <label class="field-label">Driver GPU
            <input class="text-input" name="driver" placeholder="Ex: Turnip v27.0.0 / Vortek" />
          </label>
          <label class="field-label">DX Wrapper
            <input class="text-input" name="dxWrapper" placeholder="Ex: DXVK 2.4" />
          </label>
          <label class="field-label">Box64 Preset
            <input class="text-input" name="box64Preset" placeholder="Ex: Performance" />
          </label>
          <label class="field-label">Resolução *
            <input class="text-input" name="resolution" placeholder="Ex: 1280x720" required />
          </label>
          <label class="field-label">FPS observado
            <input class="text-input" name="fps" type="number" min="1" max="480" placeholder="60" />
          </label>
          <label class="field-label hub-form-full">Ajustes utilizados *
            <textarea class="textarea-input" name="settings" placeholder="Descreva os ajustes de container, variáveis de ambiente, gráficos, etc." required minlength="5"></textarea>
          </label>
          <label class="field-label hub-form-full">Anexar arquivo de perfil JSON seguro (opcional, máx. 20 KB)
            <input class="text-input" type="file" id="cfg-profile-file" accept=".json,application/json" />
          </label>
        </div>
        <div style="display:flex;justify-content:flex-end;margin-top:14px;">
          <button type="submit" class="btn btn-primary btn-sm">Publicar configuração</button>
        </div>
      </form>
    `
      : "";

    bodyHtml = `
      ${formHtml}
      <div class="hub-filter-bar">
        <input class="text-input" id="cfg-q" placeholder="Pesquisar por jogo, celular, GPU ou driver..." value="${escapeHtml(viewState.cfgQuery)}" />
        <select class="text-input" id="cfg-app">
          <option value="">Todos os aplicativos</option>
          ${(emuRes.items || []).map((e) => `<option value="${escapeHtml(e.id)}" ${viewState.cfgApp === e.id ? "selected" : ""}>${escapeHtml(e.name)}</option>`).join("")}
        </select>
        <input class="text-input" id="cfg-gpu" placeholder="Filtrar GPU (ex: Adreno, Mali)" value="${escapeHtml(viewState.cfgGpu)}" />
      </div>
      ${
        viewState._lastConfigs.length
          ? `<div class="hub-grid-2">${viewState._lastConfigs.map(renderConfigCard).join("")}</div>`
          : renderEmptyState({ icon: "⚙️", title: "Nenhuma configuração testada publicada ainda", description: "Compartilhe sua configuração de Winlator, GameHub, GameNative ou emulador para ajudar a comunidade!" })
      }
    `;
  }

  return `
    <div class="container">
      <div class="hub-header">
        <div>
          <div class="hub-eyebrow">✦ Colaboração Real</div>
          <h1 class="hub-title">COMUNIDADE &amp; CONFIGURAÇÕES TESTADAS</h1>
          <p class="hub-subtitle">Compartilhe e avalie configurações reais para Winlator, GameHub, GameNative e emuladores, informe se funcionou no seu aparelho ou envie sugestões à curadoria.</p>
        </div>
        ${
          viewState.commTab === "configs"
            ? `<button type="button" class="btn btn-primary" id="cfg-open-form">+ Compartilhar configuração</button>`
            : ""
        }
      </div>

      <div class="hub-tabs">
        <button type="button" class="hub-tab ${viewState.commTab === "configs" ? "is-active" : ""}" data-comm-tab="configs">⚙️ Configurações Testadas</button>
        <button type="button" class="hub-tab ${viewState.commTab === "content" ? "is-active" : ""}" data-comm-tab="content">📰 Notícias &amp; Tutoriais</button>
        <button type="button" class="hub-tab ${viewState.commTab === "notifications" ? "is-active" : ""}" data-comm-tab="notifications">🔔 Notificações</button>
        <button type="button" class="hub-tab ${viewState.commTab === "suggest" ? "is-active" : ""}" data-comm-tab="suggest">💡 Enviar Sugestão</button>
      </div>

      ${bodyHtml}
    </div>
  `;
}

/* ==========================================================================
   CONTROLADOR DE RENDERIZAÇÃO E EVENTOS
   ========================================================================== */

export async function renderHubSection(section, container, { games = [], currentUser = null, prefillGameId = "", openForm = false, onDeviceChanged = null } = {}) {
  viewState.section = section;
  viewState.container = container;
  viewState.games = games;
  viewState.currentUser = currentUser;
  viewState.onDeviceChanged = onDeviceChanged;
  if (section === "lab" && prefillGameId) {
    viewState.labPrefillGameId = prefillGameId;
    if (openForm) viewState.labShowForm = true;
  }
  if (section === "comunidade" && prefillGameId) {
    viewState.cfgPrefillGameId = prefillGameId;
    viewState.commTab = "configs";
    if (openForm) viewState.cfgShowForm = true;
  }

  container.innerHTML = `<div class="container"><div class="hub-card">Carregando ${escapeHtml(section)}...</div></div>`;
  try {
    if (section === "emuladores") container.innerHTML = await renderEmulatorsView();
    else if (section === "winlator") container.innerHTML = await renderWinlatorHubView();
    else if (section === "drivers") container.innerHTML = await renderDriversView();
    else if (section === "lab") container.innerHTML = await renderLabView();
    else if (section === "dispositivo") container.innerHTML = await renderMyDeviceView();
    else if (section === "comunidade") container.innerHTML = await renderCommunityView();
  } catch (err) {
    container.innerHTML = `<div class="container"><div class="alert alert--error"><span>Erro ao carregar seção: ${escapeHtml(err.message)}</span></div></div>`;
  }
}

async function rerender() {
  if (!viewState.section || !viewState.container) return;
  await renderHubSection(viewState.section, viewState.container, {
    games: viewState.games,
    currentUser: viewState.currentUser,
    onDeviceChanged: viewState.onDeviceChanged,
  });
}

export function bindHubViewEvents(container) {
  if (!container || container.dataset.hubBound) return;
  container.dataset.hubBound = "1";

  container.addEventListener("click", async (e) => {
    const t = e.target;

    const emuCat = t.closest("[data-emu-cat]");
    if (emuCat) { viewState.emuCategory = emuCat.dataset.emuCat; return rerender(); }

    const drvVendor = t.closest("[data-drv-vendor]");
    if (drvVendor) { viewState.driverVendor = drvVendor.dataset.drvVendor; return rerender(); }

    const devModeBtn = t.closest("[data-dev-mode]");
    if (devModeBtn) { viewState.devManualMode = devModeBtn.dataset.devMode === "manual"; return rerender(); }

    const labTab = t.closest("[data-lab-tab]");
    if (labTab) { viewState.labTab = labTab.dataset.labTab; return rerender(); }

    const commTab = t.closest("[data-comm-tab]");
    if (commTab) { viewState.commTab = commTab.dataset.commTab; return rerender(); }

    if (t.closest("#lab-open-form")) { viewState.labShowForm = true; return rerender(); }
    if (t.closest("#lab-cancel-form")) { viewState.labShowForm = false; viewState.labUploadedEvidence = []; return rerender(); }

    if (t.closest("#cfg-open-form")) { viewState.cfgShowForm = true; return rerender(); }
    if (t.closest("#cfg-cancel-form")) { viewState.cfgShowForm = false; return rerender(); }

    if (t.closest("#mydev-edit-btn")) { viewState.devEditing = true; return rerender(); }
    if (t.closest("#mydev-cancel-edit")) { viewState.devEditing = false; return rerender(); }
    if (t.closest("#mydev-clear-btn")) {
      saveMyDevice(null);
      viewState.devEditing = false;
      viewState.onDeviceChanged?.(null);
      showToast("Dispositivo removido.");
      return rerender();
    }

    const pickDev = t.closest("[data-pick-device]");
    if (pickDev) {
      const ref = await getReference();
      const d = ref.devices.find((x) => x.id === pickDev.dataset.pickDevice);
      if (d) {
        viewState.devBrand = d.brand;
        viewState.devModelId = d.id;
        viewState.devSocId = d.socIds.length === 1 ? d.socIds[0] : "";
        viewState.devSearch = "";
        return rerender();
      }
    }

    if (t.closest("[data-open-suggest-device]")) {
      viewState.commTab = "suggest";
      viewState.section = "comunidade";
      return rerender();
    }

    const copyBtn = t.closest("[data-copy-config]");
    if (copyBtn) {
      const cfg = (viewState._lastConfigs || []).find((c) => c.id === copyBtn.dataset.copyConfig);
      if (cfg) {
        const text = `${cfg.gameTitle} — ${cfg.appName} ${cfg.appVersion || ""}\nAparelho: ${cfg.brand} ${cfg.model} (${cfg.gpu})\nDriver: ${cfg.driver || "Padrão"} | DX: ${cfg.dxWrapper || "N/A"} | Box64: ${cfg.box64Preset || "N/A"} | Res: ${cfg.resolution}\nAjustes:\n${cfg.settings}`;
        await navigator.clipboard?.writeText(text).catch(() => {});
        showToast("Configuração copiada para a área de transferência!");
      }
      return;
    }

    const shareBtn = t.closest("[data-share-config]");
    if (shareBtn) {
      const url = `${location.origin}${location.pathname}#config/${encodeURIComponent(shareBtn.dataset.shareConfig)}`;
      await navigator.clipboard?.writeText(url).catch(() => {});
      showToast("Link da configuração copiado!");
      return;
    }

    const dlProf = t.closest("[data-download-profile]");
    if (dlProf) {
      const cfg = (viewState._lastConfigs || []).find((c) => c.id === dlProf.dataset.downloadProfile);
      if (cfg?.profileFile?.content) {
        const blob = new Blob([cfg.profileFile.content], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = cfg.profileFile.name || "perfil.json";
        a.click();
        URL.revokeObjectURL(a.href);
      }
      return;
    }

    const voteBtn = t.closest("[data-vote-cfg]");
    if (voteBtn) {
      try {
        await apiFetch(`/api/hub/configs/${encodeURIComponent(voteBtn.dataset.voteCfg)}/vote`, {
          method: "POST",
          body: { kind: "worked", value: voteBtn.dataset.voteVal, clientId: getClientId() },
        });
        showToast("Voto registrado!");
        return rerender();
      } catch (err) {
        showToast(err.message, true);
      }
      return;
    }

    const cmBtn = t.closest("[data-toggle-comments]");
    if (cmBtn) {
      const id = cmBtn.dataset.toggleComments;
      if (viewState.openCommentsFor.has(id)) {
        viewState.openCommentsFor.delete(id);
      } else {
        viewState.openCommentsFor.add(id);
        const res = await apiFetch(`/api/hub/comments?target=${encodeURIComponent(`config:${id}`)}`);
        viewState.commentsCache[id] = res.items || [];
      }
      return rerender();
    }
  });

  container.addEventListener("change", async (e) => {
    const t = e.target;
    if (t.id === "emu-kind") { viewState.emuKind = t.value; return rerender(); }
    if (t.id === "drv-type") { viewState.driverType = t.value; return rerender(); }
    if (t.id === "driver-compat-only") { viewState.driverCompatOnly = t.checked; return rerender(); }
    if (t.id === "lab-app") { viewState.labApp = t.value; return rerender(); }
    if (t.id === "lab-compare-game") { viewState.labCompareGameId = t.value; return rerender(); }
    if (t.id === "lab-perf") { viewState.labPerf = t.value; return rerender(); }
    if (t.id === "cfg-app") { viewState.cfgApp = t.value; return rerender(); }
    if (t.id === "mydev-brand") { viewState.devBrand = t.value; viewState.devModelId = ""; viewState.devSocId = ""; return rerender(); }
    if (t.id === "mydev-model") { viewState.devModelId = t.value; viewState.devSocId = ""; return rerender(); }
    if (t.id === "mydev-soc") { viewState.devSocId = t.value; return; }

    if (t.dataset.rateCfg && t.value) {
      try {
        await apiFetch(`/api/hub/configs/${encodeURIComponent(t.dataset.rateCfg)}/vote`, {
          method: "POST",
          body: { kind: "rating", value: Number(t.value), clientId: getClientId() },
        });
        showToast("Avaliação registrada!");
        return rerender();
      } catch (err) {
        showToast(err.message, true);
      }
      return;
    }

    if (t.id === "lab-evidence-file" && t.files?.[0]) {
      const file = t.files[0];
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const uploaded = await apiFetch("/api/hub/uploads", {
            method: "POST",
            body: { dataBase64: reader.result },
          });
          viewState.labUploadedEvidence.push(uploaded);
          showToast("Screenshot anexada!");
          rerender();
        } catch (err) {
          showToast(err.message, true);
        }
      };
      reader.readAsDataURL(file);
    }
  });

  let inputTimer = null;
  container.addEventListener("input", (e) => {
    const t = e.target;
    const debounced = (fn) => {
      clearTimeout(inputTimer);
      inputTimer = setTimeout(() => { fn(); rerender(); }, 320);
    };
    if (t.id === "emu-search") debounced(() => { viewState.emuSearch = t.value; });
    if (t.id === "drv-search") debounced(() => { viewState.driverSearch = t.value; });
    if (t.id === "lab-q") debounced(() => { viewState.labQuery = t.value; });
    if (t.id === "lab-gpu") debounced(() => { viewState.labGpu = t.value; });
    if (t.id === "lab-driver") debounced(() => { viewState.labDriver = t.value; });
    if (t.id === "cfg-q") debounced(() => { viewState.cfgQuery = t.value; });
    if (t.id === "cfg-gpu") debounced(() => { viewState.cfgGpu = t.value; });
    if (t.id === "mydev-quick-search") debounced(() => { viewState.devSearch = t.value; });
  });

  container.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target;

    if (form.id === "mydev-manual-form") {
      const fd = new FormData(form);
      const brand = String(fd.get("brand") || "").trim();
      const model = String(fd.get("model") || "").trim();
      const socName = String(fd.get("socName") || "").trim();
      const gpu = String(fd.get("gpu") || "").trim();
      const gpuVendor = String(fd.get("gpuVendor") || "Qualcomm Adreno");
      const displayName = formatDeviceName(brand, model);
      const saved = {
        manual: true,
        deviceId: `manual-${brand.toLowerCase()}-${model.toLowerCase()}`,
        socId: "manual",
        name: `${displayName} (${socName})`,
        brand,
        model,
        socName,
        gpu,
        gpuVendor,
        gpuFamily: gpuVendor === "Qualcomm Adreno" ? (/8\d\d/.test(gpu) ? "Adreno 8xx" : /6\d\d/.test(gpu) ? "Adreno 6xx" : "Adreno 7xx") : "Mali Valhall",
        ramGb: fd.get("ramGb") ? Number(fd.get("ramGb")) : null,
        storage: String(fd.get("storage") || "").trim() || null,
        android: String(fd.get("android") || "").trim() || null,
        arch: String(fd.get("arch") || "ARM64-v8a").trim(),
        vulkan: String(fd.get("vulkan") || "").trim() || null,
        tier: "mid",
      };
      saveMyDevice(saved);
      viewState.devEditing = false;
      viewState.devManualMode = false;
      viewState.onDeviceChanged?.(saved);
      showToast(`Dispositivo manual salvo: ${displayName}!`);
      return rerender();
    }

    if (form.id === "mydev-form") {
      const ref = await getReference();
      const modelId = document.getElementById("mydev-model")?.value;
      const dev = ref.devices.find((d) => d.id === modelId);
      if (!dev) return showToast("Selecione marca e modelo.", true);
      const socId = dev.socIds.length === 1 ? dev.socIds[0] : document.getElementById("mydev-soc")?.value;
      if (!socId) return showToast("Selecione a variante de processador do seu aparelho.", true);
      const soc = ref.socs.find((s) => s.id === socId);
      const fd = new FormData(form);
      const displayName = formatDeviceName(dev.brand, dev.model);
      const saved = {
        deviceId: dev.id,
        socId,
        name: `${displayName} (${soc?.name || ""})`,
        brand: dev.brand,
        model: dev.model,
        ramGb: fd.get("ramGb") ? Number(fd.get("ramGb")) : null,
        android: fd.get("android") ? String(fd.get("android")) : null,
        tier: soc?.tier || "mid",
        gpu: soc?.gpu || "",
        gpuVendor: soc?.gpuVendor || "",
      };
      saveMyDevice(saved);
      viewState.devEditing = false;
      viewState.onDeviceChanged?.(saved);
      showToast(`Dispositivo salvo: ${displayName}!`);
      return rerender();
    }

    if (form.id === "lab-submit-form") {
      const fd = new FormData(form);
      const evidence = [...viewState.labUploadedEvidence];
      const urlEv = String(fd.get("evidenceUrl") || "").trim();
      if (urlEv) evidence.push({ url: urlEv });
      try {
        await apiFetch("/api/hub/tests", {
          method: "POST",
          body: {
            gameId: fd.get("gameId"),
            deviceId: fd.get("deviceId"),
            socId: fd.get("socId") || undefined,
            ramGb: fd.get("ramGb") || null,
            appId: fd.get("appId"),
            appVersion: fd.get("appVersion"),
            driver: fd.get("driver"),
            dxWrapper: fd.get("dxWrapper"),
            box64Preset: fd.get("box64Preset"),
            resolution: fd.get("resolution"),
            graphicsSettings: fd.get("graphicsSettings"),
            fpsAvg: Number(fd.get("fpsAvg")),
            fpsMin: fd.get("fpsMin") ? Number(fd.get("fpsMin")) : null,
            fpsMax: fd.get("fpsMax") ? Number(fd.get("fpsMax")) : null,
            stability: fd.get("stability"),
            tempC: fd.get("tempC") ? Number(fd.get("tempC")) : null,
            notes: fd.get("notes"),
            evidence,
            author: currentAuthor(),
            clientId: getClientId(),
          },
        });
        viewState.labShowForm = false;
        viewState.labUploadedEvidence = [];
        viewState.labTab = "community";
        showToast("Teste publicado no Game Test Lab!");
        return rerender();
      } catch (err) {
        return showToast(err.message, true);
      }
    }

    if (form.id === "cfg-submit-form") {
      const fd = new FormData(form);
      let profileFile = null;
      const fInput = document.getElementById("cfg-profile-file");
      if (fInput?.files?.[0]) {
        const txt = await fInput.files[0].text();
        profileFile = { name: fInput.files[0].name, content: txt };
      }
      try {
        await apiFetch("/api/hub/configs", {
          method: "POST",
          body: {
            gameId: fd.get("gameId"),
            deviceId: fd.get("deviceId"),
            socId: fd.get("socId") || undefined,
            appId: fd.get("appId"),
            appVersion: fd.get("appVersion"),
            driver: fd.get("driver"),
            dxWrapper: fd.get("dxWrapper"),
            box64Preset: fd.get("box64Preset"),
            resolution: fd.get("resolution"),
            settings: fd.get("settings"),
            fps: fd.get("fps") ? Number(fd.get("fps")) : null,
            profileFile,
            author: currentAuthor(),
            clientId: getClientId(),
          },
        });
        viewState.cfgShowForm = false;
        showToast("Configuração compartilhada com sucesso!");
        return rerender();
      } catch (err) {
        return showToast(err.message, true);
      }
    }

    if (form.classList.contains("cfg-comment-form")) {
      const target = form.dataset.commentTarget;
      const cfgId = target.replace(/^config:/, "");
      const text = new FormData(form).get("text");
      try {
        await apiFetch("/api/hub/comments", {
          method: "POST",
          body: { target, text, author: currentAuthor(), clientId: getClientId() },
        });
        const res = await apiFetch(`/api/hub/comments?target=${encodeURIComponent(target)}`);
        viewState.commentsCache[cfgId] = res.items || [];
        showToast("Comentário publicado!");
        return rerender();
      } catch (err) {
        return showToast(err.message, true);
      }
    }

    if (form.id === "suggestion-form") {
      const fd = new FormData(form);
      try {
        await apiFetch("/api/hub/suggestions", {
          method: "POST",
          body: {
            type: fd.get("type"),
            title: fd.get("title"),
            url: fd.get("url"),
            notes: fd.get("notes"),
            author: currentAuthor(),
            clientId: getClientId(),
          },
        });
        form.reset();
        showToast("Sugestão enviada para a curadoria!");
      } catch (err) {
        showToast(err.message, true);
      }
    }
  });
}
