/* ==========================================================================
   MP GAME INTELLIGENCE — VALIDADOR DE DOWNLOADS DIRETOS & DETECTOR DE ENCURTADORES
   Classifica links em 6 categorias:
     1. direct_download  — APK / OBB / DATA / ZIP direto (verificado via Content-Type, nunca HTML)
     2. official_page    — Página oficial / GitHub Releases / F-Droid / Steam / itch.io
     3. external_host    — Hospedagem externa (MediaFire, MEGA, Drive, Archive.org, etc.)
     4. shortener        — Encurtador ou página intermediária de publicidade
     5. unavailable      — HTTP 404/410/5xx, expirado ou inacessível
     6. suspicious       — Domínio suspeito, esquema inválido ou não verificável
   Nunca contorna CAPTCHA, paywalls ou autenticação.
   ========================================================================== */

const UA = "MP-GAME-INTELLIGENCE/1.0 (+https://github.com)";

export const SHORTENER_HOSTS = new Set([
  "bit.ly",
  "tinyurl.com",
  "t.co",
  "cutt.ly",
  "shorturl.at",
  "rb.gy",
  "is.gd",
  "v.gd",
  "ouo.io",
  "ouo.press",
  "shrinkme.io",
  "shrinkme.site",
  "linkvertise.com",
  "adf.ly",
  "encurtanet.com",
  "seulink.net",
  "stfly.me",
  "exe.io",
  "bc.vc",
  "fc.lc",
  "loot-link.com",
  "lootdest.org",
  "work.ink",
  "sub2unlock.com",
  "rekonise.com",
]);

const OFFICIAL_HOSTS = new Set([
  "github.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
  "gitlab.com",
  "codeberg.org",
  "f-droid.org",
  "store.steampowered.com",
  "gog.com",
  "itch.io",
  "gamejolt.com",
  "play.google.com",
]);

const EXTERNAL_FILE_HOSTS = new Set([
  "mediafire.com",
  "mega.nz",
  "drive.google.com",
  "dropbox.com",
  "archive.org",
  "sourceforge.net",
  "pixeldrain.com",
  "gofile.io",
  "1fichier.com",
  "krakenfiles.com",
]);

const DIRECT_FILE_EXT = /\.(apk|apks|xapk|obb|zip|7z|rar|tar\.gz)(\?.*)?$/i;
const BINARY_MIME = /(application\/vnd\.android\.package-archive|application\/octet-stream|application\/zip|application\/x-zip|application\/x-7z|application\/x-rar|binary\/)/i;

export const LINK_TYPE_LABELS = {
  direct_download: "Download direto",
  official_page: "Página oficial com download",
  external_host: "Hospedagem externa",
  shortener: "Link encurtado / intermediário",
  unavailable: "Link indisponível",
  suspicious: "Suspeito / não verificável",
};

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

export function isShortenerUrl(url) {
  const h = hostOf(url);
  if (!h) return false;
  if (SHORTENER_HOSTS.has(h)) return true;
  return Array.from(SHORTENER_HOSTS).some((s) => h.endsWith("." + s));
}

/**
 * Valida um link com requisição HEAD segura (sem burlar CAPTCHA/auth).
 * Nunca classifica uma página HTML como download direto de APK.
 */
