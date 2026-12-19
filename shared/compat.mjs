/* ==========================================================================
   MP GAME HUB — REGRAS COMPARTILHADAS (navegador + servidor)
   Funções puras, sem I/O. Usadas para:
   - NUNCA recomendar driver incompatível com a GPU
   - classificar desempenho de testes
   - gerar ESTIMATIVA TÉCNICA (sempre rotulada, nunca vira "teste real")
   ========================================================================== */

export const GPU_VENDORS = ["Qualcomm Adreno", "ARM Mali", "Samsung Xclipse", "Imagination PowerVR"];

export const TIER_RANK = { entry: 1, mid: 2, high: 3 };

export const STABILITY_LABELS = {
  estavel: "Estável",
  quedas: "Quedas ocasionais",
  instavel: "Instável",
  crash: "Fecha / crasha",
  nao_inicia: "Não inicia",
};

export const DRIVER_STABILITY_LABELS = {
  stable: "Release publicada",
  beta: "Pré-release",
  experimental: "Experimental",
  unstable: "Instável (declarado pelo autor)",
  unrated: "Sem classificação",
};

export const VERIFICATION_LABELS = {
  proven: "Teste comprovado",
  community: "Teste informado pela comunidade",
  estimate: "Estimativa técnica",
};

export function normalizeText(value) {
  return String(value ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9+]+/g, " ")
    .trim();
}

/** Driver só é compatível se o fabricante E (quando definida) a família da GPU estiverem listados. */
export function driverCompatibleWithSoc(driver, soc) {
  if (!driver || !soc) return false;
  if (!Array.isArray(driver.vendors) || !driver.vendors.includes(soc.gpuVendor)) return false;
  if (Array.isArray(driver.families) && driver.families.length) {
    return driver.families.includes(soc.gpuFamily);
  }
  return true;
}

export function performanceBucket(fpsAvg) {
  const n = Number(fpsAvg);
  if (!Number.isFinite(n) || n <= 0) return "unknown";
  if (n >= 55) return "excellent";
  if (n >= 30) return "playable";
  return "poor";
}

export const PERFORMANCE_LABELS = {
  excellent: "Excelente (≥ 55 FPS)",
  playable: "Jogável (30–54 FPS)",
  poor: "Ruim (< 30 FPS)",
  unknown: "Sem FPS informado",
};

/** Resolve o SoC de um aparelho (variantes regionais exigem escolha explícita). */
export function resolveDeviceSoc(device, socs, chosenSocId = null) {
  if (!device) return null;
  const ids = Array.isArray(device.socIds) ? device.socIds : [];
  const id = chosenSocId && ids.includes(chosenSocId) ? chosenSocId : ids.length === 1 ? ids[0] : null;
  return id ? socs.find((s) => s.id === id) || null : null;
}

/**
 * Estimativa técnica baseada APENAS em: perfil interno do SoC x perfil mínimo do jogo
 * x GPU suportada pelo jogo. Nunca usar como "resultado de teste".
 */
export function estimateForGame(game, soc) {
  const reasons = [];
  const basis = "Estimativa técnica baseada em especificações (não é um teste real).";
  if (!soc) return { level: "indeterminado", label: "Indeterminado", reasons: ["Chip do aparelho não identificado."], basis };
  const need = TIER_RANK[game?.minTier];
  const have = TIER_RANK[soc.tier];
  if (!need || !have) {
    return { level: "indeterminado", label: "Indeterminado", reasons: ["O jogo não tem perfil mínimo informado."], basis };
  }
  let score = have - need; // >=0 atende; -1 limite; <=-2 abaixo
  reasons.push(`Perfil do chip: ${soc.tier} • perfil mínimo do jogo: ${game.minTier}.`);

  const gpus = Array.isArray(game.gpus) ? game.gpus : [];
  const vendorShort = soc.gpuVendor.includes("Adreno") ? "Adreno" : soc.gpuVendor.includes("Mali") ? "Mali" : "Outras GPUs";
  if (gpus.length && !gpus.includes(vendorShort) && !gpus.includes("Outras GPUs")) {
    score -= 1;
    reasons.push(`A ficha do jogo não lista GPUs ${vendorShort} como suportadas.`);
  }
  if (score >= 0) return { level: "provavel", label: "Provável", reasons, basis };
  if (score === -1) return { level: "possivel", label: "Possível com ajustes", reasons, basis };
  return { level: "improvavel", label: "Improvável", reasons, basis };
}

export function slugify(str) {
  return String(str || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\+/g, "-plus")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
