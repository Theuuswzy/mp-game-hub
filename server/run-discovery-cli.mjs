#!/usr/bin/env node
import { runAutoDiscovery } from "./discovery-engine.mjs";

runAutoDiscovery({ trigger: "cli-cron" })
  .then((res) => {
    if (res.skipped) {
      console.log("[CLI] Ignorado:", res.reason);
      return;
    }
    const s = res.summary;
    console.log(
      `[CLI] Concluído: encontrados=${s.found}, importados=${s.imported}, atualizados=${s.updated}, duplicidades=${s.duplicatesAvoided}, erros=${s.errors.length}`
    );
  })
  .catch((err) => {
    console.error("[CLI] Erro:", err);
    process.exitCode = 1;
  });
