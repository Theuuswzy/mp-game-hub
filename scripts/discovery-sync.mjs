#!/usr/bin/env node
/**
 * MP GAME HUB — Game Discovery Engine (Backend Sync Service)
 *
 * Executa exclusivamente no backend (CLI local ou GitHub Actions agendado).
 * NUNCA roda no navegador do visitante.
 *
 * Funcionalidades:
 * - Consulta repositórios oficiais cadastrados em data/discovery-meta.json
 * - Importa metadados de versão e data da última release
 * - Detecta duplicidades por ID/repositório e associa múltiplas fontes
 * - Mantém jogos com `approved: false` fora do catálogo público
 * - Registra `lastSyncAt` e fontes temporariamente indisponíveis
 */

import fs from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(process.cwd());
const GAMES_PATH = path.join(ROOT, "data", "games.json");
const META_PATH = path.join(ROOT, "data", "discovery-meta.json");

async function fetchGitHubLatestRelease(repo) {
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "MP-GAME-HUB-Discovery-Engine/1.0",
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers });
  if (!res.ok) {
    throw new Error(`GitHub API HTTP ${res.status} para ${repo}`);
  }
  const data = await res.json();
  return {
    version: data.tag_name || data.name || null,
    updatedAt: data.published_at ? data.published_at.slice(0, 10) : null,
    releaseUrl: data.html_url || `https://github.com/${repo}/releases`,
    prerelease: Boolean(data.prerelease),
  };
}

function deduplicateGames(games) {
  const map = new Map();
  for (const game of games) {
    const key = (game.id || "").trim().toLowerCase();
    if (!key) continue;
    if (!map.has(key)) {
      map.set(key, game);
    } else {
      // Associa múltiplas fontes ao mesmo jogo sem duplicar registro
      const existing = map.get(key);
      const mergedSources = [...(existing.sources || []), ...(game.sources || [])];
      const uniqueSources = Array.from(
        new Map(mergedSources.map((s) => [s.url, s])).values()
      );
      existing.sources = uniqueSources;
    }
  }
  return Array.from(map.values());
}

async function runDiscoverySync() {
  const gamesRaw = await fs.readFile(GAMES_PATH, "utf8");
  const metaRaw = await fs.readFile(META_PATH, "utf8");

  let games = deduplicateGames(JSON.parse(gamesRaw));
  const meta = JSON.parse(metaRaw);
  const unavailableSources = [];

  for (const source of meta.sources || []) {
    try {
      const release = await fetchGitHubLatestRelease(source.repo);
      source.status = "online";

      const target = games.find((g) => g.id === source.gameId);
      if (target) {
        if (release.version) target.version = release.version;
        if (release.updatedAt) target.updatedAt = release.updatedAt;
        if (release.prerelease && target.status === "Disponível") {
          target.status = "Beta";
        }
        target.sources = target.sources || [];
        if (!target.sources.some((s) => s.url === release.releaseUrl)) {
          target.sources.push({
            name: source.name,
            url: release.releaseUrl,
            type: "GitHub Release Sync",
          });
        }
      }
    } catch (err) {
      source.status = "unavailable";
      unavailableSources.push({
        id: source.id,
        name: source.name,
        error: err.message,
      });
    }
  }

  meta.lastSyncAt = new Date().toISOString();
  meta.unavailableSources = unavailableSources;
  meta.pendingApprovalCount = games.filter((g) => g.approved === false).length;

  await fs.writeFile(GAMES_PATH, JSON.stringify(games, null, 2), "utf8");
  await fs.writeFile(META_PATH, JSON.stringify(meta, null, 2), "utf8");

  console.log(
    `[Discovery Engine] Sync concluído: ${games.length} registros (${meta.pendingApprovalCount} pendentes), ${unavailableSources.length} fontes indisponíveis.`
  );
}

runDiscoverySync().catch((err) => {
  console.error("[Discovery Engine] Erro fatal:", err);
  process.exitCode = 1;
});
