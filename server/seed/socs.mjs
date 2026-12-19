/* ==========================================================================
   MP GAME HUB — REGISTRO DE SoCs (processador + GPU)
   Fonte: especificações públicas dos fabricantes de SoC (Qualcomm, MediaTek,
   Samsung LSI, Unisoc). Campos incertos ficam `null` e aparecem como
   "Não informado" no site — nada é inventado.
   `tier` é uma classificação INTERNA do hub (entry/mid/high) usada para
   estimativas técnicas; não é um benchmark.
   ========================================================================== */

const Q = "Qualcomm Adreno";
const M = "ARM Mali";
const X = "Samsung Xclipse";
const P = "Imagination PowerVR";

// [id, fabricante, nome comercial, CPU, GPU, vendor da GPU, família da GPU, Vulkan, tier]
const ROWS = [
  // ---- Qualcomm Snapdragon ----
  ["sd-8-elite-gen5", "Qualcomm", "Snapdragon 8 Elite Gen 5", "Qualcomm Oryon (8 núcleos)", "Adreno 840", Q, "Adreno 8xx", "1.3", "high"],
  ["sd-8-elite", "Qualcomm", "Snapdragon 8 Elite", "Qualcomm Oryon (2× prime + 6× performance)", "Adreno 830", Q, "Adreno 8xx", "1.3", "high"],
  ["sd-8-gen3", "Qualcomm", "Snapdragon 8 Gen 3", "1× Cortex-X4 + 5× Cortex-A720 + 2× Cortex-A520", "Adreno 750", Q, "Adreno 7xx", "1.3", "high"],
  ["sd-8s-gen3", "Qualcomm", "Snapdragon 8s Gen 3", "1× Cortex-X4 + 4× Cortex-A720 + 3× Cortex-A520", "Adreno 735", Q, "Adreno 7xx", "1.3", "high"],
  ["sd-8-gen2", "Qualcomm", "Snapdragon 8 Gen 2", "1× Cortex-X3 + 2× A715 + 2× A710 + 3× A510", "Adreno 740", Q, "Adreno 7xx", "1.3", "high"],
  ["sd-8plus-gen1", "Qualcomm", "Snapdragon 8+ Gen 1", "1× Cortex-X2 + 3× Cortex-A710 + 4× Cortex-A510", "Adreno 730", Q, "Adreno 7xx", "1.3", "high"],
  ["sd-8-gen1", "Qualcomm", "Snapdragon 8 Gen 1", "1× Cortex-X2 + 3× Cortex-A710 + 4× Cortex-A510", "Adreno 730", Q, "Adreno 7xx", "1.3", "high"],
  ["sd-7plus-gen3", "Qualcomm", "Snapdragon 7+ Gen 3", "1× Cortex-X4 + 4× Cortex-A720 + 3× Cortex-A520", "Adreno 732", Q, "Adreno 7xx", "1.3", "mid"],
  ["sd-7plus-gen2", "Qualcomm", "Snapdragon 7+ Gen 2", "1× Cortex-X2 + 3× Cortex-A710 + 4× Cortex-A510", "Adreno 725", Q, "Adreno 7xx", null, "mid"],
  ["sd-7-gen3", "Qualcomm", "Snapdragon 7 Gen 3", "1× Cortex-A715 + 3× Cortex-A715 + 4× Cortex-A510", "Adreno 720", Q, "Adreno 7xx", null, "mid"],
  ["sd-7s-gen3", "Qualcomm", "Snapdragon 7s Gen 3", "1× Cortex-A720 + 3× Cortex-A720 + 4× Cortex-A520", "Adreno 810", Q, "Adreno 8xx", null, "mid"],
  ["sd-7s-gen2", "Qualcomm", "Snapdragon 7s Gen 2", "1× Cortex-A710 + 3× Cortex-A710 + 4× Cortex-A510", "Adreno 710", Q, "Adreno 7xx", null, "mid"],
  ["sd-888", "Qualcomm", "Snapdragon 888", "1× Cortex-X1 + 3× Cortex-A78 + 4× Cortex-A55", "Adreno 660", Q, "Adreno 6xx", null, "high"],
  ["sd-888plus", "Qualcomm", "Snapdragon 888+", "1× Cortex-X1 + 3× Cortex-A78 + 4× Cortex-A55", "Adreno 660", Q, "Adreno 6xx", null, "high"],
  ["sd-870", "Qualcomm", "Snapdragon 870", "1× Cortex-A77 + 3× Cortex-A77 + 4× Cortex-A55", "Adreno 650", Q, "Adreno 6xx", null, "high"],
  ["sd-865plus", "Qualcomm", "Snapdragon 865+", "1× Cortex-A77 + 3× Cortex-A77 + 4× Cortex-A55", "Adreno 650", Q, "Adreno 6xx", null, "high"],
  ["sd-778g", "Qualcomm", "Snapdragon 778G", "1× Cortex-A78 + 3× Cortex-A78 + 4× Cortex-A55", "Adreno 642L", Q, "Adreno 6xx", null, "mid"],
  ["sd-695", "Qualcomm", "Snapdragon 695", "2× Cortex-A78 + 6× Cortex-A55", "Adreno 619", Q, "Adreno 6xx", null, "entry"],
  ["sd-685", "Qualcomm", "Snapdragon 685", "4× Cortex-A73 + 4× Cortex-A53", "Adreno 610", Q, "Adreno 6xx", null, "entry"],
  ["sd-680", "Qualcomm", "Snapdragon 680", "4× Cortex-A73 + 4× Cortex-A53", "Adreno 610", Q, "Adreno 6xx", null, "entry"],
  ["sd-480plus", "Qualcomm", "Snapdragon 480+", "2× Cortex-A76 + 6× Cortex-A55", "Adreno 619", Q, "Adreno 6xx", null, "entry"],

  // ---- MediaTek Dimensity / Helio ----
  ["dim-9400", "MediaTek", "Dimensity 9400", "1× Cortex-X925 + 3× Cortex-X4 + 4× Cortex-A720", "Immortalis-G925 MC12", M, "Mali 5ª geração", "1.3", "high"],
  ["dim-9300plus", "MediaTek", "Dimensity 9300+", "4× Cortex-X4 + 4× Cortex-A720", "Immortalis-G720 MC12", M, "Mali 5ª geração", "1.3", "high"],
  ["dim-9300", "MediaTek", "Dimensity 9300", "4× Cortex-X4 + 4× Cortex-A720", "Immortalis-G720 MC12", M, "Mali 5ª geração", "1.3", "high"],
  ["dim-9200plus", "MediaTek", "Dimensity 9200+", "1× Cortex-X3 + 3× Cortex-A715 + 4× Cortex-A510", "Immortalis-G715 MC11", M, "Mali 5ª geração", "1.3", "high"],
  ["dim-9200", "MediaTek", "Dimensity 9200", "1× Cortex-X3 + 3× Cortex-A715 + 4× Cortex-A510", "Immortalis-G715 MC11", M, "Mali 5ª geração", "1.3", "high"],
  ["dim-9000plus", "MediaTek", "Dimensity 9000+", "1× Cortex-X2 + 3× Cortex-A710 + 4× Cortex-A510", "Mali-G710 MC10", M, "Mali Valhall", "1.3", "high"],
  ["dim-9000", "MediaTek", "Dimensity 9000", "1× Cortex-X2 + 3× Cortex-A710 + 4× Cortex-A510", "Mali-G710 MC10", M, "Mali Valhall", "1.3", "high"],
  ["dim-8400", "MediaTek", "Dimensity 8400", "8× Cortex-A725", "Mali-G720 MC7", M, "Mali 5ª geração", "1.3", "high"],
  ["dim-8300", "MediaTek", "Dimensity 8300", "4× Cortex-A715 + 4× Cortex-A510", "Mali-G615 MC6", M, "Mali 5ª geração", "1.3", "high"],
  ["dim-8200", "MediaTek", "Dimensity 8200", "1× Cortex-A78 + 3× Cortex-A78 + 4× Cortex-A55", "Mali-G610 MC6", M, "Mali Valhall", "1.3", "high"],
  ["dim-8100", "MediaTek", "Dimensity 8100", "4× Cortex-A78 + 4× Cortex-A55", "Mali-G610 MC6", M, "Mali Valhall", "1.3", "high"],
  ["dim-8020", "MediaTek", "Dimensity 8020", "4× Cortex-A78 + 4× Cortex-A55", "Mali-G77 MC9", M, "Mali Valhall", null, "mid"],
  ["dim-7300", "MediaTek", "Dimensity 7300", "4× Cortex-A78 + 4× Cortex-A55", "Mali-G615 MC2", M, "Mali 5ª geração", null, "mid"],
  ["dim-7200", "MediaTek", "Dimensity 7200", "2× Cortex-A715 + 6× Cortex-A510", "Mali-G610 MC4", M, "Mali Valhall", null, "mid"],
  ["dim-7050", "MediaTek", "Dimensity 7050", "2× Cortex-A78 + 6× Cortex-A55", "Mali-G68 MC4", M, "Mali Valhall", null, "mid"],
  ["dim-7030", "MediaTek", "Dimensity 7030", "2× Cortex-A78 + 6× Cortex-A55", "Mali-G610 MC3", M, "Mali Valhall", null, "mid"],
  ["dim-7020", "MediaTek", "Dimensity 7020", "2× Cortex-A78 + 6× Cortex-A55", "Mali-G68 MC4", M, "Mali Valhall", null, "mid"],
  ["dim-1300", "MediaTek", "Dimensity 1300", "4× Cortex-A78 + 4× Cortex-A55", "Mali-G77 MC9", M, "Mali Valhall", null, "mid"],
  ["dim-1200", "MediaTek", "Dimensity 1200", "1× Cortex-A78 + 3× Cortex-A78 + 4× Cortex-A55", "Mali-G77 MC9", M, "Mali Valhall", null, "mid"],
  ["dim-1080", "MediaTek", "Dimensity 1080", "2× Cortex-A78 + 6× Cortex-A55", "Mali-G68 MC4", M, "Mali Valhall", null, "mid"],
  ["dim-930", "MediaTek", "Dimensity 930", "2× Cortex-A78 + 6× Cortex-A55", "Mali-G68 MC4", M, "Mali Valhall", null, "mid"],
  ["dim-6100plus", "MediaTek", "Dimensity 6100+", "2× Cortex-A76 + 6× Cortex-A55", "Mali-G57 MC2", M, "Mali Valhall", null, "entry"],
  ["dim-6080", "MediaTek", "Dimensity 6080", "2× Cortex-A76 + 6× Cortex-A55", "Mali-G57 MC2", M, "Mali Valhall", null, "entry"],
  ["dim-6020", "MediaTek", "Dimensity 6020", "2× Cortex-A76 + 6× Cortex-A55", "Mali-G57 MC2", M, "Mali Valhall", null, "entry"],
  ["helio-g100", "MediaTek", "Helio G100", "2× Cortex-A76 + 6× Cortex-A55", "Mali-G57 MC2", M, "Mali Valhall", null, "entry"],
  ["helio-g99", "MediaTek", "Helio G99", "2× Cortex-A76 + 6× Cortex-A55", "Mali-G57 MC2", M, "Mali Valhall", null, "entry"],
  ["helio-g96", "MediaTek", "Helio G96", "2× Cortex-A76 + 6× Cortex-A55", "Mali-G57 MC2", M, "Mali Valhall", null, "entry"],
  ["helio-g88", "MediaTek", "Helio G88", "2× Cortex-A75 + 6× Cortex-A55", "Mali-G52 MC2", M, "Mali Bifrost", null, "entry"],
  ["helio-g85", "MediaTek", "Helio G85", "2× Cortex-A75 + 6× Cortex-A55", "Mali-G52 MC2", M, "Mali Bifrost", null, "entry"],
  ["helio-g80", "MediaTek", "Helio G80", "2× Cortex-A75 + 6× Cortex-A55", "Mali-G52 MC2", M, "Mali Bifrost", null, "entry"],
  ["helio-g37", "MediaTek", "Helio G37", "4× Cortex-A53 + 4× Cortex-A53", "PowerVR GE8320", P, "PowerVR GE", null, "entry"],
  ["helio-g36", "MediaTek", "Helio G36", "4× Cortex-A53 + 4× Cortex-A53", "PowerVR GE8320", P, "PowerVR GE", null, "entry"],

  // ---- Samsung Exynos ----
  ["exy-2500", "Samsung", "Exynos 2500", "1× Cortex-X925 + 7× Cortex-A725 + 2× Cortex-A520 (10 núcleos)", "Xclipse 950", X, "Xclipse (AMD RDNA)", "1.3", "high"],
  ["exy-2400", "Samsung", "Exynos 2400", "1× Cortex-X4 + 5× Cortex-A720 + 4× Cortex-A520", "Xclipse 940", X, "Xclipse (AMD RDNA)", "1.3", "high"],
  ["exy-2200", "Samsung", "Exynos 2200", "1× Cortex-X2 + 3× Cortex-A710 + 4× Cortex-A510", "Xclipse 920", X, "Xclipse (AMD RDNA)", "1.3", "high"],
  ["exy-1480", "Samsung", "Exynos 1480", "4× Cortex-A78 + 4× Cortex-A55", "Xclipse 530", X, "Xclipse (AMD RDNA)", null, "mid"],
  ["exy-1380", "Samsung", "Exynos 1380", "4× Cortex-A78 + 4× Cortex-A55", "Mali-G68 MP5", M, "Mali Valhall", null, "mid"],
  ["exy-1280", "Samsung", "Exynos 1280", "2× Cortex-A78 + 6× Cortex-A55", "Mali-G68 MP4", M, "Mali Valhall", null, "entry"],

  // ---- Unisoc ----
  ["unisoc-t616", "Unisoc", "Unisoc T616", "2× Cortex-A75 + 6× Cortex-A55", "Mali-G57 MP1", M, "Mali Valhall", null, "entry"],
  ["unisoc-t612", "Unisoc", "Unisoc T612", "2× Cortex-A75 + 6× Cortex-A55", "Mali-G57 MP1", M, "Mali Valhall", null, "entry"],
  ["unisoc-t606", "Unisoc", "Unisoc T606", "2× Cortex-A75 + 6× Cortex-A55", "Mali-G57 MP1", M, "Mali Valhall", null, "entry"],
];

export const SOCS = ROWS.map(([id, vendor, name, cpu, gpu, gpuVendor, gpuFamily, vulkan, tier]) => ({
  id,
  vendor,
  name,
  cpu,
  gpu,
  gpuVendor,
  gpuFamily,
  vulkan,
  arch: "ARM64-v8a",
  tier,
}));
