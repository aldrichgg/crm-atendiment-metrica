import { useEffect } from "react";
import { toast } from "sonner";

const CHECK_EVERY_MS = 5 * 60_000;
const ENTRY_RE = /\/assets\/index-[\w-]+\.js/;

/** Script principal que esta aba carregou (muda a cada deploy, pois o nome tem hash). */
function currentEntry(): string | null {
  const el = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/index-"]');
  return el ? (new URL(el.src).pathname.match(ENTRY_RE)?.[0] ?? null) : null;
}

/**
 * Abas abertas antes de um deploy continuam rodando o código antigo. Verifica de tempos em
 * tempos (e ao voltar para a aba) se há versão nova publicada e oferece recarregar.
 */
export function UpdateChecker() {
  useEffect(() => {
    if (!import.meta.env.PROD) return;
    const mine = currentEntry();
    if (!mine) return;
    let notified = false;

    const check = async () => {
      if (notified || document.visibilityState !== "visible") return;
      try {
        const html = await (await fetch("/", { cache: "no-store" })).text();
        const live = html.match(ENTRY_RE)?.[0];
        if (live && live !== mine) {
          notified = true;
          toast("Nova versão do CRM disponível", {
            id: "new-version",
            description: "Atualize para usar as últimas correções.",
            duration: Infinity,
            action: { label: "Atualizar", onClick: () => window.location.reload() },
          });
        }
      } catch {
        /* sem rede: tenta de novo na próxima verificação */
      }
    };

    const timer = window.setInterval(check, CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  return null;
}
