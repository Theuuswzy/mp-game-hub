/* ==========================================================================
   AUTO PUBLISH CONTROL PANEL RENDERER (QUALITY + QUARANTINE + REASONS)
   ========================================================================== */

import { escapeHtml, renderStatCard, renderStatusIndicator } from "./components.js";

function formatDateTime(iso) {
  if (!iso) return "Ainda não executada";
  try {
    return new Date(iso).toLocaleString("pt-BR", {
      dateStyle: "short",
      timeStyle: "short",
    });
  } catch {
    return iso;
  }
}

function getSourceStatusBadge(src) {
  if (!src.enabled) {
    return src.requiresCredential
      ? renderStatusIndicator("Requer API Key", "warn")
      : renderStatusIndicator("Desativada", "warn");
  }
  if (src.status === "online") return renderStatusIndicator(`Online (${src.lastCount || 0})`, "ok");
  if (src.status === "error") return renderStatusIndicator("Erro na coleta", "error");
  return renderStatusIndicator("Pronta", "purple");
}

export function renderAutoPublishPanel({ data, running, feedback }) {
  if (!data || !data.state) {
    return `
      <div class="container">
        <div class="alert alert--warning">
          <div class="alert__content">
            <span class="alert__title">Backend AUTO PUBLISH não detectado</span>
            <span>Inicie o servidor Node.js (<code>node server/index.mjs</code>) para executar a descoberta automática em tempo real.</span>
          </div>
        </div>
      </div>
    `;
  }

  const { state, logs = [], quarantine = [] } = data;
  const m = state.metrics || {};
  const workingSources = (state.sources || []).filter((s) => s.enabled && s.status !== "error").length;
  const totalSources = (state.sources || []).length;
  const progressPct = Math.min(
    100,
    Math.round(((m.verifiedAndroidGames || 0) / (state.goalInitial || 300)) * 100)
  );

  return `
    <div class="container">
      <div class="ap-header">
        <div class="ap-header__top">
          <div>
            <div class="home-section__eyebrow">⚡ Publicação Automática Inteligente • Filtro de Qualidade</div>
            <h1 class="catalog-hero__title">AUTO PUBLISH</h1>
            <p class="catalog-hero__subtitle">
              Publica automaticamente apenas jogos Android reais e ports jogáveis verificados; separa ports em desenvolvimento e envia não-jogos para quarentena com motivo registrado.
            </p>
          </div>
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            ${renderStatusIndicator(
              running
                ? "Executando descoberta..."
                : state.enabled
                ? "Publicação automática ATIVA"
                : "Automação PAUSADA",
              running ? "purple" : state.enabled ? "ok" : "warn"
            )}
          </div>
        </div>

        <div class="ap-controls">
          <button
            type="button"
            class="btn btn-primary"
            id="ap-run-now-btn"
            ${running ? "disabled" : ""}
          >
            ${running ? "⏳ Executando descoberta real..." : "⚡ Executar descoberta agora"}
          </button>

          <button
            type="button"
            class="btn ${state.enabled ? "btn-secondary" : "btn-compat"}"
            id="ap-toggle-enabled-btn"
            data-next-enabled="${state.enabled ? "false" : "true"}"
          >
            ${state.enabled ? "⏸️ Pausar automação" : "▶️ Ativar publicação automática"}
          </button>

          <button type="button" class="btn btn-secondary" id="ap-sync-catalog-btn">
            🔄 Sincronizar catálogo
          </button>

          <button type="button" class="btn btn-ghost" data-nav="explorar">
            📦 Ver catálogo publicado
          </button>
        </div>

        ${
          feedback
            ? `<div class="alert alert--${feedback.type || "success"}"><span>${escapeHtml(feedback.text)}</span></div>`
            : ""
        }

        <div class="ap-goal-bar">
          <div class="ap-goal-bar__meta">
            <span><strong>Meta de qualidade:</strong> ${m.verifiedAndroidGames || 0} / ${state.goalInitial || 300} jogos Android verificados • expansão posterior: 500–900+</span>
            <span>${progressPct}% da meta inicial</span>
          </div>
          <div class="ap-progress">
            <div class="ap-progress__fill" style="width:${Math.max(4, progressPct)}%;"></div>
          </div>
        </div>
      </div>

      <!-- Indicadores Específicos de Qualidade -->
      <div class="ap-metrics-grid">
        ${renderStatCard({ label: "Jogos Android verificados", value: m.verifiedAndroidGames || 0, hint: "Categoria A — Jogos Disponíveis", statusVariant: "ok" })}
        ${renderStatCard({ label: "Ports jogáveis", value: m.playablePorts || 0, hint: "PC / Console com versão Android", statusVariant: "ok" })}
        ${renderStatCard({ label: "Ports em desenvolvimento", value: m.portsInDevelopment || 0, hint: "Categoria B — Separados", statusVariant: "warn" })}
        ${renderStatCard({ label: "Projetos experimentais", value: m.experimentalProjects || 0, hint: "Categoria C — Protótipos", statusVariant: "warn" })}
        ${renderStatCard({ label: "Projetos rejeitados", value: m.rejectedProjects || 0, hint: "Preservados em quarentena", statusVariant: "error" })}
        ${renderStatCard({ label: "Aguardando verificação", value: m.pendingVerification || 0, hint: "Fila pendente", statusVariant: "purple" })}
        ${renderStatCard({ label: "Duplicidades evitadas", value: m.duplicatesAvoided || 0, hint: "Proteção em 5 chaves", statusVariant: "ok" })}
        ${renderStatCard({ label: "Fontes funcionando", value: `${workingSources} / ${totalSources}`, hint: `Erros acumulados: ${m.errorsCount || 0}`, statusVariant: (m.errorsCount || 0) > 0 ? "warn" : "ok" })}
      </div>

      <div class="ap-two-col">
        <!-- Fontes Públicas + Credenciais -->
        <section class="detail-card">
          <div class="detail-card__head">
            <h2 class="detail-card__title">🌐 Fontes Públicas &amp; Conectores</h2>
            <span class="badge">${totalSources} conectores</span>
          </div>

          <div class="ap-source-list">
            ${(state.sources || [])
              .map(
                (src) => `
              <div class="ap-source-row">
                <div class="ap-source-info">
                  <span class="ap-source-name">${escapeHtml(src.name)}</span>
                  <span class="ap-source-meta">
                    ${src.lastError ? `⚠️ ${escapeHtml(src.lastError)}` : "API pública autorizada • Validação rigorosa de APK e capa"}
                  </span>
                </div>
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                  ${getSourceStatusBadge(src)}
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm"
                    data-run-source="${escapeHtml(src.id)}"
                    ${running || !src.enabled ? "disabled" : ""}
                  >
                    Importar
                  </button>
                  <button
                    type="button"
                    class="btn btn-ghost btn-sm"
                    data-toggle-source="${escapeHtml(src.id)}"
                    data-source-next="${src.enabled ? "false" : "true"}"
                  >
                    ${src.enabled ? "Desativar" : "Ativar"}
                  </button>
                </div>
              </div>
            `
              )
              .join("")}
          </div>

          <form id="ap-credentials-form" class="community-form" style="margin-top:8px;">
            <div class="community-form__full">
              <strong style="font-size:0.86rem;">🔑 Credenciais Opcionais (APIs com limite ou chave)</strong>
            </div>
            <label class="field-label">
              GitHub Token (${state.credentialStatus?.githubToken ? "Configurado" : "Opcional"})
              <input type="password" name="githubToken" class="text-input" placeholder="ghp_..." autocomplete="off" />
            </label>
            <label class="field-label">
              itch.io API Key (${state.credentialStatus?.itchApiKey ? "Configurada" : "Pendente"})
              <input type="password" name="itchApiKey" class="text-input" placeholder="Chave API itch.io" autocomplete="off" />
            </label>
            <label class="field-label">
              Game Jolt Key (${state.credentialStatus?.gameJoltKey ? "Configurada" : "Pendente"})
              <input type="password" name="gameJoltKey" class="text-input" placeholder="Chave API Game Jolt" autocomplete="off" />
            </label>
            <div style="display:flex;align-items:end;">
              <button type="submit" class="btn btn-secondary btn-sm" style="width:100%;">Salvar credenciais</button>
            </div>
          </form>
        </section>

        <!-- Agendador Automático -->
        <section class="detail-card">
          <div class="detail-card__head">
            <h2 class="detail-card__title">⏱️ Agendador Automático</h2>
            <span class="badge badge--purple">Background</span>
          </div>

          <div class="info-kv-grid">
            <div class="info-kv">
              <span class="info-kv__label">Última execução</span>
              <span class="info-kv__value">${escapeHtml(formatDateTime(state.lastRunAt))}</span>
            </div>
            <div class="info-kv">
              <span class="info-kv__label">Próxima execução</span>
              <span class="info-kv__value">${escapeHtml(state.enabled ? formatDateTime(state.nextRunAt) : "Pausada")}</span>
            </div>
          </div>

          <form id="ap-schedule-form" style="display:flex;flex-direction:column;gap:10px;">
            <label class="field-label">
              Nova descoberta
              <select class="text-input" name="discoveryHours">
                <option value="6" ${state.schedules?.discoveryHours === 6 ? "selected" : ""}>A cada 6 horas</option>
                <option value="12" ${state.schedules?.discoveryHours === 12 ? "selected" : ""}>A cada 12 horas</option>
                <option value="24" ${state.schedules?.discoveryHours === 24 ? "selected" : ""}>Diariamente (24h)</option>
                <option value="168" ${state.schedules?.discoveryHours === 168 ? "selected" : ""}>Semanalmente (168h)</option>
              </select>
            </label>
            <label class="field-label">
              Verificação de versões
              <select class="text-input" name="versionCheckHours">
                <option value="24" ${state.schedules?.versionCheckHours === 24 ? "selected" : ""}>Diariamente (24h)</option>
                <option value="168" ${state.schedules?.versionCheckHours === 168 ? "selected" : ""}>Semanalmente (168h)</option>
              </select>
            </label>
            <label class="field-label">
              Verificação de links
              <select class="text-input" name="linkCheckHours">
                <option value="24" ${state.schedules?.linkCheckHours === 24 ? "selected" : ""}>Diariamente (24h)</option>
                <option value="168" ${state.schedules?.linkCheckHours === 168 ? "selected" : ""}>Semanalmente (168h)</option>
              </select>
            </label>
            <label class="field-label">
              Atualização de informações / fontes
              <select class="text-input" name="metadataRefreshHours">
                <option value="24" ${state.schedules?.metadataRefreshHours === 24 ? "selected" : ""}>Diariamente (24h)</option>
                <option value="168" ${state.schedules?.metadataRefreshHours === 168 ? "selected" : ""}>Semanalmente (168h)</option>
              </select>
            </label>
            <button type="submit" class="btn btn-secondary btn-sm">Salvar intervalos</button>
          </form>
        </section>
      </div>

      <!-- Quarentena Administrativa (Motivos de Rejeição) -->
      <section class="detail-card" style="margin-bottom:22px;">
        <div class="detail-card__head">
          <h2 class="detail-card__title">🛡️ Quarentena Administrativa (Projetos Rejeitados)</h2>
          <span class="badge">${quarantine.length} preservado(s)</span>
        </div>
        ${
          quarantine.length === 0
            ? `<p style="color:var(--text-secondary);font-size:var(--text-sm);">Nenhum projeto em quarentena no momento.</p>`
            : `
          <div class="ap-logs-list">
            ${quarantine
              .slice(0, 12)
              .map(
                (q) => `
              <div class="ap-log-item">
                <div class="ap-log-item__head">
                  <strong>${escapeHtml(q.title)} <span style="color:var(--text-muted);font-weight:500;">• ${escapeHtml(q.author || "Desconhecido")}</span></strong>
                  <span class="compat-badge compat-badge--experimental">Rejeitado</span>
                </div>
                <div style="color:#FECACA;"><strong>Motivo:</strong> ${escapeHtml(q.rejectionReason)}</div>
              </div>
            `
              )
              .join("")}
          </div>
        `
        }
      </section>

      <!-- Histórico de Execuções e Decisões -->
      <section class="detail-card">
        <div class="detail-card__head">
          <h2 class="detail-card__title">📜 Histórico de Execuções &amp; Decisões</h2>
          <span class="badge">${logs.length} execução(ões)</span>
        </div>

        ${
          logs.length === 0
            ? `<p style="color:var(--text-secondary);font-size:var(--text-sm);">Nenhuma execução registrada ainda.</p>`
            : `
          <div class="ap-logs-list">
            ${logs
              .slice(0, 6)
              .map(
                (log) => `
              <div class="ap-log-item">
                <div class="ap-log-item__head">
                  <strong>Execução ${escapeHtml(log.trigger)} • ${escapeHtml(formatDateTime(log.startedAt))}</strong>
                  <span>Concluída: ${escapeHtml(formatDateTime(log.finishedAt))}</span>
                </div>
                <div class="ap-log-item__metrics">
                  <span class="badge">Encontrados: ${log.found}</span>
                  <span class="compat-badge compat-badge--otima">Aprovados: +${log.imported}</span>
                  <span class="compat-badge compat-badge--experimental">Rejeitados: ${log.rejected || 0}</span>
                  <span class="badge">Duplicidades: ${log.duplicatesAvoided}</span>
                </div>
                ${
                  (log.decisions || []).length > 0
                    ? `<div style="color:var(--text-secondary);">${log.decisions
                        .slice(0, 5)
                        .map((d) => `${d.status === "aprovado" ? "✅" : "🚫"} ${escapeHtml(d.title)} (${escapeHtml(d.reason)})`)
                        .join(" • ")}</div>`
                    : ""
                }
              </div>
            `
              )
              .join("")}
          </div>
        `
        }
      </section>
    </div>
  `;
}
