/* ==========================================================================
   MP GAME HUB — CONECTORES DE FONTES REAIS (FOCO EM JOGOS JOGÁVEIS ANDROID)
   Prioriza projetos reais de jogos & ports com releases Android verificáveis.
   ========================================================================== */

import { resolveRealGameCover } from "./classifier.mjs";

const USER_AGENT = "MP-GAME-HUB-AutoDiscovery/3.0 (+https://github.com)";

function slugify(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

async function fetchJson(url, headers = {}, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json", ...headers },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Repositórios oficiais conhecidos de jogos/ports reais para Android no GitHub.
 * A descoberta consulta ao vivo a GitHub API para validar release, versão,
 * presença de arquivo .apk, tamanho real e data de atualização.
 */
const VERIFIED_PORT_SOURCES = [
  {
    repo: "Anuken/Mindustry",
    title: "Mindustry",
    originalTitle: "Mindustry",
    origin: "PC",
    platform: "PC / Android",
    platformFamily: "PC",
    portType: "Port Oficial Open Source",
    genre: "Estratégia",
    genres: ["Estratégia", "Simulação", "Indie"],
    engine: "LibGDX / Java",
    requiresFiles: false,
    steamAppId: 1127400,
    summary: "Jogo de automação de fábricas e tower defense com cross-play entre PC e Android, mods integrados e APK oficial gratuito.",
  },
  {
    repo: "00-Evan/shattered-pixel-dungeon",
    title: "Shattered Pixel Dungeon",
    originalTitle: "Shattered Pixel Dungeon",
    origin: "PC",
    platform: "PC / Android",
    platformFamily: "PC",
    portType: "Jogo Open Source",
    genre: "RPG",
    genres: ["RPG", "Aventura", "Indie"],
    engine: "LibGDX",
    requiresFiles: false,
    steamAppId: 1769170,
    summary: "Roguelike tradicional de masmorras em pixel art, 100% open-source, offline, em português e com APK oficial no GitHub.",
  },
  {
    repo: "yairm210/Unciv",
    title: "Unciv (Civilization V Port)",
    originalTitle: "Unciv",
    origin: "PC",
    platform: "PC",
    platformFamily: "PC",
    portType: "Port Open Source",
    genre: "Estratégia",
    genres: ["Estratégia", "Simulação"],
    engine: "LibGDX / Kotlin",
    requiresFiles: false,
    steamAppId: 8930,
    summary: "Reimplementação open-source completa de Civilization V para Android, leve, offline, com suporte a mods e multiplayer.",
  },
  {
    repo: "OpenRCT2/OpenRCT2",
    title: "RollerCoaster Tycoon 2 (OpenRCT2)",
    originalTitle: "RollerCoaster Tycoon 2",
    origin: "PC",
    platform: "PC",
    platformFamily: "PC",
    portType: "Port Android",
    genre: "Simulação",
    genres: ["Simulação", "Estratégia"],
    engine: "OpenRCT2",
    requiresFiles: true,
    steamAppId: 285330,
    summary: "Port open-source de RollerCoaster Tycoon 2 para Android com melhorias de interface, multiplayer e suporte a cenários clássicos.",
  },
  {
    repo: "vcmi/vcmi",
    title: "Heroes of Might & Magic III (VCMI)",
    originalTitle: "Heroes of Might and Magic III",
    origin: "PC",
    platform: "PC",
    platformFamily: "PC",
    portType: "Port Android",
    genre: "Estratégia",
    genres: ["Estratégia", "RPG"],
    engine: "VCMI",
    requiresFiles: true,
    steamAppId: 297000,
    summary: "Engine open-source de Heroes of Might and Magic III com APK oficial para Android, controles touch e gerenciador de mods integrado.",
  },
  {
    repo: "supertuxkart/stk-code",
    title: "SuperTuxKart",
    originalTitle: "SuperTuxKart",
    origin: "PC",
    platform: "PC / Android",
    platformFamily: "PC",
    portType: "Jogo Open Source",
    genre: "Corrida",
    genres: ["Corrida", "Ação"],
    engine: "Antarctica Engine",
    requiresFiles: false,
    steamAppId: null,
    summary: "Jogo 3D de corrida de kart open-source com pistas variadas, modo história, multiplayer online e suporte a controle no Android.",
  },
  {
    repo: "endless-sky/endless-sky",
    title: "Endless Sky",
    originalTitle: "Endless Sky",
    origin: "PC",
    platform: "PC",
    platformFamily: "PC",
    portType: "Port Open Source",
    genre: "Simulação",
    genres: ["Simulação", "Aventura", "RPG"],
    engine: "SDL2 / C++",
    requiresFiles: false,
    steamAppId: 404410,
    summary: "Exploração espacial, comércio e combate em mundo aberto 2D inspirado em Escape Velocity, totalmente open-source.",
  },
  {
    repo: "CleverRaven/Cataclysm-DDA",
    title: "Cataclysm: Dark Days Ahead",
    originalTitle: "Cataclysm: Dark Days Ahead",
    origin: "PC",
    platform: "PC / Android",
    platformFamily: "PC",
    portType: "Port Oficial Open Source",
    genre: "Sobrevivência",
    genres: ["Sobrevivência", "RPG", "Mundo aberto"],
    engine: "SDL2 / C++",
    requiresFiles: false,
    steamAppId: 2330750,
    summary: "Um dos jogos de sobrevivência pós-apocalíptica mais profundos já feitos, com builds oficiais em APK para Android.",
  },
];

async function inspectGitHubRepo(meta, headers) {
  const repoData = await fetchJson(`https://api.github.com/repos/${meta.repo}`, headers, 8000);

  let version = null;
  let hasPublicApk = false;
  let releaseUrl = `${repoData.html_url}/releases`;
  let apkSizeMb = 0;
  let publishedAt = (repoData.pushed_at || new Date().toISOString()).slice(0, 10);

  try {
    const rel = await fetchJson(`https://api.github.com/repos/${meta.repo}/releases/latest`, headers, 8000);
    if (rel?.tag_name) version = rel.tag_name.replace(/^v/i, "");
    if (rel?.html_url) releaseUrl = rel.html_url;
    if (rel?.published_at) publishedAt = rel.published_at.slice(0, 10);

    const apkAsset = (rel.assets || []).find((a) =>
      String(a.name || "").toLowerCase().endsWith(".apk")
    );
    if (apkAsset) {
      hasPublicApk = true;
      apkSizeMb = Math.max(1, Math.round((apkAsset.size || 0) / (1024 * 1024)));
    }
  } catch {
    // Sem release latest; verifica /releases para builds Android
    try {
      const rels = await fetchJson(`https://api.github.com/repos/${meta.repo}/releases?per_page=3`, headers, 7000);
      for (const rel of rels || []) {
        const apkAsset = (rel.assets || []).find((a) =>
          String(a.name || "").toLowerCase().endsWith(".apk")
        );
        if (apkAsset) {
          hasPublicApk = true;
          version = (rel.tag_name || rel.name || "release").replace(/^v/i, "");
          releaseUrl = rel.html_url || releaseUrl;
          publishedAt = (rel.published_at || publishedAt).slice(0, 10);
          apkSizeMb = Math.max(1, Math.round((apkAsset.size || 0) / (1024 * 1024)));
          break;
        }
      }
    } catch {
      // Sem APK nas releases
    }
  }

  const cover = meta.steamAppId
    ? `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${meta.steamAppId}/header.jpg`
    : await resolveRealGameCover(meta.title);

  return {
    id: `gh-${slugify(meta.repo)}`,
    title: meta.title,
    originalTitle: meta.originalTitle,
    origin: meta.origin,
    platform: meta.platform,
    platformFamily: meta.platformFamily,
    portType: meta.portType,
    isPort: meta.platformFamily === "PC" || meta.requiresFiles,
    genre: meta.genre,
    genres: meta.genres,
    gameTypes: [
      ...(meta.requiresFiles ? ["Ports Android"] : ["Jogos nativos Android", "Ports Android"]),
      "Jogos open source",
    ],
    engine: meta.engine,
    author: repoData.owner?.login || meta.repo.split("/")[0],
    version: version || "source",
    size: apkSizeMb ? `~${apkSizeMb} MB (APK)` : "Ver página oficial de releases",
    sizeMb: apkSizeMb || 45,
    androidMin: "Android 7.0+",
    architecture: "ARM64-v8a / ARMv7",
    requiresFiles: meta.requiresFiles,
    hasPublicApk,
    gamepad: true,
    fps60: true,
    featured: false,
    isNew: true,
    autoPublished: true,
    compatibility: hasPublicApk ? "otima" : "boa",
    compatVerifiedByTests: false,
    maliCompat: "Boa",
    adrenoCompat: "Excelente",
    gpus: ["Adreno", "Mali", "Outras GPUs"],
    minTier: "entry",
    projectStatus: hasPublicApk ? "Disponível" : "Em desenvolvimento",
    devState: hasPublicApk ? "Estável" : "Ativo",
    weeklyTag: hasPublicApk ? "Novidade" : "",
    popularity: Math.min(96, 62 + Math.round(Math.log10((repoData.stargazers_count || 1) + 1) * 10)),
    discoveredAt: new Date().toISOString().slice(0, 10),
    updatedAt: publishedAt,
    cover,
    accent: "#8B5CF6",
    summary: meta.summary,
    repoUrl: repoData.html_url,
    distributionType: hasPublicApk
      ? "Download direto autorizado (GitHub Releases Oficial)"
      : "Repositório de código oficial",
    downloads: [
      {
        type: hasPublicApk ? "apk" : "site",
        label: hasPublicApk ? "Baixar APK Oficial (GitHub Releases)" : "Página Oficial de Releases (GitHub)",
        url: hasPublicApk ? releaseUrl : repoData.html_url,
        primary: true,
      },
      ...(meta.steamAppId && meta.requiresFiles
        ? [
            {
              type: "data",
              label: "Data / Arquivos Originais (Steam)",
              url: `https://store.steampowered.com/app/${meta.steamAppId}/`,
              primary: false,
            },
          ]
        : []),
    ],
    sources: [
      {
        name: `GitHub — ${meta.repo}`,
        url: repoData.html_url,
        type: hasPublicApk ? "GitHub Releases Oficial" : "Repositório Oficial",
      },
    ],
    tutorial: hasPublicApk
      ? [
          "Acesse a página oficial de Releases no GitHub pelo botão acima.",
          "Baixe o arquivo .apk mais recente para Android e instale no aparelho.",
          meta.requiresFiles
            ? "Copie os arquivos originais (Data) da sua cópia de PC conforme indicado no README oficial."
            : "Abra o jogo diretamente — não exige arquivos externos.",
        ]
      : [
          "Este projeto ainda não publicou um arquivo .apk direto na última release do GitHub.",
          "Acompanhe o repositório oficial para baixar assim que o build Android ficar disponível.",
        ],
  };
}

/* 1. GitHub Curated + Dynamic Search Connector (usa GITHUB_TOKEN para 5.000 req/h) */
const GITHUB_DYNAMIC_QUERIES = [
  "android port game in:name,description stars:>15",
  "recomp android in:name,description stars:>5",
  "recomp in:name,description game stars:>20",
  "decomp android game in:name,description stars:>10",
  "n64recomp OR xenonrecomp OR ps2recomp in:name,description,topics",
  "\"android port\" game in:readme,description stars:>15",
  "topic:android-game stars:>60",
  "topic:game-port android stars:>5",
  "\"port\" \"apk\" game in:description stars:>10",
  "\"open source\" game android apk in:description stars:>40",
];

export async function discoverFromGitHub(credentials = {}) {
  const token = credentials.githubToken || process.env.GITHUB_TOKEN || "";
  const headers = { Accept: "application/vnd.github+json" };
  if (token) headers.Authorization = `Bearer ${token}`;

  const items = [];
  const seenRepos = new Set();
  let lastErr = null;

  // 1A. Fontes verificadas conhecidas
  for (const meta of VERIFIED_PORT_SOURCES) {
    seenRepos.add(meta.repo.toLowerCase());
    try {
      const item = await inspectGitHubRepo(meta, headers);
      items.push(item);
    } catch (err) {
      lastErr = err;
    }
  }

  // 1B. Busca dinâmica real no GitHub Search API por novos ports, recomps e jogos Android
  for (const q of GITHUB_DYNAMIC_QUERIES) {
    try {
      const searchUrl = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=18`;
      const data = await fetchJson(searchUrl, headers, 12000);
      for (const r of data.items || []) {
        if (!r.full_name || r.archived || r.fork) continue;
        const key = r.full_name.toLowerCase();
        if (seenRepos.has(key)) continue;
        seenRepos.add(key);

        const text = `${r.name} ${r.description || ""} ${(r.topics || []).join(" ")}`.toLowerCase();
        // Filtra rapidamente bibliotecas/engines óbvias antes de consultar releases
        if (/(tutorial|template|boilerplate|course|awesome-|framework|library|sdk|engine-only|emulator)/i.test(text)) continue;

        let latestRelease = null;
        try {
          const rels = await fetchJson(`https://api.github.com/repos/${r.full_name}/releases?per_page=3`, headers, 8000);
          if (Array.isArray(rels) && rels.length) latestRelease = rels.find((x) => !x.draft) || rels[0];
        } catch {
          // sem releases publicadas
        }

        const apkAsset = (latestRelease?.assets || []).find((a) => /\.(apk|apks|xapk)$/i.test(a.name || ""));
        const hasPublicApk = Boolean(apkAsset);
        const titleClean = r.name.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
        const isRecomp = /recomp|decomp/i.test(text);

        items.push({
          id: `gh-${slugify(r.full_name)}`,
          title: titleClean,
          originalTitle: titleClean,
          origin: isRecomp ? "Console" : "PC",
          platform: isRecomp ? "Console / Recomp" : "PC / Android",
          platformFamily: /n64|zelda|mario|nintendo|wii|gc/i.test(text) ? "Nintendo" : /ps1|ps2|psp|playstation/i.test(text) ? "PlayStation" : "PC",
          portType: isRecomp ? "Decomp / Recomp" : /port/i.test(text) ? "Port Android" : "Jogo Open Source",
          isPort: /port|recomp|decomp/i.test(text),
          genre: /rpg/i.test(text) ? "RPG" : /fps|shooter|doom|quake/i.test(text) ? "FPS" : /racing|kart/i.test(text) ? "Corrida" : "Ação / Aventura",
          genres: ["Ação", "Aventura"],
          gameTypes: [/port|recomp|decomp/i.test(text) ? "Ports Android" : "Jogos open source"],
          engine: r.language || "Open Source",
          author: r.owner?.login || "Comunidade GitHub",
          version: latestRelease?.tag_name || "GitHub",
          size: apkAsset ? `${(apkAsset.size / (1024 * 1024)).toFixed(1)} MB (APK)` : "Ver release",
          sizeMb: apkAsset ? Math.round(apkAsset.size / (1024 * 1024)) : 80,
          androidMin: "Android 8.0+",
          architecture: "ARM64-v8a",
          requiresFiles: /port|recomp|decomp/i.test(text),
          hasPublicApk,
          gamepad: true,
          fps60: true,
          featured: false,
          isNew: true,
          autoPublished: true,
          compatibility: hasPublicApk ? "boa" : "experimental",
          gpus: ["Adreno", "Mali"],
          minTier: "entry",
          projectStatus: hasPublicApk ? "Disponível" : "Em desenvolvimento",
          devState: hasPublicApk ? "Ativo" : "Experimental",
          popularity: Math.min(95, 55 + Math.round(Math.log10((r.stargazers_count || 10) + 1) * 15)),
          discoveredAt: new Date().toISOString().slice(0, 10),
          updatedAt: (latestRelease?.published_at || r.pushed_at || new Date().toISOString()).slice(0, 10),
          cover: "assets/covers/neutral-port.svg",
          accent: "#8B5CF6",
          summary: (r.description || `Projeto ${titleClean} descoberto no GitHub para Android.`).slice(0, 320),
          repoUrl: r.html_url,
          distributionType: hasPublicApk ? "GitHub Releases Oficial (APK Direto)" : "Repositório Oficial GitHub",
          downloads: [
            ...(apkAsset
              ? [{
                  category: "official",
                  type: "apk",
                  primary: true,
                  label: `Baixar APK Direto (${latestRelease.tag_name || apkAsset.name})`,
                  url: apkAsset.browser_download_url,
                  available: true,
                  originType: "official",
                  sourceName: `GitHub Releases — ${r.full_name}`,
                  version: latestRelease.tag_name || undefined,
                  size: `${(apkAsset.size / (1024 * 1024)).toFixed(1)} MB`,
                  updatedAt: (latestRelease.published_at || "").slice(0, 10) || undefined,
                }]
              : []),
            {
              category: apkAsset ? "mirror" : "official",
              type: apkAsset ? "site" : "apk",
              primary: !apkAsset,
              label: latestRelease ? "Página de Releases Oficiais (GitHub)" : "Repositório Oficial (GitHub)",
              url: latestRelease?.html_url || r.html_url,
              available: true,
              originType: "official",
              sourceName: `GitHub — ${r.full_name}`,
            },
          ],
          sources: [{ name: `GitHub — ${r.full_name}`, url: r.html_url, type: "GitHub Oficial" }],
          tutorial: [
            "Baixe o APK oficial pelo botão acima na Central de Downloads.",
            "Siga as instruções do README oficial do projeto para arquivos adicionais, caso necessário.",
          ],
        });
      }
    } catch (err) {
      lastErr = err;
    }
  }

  if (items.length === 0 && lastErr) {
    throw new Error(
      `GitHub API indisponível (${lastErr.message}). Configure GITHUB_TOKEN nas credenciais para 5.000 req/h.`
    );
  }

  return items;
}

