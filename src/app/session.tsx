/**
 * Sessão do usuário + organização ativa.
 * Supabase Auth (e-mail/senha). Cadastro público desabilitado — acesso por convite.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { can as roleCan, type Permission } from "@/config/permissions";
import { repo } from "@/services";
import type { Organization, Profile, RoleKey } from "@/types/domain";
import { supabase } from "@/services/live/supabase-client";
import { useTheme } from "./theme";

type OrgWithRole = Organization & { role: RoleKey };

interface SessionState {
  status: "loading" | "signed_out" | "signed_in";
  profile: Profile | null;
  organizations: OrgWithRole[];
  orgId: string | null;
}

interface SessionCtx extends SessionState {
  org: OrgWithRole | null;
  role: RoleKey | undefined;
  ctx: { orgId: string; userId: string };
  can: (p: Permission) => boolean;
  signIn: (email: string, password: string, remember: boolean) => Promise<void>;
  signOut: () => Promise<void>;
  switchOrg: (orgId: string) => void;
  /** Recarrega perfil e organizações (ex.: depois de renomear a organização). */
  refresh: () => Promise<void>;
}

const STORAGE = "metrica.session";
const Ctx = createContext<SessionCtx | null>(null);

function readStored(): { userId: string; orgId: string | null } | null {
  try {
    const raw = localStorage.getItem(STORAGE) ?? sessionStorage.getItem(STORAGE);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
function store(v: { userId: string; orgId: string | null }, remember: boolean) {
  try {
    (remember ? localStorage : sessionStorage).setItem(STORAGE, JSON.stringify(v));
  } catch {
    /* ignore */
  }
}
function patchStored(orgId: string) {
  for (const s of [localStorage, sessionStorage]) {
    try {
      const raw = s.getItem(STORAGE);
      if (raw) s.setItem(STORAGE, JSON.stringify({ ...JSON.parse(raw), orgId }));
    } catch {
      /* ignore */
    }
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const { loadForUser } = useTheme();
  const [state, setState] = useState<SessionState>({ status: "loading", profile: null, organizations: [], orgId: null });

  const hydrate = useCallback(
    async (userId: string, preferredOrg: string | null) => {
      const [profile, organizations] = await Promise.all([repo.getProfile(userId), repo.listMyOrganizations(userId)]);
      const orgId = organizations.find((o) => o.id === preferredOrg)?.id ?? (organizations.length === 1 ? organizations[0]!.id : null);
      loadForUser(userId);
      setState({ status: "signed_in", profile, organizations, orgId });
      return { organizations, orgId };
    },
    [loadForUser],
  );

  useEffect(() => {
    (async () => {
      try {
        const { data } = await supabase().auth.getSession();
        if (data.session) await hydrate(data.session.user.id, readStored()?.orgId ?? null);
        else setState((p) => ({ ...p, status: "signed_out" }));
      } catch {
        setState((p) => ({ ...p, status: "signed_out" }));
      }
    })();
  }, [hydrate]);

  const signIn = useCallback(
    async (email: string, password: string, remember: boolean) => {
      const { data, error } = await supabase().auth.signInWithPassword({ email, password });
      if (error || !data.user) throw new Error("E-mail ou senha inválidos.");
      const userId = data.user.id;
      const { orgId } = await hydrate(userId, readStored()?.orgId ?? null);
      store({ userId, orgId }, remember);
    },
    [hydrate],
  );

  const signOut = useCallback(async () => {
    await supabase().auth.signOut();
    try {
      localStorage.removeItem(STORAGE);
      sessionStorage.removeItem(STORAGE);
    } catch {
      /* ignore */
    }
    qc.clear();
    setState({ status: "signed_out", profile: null, organizations: [], orgId: null });
  }, [qc]);

  const switchOrg = useCallback(
    (orgId: string) => {
      // Limpa o cache para não exibir dados da organização anterior nem por um instante.
      qc.clear();
      patchStored(orgId);
      setState((p) => ({ ...p, orgId }));
    },
    [qc],
  );

  const refresh = useCallback(async () => {
    if (state.profile) await hydrate(state.profile.id, state.orgId);
  }, [hydrate, state.profile, state.orgId]);

  const value = useMemo<SessionCtx>(() => {
    const org = state.organizations.find((o) => o.id === state.orgId) ?? null;
    const role = org?.role;
    return {
      ...state,
      org,
      role,
      ctx: { orgId: state.orgId ?? "", userId: state.profile?.id ?? "" },
      can: (p) => roleCan(role, p),
      signIn,
      signOut,
      switchOrg,
      refresh,
    };
  }, [state, signIn, signOut, switchOrg, refresh]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useSession fora do SessionProvider");
  return c;
}
