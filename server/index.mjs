#!/usr/bin/env node
/* ==========================================================================
   MP GAME HUB — BACKEND API + STATIC SERVER + BACKGROUND SCHEDULER
   ========================================================================== */

import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  auditExistingCatalog,
  readGames,
  readLogs,
  readQuarantine,
  readState,
  runAutoDiscovery,
  writeState,
} from "./discovery-engine.mjs";
import { handleHubApi, isAdmin } from "./hub-api.mjs";
import { runHubSync } from "./hub-sync.mjs";
import * as hubStore from "./hub-store.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || "0.0.0.0";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(payload));
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function sanitizeStateForClient(state, totalCatalogCount) {
  const { credentials, ...rest } = state;
  return {
    ...rest,
    metrics: {
      ...rest.metrics,
      publishedCount: totalCatalogCount,
    },
    credentialStatus: {
      githubToken: Boolean(credentials?.githubToken || process.env.GITHUB_TOKEN),
      itchApiKey: Boolean(credentials?.itchApiKey || process.env.ITCH_API_KEY),
      gameJoltKey: Boolean(credentials?.gameJoltKey || process.env.GAMEJOLT_API_KEY),
      igdb: Boolean(credentials?.igdbClientId && credentials?.igdbClientSecret),
    },
  };
}

async function handleApi(req, res, urlObj) {
  const pathname = urlObj.pathname;

  if (req.method === "GET" && pathname === "/api/autopublish/status") {
    const [state, logs, games, quarantine] = await Promise.all([
      readState(),
      readLogs(),
      readGames(),
      readQuarantine(),
    ]);
    const published = games.filter((g) => g.approved !== false);
    const available = published.filter((g) => (g.catalogBucket || "available") === "available");
    const portsWip = published.filter((g) => g.catalogBucket === "ports_wip");
    const experimental = published.filter((g) => g.catalogBucket === "experimental");
    const playablePorts = available.filter(
      (g) => (g.gameTypes || []).includes("Ports Android") || g.origin === "PC" || g.origin === "Console"
    );

    state.metrics.autoRegistered = published.filter((g) => g.autoPublished).length;
    state.metrics.verifiedAndroidGames = available.length;
    state.metrics.playablePorts = playablePorts.length;
    state.metrics.portsInDevelopment = portsWip.length;
    state.metrics.experimentalProjects = experimental.length;
    state.metrics.rejectedProjects = quarantine.length;
    state.metrics.pendingVerification = games.filter((g) => g.approved === false).length;
    state.metrics.newPorts = published.filter((g) => g.isNew).length;
    state.metrics.inDevelopmentCount = portsWip.length + experimental.length;

    return sendJson(res, 200, {
      state: sanitizeStateForClient(state, published.length),
      logs,
      quarantine: quarantine.slice(0, 25),
    });
  }

  if (req.method === "POST" && pathname === "/api/autopublish/audit") {
    const report = await auditExistingCatalog();
    const [state, logs, games, quarantine] = await Promise.all([
      readState(),
      readLogs(),
      readGames(),
      readQuarantine(),
    ]);
    return sendJson(res, 200, {
      report,
      state: sanitizeStateForClient(state, games.filter((g) => g.approved !== false).length),
      logs,
      quarantine: quarantine.slice(0, 25),
    });
  }

  if (req.method === "POST" && pathname === "/api/autopublish/run") {
    const body = await readBody(req);
    const result = await runAutoDiscovery({
      trigger: body.sourceId ? `source:${body.sourceId}` : "manual",
      onlySourceId: body.sourceId || null,
    });
    const [logs, games, quarantine] = await Promise.all([
      readLogs(),
      readGames(),
      readQuarantine(),
    ]);
    const state = result.state || (await readState());
    return sendJson(res, 200, {
      ...result,
      state: sanitizeStateForClient(state, games.filter((g) => g.approved !== false).length),
      logs,
      quarantine: quarantine.slice(0, 25),
    });
  }

  if (req.method === "POST" && pathname === "/api/autopublish/toggle") {
    const body = await readBody(req);
    const state = await readState();
    state.enabled = Boolean(body.enabled);
    if (state.enabled) {
      const intervalMs = (state.schedules.discoveryHours || 24) * 3600 * 1000;
      state.nextRunAt = new Date(Date.now() + intervalMs).toISOString();
    } else {
      state.nextRunAt = null;
    }
    await writeState(state);
    const games = await readGames();
    return sendJson(res, 200, {
      state: sanitizeStateForClient(state, games.filter((g) => g.approved !== false).length),
    });
  }

  if (req.method === "POST" && pathname === "/api/autopublish/schedules") {
    const body = await readBody(req);
    const state = await readState();
    for (const key of [
      "discoveryHours",
      "versionCheckHours",
      "linkCheckHours",
      "metadataRefreshHours",
      "sourceScanHours",
    ]) {
      const val = Number(body[key]);
      if (Number.isFinite(val) && val >= 1 && val <= 720) {
        state.schedules[key] = val;
      }
    }
    if (state.enabled) {
      state.nextRunAt = new Date(
        Date.now() + state.schedules.discoveryHours * 3600 * 1000
      ).toISOString();
    }
    await writeState(state);
    const games = await readGames();
    return sendJson(res, 200, {
      state: sanitizeStateForClient(state, games.filter((g) => g.approved !== false).length),
    });
  }

  if (req.method === "POST" && pathname === "/api/autopublish/credentials") {
    const body = await readBody(req);
    const state = await readState();
    state.credentials = state.credentials || {};
    if (typeof body.githubToken === "string" && body.githubToken.trim()) {
      state.credentials.githubToken = body.githubToken.trim();
    }
    if (typeof body.itchApiKey === "string" && body.itchApiKey.trim()) {
      state.credentials.itchApiKey = body.itchApiKey.trim();
      const s = state.sources.find((x) => x.id === "itchio");
      if (s) {
        s.enabled = true;
        s.status = "idle";
        s.lastError = null;
      }
    }
    if (typeof body.gameJoltKey === "string" && body.gameJoltKey.trim()) {
      state.credentials.gameJoltKey = body.gameJoltKey.trim();
      const s = state.sources.find((x) => x.id === "gamejolt");
      if (s) {
        s.enabled = true;
        s.status = "idle";
        s.lastError = null;
      }
    }
    if (typeof body.igdbClientId === "string" && body.igdbClientId.trim() && typeof body.igdbClientSecret === "string" && body.igdbClientSecret.trim()) {
      state.credentials.igdbClientId = body.igdbClientId.trim();
      state.credentials.igdbClientSecret = body.igdbClientSecret.trim();
    }
    await writeState(state);
    const games = await readGames();
    return sendJson(res, 200, {
      state: sanitizeStateForClient(state, games.filter((g) => g.approved !== false).length),
    });
  }

  const sourceToggleMatch = pathname.match(/^\/api\/autopublish\/sources\/([a-z0-9_-]+)\/toggle$/);
  if (req.method === "POST" && sourceToggleMatch) {
    const sourceId = sourceToggleMatch[1];
    const body = await readBody(req);
    const state = await readState();
    const target = state.sources.find((s) => s.id === sourceId);
    if (!target) return sendJson(res, 404, { error: "Fonte não encontrada" });
    target.enabled = Boolean(body.enabled);
    target.status = target.enabled ? "idle" : "disabled";
    await writeState(state);
    const games = await readGames();
    return sendJson(res, 200, {
      state: sanitizeStateForClient(state, games.filter((g) => g.approved !== false).length),
    });
  }

  return sendJson(res, 404, { error: "Endpoint não encontrado" });
}