/* 2. F-Droid Official Games Connector */
export async function discoverFromFDroid() {
  const url = "https://search.f-droid.org/api/search_apps?q=open+source+rpg+game";
  const data = await fetchJson(url);
  const apps = (data.apps || []).slice(0, 6);
  const results = [];

  for (const app of apps) {
    if (!app.name || !app.url || !app.summary) continue;
    const cover = await resolveRealGameCover(app.name, app.icon || "");
    results.push({
      id: `fdroid-${slugify(app.name)}`,
      title: app.name,
      originalTitle: app.name,
      origin: "Android",
      platform: "Android Nativo",
      platformFamily: "Outros",
      portType: "Jogo Open Source (F-Droid)",
      isPort: false,
      genre: "RPG",
      genres: ["RPG", "Indie"],
      gameTypes: ["Jogos nativos Android", "Jogos open source"],
      engine: "Open Source",
      author: "Comunidade F-Droid",
      version: "F-Droid",
      size: "Ver página oficial F-Droid",
      sizeMb: 35,
      androidMin: "Android 6.0+",
      architecture: "ARM64-v8a / ARMv7",
      requiresFiles: false,
      hasPublicApk: true,
      gamepad: false,
      fps60: true,
      featured: false,
      isNew: true,
      autoPublished: true,
      compatibility: "otima",
      compatVerifiedByTests: false,
      maliCompat: "Boa",
      adrenoCompat: "Excelente",
      gpus: ["Adreno", "Mali", "Outras GPUs"],
      minTier: "entry",
      projectStatus: "Disponível",
      devState: "Estável",
      weeklyTag: "Novidade",
      popularity: 72,
      discoveredAt: new Date().toISOString().slice(0, 10),
      updatedAt: new Date().toISOString().slice(0, 10),
      cover,
      accent: "#34D399",
      summary: app.summary.slice(0, 240),
      repoUrl: app.url,
      distributionType: "Página de distribuição (F-Droid Oficial)",
      downloads: [{ type: "apk", label: "Baixar APK Oficial (F-Droid)", url: app.url, primary: true }],
      sources: [{ name: "F-Droid Official Repo", url: app.url, type: "Repositório Open-Source" }],
      tutorial: [
        "Acesse a página oficial no F-Droid e baixe o APK assinado.",
        "Instale normalmente no seu Android.",
      ],
    });
  }
  return results;
}

