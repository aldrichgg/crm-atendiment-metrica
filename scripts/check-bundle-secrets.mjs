// Verifica se o bundle de produção (dist/) contém indícios de credenciais privadas.
// Uso: npm run build && npm run check:secrets
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const PATTERNS = [
  [/service_role/i, "Supabase service role"],
  [/SUPABASE_SERVICE_ROLE_KEY/, "variável SUPABASE_SERVICE_ROLE_KEY"],
  [/EVOLUTION_API_KEY/, "variável EVOLUTION_API_KEY"],
  [/N8N_WEBHOOK_SECRET/, "variável N8N_WEBHOOK_SECRET"],
  [/sk-(proj-)?[A-Za-z0-9_-]{20,}/, "chave OpenAI"],
  [/eyJhbGciOi[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]*cm9sZSI6InNlcnZpY2Vfcm9sZS/, "JWT com role service_role"],
];

function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

let failed = false;
for (const file of walk("dist").filter((f) => /\.(js|html|css|map)$/.test(f))) {
  const text = readFileSync(file, "utf8");
  for (const [re, label] of PATTERNS) {
    if (re.test(text)) {
      console.error(`✗ ${label} encontrado em ${file}`);
      failed = true;
    }
  }
}
if (failed) process.exit(1);
console.log("✓ Nenhuma credencial privada encontrada no bundle.");