// Somente estes caminhos são públicos. `data/autopublish-state.json` contém credenciais
// (tokens/chaves de API) e `data/hub/*` é acessado só via API — nunca servir estaticamente.
const PUBLIC_STATIC = [
  /^\/index\.html$/,
  /^\/favicon\.[a-z]+$/,
  /^\/css\/[\w.-]+\.css$/,
  /^\/js\/(?:[\w-]+\/)*[\w.-]+\.js$/,
  /^\/shared\/[\w.-]+\.mjs$/,
  /^\/assets\/(?:[\w-]+\/)*[\w.-]+$/,
  /^\/uploads\/[\w.-]+$/,
  /^\/data\/games\.json$/,
  /^\/data\/discovery-meta\.json$/,
];

async function handleStatic(req, res, urlObj) {
  let reqPath;
  try {
    reqPath = decodeURIComponent(urlObj.pathname);
  } catch {
    res.writeHead(400);
    res.end("Bad Request");
    return;
  }
  if (reqPath === "/") reqPath = "/index.html";

  if (!PUBLIC_STATIC.some((rx) => rx.test(reqPath))) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
    return;
  }

  const resolved = path.resolve(ROOT, "." + reqPath);
  if (!resolved.startsWith(ROOT + path.sep)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  try {
    const stat = await fs.stat(resolved);
    if (stat.isDirectory()) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    const content = await fs.readFile(resolved);
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Cache-Control": ext === ".json" ? "no-store" : "no-cache",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(content);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url || "/", `http://localhost:${PORT}`);
    if (req.method === "GET" && urlObj.pathname === "/api/health") {
      return sendJson(res, 200, {
        ok: true,
        service: "mp-game-hub",
        uptimeSec: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
      });
    }
    if (urlObj.pathname.startsWith("/api/hub/") || urlObj.pathname.startsWith("/api/admin/")) {
      await handleHubApi(req, res, urlObj);
    } else if (urlObj.pathname.startsWith("/api/")) {
      // Ações que alteram o catálogo/fontes/credenciais exigem administrador
      if (req.method !== "GET" && req.method !== "HEAD") {
        if (!isAdmin(req)) {
          return sendJson(res, 403, {
            error: "Ação administrativa permitida apenas em localhost (ou com a chave ADMIN_KEY).",
          });
        }
      }
      await handleApi(req, res, urlObj);
    } else {
      await handleStatic(req, res, urlObj);
    }
  } catch (err) {
    console.error("[Server Error]", err);
    sendJson(res, 500, { error: err.message || "Erro interno no servidor" });
  }
});

// Agendador real em segundo plano (verifica a cada 60 segundos)
setInterval(async () => {
  try {
    const state = await readState();
    if (!state.enabled || state.running) return;
    if (state.nextRunAt && Date.now() >= new Date(state.nextRunAt).getTime()) {
      console.log("[Scheduler] Executando descoberta automática agendada...");
      await runAutoDiscovery({ trigger: "scheduled" });
    }
  } catch (err) {
    console.error("[Scheduler Error]", err.message);
  }
}, 60 * 1000);

server.listen(PORT, HOST, () => {
  console.log(`[MP GAME HUB] Backend + Auto Publish + Static Server ativo em http://${HOST === "0.0.0.0" ? "localhost" : HOST}:${PORT}`);
});