/* 3. GitLab Connector (com filtro de evidência de jogo) */
export async function discoverFromGitLab() {
  const url = "https://gitlab.com/api/v4/projects?search=android+game+port&order_by=star_count&per_page=5";
  const projects = await fetchJson(url);
  const results = [];

  for (const p of projects || []) {
    if (!p.name || !p.description || !p.web_url) continue;
    const cover = await resolveRealGameCover(p.name, p.avatar_url || "");
    results.push({
      id: `gl-${slugify(p.path_with_namespace || p.name)}`,
      title: p.name.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
      originalTitle: p.name,
      origin: "PC",
      platform: "PC / Android",
      platformFamily: "PC",
      portType: "Port GitLab",
      isPort: true,
      genre: "Ação",
      genres: ["Ação"],
      gameTypes: ["Ports Android", "Jogos open source", "Projetos em desenvolvimento"],
      engine: "Open Source",
      author: p.namespace?.name || "Comunidade GitLab",
      version: "source",
      size: "Código-fonte / Build variável",
      sizeMb: 40,
      androidMin: "Android 7.0+",
      architecture: "ARM64-v8a",
      requiresFiles: true,
      hasPublicApk: false,
      gamepad: true,
      fps60: false,
      featured: false,
      isNew: true,
      autoPublished: true,
      compatibility: "experimental",
      compatVerifiedByTests: false,
      maliCompat: "Limitada",
      adrenoCompat: "Boa",
      gpus: ["Adreno", "Mali"],
      minTier: "mid",
      projectStatus: "Em desenvolvimento",
      devState: "Experimental",
      weeklyTag: "",
      popularity: 60,
      discoveredAt: new Date().toISOString().slice(0, 10),
      updatedAt: (p.last_activity_at || new Date().toISOString()).slice(0, 10),
      cover,
      accent: "#FBBF24",
      summary: p.description.slice(0, 240),
      repoUrl: p.web_url,
      distributionType: "Repositório de código (GitLab)",
      downloads: [{ type: "site", label: "Acessar Projeto no GitLab", url: p.web_url, primary: true }],
      sources: [{ name: `GitLab — ${p.path_with_namespace || p.name}`, url: p.web_url, type: "Repositório de código" }],
      tutorial: ["Projeto em desenvolvimento no GitLab. Acompanhe o repositório oficial."],
    });
  }
  return results;
}