export async function validateDownloadLink(url, { checkNetwork = true } = {}) {
  const checkedAt = new Date().toISOString();
  const raw = String(url || "").trim();
  let parsed;
  try {
    parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return { url: raw, linkType: "suspicious", available: false, reason: "Esquema de URL não permitido.", checkedAt };
    }
  } catch {
    return { url: raw, linkType: "suspicious", available: false, reason: "URL malformada.", checkedAt };
  }

  const host = hostOf(raw);
  if (isShortenerUrl(raw)) {
    return {
      url: raw,
      host,
      linkType: "shortener",
      available: true,
      isShortener: true,
      reason: `Domínio encurtador/intermediário detectado (${host}). Priorize uma fonte oficial direta.`,
      checkedAt,
    };
  }

  let httpStatus = null;
  let contentType = "";
  let contentLength = null;
  let finalUrl = raw;
  let redirected = false;

  if (checkNetwork) {
    try {
      const res = await fetch(raw, {
        method: "HEAD",
        redirect: "follow",
        headers: { "User-Agent": UA },
        signal: AbortSignal.timeout(7000),
      });
      httpStatus = res.status;
      contentType = (res.headers.get("content-type") || "").toLowerCase();
      const cl = Number(res.headers.get("content-length") || 0);
      if (cl > 0) contentLength = cl;
      finalUrl = res.url || raw;
      redirected = finalUrl !== raw;

      // Se redirecionou para um encurtador
      if (isShortenerUrl(finalUrl)) {
        return {
          url: raw,
          finalUrl,
          host,
          httpStatus,
          linkType: "shortener",
          available: true,
          isShortener: true,
          redirected: true,
          reason: `Redireciona para encurtador (${hostOf(finalUrl)}).`,
          checkedAt,
        };
      }

      if (httpStatus === 404 || httpStatus === 410 || httpStatus >= 500) {
        return {
          url: raw,
          host,
          httpStatus,
          linkType: "unavailable",
          available: false,
          reason: `Servidor retornou HTTP ${httpStatus} (arquivo removido ou fora do ar).`,
          checkedAt,
        };
      }
    } catch {
      // Alguns hosts bloqueiam HEAD ou dão timeout: faz fallback classificando pelo domínio sem afirmar que está online
      httpStatus = null;
    }
  }

  const isHtml = contentType.includes("text/html");
  const looksLikeBinary = DIRECT_FILE_EXT.test(finalUrl) || DIRECT_FILE_EXT.test(raw) || BINARY_MIME.test(contentType);

  // Regra estrita: página HTML NUNCA é classificada como download direto de APK
  if (looksLikeBinary && !isHtml) {
    return {
      url: raw,
      finalUrl,
      host,
      httpStatus,
      contentType,
      contentLength,
      redirected,
      linkType: "direct_download",
      available: true,
      isShortener: false,
      reason: "Arquivo de download direto identificado (não-HTML).",
      checkedAt,
    };
  }

  if (OFFICIAL_HOSTS.has(host) || Array.from(OFFICIAL_HOSTS).some((o) => host.endsWith("." + o))) {
    return {
      url: raw,
      finalUrl,
      host,
      httpStatus,
      contentType,
      redirected,
      linkType: "official_page",
      available: true,
      isShortener: false,
      reason: `Página oficial de distribuição (${host}).`,
      checkedAt,
    };
  }

  if (EXTERNAL_FILE_HOSTS.has(host) || Array.from(EXTERNAL_FILE_HOSTS).some((e) => host.endsWith("." + e))) {
    return {
      url: raw,
      finalUrl,
      host,
      httpStatus,
      contentType,
      redirected,
      linkType: "external_host",
      available: true,
      isShortener: false,
      reason: `Hospedagem externa (${host}).`,
      checkedAt,
    };
  }

  return {
    url: raw,
    finalUrl,
    host,
    httpStatus,
    contentType,
    redirected,
    linkType: httpStatus && httpStatus < 400 ? "official_page" : "suspicious",
    available: Boolean(httpStatus && httpStatus < 400),
    isShortener: false,
    reason: httpStatus && httpStatus < 400 ? `Página externa acessível (${host}).` : `Domínio não verificado (${host}).`,
    checkedAt,
  };
}

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return undefined;
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(1)} MB`;
}

/**
 * Busca ativos diretos (.apk, .obb, .zip) nas GitHub Releases oficiais de um repositório.
 */
export async function discoverGitHubDirectAssets(repoUrl, { githubToken = "" } = {}) {
  const m = String(repoUrl || "").match(/github\.com\/([^/]+)\/([^/#?]+)/i);
  if (!m) return [];
  const owner = m[1];
  const repo = m[2].replace(/\.git$/, "");
  const headers = { "User-Agent": UA, Accept: "application/vnd.github+json" };
  if (githubToken) headers.Authorization = `Bearer ${githubToken}`;

  try {
    const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/releases?per_page=5`, {
      headers,
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const releases = await res.json();
    if (!Array.isArray(releases)) return [];

    const out = [];
    for (let rIdx = 0; rIdx < releases.length; rIdx++) {
      const rel = releases[rIdx];
      if (rel.draft) continue;
      const assets = Array.isArray(rel.assets) ? rel.assets : [];
      for (const a of assets) {
        const name = String(a.name || "");
        const isApk = /\.(apk|apks|xapk)$/i.test(name);
        const isData = /\.(obb|zip|7z)$/i.test(name) && /(data|obb|assets|pack|android)/i.test(name);
        if (!isApk && !isData) continue;

        const arch = /arm64|v8a/i.test(name) ? "ARM64-v8a" : /armeabi|v7a/i.test(name) ? "ARMv7" : /universal/i.test(name) ? "Universal" : undefined;
        out.push({
          id: `gh_asset_${a.id}`,
          category: rIdx === 0 ? (isApk ? "official" : "data") : "previous",
          type: isApk ? "apk" : "data",
          primary: rIdx === 0 && isApk && out.length === 0,
          label: isApk
            ? `Baixar APK Direto (${rel.tag_name || name})`
            : `Baixar Dados Adicionais (${name})`,
          url: a.browser_download_url,
          available: true,
          originType: "official",
          linkType: "direct_download",
          sourceName: `GitHub Releases — ${owner}/${repo}`,
          version: rel.tag_name || undefined,
          size: formatBytes(a.size),
          architecture: arch,
          updatedAt: (rel.published_at || "").slice(0, 10) || undefined,
          verified: "unverified",
        });
      }
      if (out.length >= 6) break;
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Ordena downloads dando prioridade máxima a downloads diretos e oficiais,
 * colocando encurtadores por último.
 */
export function prioritizeDownloads(downloads) {
  const rank = {
    direct_download: 1,
    official_page: 2,
    external_host: 3,
    shortener: 4,
    suspicious: 5,
    unavailable: 6,
  };
  return [...downloads].sort((a, b) => (rank[a.linkType] || 9) - (rank[b.linkType] || 9));
}
