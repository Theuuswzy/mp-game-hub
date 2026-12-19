/* ==========================================================================
   MP GAME HUB 2.0 — PAINEL ADMINISTRATIVO EXPANDIDO
   Integra o AUTO PUBLISH existente + gerenciamento completo de:
   Jogos, Mídia/Galerias, Emuladores, Drivers GPU, Smartphones/SoCs,
   Game Test Lab, Configurações, Sugestões e Histórico de Operações.
   ========================================================================== */

import { escapeHtml } from "./components.js";
import { renderAutoPublishPanel } from "./autopublish.js";
import {
  apiFetch,
  formatIsoDate,
  getAdminKey,
  invalidateHubCache,
  setAdminKey,
  showToast,
} from "./hub-client.js";
import { GPU_VENDORS, VERIFICATION_LABELS } from "../shared/compat.mjs";

const adminState = {
  tab: "overview", // overview | games | emulators | drivers | devices | lab | content | suggestions | trash | autopublish
  container: null,
  autoPublishProps: null,
  onCatalogMutated: null,
  selectedGameId: "",
  selectedDownloadsGameId: "",
  editingGameId: "",
  showNewGameForm: false,
  editingDownloadIndex: null,
  editingEmuId: "",
  editingDriverId: "",
  editingDeviceId: "",
  gameSearch: "",
  deviceSearch: "",
};

const TABS = [
  ["overview", "📊 Visão Geral"],
  ["intelligence", "🧠 MP Game Intelligence"],
  ["games", "🎮 Jogos & Mídia"],
  ["emulators", "🕹️ Emuladores"],
  ["drivers", "⚙️ Drivers GPU"],
  ["devices", "📱 Smartphones & SoCs"],
  ["lab", "🧪 Testes & Configs"],
  ["content", "📰 Conteúdo & Banners"],
  ["suggestions", "💡 Sugestões"],
  ["trash", "🗑️ Lixeira"],
  ["autopublish", "⚡ Auto Publish & Fontes"],
];