/* 4. Codeberg Connector */
export async function discoverFromCodeberg() {
  const url = "https://codeberg.org/api/v1/repos/search?q=android+game&limit=5&sort=stars";
  const data = await fetchJson(url);
  const results = [];

  for (const r of data.data || []) {
    if (!r.name || !r.description || !r.html_url) continue;
    const cover = await resolveRealGameCover(r.name);
    results.push({
      id: `cb-${slugify(r.full_name || r.name)}`,
      title: r.name.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
      originalTitle: r.name,
      origin: "Android",
      platform: "Android",
      platformFamily: "Outros",
      portType: "Open Source (Codeberg)",
      isPort: false,
      genre: "Ação",
      genres: ["Ação", "Indie"],
      gameTypes: ["Jogos open source", "Projetos em desenvolvimento"],
      engine: r.language || "Open Source",
      author: r.owner?.login || "Comunidade Codeberg",
      version: "source",
      size: "Código-fonte",
      sizeMb: 30,
      androidMin: "Android 7.0+",
      architecture: "ARM64-v8a",
      requiresFiles: false,
      hasPublicApk: false,
      gamepad: false,
      fps60: false,
      featured: false,
      isNew: true,
      autoPublished: true,
      compatibility: "experimental",
      compatVerifiedByTests: false,
      gpus: ["Adreno", "Mali"],
      minTier: "entry",
      projectStatus: "Em desenvolvimento",
      devState: "Experimental",
      weeklyTag: "",
      popularity: 58,
      discoveredAt: new Date().toISOString().slice(0, 10),
      updatedAt: (r.updated_at || new Date().toISOString()).slice(0, 10),
      cover,
      accent: "#8B5CF6",
      summary: r.description.slice(0, 240),
      repoUrl: r.html_url,
      distributionType: "Repositório de código (Codeberg)",
      downloads: [{ type: "site", label: "Acessar Repositório no Codeberg", url: r.html_url, primary: true }],
      sources: [{ name: `Codeberg — ${r.full_name || r.name}`, url: r.html_url, type: "Repositório de código" }],
      tutorial: ["Projeto open-source descoberto no Codeberg."],
    });
  }
  return results;
}

