import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type ThemePreference = "dark" | "light" | "system";
const KEY = "metrica.theme";

interface ThemeCtx {
  preference: ThemePreference;
  resolved: "dark" | "light";
  setPreference: (p: ThemePreference, userId?: string) => void;
  loadForUser: (userId: string) => void;
}
const Ctx = createContext<ThemeCtx | null>(null);

function read(key: string): ThemePreference | null {
  try {
    const v = localStorage.getItem(key);
    return v === "dark" || v === "light" || v === "system" ? v : null;
  } catch {
    return null;
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPref] = useState<ThemePreference>(() => read(KEY) ?? "dark"); // escuro é o padrão
  const [systemDark, setSystemDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const h = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener("change", h);
    return () => mq.removeEventListener("change", h);
  }, []);

  const resolved = preference === "system" ? (systemDark ? "dark" : "light") : preference;

  useEffect(() => {
    document.documentElement.classList.toggle("dark", resolved === "dark");
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", resolved === "dark" ? "#17141C" : "#F2EFF6");
  }, [resolved]);

  const setPreference = useCallback((p: ThemePreference, userId?: string) => {
    setPref(p);
    try {
      localStorage.setItem(KEY, p);
      // Preferência por usuário (no modo live também persistida em profiles.preferences).
      if (userId) localStorage.setItem(`${KEY}.${userId}`, p);
    } catch {
      /* armazenamento indisponível */
    }
  }, []);

  const loadForUser = useCallback((userId: string) => {
    const p = read(`${KEY}.${userId}`);
    if (p) setPref(p);
  }, []);

  const value = useMemo(() => ({ preference, resolved, setPreference, loadForUser }), [preference, resolved, setPreference, loadForUser]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTheme() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useTheme fora do ThemeProvider");
  return c;
}