async function renderIntelligenceTab() {
  const data = await apiFetch("/api/admin/intelligence/status", { admin: true });
  const { ollama, config, hasRawgKey, hasGeminiKey, queue = [] } = data;
  const lastVer = config.lastVerifyReport;

  return `
    <div class="hub-grid-2" style="margin-bottom:20px;">
      <form class="hub-card" id="adm-intel-config-form">
        <div class="hub-card__head">
          <h3 class="hub-card__title">🧠 Motor de IA (Gemini API / Ollama / Fallback)</h3>
          <span class="badge ${hasGeminiKey || ollama.available ? "badge--ok" : "badge--warn"}">
            ${
              hasGeminiKey
                ? `✅ Gemini API Ativo (${escapeHtml(config.geminiModel || "gemini-2.5-flash")})`
                : ollama.available
                ? `✅ Ollama Online (${escapeHtml(ollama.activeModel)})`
                : "⚙️ Modo Determinístico"
            }
          </span>
        </div>
        <p class="hub-card__desc">
          Conecte sua <strong>Gemini API Key</strong> (do Google AI Studio) para o MP Game Intelligence identificar nomes oficiais de jogos/recomps, AppIDs da Steam, páginas da Wikipedia, capas e descrições em PT-BR automaticamente! Sem chave, usa Ollama local ou modo determinístico.
        </p>
        <div class="hub-form-grid">
          <label class="field-label">Gemini API Key (${hasGeminiKey ? "✅ configurada" : "opcional"})<input class="text-input" name="geminiApiKey" type="password" placeholder="AIza... (deixe vazio para manter)" /></label>
          <label class="field-label">Modelo Gemini
            <select class="text-input" name="geminiModel">
              <option value="gemini-3.5-flash-lite" ${(config.geminiModel || "gemini-3.5-flash-lite") === "gemini-3.5-flash-lite" ? "selected" : ""}>gemini-3.5-flash-lite (Rápido / Recomendado)</option>
              <option value="gemini-3.5-flash" ${config.geminiModel === "gemini-3.5-flash" ? "selected" : ""}>gemini-3.5-flash</option>
            </select>
          </label>
          <label class="field-label">URL do Ollama (local)<input class="text-input" name="ollamaUrl" value="${escapeHtml(config.ollamaUrl || "http://127.0.0.1:11434")}" /></label>
          <label class="field-label">Modelo Ollama<input class="text-input" name="textModel" value="${escapeHtml(config.textModel || "qwen2.5:7b")}" /></label>
          <label class="field-label">Pontuação mín. auto-publicação (40–95)<input class="text-input" name="minPublishScore" type="number" min="40" max="95" value="${escapeHtml(config.minPublishScore ?? 70)}" /></label>
          <label class="field-label">RAWG API Key (${hasRawgKey ? "✅ configurada" : "opcional"})<input class="text-input" name="rawgApiKey" type="password" placeholder="Deixe vazio para manter" /></label>
        </div>
        <div class="hub-card__actions">
          <button type="submit" class="btn btn-primary btn-sm">Salvar configuração da IA</button>
        </div>
      </form>

      <div style="display:flex;flex-direction:column;gap:16px;">
        <form class="hub-card" id="adm-intel-analyze-form">
          <h3 class="hub-card__title">🔍 Investigar Jogo / Repositório com IA</h3>
          <p class="hub-card__desc">Executa o fluxo completo: identifica jogo real, busca capa/banner/screenshots (Steam, IGDB, RAWG, Wikidata/Commons, README), encontra APK direto no GitHub, detecta encurtadores e calcula a Pontuação de Qualidade (0–100).</p>
          <div class="hub-form-grid">
            <input class="text-input" name="title" placeholder="Nome do jogo (ex: Half-Life 2)" />
            <input class="text-input" name="repoUrl" type="url" placeholder="URL do repositório GitHub (opcional)" />
            <input class="text-input hub-form-full" name="downloadUrl" type="url" placeholder="URL de download direto ou encurtador para validar (opcional)" />
          </div>
          <div class="hub-card__actions">
            <button type="submit" class="btn btn-primary btn-sm">🧠 Analisar agora</button>
          </div>
        </form>

        <div class="hub-card">
          <div class="hub-card__head">
            <h3 class="hub-card__title">🔄 Verificação Contínua do Catálogo</h3>
            <button type="button" class="btn btn-secondary btn-sm" id="adm-intel-verify-btn">Executar verificação agora</button>
          </div>
          ${
            lastVer
              ? `<div style="font-size:0.82rem;color:var(--text-secondary);">
                  Última verificação: <strong>${escapeHtml(formatIsoDate(lastVer.checkedAt))}</strong> (${lastVer.checkedGames} jogos) —
                  Links quebrados: <strong>${lastVer.brokenLinks?.length || 0}</strong> •
                  Capas quebradas: <strong>${lastVer.brokenCovers?.length || 0}</strong> •
                  APKs diretos encontrados no GitHub: <strong>${lastVer.directAssetsFound?.length || 0}</strong>
                </div>`
              : `<p class="hub-card__desc">Verifica links quebrados, capas indisponíveis e novos APKs diretos em GitHub Releases sem apagar jogos automaticamente.</p>`
          }
        </div>
      </div>
    </div>

    <div class="hub-card">
      <div class="hub-card__head">
        <h3 class="hub-card__title">📋 Fila de Descoberta &amp; Revisão (${queue.length})</h3>
        <span class="badge badge--purple">Regra: registros incompletos ficam em rascunho aqui</span>
      </div>
      ${
        queue.length === 0
          ? `<p class="hub-card__desc">Nenhum item na fila de revisão no momento. Use "Investigar Jogo" acima ou execute o Auto Publish para analisar candidatos reais.</p>`
          : `<div class="hub-grid-2">
              ${queue
                .map((q) => {
                  const c = q.candidate || {};
                  const a = q.analysis || {};
                  const score = Number(a.score || 0);
                  const scoreCls = score >= 75 ? "badge--ok" : score >= 50 ? "badge--warn" : "badge--danger";
                  const cover = c.media?.cover?.url || c.cover || "assets/covers/neutral-port.svg";
                  const bestDl = (c.downloads || [])[0];
                  return `
                  <article class="hub-card">
                    <div class="hub-card__head">
                      <div style="display:flex;gap:12px;align-items:center;">
                        <img src="${escapeHtml(cover)}" alt="" style="width:64px;height:64px;border-radius:10px;object-fit:cover;border:1px solid var(--border-default);" onerror="this.src='assets/covers/neutral-port.svg'" />
                        <div>
                          <h4 class="hub-card__title">${escapeHtml(c.title || "Sem título")}</h4>
                          <div class="hub-card__meta">Status: <strong>${escapeHtml(q.status)}</strong> • Modo: ${escapeHtml(a.aiMode || "deterministic")}</div>
                        </div>
                      </div>
                      <span class="badge ${scoreCls}" style="font-size:0.88rem;font-weight:800;">${score}/100</span>
                    </div>

                    <div style="display:flex;flex-wrap:wrap;gap:6px;">
                      <span class="badge ${a.coverValid ? "badge--ok" : "badge--danger"}">${a.coverValid ? "✓ Capa válida" : "✕ Sem capa válida"}</span>
                      <span class="badge">🖼️ ${a.imagesCount || 0} img</span>
                      <span class="badge ${a.bestLinkType === "direct_download" ? "badge--ok" : a.bestLinkType === "shortener" ? "badge--danger" : "badge--purple"}">${escapeHtml(a.bestLinkLabel || "Sem link")}</span>
                      ${a.shortenersFound ? `<span class="badge badge--danger">⚠ ${a.shortenersFound} encurtador(es)</span>` : ""}
                      ${a.isDuplicate ? `<span class="badge badge--warn">⚠ Duplicidade: ${escapeHtml(a.duplicateOf?.title || "")}</span>` : ""}
                    </div>

                    ${bestDl ? `<div style="font-size:0.78rem;color:var(--text-secondary);word-break:break-all;"><strong>Melhor link:</strong> <a href="${escapeHtml(bestDl.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(bestDl.label)} ↗</a> (${escapeHtml(bestDl.sourceName || "")})</div>` : ""}
                    ${a.aiReason ? `<div style="font-size:0.8rem;color:var(--text-secondary);"><strong>Análise:</strong> ${escapeHtml(a.aiReason)}</div>` : ""}
                    ${
                      (a.missing?.length || a.problems?.length)
                        ? `<div style="font-size:0.78rem;color:var(--alert-yellow);">
                            ${a.missing?.length ? `<div><strong>Faltando:</strong> ${escapeHtml(a.missing.join(" • "))}</div>` : ""}
                            ${a.problems?.length ? `<div><strong>Problemas:</strong> ${escapeHtml(a.problems.join(" • "))}</div>` : ""}
                          </div>`
                        : ""
                    }

                    <div class="hub-card__actions">
                      ${q.status !== "published" ? `<button type="button" class="btn btn-compat btn-sm" data-adm-iq-approve="${escapeHtml(q.id)}">✓ Aprovar e Publicar</button>` : `<span class="badge badge--ok">Publicado</span>`}
                      <button type="button" class="btn btn-secondary btn-sm" data-adm-iq-reprocess="${escapeHtml(q.id)}">🔄 Reprocessar</button>
                      <button type="button" class="btn btn-ghost btn-sm" data-adm-iq-draft="${escapeHtml(q.id)}">📝 Rascunho</button>
                      <button type="button" class="btn btn-danger btn-sm" data-adm-iq-del="${escapeHtml(q.id)}">Descartar</button>
                    </div>
                  </article>
                `;
                })
                .join("")}
            </div>`
      }
    </div>
  `;
}

async function renderOverviewTab() {
  const [dash, ops] = await Promise.all([
    apiFetch("/api/admin/dashboard", { admin: true }),
    apiFetch("/api/admin/ops?limit=30", { admin: true }),
  ]);

  return `
    <div class="hub-stats-row">
      <div class="hub-stat"><div class="hub-stat__val">${dash.games.published}</div><div class="hub-stat__lbl">Jogos publicados (${dash.games.quarantined} quarentena)</div></div>
      <div class="hub-stat"><div class="hub-stat__val">${dash.games.media.complete} / ${dash.games.media.total}</div><div class="hub-stat__lbl">Fichas completas (${dash.games.media.enriched} enriquecidas)</div></div>
      <div class="hub-stat"><div class="hub-stat__val">${dash.emulators.total}</div><div class="hub-stat__lbl">Emuladores (${dash.emulators.stale} sem update/desc.)</div></div>
      <div class="hub-stat"><div class="hub-stat__val">${dash.drivers.total}</div><div class="hub-stat__lbl">Drivers GPU</div></div>
      <div class="hub-stat"><div class="hub-stat__val">${dash.counts.devices}</div><div class="hub-stat__lbl">Smartphones (${dash.counts.socs} SoCs)</div></div>
      <div class="hub-stat"><div class="hub-stat__val">${dash.tests.total}</div><div class="hub-stat__lbl">Testes Lab (${dash.tests.proven} comprovados)</div></div>
      <div class="hub-stat"><div class="hub-stat__val">${dash.configs.total}</div><div class="hub-stat__lbl">Configs testadas</div></div>
      <div class="hub-stat"><div class="hub-stat__val">${dash.suggestions.open}</div><div class="hub-stat__lbl">Sugestões abertas</div></div>
    </div>

    <div class="hub-grid-2" style="margin-bottom:20px;">
      <div class="hub-card">
        <h3 class="hub-card__title">🔄 Sincronizações &amp; Automação de Mídia</h3>
        <p class="hub-card__desc">
          GitHub Sync (Emuladores &amp; Drivers): <strong>${dash.sync.running ? "Em execução..." : dash.sync.lastRunAt ? `Última em ${formatIsoDate(dash.sync.lastRunAt)}` : "Nunca executado"}</strong><br/>
          Enriquecimento de Mídia: <strong>${dash.enrich.running ? `Rodando (${dash.enrich.done}/${dash.enrich.total} — ${escapeHtml(dash.enrich.current || "")})` : dash.enrich.finishedAt ? `Último em ${formatIsoDate(dash.enrich.finishedAt)}` : "Aguardando"}</strong>
        </p>
        <div class="hub-card__actions">
          <button type="button" class="btn btn-primary btn-sm" id="adm-sync-github">🔄 Sincronizar Emuladores &amp; Drivers</button>
          <button type="button" class="btn btn-secondary btn-sm" id="adm-enrich-batch">🖼️ Enriquecer 25 jogos pendentes</button>
          <button type="button" class="btn btn-ghost btn-sm" id="adm-refresh">↻ Atualizar status</button>
        </div>
      </div>

      <form class="hub-card" id="adm-igdb-form">
        <h3 class="hub-card__title">🔑 Credenciais IGDB (Twitch) — Metadados Oficiais</h3>
        <p class="hub-card__desc">Status atual: <strong>${dash.credentials.igdb ? "✅ Configurado" : "Não configurado (usando Steam + README)"}</strong></p>
        <div class="hub-form-grid">
          <input class="text-input" name="igdbClientId" placeholder="IGDB / Twitch Client ID" />
          <input class="text-input" name="igdbClientSecret" type="password" placeholder="IGDB / Twitch Client Secret" />
        </div>
        <div class="hub-card__actions">
          <button type="submit" class="btn btn-secondary btn-sm">Salvar credenciais IGDB</button>
        </div>
      </form>
    </div>

    <div class="hub-card">
      <h3 class="hub-card__title">📜 Histórico Real de Operações (${ops.total})</h3>
      <div class="hub-table-wrap">
        <table class="hub-table">
          <thead><tr><th>Data</th><th>Ator</th><th>Entidade</th><th>Ação</th><th>Resumo</th></tr></thead>
          <tbody>
            ${
              (ops.items || []).length
                ? ops.items
                    .map(
                      (o) => `<tr>
                    <td style="white-space:nowrap;">${escapeHtml(formatIsoDate(o.at))}</td>
                    <td>${escapeHtml(o.actor)}</td>
                    <td><span class="badge">${escapeHtml(o.entity)}</span></td>
                    <td>${escapeHtml(o.action)}</td>
                    <td>${escapeHtml(o.summary)}</td>
                  </tr>`
                    )
                    .join("")
                : `<tr><td colspan="5">Nenhuma operação registrada ainda.</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
  `;
}

async function renderDownloadsManager(gameId) {
  const data = await apiFetch(`/api/admin/games/${encodeURIComponent(gameId)}/downloads`, { admin: true });
  const list = data.downloads || [];
  const editing =
    adminState.editingDownloadIndex !== null && list[adminState.editingDownloadIndex]
      ? list[adminState.editingDownloadIndex]
      : null;

  const catLabels = {
    official: "Download Oficial (APK)",
    data: "Dados Adicionais (OBB/DATA)",
    mirror: "Download Alternativo",
    previous: "Versão Anterior",
    tutorial: "Tutorial de Instalação",
  };

  return `
    <div class="hub-form-card">
      <div class="hub-card__head" style="margin-bottom:12px;">
        <div>
          <h3 class="hub-card__title">⬇️ Central de Downloads — ${escapeHtml(data.title)}</h3>
          <div class="hub-card__meta">Cadastre, edite, reordene ou remova arquivos e versões. Créditos: ${escapeHtml(data.author || "Não informado")}</div>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" id="adm-close-downloads">Fechar</button>
      </div>

      <div class="hub-table-wrap" style="margin-bottom:16px;">
        <table class="hub-table">
          <thead><tr><th>Ordem</th><th>Botão &amp; Tipo</th><th>Origem / URL</th><th>Metadados</th><th>Ações</th></tr></thead>
          <tbody>
            ${
              list.length
                ? list
                    .map(
                      (d, idx) => `<tr>
                    <td style="white-space:nowrap;">
                      <button type="button" class="btn btn-ghost btn-sm" data-adm-dl-move="${idx}" data-dir="up" ${idx === 0 ? "disabled" : ""}>↑</button>
                      <button type="button" class="btn btn-ghost btn-sm" data-adm-dl-move="${idx}" data-dir="down" ${idx === list.length - 1 ? "disabled" : ""}>↓</button>
                    </td>
                    <td>
                      <strong>${escapeHtml(d.label || "Sem título")}</strong>
                      <div style="font-size:0.74rem;color:var(--text-muted);">${escapeHtml(catLabels[d.category] || d.type || "official")} • ${d.available === false ? "Indisponível" : "Disponível"}</div>
                    </td>
                    <td style="max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                      <span class="badge">${escapeHtml(d.originType || "auto")}</span>
                      <div style="font-size:0.74rem;color:var(--text-secondary);">${escapeHtml(d.url || "Sem URL")}</div>
                    </td>
                    <td style="font-size:0.75rem;color:var(--text-secondary);">
                      ${[d.version, d.size, d.architecture, d.updatedAt].filter(Boolean).map(escapeHtml).join(" • ") || "—"}
                    </td>
                    <td style="white-space:nowrap;">
                      <button type="button" class="btn btn-secondary btn-sm" data-adm-dl-edit="${idx}">Editar</button>
                      <button type="button" class="btn btn-danger btn-sm" data-adm-dl-del="${idx}">Remover</button>
                    </td>
                  </tr>`
                    )
                    .join("")
                : `<tr><td colspan="5">Nenhum link de download cadastrado para este jogo.</td></tr>`
            }
          </tbody>
        </table>
      </div>

      <form id="adm-dl-form" class="hub-form-grid">
        <input type="hidden" name="gameId" value="${escapeHtml(gameId)}" />
        <input type="hidden" name="editIndex" value="${editing ? adminState.editingDownloadIndex : ""}" />
        <label class="field-label">Tipo de download *
          <select class="text-input" name="category" required>
            ${Object.entries(catLabels)
              .map(([k, v]) => `<option value="${k}" ${(editing?.category || (editing?.type === "data" ? "data" : "official")) === k ? "selected" : ""}>${escapeHtml(v)}</option>`)
              .join("")}
          </select>
        </label>
        <label class="field-label">Título do botão *
          <input class="text-input" name="label" value="${escapeHtml(editing?.label || "")}" placeholder="Ex: Baixar APK Oficial v2.1" required />
        </label>
        <label class="field-label">URL do arquivo / página
          <input class="text-input" name="url" type="url" value="${escapeHtml(editing?.url || "")}" placeholder="https://github.com/..." />
        </label>
        <label class="field-label">Disponibilidade
          <select class="text-input" name="available">
            <option value="true" ${editing?.available !== false ? "selected" : ""}>Disponível</option>
            <option value="false" ${editing?.available === false ? "selected" : ""}>Indisponível</option>
          </select>
        </label>
        <label class="field-label">Tipo de origem
          <select class="text-input" name="originType">
            <option value="official" ${editing?.originType === "official" ? "selected" : ""}>Link oficial do desenvolvedor</option>
            <option value="mirror" ${editing?.originType === "mirror" ? "selected" : ""}>Espelho / Alternativo</option>
            <option value="external" ${editing?.originType === "external" ? "selected" : ""}>Fonte externa</option>
            <option value="shortener" ${editing?.originType === "shortener" ? "selected" : ""}>Encurtador (sinalizado)</option>
          </select>
        </label>
        <label class="field-label">Procedência / Fonte
          <input class="text-input" name="sourceName" value="${escapeHtml(editing?.sourceName || "")}" placeholder="Ex: GitHub Releases Oficial" />
        </label>
        <label class="field-label">Versão (opcional)
          <input class="text-input" name="version" value="${escapeHtml(editing?.version || "")}" placeholder="Ex: 2.1.0" />
        </label>
        <label class="field-label">Tamanho (opcional)
          <input class="text-input" name="size" value="${escapeHtml(editing?.size || "")}" placeholder="Ex: 85 MB" />
        </label>
        <label class="field-label">Arquitetura (opcional)
          <input class="text-input" name="architecture" value="${escapeHtml(editing?.architecture || "")}" placeholder="Ex: ARM64-v8a" />
        </label>
        <label class="field-label">Data de atualização (opcional)
          <input class="text-input" name="updatedAt" type="date" value="${escapeHtml(editing?.updatedAt || "")}" />
        </label>
        <label class="field-label">Verificação
          <select class="text-input" name="verified">
            <option value="unverified" ${editing?.verified !== "verified" ? "selected" : ""}>Não verificado</option>
            <option value="verified" ${editing?.verified === "verified" ? "selected" : ""}>Verificado manualmente</option>
          </select>
        </label>
        <label class="field-label">Observação (opcional)
          <input class="text-input" name="notes" value="${escapeHtml(editing?.notes || "")}" placeholder="Ex: Requer arquivos da versão Steam" />
        </label>
        <div class="hub-form-full" style="display:flex;justify-content:flex-end;gap:8px;">
          ${editing ? `<button type="button" class="btn btn-secondary btn-sm" id="adm-cancel-dl-edit">Cancelar edição</button>` : ""}
          <button type="submit" class="btn btn-primary btn-sm">${editing ? "Salvar alterações do link" : "+ Adicionar link de download"}</button>
        </div>
      </form>
    </div>
  `;
}

async function renderGameEditorForm() {
  if (!adminState.showNewGameForm && !adminState.editingGameId) return "";
  let g = null;
  if (adminState.editingGameId) {
    const res = await apiFetch(`/api/admin/games/${encodeURIComponent(adminState.editingGameId)}`, { admin: true });
    g = res.item;
  }
  const isEdit = Boolean(g);
  return `
    <form class="hub-form-card" id="adm-game-save-form">
      <div class="hub-card__head" style="margin-bottom:12px;">
        <div>
          <h3 class="hub-card__title">${isEdit ? `✏️ Editar Jogo — ${escapeHtml(g.title)}` : "➕ Cadastrar Novo Jogo Manualmente"}</h3>
          ${isEdit && g.manualLockedFields?.length ? `<div class="hub-card__meta">🔒 Campos protegidos contra sobrescrita automática: ${escapeHtml(g.manualLockedFields.join(", "))}</div>` : ""}
        </div>
        <button type="button" class="btn btn-ghost btn-sm" id="adm-close-game-editor">Fechar</button>
      </div>
      <input type="hidden" name="editId" value="${escapeHtml(g?.id || "")}" />
      <div class="hub-form-grid">
        <label class="field-label">Nome do jogo *<input class="text-input" name="title" value="${escapeHtml(g?.title || "")}" required /></label>
        <label class="field-label">Gênero<input class="text-input" name="genre" value="${escapeHtml(g?.genre || "Ação")}" /></label>
        <label class="field-label">Plataforma original<input class="text-input" name="platform" value="${escapeHtml(g?.platform || "PC")}" /></label>
        <label class="field-label">Categoria do catálogo
          <select class="text-input" name="catalogBucket">
            <option value="available" ${(g?.catalogBucket || "available") === "available" ? "selected" : ""}>Jogos Android Disponíveis</option>
            <option value="ports_wip" ${g?.catalogBucket === "ports_wip" ? "selected" : ""}>Ports em Desenvolvimento</option>
            <option value="recomp" ${g?.catalogBucket === "recomp" ? "selected" : ""}>Recomps</option>
            <option value="experimental" ${g?.catalogBucket === "experimental" ? "selected" : ""}>Projetos Experimentais</option>
          </select>
        </label>
        <label class="field-label">Desenvolvedor / Autor do Port<input class="text-input" name="author" value="${escapeHtml(g?.author || "")}" /></label>
        <label class="field-label">Versão<input class="text-input" name="version" value="${escapeHtml(g?.version || "1.0")}" /></label>
        <label class="field-label">Compatibilidade
          <select class="text-input" name="compatibility">
            <option value="otima" ${g?.compatibility === "otima" ? "selected" : ""}>Ótima</option>
            <option value="boa" ${(g?.compatibility || "boa") === "boa" ? "selected" : ""}>Boa</option>
            <option value="experimental" ${g?.compatibility === "experimental" ? "selected" : ""}>Experimental</option>
          </select>
        </label>
        <label class="field-label">Tamanho<input class="text-input" name="size" value="${escapeHtml(g?.size || "")}" placeholder="Ex: ~120 MB" /></label>
        <label class="field-label">Android mínimo<input class="text-input" name="androidMin" value="${escapeHtml(g?.androidMin || "Android 8.0+")}" /></label>
        <label class="field-label">Link do repositório / fonte<input class="text-input" name="repoUrl" type="url" value="${escapeHtml(g?.repoUrl || "")}" placeholder="https://github.com/..." /></label>
        ${
          !isEdit
            ? `<label class="field-label">URL da Capa (ou faça upload abaixo)<input class="text-input" name="cover" id="adm-new-game-cover" placeholder="https://... ou /uploads/..." /></label>
               <label class="field-label">Upload de Capa (PNG/JPG/WEBP)<input class="text-input" type="file" data-adm-upload-into="adm-new-game-cover" accept="image/png,image/jpeg,image/webp" /></label>`
            : ""
        }
        <label class="field-label">Status de publicação
          <select class="text-input" name="approved">
            <option value="true" ${g?.approved !== false ? "selected" : ""}>Publicado no catálogo</option>
            <option value="false" ${g?.approved === false ? "selected" : ""}>Despublicado (rascunho)</option>
          </select>
        </label>
        <label class="field-label">Destaque na Página Inicial
          <select class="text-input" name="featured">
            <option value="false" ${!g?.featured ? "selected" : ""}>Não</option>
            <option value="true" ${g?.featured ? "selected" : ""}>Sim (Destaque Home)</option>
          </select>
        </label>
        <label class="field-label hub-form-full">Descrição completa<textarea class="textarea-input" name="summary">${escapeHtml(g?.summary || "")}</textarea></label>
        <label class="field-label hub-form-full">Tutorial de instalação (1 passo por linha)<textarea class="textarea-input" name="tutorial">${escapeHtml((g?.tutorial || []).join("\n"))}</textarea></label>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:12px;flex-wrap:wrap;gap:8px;">
        ${isEdit ? `<label style="font-size:0.8rem;display:inline-flex;gap:6px;align-items:center;"><input type="checkbox" name="unlockManualFields" value="1" /> Permitir que a automação volte a atualizar esta ficha</label>` : "<span></span>"}
        <button type="submit" class="btn btn-primary btn-sm">${isEdit ? "Salvar alterações" : "Cadastrar jogo"}</button>
      </div>
    </form>
  `;
}

async function renderGamesTab() {
  const ov = await apiFetch("/api/admin/games", { admin: true });
  const q = adminState.gameSearch.toLowerCase();
  const rows = (ov.rows || []).filter((r) => !q || `${r.title} ${r.platform} ${r.status} ${r.catalogBucket}`.toLowerCase().includes(q));
  const gameEditorPanel = await renderGameEditorForm();
  const downloadsPanel = adminState.selectedDownloadsGameId ? await renderDownloadsManager(adminState.selectedDownloadsGameId) : "";

  const mediaForm = adminState.selectedGameId
    ? `
    <div class="hub-form-card">
      <div class="hub-card__head" style="margin-bottom:10px;">
        <h3 class="hub-card__title">🖼️ Gerenciar Mídia &amp; Galeria — ${escapeHtml(adminState.selectedGameId)}</h3>
        <button type="button" class="btn btn-ghost btn-sm" id="adm-close-media">Fechar</button>
      </div>
      <form id="adm-media-form" class="hub-form-grid">
        <input type="hidden" name="gameId" value="${escapeHtml(adminState.selectedGameId)}" />
        <label class="field-label">Ação *
          <select class="text-input" name="action" required>
            <option value="set-slot">Definir Capa / Banner / Logo</option>
            <option value="add-screenshot">Adicionar Screenshot</option>
            <option value="add-video">Adicionar Vídeo (YouTube/MP4)</option>
          </select>
        </label>
        <label class="field-label">Slot (para Definir)
          <select class="text-input" name="slot">
            <option value="cover">Capa (cover)</option>
            <option value="banner">Banner horizontal (banner)</option>
            <option value="logo">Logo do jogo (logo)</option>
            <option value="poster">Poster vertical (poster)</option>
          </select>
        </label>
        <label class="field-label">URL da imagem/vídeo (ou faça upload) *
          <input class="text-input" name="url" id="adm-media-url" required placeholder="https://... ou /uploads/..." />
        </label>
        <label class="field-label">Upload direto de imagem (PNG/JPG/WEBP)
          <input class="text-input" type="file" data-adm-upload-into="adm-media-url" accept="image/png,image/jpeg,image/webp" />
        </label>
        <label class="field-label">Fonte / Autorização (obrigatório) *
          <input class="text-input" name="source" required placeholder="Ex: Site oficial do desenvolvedor" />
        </label>
        <label class="field-label">Título (opcional p/ vídeo)
          <input class="text-input" name="title" placeholder="Ex: Gameplay Android" />
        </label>
        <div style="display:flex;align-items:flex-end;">
          <button type="submit" class="btn btn-primary btn-sm">Salvar mídia</button>
        </div>
      </form>
    </div>
  `
    : "";

  return `
    ${gameEditorPanel}
    ${downloadsPanel}
    ${mediaForm}
    <div class="hub-filter-bar">
      <input class="text-input" id="adm-game-search" placeholder="Filtrar jogos por título, categoria ou status..." value="${escapeHtml(adminState.gameSearch)}" />
      <button type="button" class="btn btn-primary btn-sm" id="adm-new-game-btn">+ Cadastrar jogo manual</button>
      <button type="button" class="btn btn-secondary btn-sm" id="adm-enrich-batch">🖼️ Enriquecer 25 pendentes</button>
    </div>
    <div class="hub-table-wrap">
      <table class="hub-table">
        <thead><tr><th>Jogo &amp; Origem</th><th>Categoria / Status</th><th>Mídia &amp; Links</th><th>Ações</th></tr></thead>
        <tbody>
          ${rows
            .slice(0, 80)
            .map(
              (r) => `<tr>
            <td>
              <strong>${escapeHtml(r.title)}</strong>
              ${r.featured ? '<span class="badge badge--purple">★ Destaque</span>' : ""}
              ${!r.approved ? '<span class="badge badge--danger">Despublicado</span>' : ""}
              <div style="font-size:0.74rem;color:var(--text-muted);">${escapeHtml(r.platform)} • Origem: ${escapeHtml(r.dataOrigin)}</div>
            </td>
            <td>
              <span class="badge">${escapeHtml(r.catalogBucket)}</span>
              <span class="badge ${r.status === "complete" ? "badge--ok" : r.status === "minimal" ? "badge--warn" : ""}">${escapeHtml(r.status)}</span>
            </td>
            <td>📷 ${r.shots} • 🎬 ${r.videos} • ⬇️ ${r.downloadsCount}</td>
            <td style="white-space:nowrap;">
              <button type="button" class="btn btn-secondary btn-sm" data-adm-edit-game="${escapeHtml(r.id)}">Editar</button>
              <button type="button" class="btn btn-primary btn-sm" data-adm-edit-downloads="${escapeHtml(r.id)}">Downloads</button>
              <button type="button" class="btn btn-ghost btn-sm" data-adm-edit-media="${escapeHtml(r.id)}">Mídia</button>
              <button type="button" class="btn btn-ghost btn-sm" data-adm-enrich-one="${escapeHtml(r.id)}">Auto-Mídia</button>
              <button type="button" class="btn btn-danger btn-sm" data-adm-del-game="${escapeHtml(r.id)}">Lixeira</button>
            </td>
          </tr>`
            )
            .join("")}
        </tbody>
      </table>
    </div>
  `;
}

async function renderEmulatorsTab() {
  const res = await apiFetch("/api/admin/emulators", { admin: true });
  return `
    <form class="hub-form-card" id="adm-add-emu">
      <h3 class="hub-card__title" style="margin-bottom:10px;">+ Cadastrar Novo Emulador / Fork</h3>
      <div class="hub-form-grid">
        <input class="text-input" name="name" placeholder="Nome *" required />
        <select class="text-input" name="kind">
          <option value="official">Oficial</option>
          <option value="fork">Fork comunitário</option>
          <option value="community">Comunitário</option>
          <option value="closed-source">Código fechado</option>
          <option value="discontinued">Descontinuado</option>
        </select>
        <select class="text-input" name="category">
          <option value="console">Consoles</option>
          <option value="windows-layer">Windows / PC</option>
          <option value="retro">Retro</option>
        </select>
        <input class="text-input" name="emulates" placeholder="Plataforma emulada *" required />
        <input class="text-input" name="developer" placeholder="Desenvolvedor *" required />
        <input class="text-input" name="repo" placeholder="GitHub owner/repo (opcional)" />
        <input class="text-input" name="site" type="url" placeholder="Site oficial (https://...)" />
        <input class="text-input" name="downloadPage" type="url" placeholder="Página de download (https://...)" />
        <textarea class="textarea-input hub-form-full" name="description" placeholder="Descrição objetiva"></textarea>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px;">
        <button type="button" class="btn btn-secondary btn-sm" id="adm-sync-github">🔄 Sincronizar GitHub</button>
        <button type="submit" class="btn btn-primary btn-sm">Cadastrar emulador</button>
      </div>
    </form>

    <div class="hub-table-wrap">
      <table class="hub-table">
        <thead><tr><th>Nome</th><th>Tipo</th><th>Versão</th><th>Estado</th><th>Ações</th></tr></thead>
        <tbody>
          ${(res.items || [])
            .map(
              (e) => `<tr>
            <td><strong>${escapeHtml(e.name)}</strong><div style="font-size:0.74rem;color:var(--text-muted);">${escapeHtml(e.repo || e.site || "")}</div></td>
            <td><span class="badge">${escapeHtml(e.kind)}</span></td>
            <td>${escapeHtml(e.currentVersion || "—")}</td>
            <td>${escapeHtml(e.maintenance?.label || "—")}</td>
            <td><button type="button" class="btn btn-danger btn-sm" data-adm-del="emulators" data-adm-id="${escapeHtml(e.id)}">Excluir</button></td>
          </tr>`
            )
            .join("")}
        </tbody>
      </table>
    </div>
  `;
}

async function renderDriversTab() {
  const res = await apiFetch("/api/admin/drivers", { admin: true });
  return `
    <form class="hub-form-card" id="adm-add-driver">
      <h3 class="hub-card__title" style="margin-bottom:10px;">+ Cadastrar Novo Driver GPU</h3>
      <div class="hub-form-grid">
        <input class="text-input" name="name" placeholder="Nome do driver *" required />
        <select class="text-input" name="type">
          <option value="turnip">Mesa Turnip</option>
          <option value="vortek">Vortek</option>
          <option value="virgl">VirGL</option>
          <option value="zink">Zink</option>
          <option value="dx-wrapper">DX Wrapper</option>
          <option value="other">Outro</option>
        </select>
        <input class="text-input" name="category" placeholder="Categoria (ex: Vulkan Turnip)" required />
        <select class="text-input" name="vendor">
          ${GPU_VENDORS.map((v) => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join("")}
        </select>
        <input class="text-input" name="developer" placeholder="Desenvolvedor *" required />
        <input class="text-input" name="repo" placeholder="GitHub owner/repo (opcional)" />
        <input class="text-input" name="originalSource" type="url" placeholder="Fonte original (https://...)" />
        <textarea class="textarea-input hub-form-full" name="description" placeholder="Descrição"></textarea>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px;">
        <button type="submit" class="btn btn-primary btn-sm">Cadastrar driver</button>
      </div>
    </form>

    <div class="hub-table-wrap">
      <table class="hub-table">
        <thead><tr><th>Driver</th><th>GPUs</th><th>Versão</th><th>Estabilidade</th><th>Ações</th></tr></thead>
        <tbody>
          ${(res.items || [])
            .map(
              (d) => `<tr>
            <td><strong>${escapeHtml(d.name)}</strong></td>
            <td>${escapeHtml((d.vendors || []).join(", "))}</td>
            <td>${escapeHtml(d.currentVersion || "—")}</td>
            <td><span class="badge">${escapeHtml(d.stability || "unrated")}</span></td>
            <td><button type="button" class="btn btn-danger btn-sm" data-adm-del="drivers" data-adm-id="${escapeHtml(d.id)}">Excluir</button></td>
          </tr>`
            )
            .join("")}
        </tbody>
      </table>
    </div>
  `;
}

async function renderDevicesTab() {
  const [devs, socs] = await Promise.all([
    apiFetch("/api/admin/devices", { admin: true }),
    apiFetch("/api/admin/socs", { admin: true }),
  ]);
  const q = adminState.deviceSearch.toLowerCase();
  const rows = (devs.items || []).filter((d) => !q || `${d.brand} ${d.model}`.toLowerCase().includes(q));

  return `
    <form class="hub-form-card" id="adm-add-device">
      <h3 class="hub-card__title" style="margin-bottom:10px;">+ Cadastrar Novo Smartphone</h3>
      <div class="hub-form-grid">
        <input class="text-input" name="brand" placeholder="Marca * (ex: POCO, Samsung)" required />
        <input class="text-input" name="model" placeholder="Modelo * (ex: POCO F7)" required />
        <select class="text-input" name="socId" required>
          <option value="">Processador (SoC) *</option>
          ${(socs.items || []).map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.name)} — ${escapeHtml(s.gpu)}</option>`).join("")}
        </select>
        <input class="text-input" name="ramGb" type="number" min="2" max="32" placeholder="RAM GB (opcional)" />
        <input class="text-input" name="androidLaunch" type="number" min="8" max="20" placeholder="Android lançamento (ex: 15)" />
        <input class="text-input" name="resolution" placeholder="Resolução (ex: 1220x2712)" />
      </div>
      <div style="display:flex;justify-content:flex-end;margin-top:10px;">
        <button type="submit" class="btn btn-primary btn-sm">Cadastrar smartphone</button>
      </div>
    </form>

    <div class="hub-filter-bar">
      <input class="text-input" id="adm-dev-search" placeholder="Filtrar smartphones (${devs.items.length} cadastrados)..." value="${escapeHtml(adminState.deviceSearch)}" />
    </div>

    <div class="hub-table-wrap">
      <table class="hub-table">
        <thead><tr><th>Marca</th><th>Modelo</th><th>Chip(s)</th><th>RAM / Android</th><th>Ações</th></tr></thead>
        <tbody>
          ${rows
            .slice(0, 60)
            .map((d) => {
              const sNames = (d.socIds || []).map((id) => socs.items.find((s) => s.id === id)?.name || id).join(" / ");
              return `<tr>
              <td>${escapeHtml(d.brand)}</td>
              <td><strong>${escapeHtml(d.model)}</strong></td>
              <td>${escapeHtml(sNames)}</td>
              <td>${d.ramGb ? `${d.ramGb} GB` : "—"} / ${d.androidLaunch ? `Android ${d.androidLaunch}` : "—"}</td>
              <td><button type="button" class="btn btn-danger btn-sm" data-adm-del="devices" data-adm-id="${escapeHtml(d.id)}">Excluir</button></td>
            </tr>`;
            })
            .join("")}
        </tbody>
      </table>
    </div>
  `;
}

async function renderLabModTab() {
  const [tests, configs] = await Promise.all([
    apiFetch("/api/admin/tests", { admin: true }),
    apiFetch("/api/admin/configs", { admin: true }),
  ]);

  return `
    <div class="hub-card" style="margin-bottom:20px;">
      <h3 class="hub-card__title">🧪 Moderação — Game Test Lab (${tests.items.length})</h3>
      <p class="hub-card__desc">Promova para "Teste comprovado" apenas relatos com screenshot/vídeo anexado.</p>
      <div class="hub-table-wrap">
        <table class="hub-table">
          <thead><tr><th>Jogo</th><th>Aparelho / App</th><th>FPS</th><th>Prova</th><th>Status</th><th>Ações</th></tr></thead>
          <tbody>
            ${
              tests.items.length
                ? tests.items
                    .map(
                      (t) => `<tr>
                    <td><strong>${escapeHtml(t.gameTitle)}</strong></td>
                    <td>${escapeHtml(t.brand)} ${escapeHtml(t.model)} • ${escapeHtml(t.appName)}</td>
                    <td>${t.fpsAvg} FPS</td>
                    <td>${(t.evidence || []).length ? `✅ ${t.evidence.length} anexo(s)` : "Sem prova"}</td>
                    <td><span class="badge">${escapeHtml(VERIFICATION_LABELS[t.verification] || t.verification)}</span> ${t.status === "hidden" ? '<span class="badge badge--danger">Oculto</span>' : ""}</td>
                    <td style="white-space:nowrap;">
                      ${
                        t.verification !== "proven" && (t.evidence || []).length
                          ? `<button type="button" class="btn btn-compat btn-sm" data-adm-verify="${escapeHtml(t.id)}" data-val="proven">✓ Comprovar</button>`
                          : ""
                      }
                      <button type="button" class="btn btn-ghost btn-sm" data-adm-toggle-vis="tests" data-adm-id="${escapeHtml(t.id)}" data-next="${t.status === "hidden" ? "published" : "hidden"}">${t.status === "hidden" ? "Publicar" : "Ocultar"}</button>
                      <button type="button" class="btn btn-danger btn-sm" data-adm-del="tests" data-adm-id="${escapeHtml(t.id)}">Excluir</button>
                    </td>
                  </tr>`
                    )
                    .join("")
                : `<tr><td colspan="6">Nenhum teste enviado ainda.</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>

    <div class="hub-card">
      <h3 class="hub-card__title">⚙️ Moderação — Configurações Testadas (${configs.items.length})</h3>
      <div class="hub-table-wrap">
        <table class="hub-table">
          <thead><tr><th>Jogo</th><th>App / Aparelho</th><th>Autor</th><th>Status</th><th>Ações</th></tr></thead>
          <tbody>
            ${
              configs.items.length
                ? configs.items
                    .map(
                      (c) => `<tr>
                    <td><strong>${escapeHtml(c.gameTitle)}</strong></td>
                    <td>${escapeHtml(c.appName)} • ${escapeHtml(c.brand)} ${escapeHtml(c.model)}</td>
                    <td>${escapeHtml(c.author)}</td>
                    <td>${c.status === "hidden" ? '<span class="badge badge--danger">Oculta</span>' : '<span class="badge badge--ok">Publicada</span>'}</td>
                    <td style="white-space:nowrap;">
                      <button type="button" class="btn btn-ghost btn-sm" data-adm-toggle-vis="configs" data-adm-id="${escapeHtml(c.id)}" data-next="${c.status === "hidden" ? "published" : "hidden"}">${c.status === "hidden" ? "Publicar" : "Ocultar"}</button>
                      <button type="button" class="btn btn-danger btn-sm" data-adm-del="configs" data-adm-id="${escapeHtml(c.id)}">Excluir</button>
                    </td>
                  </tr>`
                    )
                    .join("")
                : `<tr><td colspan="5">Nenhuma configuração enviada ainda.</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
  `;
}

async function renderContentTab() {
  const res = await apiFetch("/api/admin/content", { admin: true });
  return `
    <form class="hub-form-card" id="adm-add-content">
      <h3 class="hub-card__title" style="margin-bottom:10px;">📰 Cadastrar Banner, Aviso, Notícia, Tutorial ou Categoria</h3>
      <div class="hub-form-grid">
        <select class="text-input" name="type" required>
          <option value="banner">📢 Banner na Página Inicial</option>
          <option value="notice">⚠️ Aviso do Sistema</option>
          <option value="news">📰 Notícia</option>
          <option value="tutorial">📖 Tutorial / Guia</option>
          <option value="category">🏷️ Categoria Editorial</option>
        </select>
        <input class="text-input" name="title" placeholder="Título *" required />
        <input class="text-input" name="url" type="url" placeholder="Link (opcional, https://...)" />
        <input class="text-input" name="imageUrl" id="adm-content-img" placeholder="URL da imagem ou faça upload" />
        <input class="text-input" type="file" data-adm-upload-into="adm-content-img" accept="image/png,image/jpeg,image/webp" />
        <label style="display:inline-flex;align-items:center;gap:6px;font-size:0.84rem;"><input type="checkbox" name="pinned" value="1" /> Fixar no topo</label>
        <textarea class="textarea-input hub-form-full" name="body" placeholder="Texto do banner, aviso, notícia ou tutorial..."></textarea>
      </div>
      <div style="display:flex;justify-content:flex-end;margin-top:10px;">
        <button type="submit" class="btn btn-primary btn-sm">Publicar conteúdo</button>
      </div>
    </form>

    <div class="hub-table-wrap">
      <table class="hub-table">
        <thead><tr><th>Tipo</th><th>Título &amp; Resumo</th><th>Status</th><th>Ações</th></tr></thead>
        <tbody>
          ${
            (res.items || []).length
              ? res.items
                  .map(
                    (c) => `<tr>
                  <td><span class="badge badge--purple">${escapeHtml(c.type)}</span></td>
                  <td><strong>${escapeHtml(c.title)}</strong>${c.body ? `<div style="font-size:0.78rem;color:var(--text-secondary);">${escapeHtml(c.body.slice(0, 140))}</div>` : ""}</td>
                  <td>${c.active === false ? '<span class="badge badge--danger">Inativo</span>' : '<span class="badge badge--ok">Ativo</span>'}</td>
                  <td><button type="button" class="btn btn-danger btn-sm" data-adm-del="content" data-adm-id="${escapeHtml(c.id)}">Lixeira</button></td>
                </tr>`
                  )
                  .join("")
              : `<tr><td colspan="4">Nenhum banner, aviso ou notícia cadastrado ainda.</td></tr>`
          }
        </tbody>
      </table>
    </div>
  `;
}

async function renderTrashTab() {
  const res = await apiFetch("/api/admin/trash", { admin: true });
  return `
    <div class="hub-card">
      <h3 class="hub-card__title">🗑️ Lixeira &amp; Recuperação (${(res.items || []).length})</h3>
      <p class="hub-card__desc">Itens excluídos manualmente ficam salvos aqui e podem ser restaurados com 1 clique.</p>
      <div class="hub-table-wrap">
        <table class="hub-table">
          <thead><tr><th>Coleção</th><th>Item</th><th>Excluído em</th><th>Ações</th></tr></thead>
          <tbody>
            ${
              (res.items || []).length
                ? res.items
                    .map(
                      (tr) => `<tr>
                    <td><span class="badge">${escapeHtml(tr.collection)}</span></td>
                    <td><strong>${escapeHtml(tr.label)}</strong></td>
                    <td>${escapeHtml(formatIsoDate(tr.deletedAt))}</td>
                    <td style="white-space:nowrap;">
                      <button type="button" class="btn btn-compat btn-sm" data-adm-restore="${escapeHtml(tr.id)}">♻️ Restaurar</button>
                      <button type="button" class="btn btn-danger btn-sm" data-adm-purge="${escapeHtml(tr.id)}">Apagar definitivo</button>
                    </td>
                  </tr>`
                    )
                    .join("")
                : `<tr><td colspan="4">A lixeira está vazia.</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
  `;
}

async function renderSuggestionsTab() {
  const res = await apiFetch("/api/admin/suggestions", { admin: true });
  return `
    <div class="hub-card">
      <h3 class="hub-card__title">💡 Sugestões da Comunidade (${res.items.length})</h3>
      <div class="hub-table-wrap">
        <table class="hub-table">
          <thead><tr><th>Tipo</th><th>Título &amp; Notas</th><th>Autor</th><th>Status</th><th>Ações</th></tr></thead>
          <tbody>
            ${
              res.items.length
                ? res.items
                    .map(
                      (s) => `<tr>
                    <td><span class="badge">${escapeHtml(s.type)}</span></td>
                    <td><strong>${escapeHtml(s.title)}</strong>${s.url ? ` <div><a href="${escapeHtml(s.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(s.url)}</a></div>` : ""}${s.notes ? `<div style="color:var(--text-secondary);font-size:0.78rem;">${escapeHtml(s.notes)}</div>` : ""}</td>
                    <td>${escapeHtml(s.author)}</td>
                    <td><span class="badge">${escapeHtml(s.status)}</span></td>
                    <td style="white-space:nowrap;">
                      <button type="button" class="btn btn-compat btn-sm" data-adm-sug="${escapeHtml(s.id)}" data-val="done">✓ Concluir</button>
                      <button type="button" class="btn btn-ghost btn-sm" data-adm-sug="${escapeHtml(s.id)}" data-val="rejected">Rejeitar</button>
                      <button type="button" class="btn btn-danger btn-sm" data-adm-del="suggestions" data-adm-id="${escapeHtml(s.id)}">Excluir</button>
                    </td>
                  </tr>`
                    )
                    .join("")
                : `<tr><td colspan="5">Nenhuma sugestão pendente.</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
  `;
}

export async function renderAdminPanel(container, { autoPublishProps = null, onCatalogMutated = null } = {}) {
  adminState.container = container;
  if (autoPublishProps) adminState.autoPublishProps = autoPublishProps;
  if (onCatalogMutated) adminState.onCatalogMutated = onCatalogMutated;

  const who = await apiFetch("/api/admin/whoami", { admin: true }).catch(() => ({ admin: false, keyRequired: true }));
  if (!who.admin) {
    container.innerHTML = `
      <div class="container">
        <form class="hub-form-card" id="adm-key-form" style="max-width:460px;margin:40px auto;">
          <h2 class="hub-card__title">🔐 Acesso Administrativo</h2>
          <p class="hub-card__desc" style="margin:8px 0 14px;">${who.keyRequired ? "Informe a chave ADMIN_KEY configurada no servidor." : "O painel administrativo está restrito ao localhost."}</p>
          <input class="text-input" name="key" type="password" value="${escapeHtml(getAdminKey())}" placeholder="Chave de administrador" required />
          <div style="display:flex;justify-content:flex-end;margin-top:12px;">
            <button type="submit" class="btn btn-primary btn-sm">Autenticar</button>
          </div>
        </form>
      </div>
    `;
    return;
  }

  let body = "";
  try {
    if (adminState.tab === "autopublish") {
      body = adminState.autoPublishProps
        ? renderAutoPublishPanel(adminState.autoPublishProps)
        : `<div class="hub-card">Carregando Auto Publish...</div>`;
    } else if (adminState.tab === "overview") body = await renderOverviewTab();
    else if (adminState.tab === "intelligence") body = await renderIntelligenceTab();
    else if (adminState.tab === "games") body = await renderGamesTab();
    else if (adminState.tab === "emulators") body = await renderEmulatorsTab();
    else if (adminState.tab === "drivers") body = await renderDriversTab();
    else if (adminState.tab === "devices") body = await renderDevicesTab();
    else if (adminState.tab === "lab") body = await renderLabModTab();
    else if (adminState.tab === "content") body = await renderContentTab();
    else if (adminState.tab === "suggestions") body = await renderSuggestionsTab();
    else if (adminState.tab === "trash") body = await renderTrashTab();
  } catch (err) {
    body = `<div class="alert alert--error"><span>Erro no painel: ${escapeHtml(err.message)}</span></div>`;
  }

  container.innerHTML = `
    <div class="container">
      <div class="hub-header">
        <div>
          <div class="hub-eyebrow">✦ Administração Central</div>
          <h1 class="hub-title">PAINEL ADMINISTRATIVO — MP GAME HUB 2.0</h1>
          <p class="hub-subtitle">Gerenciamento completo de jogos, mídia, emuladores, drivers GPU, smartphones, Game Test Lab, sugestões e Auto Publish.</p>
        </div>
      </div>

      <div class="hub-tabs">
        ${TABS.map(([id, lbl]) => `<button type="button" class="hub-tab ${adminState.tab === id ? "is-active" : ""}" data-adm-tab="${id}">${lbl}</button>`).join("")}
      </div>

      <div>${body}</div>
    </div>
  `;
}

export function bindAdminEvents(container) {
  if (!container || container.dataset.adminBound) return;
  container.dataset.adminBound = "1";

  const reload = () => renderAdminPanel(container);

  container.addEventListener("click", async (e) => {
    const t = e.target;
    const tabBtn = t.closest("[data-adm-tab]");
    if (tabBtn) {
      adminState.tab = tabBtn.dataset.admTab;
      return reload();
    }

    if (t.closest("#adm-refresh")) return reload();

    if (t.closest("#adm-sync-github")) {
      try {
        await apiFetch("/api/admin/sync", { method: "POST", body: {}, admin: true });
        invalidateHubCache();
        showToast("Sincronização GitHub iniciada em segundo plano!");
        setTimeout(reload, 1200);
      } catch (err) { showToast(err.message, true); }
      return;
    }

    if (t.closest("#adm-enrich-batch")) {
      try {
        await apiFetch("/api/admin/games/enrich", { method: "POST", body: { limit: 25 }, admin: true });
        showToast("Enriquecimento de mídia iniciado em segundo plano!");
        setTimeout(reload, 1200);
      } catch (err) { showToast(err.message, true); }
      return;
    }

    const enrichOne = t.closest("[data-adm-enrich-one]");
    if (enrichOne) {
      try {
        showToast("Enriquecendo ficha...");
        await apiFetch(`/api/admin/games/${encodeURIComponent(enrichOne.dataset.admEnrichOne)}/enrich`, { method: "POST", body: {}, admin: true });
        showToast("Mídia atualizada!");
        adminState.onCatalogMutated?.();
        return reload();
      } catch (err) { showToast(err.message, true); }
      return;
    }

    if (t.closest("#adm-intel-verify-btn")) {
      try {
        showToast("Executando verificação contínua de links, capas e releases...");
        const r = await apiFetch("/api/admin/intelligence/verify-catalog", { method: "POST", body: { limit: 10 }, admin: true });
        showToast(`Verificação concluída (${r.report.checkedGames} jogos analisados)!`);
        return reload();
      } catch (err) { showToast(err.message, true); }
      return;
    }

    const iqApprove = t.closest("[data-adm-iq-approve]");
    if (iqApprove) {
      try {
        await apiFetch(`/api/admin/intelligence/queue/${encodeURIComponent(iqApprove.dataset.admIqApprove)}/approve`, { method: "POST", body: {}, admin: true });
        showToast("Jogo aprovado e publicado no catálogo!");
        adminState.onCatalogMutated?.();
        return reload();
      } catch (err) { showToast(err.message, true); }
      return;
    }
    const iqReproc = t.closest("[data-adm-iq-reprocess]");
    if (iqReproc) {
      try {
        showToast("Reprocessando análise com MP Game Intelligence...");
        await apiFetch(`/api/admin/intelligence/queue/${encodeURIComponent(iqReproc.dataset.admIqReprocess)}/reprocess`, { method: "POST", body: {}, admin: true });
        showToast("Análise atualizada!");
        return reload();
      } catch (err) { showToast(err.message, true); }
      return;
    }
    const iqDraft = t.closest("[data-adm-iq-draft]");
    if (iqDraft) {
      try {
        await apiFetch(`/api/admin/intelligence/queue/${encodeURIComponent(iqDraft.dataset.admIqDraft)}/draft`, { method: "POST", body: {}, admin: true });
        showToast("Mantido em rascunho.");
        return reload();
      } catch (err) { showToast(err.message, true); }
      return;
    }
    const iqDel = t.closest("[data-adm-iq-del]");
    if (iqDel) {
      try {
        await apiFetch(`/api/admin/intelligence/queue/${encodeURIComponent(iqDel.dataset.admIqDel)}`, { method: "DELETE", admin: true });
        showToast("Descartado para a lixeira.");
        return reload();
      } catch (err) { showToast(err.message, true); }
      return;
    }

    if (t.closest("#adm-new-game-btn")) {
      adminState.showNewGameForm = true;
      adminState.editingGameId = "";
      return reload();
    }
    const editGameBtn = t.closest("[data-adm-edit-game]");
    if (editGameBtn) {
      adminState.editingGameId = editGameBtn.dataset.admEditGame;
      adminState.showNewGameForm = false;
      return reload();
    }
    if (t.closest("#adm-close-game-editor")) {
      adminState.editingGameId = "";
      adminState.showNewGameForm = false;
      return reload();
    }
    const delGameBtn = t.closest("[data-adm-del-game]");
    if (delGameBtn) {
      try {
        await apiFetch(`/api/admin/games/${encodeURIComponent(delGameBtn.dataset.admDelGame)}`, { method: "DELETE", admin: true });
        showToast("Jogo movido para a lixeira (pode ser restaurado).");
        adminState.onCatalogMutated?.();
        return reload();
      } catch (err) { showToast(err.message, true); }
      return;
    }

    const restoreBtn = t.closest("[data-adm-restore]");
    if (restoreBtn) {
      try {
        await apiFetch(`/api/admin/trash/${encodeURIComponent(restoreBtn.dataset.admRestore)}/restore`, { method: "POST", body: {}, admin: true });
        invalidateHubCache();
        showToast("Item restaurado da lixeira!");
        adminState.onCatalogMutated?.();
        return reload();
      } catch (err) { showToast(err.message, true); }
      return;
    }
    const purgeBtn = t.closest("[data-adm-purge]");
    if (purgeBtn) {
      try {
        await apiFetch(`/api/admin/trash/${encodeURIComponent(purgeBtn.dataset.admPurge)}`, { method: "DELETE", admin: true });
        showToast("Item removido definitivamente.");
        return reload();
      } catch (err) { showToast(err.message, true); }
      return;
    }

    const editMedia = t.closest("[data-adm-edit-media]");
    if (editMedia) {
      adminState.selectedGameId = editMedia.dataset.admEditMedia;
      return reload();
    }
    if (t.closest("#adm-close-media")) {
      adminState.selectedGameId = "";
      return reload();
    }

    const editDownloads = t.closest("[data-adm-edit-downloads]");
    if (editDownloads) {
      adminState.selectedDownloadsGameId = editDownloads.dataset.admEditDownloads;
      adminState.editingDownloadIndex = null;
      return reload();
    }
    if (t.closest("#adm-close-downloads")) {
      adminState.selectedDownloadsGameId = "";
      adminState.editingDownloadIndex = null;
      return reload();
    }
    if (t.closest("#adm-cancel-dl-edit")) {
      adminState.editingDownloadIndex = null;
      return reload();
    }

    const dlEditBtn = t.closest("[data-adm-dl-edit]");
    if (dlEditBtn) {
      adminState.editingDownloadIndex = Number(dlEditBtn.dataset.admDlEdit);
      return reload();
    }

    const dlMoveBtn = t.closest("[data-adm-dl-move]");
    if (dlMoveBtn && adminState.selectedDownloadsGameId) {
      try {
        await apiFetch(`/api/admin/games/${encodeURIComponent(adminState.selectedDownloadsGameId)}/downloads`, {
          method: "POST",
          body: { action: "reorder", index: Number(dlMoveBtn.dataset.admDlMove), direction: dlMoveBtn.dataset.dir },
          admin: true,
        });
        adminState.onCatalogMutated?.();
        return reload();
      } catch (err) { showToast(err.message, true); }
      return;
    }

    const dlDelBtn = t.closest("[data-adm-dl-del]");
    if (dlDelBtn && adminState.selectedDownloadsGameId) {
      try {
        await apiFetch(`/api/admin/games/${encodeURIComponent(adminState.selectedDownloadsGameId)}/downloads`, {
          method: "POST",
          body: { action: "remove", index: Number(dlDelBtn.dataset.admDlDel) },
          admin: true,
        });
        adminState.editingDownloadIndex = null;
        showToast("Link de download removido.");
        adminState.onCatalogMutated?.();
        return reload();
      } catch (err) { showToast(err.message, true); }
      return;
    }

    const delBtn = t.closest("[data-adm-del]");
    if (delBtn) {
      try {
        await apiFetch(`/api/admin/${delBtn.dataset.admDel}/${encodeURIComponent(delBtn.dataset.admId)}`, { method: "DELETE", admin: true });
        invalidateHubCache();
        showToast("Registro excluído.");
        return reload();
      } catch (err) { showToast(err.message, true); }
      return;
    }

    const verBtn = t.closest("[data-adm-verify]");
    if (verBtn) {
      try {
        await apiFetch(`/api/admin/tests/${encodeURIComponent(verBtn.dataset.admVerify)}/verify`, { method: "POST", body: { verification: verBtn.dataset.val }, admin: true });
        showToast("Teste marcado como Comprovado!");
        return reload();
      } catch (err) { showToast(err.message, true); }
      return;
    }

    const visBtn = t.closest("[data-adm-toggle-vis]");
    if (visBtn) {
      try {
        await apiFetch(`/api/admin/${visBtn.dataset.admToggleVis}/${encodeURIComponent(visBtn.dataset.admId)}`, { method: "PUT", body: { status: visBtn.dataset.next }, admin: true });
        showToast("Visibilidade atualizada.");
        return reload();
      } catch (err) { showToast(err.message, true); }
      return;
    }

    const sugBtn = t.closest("[data-adm-sug]");
    if (sugBtn) {
      try {
        await apiFetch(`/api/admin/suggestions/${encodeURIComponent(sugBtn.dataset.admSug)}`, { method: "PUT", body: { status: sugBtn.dataset.val }, admin: true });
        showToast("Sugestão atualizada.");
        return reload();
      } catch (err) { showToast(err.message, true); }
      return;
    }
  });

  let searchTimer = null;
  container.addEventListener("input", (e) => {
    if (e.target.id === "adm-game-search") {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { adminState.gameSearch = e.target.value; reload(); }, 300);
    }
    if (e.target.id === "adm-dev-search") {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { adminState.deviceSearch = e.target.value; reload(); }, 300);
    }
  });

  container.addEventListener("change", (e) => {
    const targetId = e.target.dataset?.admUploadInto;
    if (targetId && e.target.files?.[0]) {
      const file = e.target.files[0];
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const uploaded = await apiFetch("/api/hub/uploads", {
            method: "POST",
            body: { dataBase64: reader.result },
          });
          const input = document.getElementById(targetId);
          if (input) input.value = uploaded.url;
          showToast("Imagem enviada e vinculada!");
        } catch (err) {
          showToast(err.message, true);
        }
      };
      reader.readAsDataURL(file);
    }
  });

  container.addEventListener("submit", async (e) => {
    const f = e.target;
    if (!f.id.startsWith("adm-")) return;
    e.preventDefault();
    const fd = new FormData(f);

    if (f.id === "adm-key-form") {
      setAdminKey(String(fd.get("key") || ""));
      return reload();
    }

    try {
      if (f.id === "adm-intel-config-form") {
        const body = {
          ollamaUrl: fd.get("ollamaUrl"),
          textModel: fd.get("textModel"),
          geminiModel: fd.get("geminiModel"),
          minPublishScore: Number(fd.get("minPublishScore") || 70),
        };
        if (String(fd.get("geminiApiKey") || "").trim()) body.geminiApiKey = fd.get("geminiApiKey");
        if (String(fd.get("rawgApiKey") || "").trim()) body.rawgApiKey = fd.get("rawgApiKey");
        await apiFetch("/api/admin/intelligence/config", { method: "POST", body, admin: true });
        showToast("Configuração do MP Game Intelligence salva!");
      } else if (f.id === "adm-intel-analyze-form") {
        showToast("MP Game Intelligence investigando capa, imagens e downloads...");
        const r = await apiFetch("/api/admin/intelligence/analyze", {
          method: "POST",
          body: { title: fd.get("title"), repoUrl: fd.get("repoUrl"), downloadUrl: fd.get("downloadUrl") },
          admin: true,
        });
        showToast(`Análise concluída: Score ${r.item.analysis.score}/100!`);
      } else if (f.id === "adm-game-save-form") {
        const editId = String(fd.get("editId") || "");
        const payload = {
          title: fd.get("title"),
          genre: fd.get("genre"),
          platform: fd.get("platform"),
          catalogBucket: fd.get("catalogBucket"),
          author: fd.get("author"),
          version: fd.get("version"),
          compatibility: fd.get("compatibility"),
          size: fd.get("size"),
          androidMin: fd.get("androidMin"),
          repoUrl: fd.get("repoUrl"),
          approved: fd.get("approved") === "true",
          featured: fd.get("featured") === "true",
          summary: fd.get("summary"),
          tutorial: fd.get("tutorial"),
          cover: fd.get("cover") || undefined,
          unlockManualFields: Boolean(fd.get("unlockManualFields")),
        };
        if (editId) {
          await apiFetch(`/api/admin/games/${encodeURIComponent(editId)}`, { method: "PUT", body: payload, admin: true });
          showToast("Jogo atualizado manualmente (campos protegidos)!");
        } else {
          await apiFetch("/api/admin/games", { method: "POST", body: payload, admin: true });
          showToast("Novo jogo cadastrado manualmente!");
        }
        adminState.editingGameId = "";
        adminState.showNewGameForm = false;
        adminState.onCatalogMutated?.();
      } else if (f.id === "adm-add-content") {
        await apiFetch("/api/admin/content", {
          method: "POST",
          body: {
            type: fd.get("type"),
            title: fd.get("title"),
            url: fd.get("url"),
            imageUrl: fd.get("imageUrl"),
            pinned: Boolean(fd.get("pinned")),
            body: fd.get("body"),
          },
          admin: true,
        });
        showToast("Conteúdo publicado!");
      } else if (f.id === "adm-igdb-form") {
        await apiFetch("/api/autopublish/credentials", {
          method: "POST",
          body: { igdbClientId: fd.get("igdbClientId"), igdbClientSecret: fd.get("igdbClientSecret") },
          admin: true,
        });
        showToast("Credenciais IGDB salvas!");
      } else if (f.id === "adm-dl-form") {
        const editIdx = String(fd.get("editIndex") || "");
        const action = editIdx !== "" ? "update" : "add";
        await apiFetch(`/api/admin/games/${encodeURIComponent(fd.get("gameId"))}/downloads`, {
          method: "POST",
          body: {
            action,
            index: editIdx !== "" ? Number(editIdx) : undefined,
            category: fd.get("category"),
            label: fd.get("label"),
            url: fd.get("url"),
            available: fd.get("available") === "true",
            originType: fd.get("originType"),
            sourceName: fd.get("sourceName"),
            version: fd.get("version"),
            size: fd.get("size"),
            architecture: fd.get("architecture"),
            updatedAt: fd.get("updatedAt"),
            verified: fd.get("verified"),
            notes: fd.get("notes"),
          },
          admin: true,
        });
        adminState.editingDownloadIndex = null;
        showToast(action === "update" ? "Download atualizado!" : "Download adicionado!");
        adminState.onCatalogMutated?.();
      } else if (f.id === "adm-media-form") {
        await apiFetch(`/api/admin/games/${encodeURIComponent(fd.get("gameId"))}/media`, {
          method: "POST",
          body: { action: fd.get("action"), slot: fd.get("slot"), url: fd.get("url"), source: fd.get("source"), title: fd.get("title") },
          admin: true,
        });
        showToast("Mídia salva com fonte registrada!");
        adminState.onCatalogMutated?.();
      } else if (f.id === "adm-add-emu") {
        await apiFetch("/api/admin/emulators", {
          method: "POST",
          body: Object.fromEntries(fd.entries()),
          admin: true,
        });
        invalidateHubCache();
        showToast("Emulador cadastrado!");
      } else if (f.id === "adm-add-driver") {
        await apiFetch("/api/admin/drivers", {
          method: "POST",
          body: {
            name: fd.get("name"),
            type: fd.get("type"),
            category: fd.get("category"),
            vendors: [fd.get("vendor")],
            developer: fd.get("developer"),
            repo: fd.get("repo"),
            originalSource: fd.get("originalSource"),
            description: fd.get("description"),
          },
          admin: true,
        });
        invalidateHubCache();
        showToast("Driver GPU cadastrado!");
      } else if (f.id === "adm-add-device") {
        await apiFetch("/api/admin/devices", {
          method: "POST",
          body: {
            brand: fd.get("brand"),
            model: fd.get("model"),
            socIds: [fd.get("socId")],
            ramGb: fd.get("ramGb") ? Number(fd.get("ramGb")) : null,
            androidLaunch: fd.get("androidLaunch") ? Number(fd.get("androidLaunch")) : null,
            resolution: fd.get("resolution") || null,
          },
          admin: true,
        });
        invalidateHubCache();
        showToast("Smartphone cadastrado no banco!");
      }
      return reload();
    } catch (err) {
      showToast(err.message, true);
    }
  });
}