export async function discoverFromItch(credentials = {}) {
  const key = credentials.itchApiKey || process.env.ITCH_API_KEY || "";
  if (!key) throw new Error("API Key do itch.io não configurada (ITCH_API_KEY).");
  return [];
}

export async function discoverFromGameJolt(credentials = {}) {
  const key = credentials.gameJoltKey || process.env.GAMEJOLT_API_KEY || "";
  if (!key) throw new Error("Credencial do Game Jolt não configurada (GAMEJOLT_API_KEY).");
  return [];
}

/* 5. PORTS & RECOMPS ANDROID (https://yagox-scripts.github.io/ports-recomps-emuxtech/) */
const PORTS_RECOMPS_PORTAL_URL = "https://yagox-scripts.github.io/ports-recomps-emuxtech/index.html";
const PORTS_RECOMPS_SUPABASE_URL = process.env.PORTS_RECOMPS_SUPABASE_URL || "https://lhtjkyqvxgsvevianurw.supabase.co";
const PORTS_RECOMPS_PUBLIC_KEY = process.env.PORTS_RECOMPS_PUBLIC_KEY || "";

const AUTHORIZED_HOSTS = new Set([
  "github.com",
  "release-assets.githubusercontent.com",
  "gitlab.com",
  "codeberg.org",
  "play.google.com",
  "f-droid.org",
  "itch.io",
  "pokemmo.com",
  "sonic3air.org",
  "openmw.org",
  "shipofharkinian.com",
  "gamehub.xiaoji.com",
]);

function isAuthorizedUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    const host = u.hostname.replace(/^www\./, "").toLowerCase();
    return AUTHORIZED_HOSTS.has(host) || host.endsWith(".github.io");
  } catch {
    return false;
  }
}

function parseSizeToMb(sizeStr) {
  const s = String(sizeStr || "").replace(",", ".").toUpperCase();
  const match = s.match(/(\d+(?:\.\d+)?)\s*(GB|MB|KB)/);
  if (!match) return 100;
  const val = Number(match[1]);
  if (match[2] === "GB") return Math.round(val * 1024);
  if (match[2] === "KB") return Math.max(1, Math.round(val / 1024));
  return Math.round(val);
}

function extractGitHubMeta(url) {
  try {
    const u = new URL(url);
    if (!u.hostname.toLowerCase().includes("github.com")) return null;
    const parts = u.pathname.split("/").filter(Boolean);
    if (parts.length < 2) return null;
    return {
      owner: parts[0],
      repo: parts[1],
      repoUrl: `https://github.com/${parts[0]}/${parts[1]}`,
      isRelease: u.pathname.toLowerCase().includes("/releases"),
    };
  } catch {
    return null;
  }
}

function mapPortalCategory(cat) {
  const c = String(cat || "").toLowerCase();
  if (c.includes("rpg")) return { primary: "RPG", list: ["RPG", "Aventura"] };
  if (c.includes("fps") || c.includes("tiro")) return { primary: "FPS", list: ["FPS", "Ação"] };
  if (c.includes("terror") || c.includes("horror")) return { primary: "Terror", list: ["Terror", "Ação"] };
  if (c.includes("corrida") || c.includes("racing")) return { primary: "Corrida", list: ["Corrida"] };
  if (c.includes("estrat")) return { primary: "Estratégia", list: ["Estratégia"] };
  if (c.includes("simul")) return { primary: "Simulação", list: ["Simulação"] };
  if (c.includes("esport")) return { primary: "Esportes", list: ["Esportes"] };
  if (c.includes("sobrev")) return { primary: "Sobrevivência", list: ["Sobrevivência"] };
  if (c.includes("avent")) return { primary: "Aventura", list: ["Aventura", "Ação"] };
  if (c.includes("aç") || c.includes("ac")) return { primary: "Ação", list: ["Ação"] };
  return { primary: "Ação", list: ["Ação", "Aventura"] };
}

