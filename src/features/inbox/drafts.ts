/** Rascunhos por conversa — sobrevivem à troca de conversa e ao recarregamento da página. */
const KEY = "metrica.drafts";
let cache: Record<string, string> | null = null;

function load(): Record<string, string> {
  if (cache) return cache;
  try {
    cache = JSON.parse(localStorage.getItem(KEY) ?? "{}");
  } catch {
    cache = {};
  }
  return cache!;
}

let timer: ReturnType<typeof setTimeout> | null = null;
function persist() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(cache ?? {}));
    } catch {
      /* ignore */
    }
  }, 300);
}

export const drafts = {
  get: (orgId: string, convId: string) => load()[`${orgId}:${convId}`] ?? "",
  set: (orgId: string, convId: string, text: string) => {
    const d = load();
    if (text) d[`${orgId}:${convId}`] = text;
    else delete d[`${orgId}:${convId}`];
    persist();
  },
};
