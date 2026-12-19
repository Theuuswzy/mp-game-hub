/* ==========================================================================
   MP GAME HUB — CLASSIFICADOR RIGOROSO DE QUALIDADE & VALIDAÇÃO DE JOGOS
   Separa: Jogos Disponíveis | Ports em Desenvolvimento | Experimentais | Quarentena
   ========================================================================== */

const NON_GAME_PATTERNS = [
  { re: /\b(termux|hecker|hacker|akun|kumpulan|phishing|botnet|script)\b/i, reason: "Repositório sem relação com jogos (script/spam)" },
  { re: /\b(library|sdk|framework|wrapper|binding|plugin|gradle|boilerplate|template)\b/i, reason: "Biblioteca ou ferramenta de desenvolvimento (não é um jogo)" },
  { re: /\b(compatibility layer|translation layer|nx2android|nx2arm|switch games to android)\b/i, reason: "Camada de compatibilidade / ferramenta técnica (não é um jogo individual)" },
  { re: /\b(visual novel engine|game engine|interpreter|onscripter|renpy|launcher|frontend)\b/i, reason: "Engine ou launcher genérico (não é um jogo pronto)" },
  { re: /\b(emulator|emulador|retroarch|turnip|adreno driver|mesa driver|vulkan driver)\b/i, reason: "Emulador ou driver gráfico (pertence a categoria dedicada, não ao catálogo de jogos)" },
  { re: /\b(ftc|robotics|demo project|sample app|example app|tutorial|awesome-)\b/i, reason: "Projeto de demonstração, robótica ou lista de documentação" },
];

const NON_ANDROID_ONLY_PATTERNS = [
  { re: /\b(ps\s?vita|vita|vpk|to vita)\b/i, reason: "Port voltado para PS Vita (não é um port para Android)" },
  { re: /\b(nintendo switch|nro|nsp)\b/i, reason: "Projeto voltado para Nintendo Switch sem versão Android" },
  { re: /\b(clash royale|score4|open ?vexed)\b/i, reason: "Projeto genérico/clone incompleto sem release Android verificável" },
];

export function classifyCandidate(candidate) {
  const title = String(candidate.title || "").trim();
  const orig = String(candidate.originalTitle || "").trim();
  const desc = String(candidate.summary || "").trim();
  const combined = `${title} ${orig} ${desc}`;

  // 1. Checagem de campos mínimos obrigatórios
  if (!title || title.length < 2) {
    return { approved: false, bucket: "rejected", reason: "Nome do jogo ausente ou inválido" };
  }
  if (!desc || desc.length < 18) {
    return { approved: false, bucket: "rejected", reason: "Descrição insuficiente para compor ficha de jogo" };
  }
  if (!candidate.author || candidate.author.trim().length < 2) {
    return { approved: false, bucket: "rejected", reason: "Desenvolvedor ou responsável não identificável" };
  }
  if (!candidate.repoUrl && (!candidate.downloads || candidate.downloads.length === 0)) {
    return { approved: false, bucket: "rejected", reason: "Sem fonte oficial ou link confiável" };
  }

  // 2. Excluir o que NÃO é jogo
  for (const rule of NON_GAME_PATTERNS) {
    if (rule.re.test(combined)) {
      return { approved: false, bucket: "rejected", reason: rule.reason };
    }
  }

  // 3. Excluir projetos sem evidência real de versão Android
  for (const rule of NON_ANDROID_ONLY_PATTERNS) {
    if (rule.re.test(combined) && !candidate.hasPublicApk) {
      return { approved: false, bucket: "rejected", reason: rule.reason };
    }
  }
  const hasAndroidTarget =
    /\b(for android|to android|on android|android port|android version|apk|f-droid)\b/i.test(combined) ||
    Boolean(candidate.hasPublicApk);
  if (!hasAndroidTarget) {
    return { approved: false, bucket: "rejected", reason: "Sem evidência de versão ou port direcionado ao Android" };
  }

  // 4. Classificação nas 3 categorias independentes
  const hasPublicApk = Boolean(candidate.hasPublicApk);
  const hasVersion = Boolean(candidate.version && candidate.version !== "source");
  const isPort =
    Boolean(candidate.isPort) ||
    candidate.platformFamily === "PC" ||
    candidate.platformFamily === "Nintendo" ||
    candidate.platformFamily === "PlayStation" ||
    /\b(port|decomp|recomp)\b/i.test(combined);

  // Categoria A: JOGOS DISPONÍVEIS (exige APK/versão Android pública e verificável)
  if (hasPublicApk && hasVersion) {
    return {
      approved: true,
      bucket: "available",
      status: "Disponível",
      reason: "Aprovado: jogo real com versão Android pública verificável e fonte oficial",
    };
  }

  // Categoria B: PORTS EM DESENVOLVIMENTO (conversão real de PC/Console para Android sem APK pronto)
  if (isPort && hasAndroidTarget) {
    return {
      approved: true,
      bucket: "ports_wip",
      status: "Em desenvolvimento",
      reason: "Classificado em Ports em Desenvolvimento: conversão Android sem APK público final",
    };
  }

  // Categoria C: PROJETOS EXPERIMENTAIS (incompletos / protótipos sem APK público)
  return {
    approved: true,
    bucket: "experimental",
    status: "Experimental",
    reason: "Classificado em Projetos Experimentais: protótipo ou código-fonte sem release APK pública",
  };
}

/**
 * Resolve capa oficial real do jogo (NUNCA usa opengraph.githubassets.com).
 * 1. Usa capa oficial já verificada (Steam CDN ou assets/covers/*.jpg)
 * 2. Consulta Steam Store Search API para jogos de PC/Console conhecidos
 * 3. Fallback para capa neutra padronizada (assets/covers/neutral-port.svg)
 */
export async function resolveRealGameCover(title, existingCover = "") {
  if (
    existingCover &&
    !existingCover.includes("opengraph.githubassets.com") &&
    !existingCover.includes("avatars.githubusercontent.com")
  ) {
    return existingCover;
  }

  // Tenta Steam Store public search API (sem chave, oficial)
  try {
    const cleanQuery = title
      .replace(/\b(android|port|unity|mobile|hd|remastered|recomp|decomp|open)\b/gi, "")
      .trim();
    if (cleanQuery.length >= 3) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const res = await fetch(
          `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(cleanQuery)}&l=english&cc=US`,
          { signal: controller.signal }
        );
        if (res.ok) {
          const data = await res.json();
          // Correspondência ESTRITA: o nome retornado pela Steam precisa ser igual ao título
          // (evita capa de jogo errado, como sequências ou DLCs).
          const normName = (s) =>
            String(s || "")
              .toLowerCase()
              .normalize("NFD")
              .replace(/[\u0300-\u036f]/g, "")
              .replace(/[™®©]/g, "")
              .replace(/[^a-z0-9]+/g, "");
          const wanted = new Set([normName(title), normName(cleanQuery)]);
          const exact = (data.items || []).find((it) => it.type === "app" && wanted.has(normName(it.name)));
          if (exact && exact.id) {
            return `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${exact.id}/header.jpg`;
          }
        }
      } finally {
        clearTimeout(timer);
      }
    }
  } catch {
    // Fallback silencioso para capa neutra padronizada
  }

  return "assets/covers/neutral-port.svg";
}