function inferOriginFromTitle(title, desc) {
  const t = `${title} ${desc}`.toLowerCase();
  if (/(n64|nintendo|mario|zelda|metroid|star fox|banjo|conker|pokemon|pokémon|dk|donkey kong|wii|gamecube|snes|nes|gba|ds)/.test(t)) {
    return { origin: "Console", platform: "Nintendo", platformFamily: "Nintendo" };
  }
  if (/(ps1|ps2|ps3|psp|playstation|silent hill|resident evil|metal gear|god of war|crash|spyro|jak|ratchet|ico|shadow of the colossus)/.test(t)) {
    return { origin: "Console", platform: "PlayStation", platformFamily: "PlayStation" };
  }
  if (/(xbox|halo|fable)/.test(t)) {
    return { origin: "Console", platform: "Xbox", platformFamily: "Xbox" };
  }
  if (/(sonic|sega|dreamcast|mega drive|crazy taxi|jet set)/.test(t)) {
    return { origin: "Console", platform: "Sega / Outros", platformFamily: "Outros" };
  }
  return { origin: "PC", platform: "PC", platformFamily: "PC" };
}

export async function discoverFromPortsRecompsPortal() {
  const endpoint = `${PORTS_RECOMPS_SUPABASE_URL}/rest/v1/games?select=id,name,category,platforms,min_android,size,mode,language,description,cover_url,apk_url,data_url,alt_url,created_at&order=created_at.desc&limit=1000`;
  const rows = await fetchJson(endpoint, {
    apikey: PORTS_RECOMPS_PUBLIC_KEY,
    Authorization: `Bearer ${PORTS_RECOMPS_PUBLIC_KEY}`,
  }, 15000);

  const items = [];
  for (const row of rows || []) {
    if (!row.name || !row.id) continue;

    const candidateUrls = [row.apk_url, row.alt_url, row.data_url].filter(isAuthorizedUrl);
    const githubUrl = candidateUrls.find((u) => u.toLowerCase().includes("github.com")) || "";
    const ghMeta = githubUrl ? extractGitHubMeta(githubUrl) : null;
    const primaryUrl = githubUrl || candidateUrls[0] || "";

    const genre = mapPortalCategory(row.category);
    const plat = inferOriginFromTitle(row.name, row.description || "");
    const sizeMb = parseSizeToMb(row.size);
    const isExperimental = /experimental|wip|beta|alpha/i.test(`${row.name} ${row.description || ""} ${githubUrl}`);
    const hasAuthorizedSource = Boolean(primaryUrl);
    const hasPublicApk = hasAuthorizedSource && (ghMeta?.isRelease || !isExperimental);

    const cleanLang =
      row.language && !/^-+$/.test(row.language.trim())
        ? row.language.trim()
        : "Não informado na fonte";

    const cleanDesc =
      row.description && row.description.trim().length >= 18
        ? row.description.trim().slice(0, 320)
        : `Port/Recomp de ${row.name} catalogado para Android (${row.min_android || "Android"}). Consulte a página oficial do desenvolvedor para instruções completas.`;

    const downloads = [];
    if (primaryUrl) {
      downloads.push({
        type: "apk",
        label: ghMeta ? "Baixar / Releases Oficiais (GitHub)" : "Acessar Página Oficial do Projeto",
        url: primaryUrl,
        primary: true,
      });
    }
    if (ghMeta && ghMeta.repoUrl !== primaryUrl) {
      downloads.push({
        type: "site",
        label: "Repositório Oficial no GitHub",
        url: ghMeta.repoUrl,
        primary: false,
      });
    }

    const sources = [];
    if (ghMeta) {
      sources.push({
        name: `GitHub — ${ghMeta.owner}/${ghMeta.repo}`,
        url: ghMeta.repoUrl,
        type: "GitHub Oficial do Desenvolvedor",
      });
    } else if (primaryUrl) {
      sources.push({
        name: new URL(primaryUrl).hostname,
        url: primaryUrl,
        type: "Página Oficial / Distribuição Autorizada",
      });
    }
    sources.push({
      name: "PORTS & RECOMPS ANDROID (Catálogo de Origem)",
      url: PORTS_RECOMPS_PORTAL_URL,
      type: "Descoberta de Catálogo",
    });

    items.push({
      id: `pr-${slugify(row.id || row.name)}`,
      title: row.name.trim(),
      originalTitle: row.name.replace(/\s*\(Android\)\s*/i, "").trim(),
      origin: plat.origin,
      platform: plat.platform,
      platformFamily: plat.platformFamily,
      portType: /recomp/i.test(`${row.name} ${row.description || ""}`) ? "Decomp / Recomp" : "Port Android",
      isPort: true,
      genre: genre.primary,
      genres: genre.list,
      gameTypes: ["Ports Android", ...(ghMeta ? ["Jogos open source"] : [])],
      engine: ghMeta ? ghMeta.repo : "Port Android",
      author: ghMeta ? ghMeta.owner : "Desenvolvedor do Port",
      version: ghMeta?.isRelease ? "GitHub Release" : "Oficial",
      size: row.size || "Ver fonte oficial",
      sizeMb,
      androidMin: row.min_android || "Android 8.0+",
      architecture: "ARM64-v8a",
      languages: cleanLang,
      playMode: row.mode || "Offline",
      requiresFiles: true,
      hasPublicApk,
      gamepad: true,
      fps60: true,
      featured: false,
      isNew: true,
      autoPublished: true,
      compatibility: isExperimental ? "experimental" : "boa",
      compatVerifiedByTests: false,
      maliCompat: "Boa",
      adrenoCompat: isExperimental ? "Boa" : "Excelente",
      gpus: ["Adreno", "Mali"],
      minTier: sizeMb > 1500 ? "high" : sizeMb > 500 ? "mid" : "entry",
      projectStatus: hasPublicApk ? "Disponível" : "Em desenvolvimento",
      devState: isExperimental ? "Experimental" : "Ativo",
      weeklyTag: "",
      popularity: 75,
      discoveredAt: (row.created_at || new Date().toISOString()).slice(0, 10),
      updatedAt: (row.created_at || new Date().toISOString()).slice(0, 10),
      cover: row.cover_url || "assets/covers/neutral-port.svg",
      accent: "#8B5CF6",
      summary: cleanDesc,
      repoUrl: ghMeta ? ghMeta.repoUrl : primaryUrl,
      distributionType: ghMeta
        ? "GitHub Oficial do Desenvolvedor"
        : primaryUrl
        ? "Fonte de Distribuição Autorizada"
        : "Sem fonte oficial autorizada (apenas encurtador/mirror)",
      downloads,
      sources,
      tutorial: [
        "Acesse o link oficial do desenvolvedor na seção Versões Disponíveis acima.",
        `Verifique se seu aparelho atende ao requisito mínimo (${row.min_android || "Android 8.0+"}) e espaço livre (${row.size || "conforme projeto"}).`,
        "Siga as instruções oficiais do repositório para instalar o APK e fornecer os arquivos originais do jogo, caso necessário.",
      ],
    });
  }

  return items;
}

/* 8. IzzyOnDroid Official F-Droid Repository (100% links diretos .apk + data real) */
export async function discoverFromIzzyOnDroid() {
  const data = await fetchJson("https://apt.izzysoft.de/fdroid/repo/index-v1.json", {}, 20000);
  const apps = Array.isArray(data.apps) ? data.apps : [];
  const packages = data.packages || {};
  const results = [];

  for (const app of apps) {
    const cats = Array.isArray(app.categories) ? app.categories : [];
    if (!cats.includes("Games")) continue;
    const pkgList = packages[app.packageName];
    if (!Array.isArray(pkgList) || !pkgList.length) continue;
    const latest = pkgList[0];
    if (!latest?.apkName || !/\.apk$/i.test(latest.apkName)) continue;

    const directUrl = `https://apt.izzysoft.de/fdroid/repo/${latest.apkName}`;
    const updatedDate = new Date(latest.added || app.lastUpdated || Date.now()).toISOString().slice(0, 10);
    const sizeMb = latest.size ? Number((latest.size / (1024 * 1024)).toFixed(1)) : 0;
    const title = app.localized?.en?.name || app.localized?.["en-US"]?.name || app.name || app.packageName;
    const summary = (
      app.localized?.pt?.summary ||
      app.localized?.["pt-BR"]?.summary ||
      app.localized?.en?.summary ||
      app.localized?.["en-US"]?.summary ||
      app.summary ||
      ""
    ).slice(0, 300);
    if (!title || summary.length < 10) continue;

    const iconUrl = app.icon ? `https://apt.izzysoft.de/fdroid/repo/icons-640/${app.icon}` : "";
    const cover = await resolveRealGameCover(title, iconUrl);

    results.push({
      id: `izzy-${slugify(app.packageName)}`,
      title,
      originalTitle: title,
      origin: "Android",
      platform: "Android",
      platformFamily: "Android",
      portType: "APK Direto (IzzyOnDroid)",
      isPort: /port|recomp|engine|open/i.test(`${title} ${summary}`),
      genre: "Indie",
      genres: ["Indie", "Ação"],
      gameTypes: ["Jogos Android", "Jogos open source"],
      engine: "Open Source",
      author: app.authorName || "Comunidade Open Source",
      version: latest.versionName || "Oficial",
      size: sizeMb ? `${sizeMb} MB` : "Ver APK",
      sizeMb: Math.round(sizeMb || 25),
      androidMin: latest.minSdkVersion ? `Android SDK ${latest.minSdkVersion}+` : "Android 8.0+",
      architecture: Array.isArray(latest.nativecode) && latest.nativecode.length ? latest.nativecode.join(", ") : "Universal",
      requiresFiles: false,
      hasPublicApk: true,
      hasDirectApk: true,
      gamepad: true,
      fps60: true,
      featured: false,
      isNew: true,
      autoPublished: true,
      compatibility: "otima",
      compatVerifiedByTests: false,
      maliCompat: "Excelente",
      adrenoCompat: "Excelente",
      gpus: ["Adreno", "Mali"],
      minTier: "entry",
      projectStatus: "Disponível",
      devState: "Ativo",
      popularity: 68,
      date: updatedDate,
      discoveredAt: new Date().toISOString().slice(0, 10),
      updatedAt: updatedDate,
      cover,
      accent: "#8B5CF6",
      summary,
      repoUrl: app.sourceCode || app.webSite || directUrl,
      distributionType: "Download Direto APK (IzzyOnDroid)",
      downloads: [
        {
          id: "dl_direct_apk",
          type: "apk",
          label: `Download Direto APK (${latest.apkName})`,
          url: directUrl,
          version: latest.versionName || "",
          size: sizeMb ? `${sizeMb} MB` : "",
          arch: Array.isArray(latest.nativecode) && latest.nativecode.length ? latest.nativecode.join(", ") : "Universal",
          origin: "direct",
          originLabel: "Download Direto (IzzyOnDroid)",
          available: true,
          isShortener: false,
          primary: true,
          updatedAt: updatedDate,
        },
      ],
      sources: [
        { name: "IzzyOnDroid Official Repo", url: `https://apt.izzysoft.de/fdroid/index/apk/${app.packageName}`, type: "Repositório Direto APK" },
        ...(app.sourceCode ? [{ name: "Código-fonte oficial", url: app.sourceCode, type: "Repositório Oficial" }] : []),
      ],
      tutorial: [
        "Clique no botão Download Direto APK acima para baixar o instalador oficial diretamente do repositório IzzyOnDroid.",
        "Instale o APK no seu Android (habilite fontes desconhecidas se solicitado).",
      ],
    });
    if (results.length >= 25) break;
  }
  return results;
}

/* 9. GitHub Direct-APK Ports Scanner (APENAS repositórios com asset .apk direto no Release) */
export async function discoverFromGitHubDirectPorts({ githubToken = "" } = {}) {
  const token = githubToken || process.env.GITHUB_TOKEN || "";
  const headers = {
    Accept: "application/vnd.github+json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
  const queries = [
    '"android" "port" game in:readme,description stars:>40',
    '"recomp" OR "decomp" android game stars:>30',
    'topic:android-game stars:>80',
    'topic:game-port android stars:>20',
  ];
  const seen = new Set();
  const results = [];

  for (const q of queries) {
    let data;
    try {
      data = await fetchJson(
        `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=updated&order=desc&per_page=10`,
        headers,
        12000
      );
    } catch {
      continue;
    }
    for (const repo of data.items || []) {
      if (!repo.full_name || seen.has(repo.full_name) || repo.archived) continue;
      seen.add(repo.full_name);

      let releases;
      try {
        releases = await fetchJson(
          `https://api.github.com/repos/${repo.full_name}/releases?per_page=3`,
          headers,
          9000
        );
      } catch {
        continue;
      }
      if (!Array.isArray(releases) || !releases.length) continue;

      let chosenRelease = null;
      let apkAsset = null;
      for (const rel of releases) {
        const found = (rel.assets || []).find((a) => /\.apk$/i.test(a.name || "") && a.browser_download_url);
        if (found) {
          chosenRelease = rel;
          apkAsset = found;
          break;
        }
      }
      if (!apkAsset) continue; // REGRA ESTRITA: somente projetos com link direto .apk!

      const relDate = (chosenRelease.published_at || chosenRelease.created_at || repo.pushed_at || new Date().toISOString()).slice(0, 10);
      const sizeMb = apkAsset.size ? Number((apkAsset.size / (1024 * 1024)).toFixed(1)) : 0;
      const title = repo.name.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
      const cover = await resolveRealGameCover(title);

      results.push({
        id: `ghd-${slugify(repo.full_name)}`,
        title,
        originalTitle: title,
        origin: /recomp|decomp|port/i.test(`${repo.name} ${repo.description || ""}`) ? "PC / Console" : "Android",
        platform: "Android",
        platformFamily: "PC",
        portType: /recomp|decomp/i.test(`${repo.name} ${repo.description || ""}`) ? "Decomp / Recomp" : "Port Android (APK Direto)",
        isPort: true,
        genre: "Ação",
        genres: ["Ação", "Indie"],
        gameTypes: ["Ports Android", "Jogos open source"],
        engine: repo.language || "Open Source",
        author: repo.owner?.login || "Desenvolvedor",
        version: chosenRelease.tag_name || "Release",
        size: sizeMb ? `${sizeMb} MB` : "Ver APK",
        sizeMb: Math.round(sizeMb || 40),
        androidMin: "Android 8.0+",
        architecture: /arm64|aarch64|v8a/i.test(apkAsset.name) ? "ARM64-v8a" : "Universal",
        requiresFiles: /port|recomp|decomp|engine/i.test(`${repo.name} ${repo.description || ""}`),
        hasPublicApk: true,
        hasDirectApk: true,
        gamepad: true,
        fps60: true,
        featured: false,
        isNew: true,
        autoPublished: true,
        compatibility: "boa",
        compatVerifiedByTests: false,
        maliCompat: "Boa",
        adrenoCompat: "Excelente",
        gpus: ["Adreno", "Mali"],
        minTier: "entry",
        projectStatus: "Disponível",
        devState: "Ativo",
        popularity: Math.min(95, 60 + Math.round(Math.log10((repo.stargazers_count || 10) + 1) * 12)),
        date: relDate,
        discoveredAt: new Date().toISOString().slice(0, 10),
        updatedAt: relDate,
        cover,
        accent: "#8B5CF6",
        summary: (repo.description || `Port Android com APK direto oficial no GitHub (${repo.full_name}).`).slice(0, 300),
        repoUrl: repo.html_url,
        distributionType: "Download Direto APK (GitHub Releases)",
        downloads: [
          {
            id: "dl_direct_apk",
            type: "apk",
            label: `Download Direto APK (${apkAsset.name})`,
            url: apkAsset.browser_download_url,
            version: chosenRelease.tag_name || "",
            size: sizeMb ? `${sizeMb} MB` : "",
            arch: /arm64|aarch64|v8a/i.test(apkAsset.name) ? "ARM64-v8a" : "Universal",
            origin: "direct",
            originLabel: "Download Direto (GitHub Releases)",
            available: true,
            isShortener: false,
            primary: true,
            updatedAt: relDate,
          },
        ],
        sources: [{ name: `GitHub — ${repo.full_name}`, url: repo.html_url, type: "GitHub Oficial (APK Direto)" }],
        tutorial: [
          "Clique em Download Direto APK acima para baixar o arquivo .apk diretamente do GitHub Releases oficial.",
          "Instale o APK no Android e siga as instruções do repositório se o port exigir arquivos originais do jogo.",
        ],
      });
    }
  }
  return results;
}

export const CONNECTORS = {
  ports_recomps_android: discoverFromPortsRecompsPortal,
  github: discoverFromGitHub,
  github_direct_ports: discoverFromGitHubDirectPorts,
  izzyondroid: discoverFromIzzyOnDroid,
  fdroid: discoverFromFDroid,
  gitlab: discoverFromGitLab,
  codeberg: discoverFromCodeberg,
  itchio: discoverFromItch,
  gamejolt: discoverFromGameJolt,
};
