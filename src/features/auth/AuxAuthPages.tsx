import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowLeft, ArrowRight, Clock, Lock, MailCheck, ShieldAlert } from "lucide-react";
import { useSession } from "@/app/session";
import { ROLE_LABEL } from "@/config/permissions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/primitives";
import { initialUrlHash, supabase } from "@/services/live/supabase-client";
import { OrgMark } from "@/components/layout/OrganizationSwitcher";
import { AuthLayout } from "./AuthLayout";
import { FullScreenLoader } from "@/components/layout/AppShell";

function Notice({ icon: Icon, title, children, tone = "primary" }: { icon: typeof Lock; title: string; children: React.ReactNode; tone?: "primary" | "warning" | "danger" }) {
  const cls = { primary: "bg-primary/10 text-primary dark:text-[#b48af7]", warning: "bg-warning/10 text-warning", danger: "bg-danger/10 text-danger" }[tone];
  return (
    <div className="space-y-4">
      <span className={`flex h-11 w-11 items-center justify-center rounded-md ${cls}`}>
        <Icon className="h-5 w-5" />
      </span>
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <div className="space-y-4 text-[13px] text-muted-foreground">{children}</div>
    </div>
  );
}

export function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const form = useForm<{ email: string }>({ resolver: zodResolver(z.object({ email: z.string().email("E-mail inválido.") })) });
  const submit = form.handleSubmit(async ({ email }) => {
    await supabase().auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/reset-password` });
    // Resposta idêntica exista ou não a conta — evita enumeração de usuários.
    setSent(true);
  });
  return (
    <AuthLayout>
      {sent ? (
        <Notice icon={MailCheck} title="Verifique seu e-mail">
          <p>Se houver uma conta associada a este endereço, você receberá um link para redefinir a senha.</p>
          <Link to="/login" className="inline-flex items-center gap-1 text-primary hover:underline dark:text-[#b48af7]">
            <ArrowLeft className="h-3.5 w-3.5" /> Voltar ao login
          </Link>
        </Notice>
      ) : (
        <form onSubmit={submit} className="space-y-5" noValidate>
          <div className="space-y-2">
            <h1 className="text-2xl font-semibold tracking-tight">Recuperar senha</h1>
            <p className="text-[13px] text-muted-foreground">Informe o e-mail da sua conta para receber o link de redefinição.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="email">E-mail</Label>
            <Input id="email" type="email" className="h-10" {...form.register("email")} />
            {form.formState.errors.email && <p className="text-xs text-danger">{form.formState.errors.email.message}</p>}
          </div>
          <Button type="submit" variant="brand" size="lg" className="w-full" loading={form.formState.isSubmitting}>
            Enviar link
          </Button>
          <Link to="/login" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-3.5 w-3.5" /> Voltar ao login
          </Link>
        </form>
      )}
    </AuthLayout>
  );
}

const pwSchema = z
  .object({
    password: z.string().min(10, "Mínimo de 10 caracteres.").regex(/[A-Z]/, "Inclua uma letra maiúscula.").regex(/\d/, "Inclua um número."),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "As senhas não coincidem." });

function PasswordForm({ title, description, cta, onDone }: { title: string; description: string; cta: string; onDone: (pw: string) => Promise<void> }) {
  const form = useForm<z.infer<typeof pwSchema>>({ resolver: zodResolver(pwSchema) });
  const [err, setErr] = useState<string | null>(null);
  return (
    <form
      onSubmit={form.handleSubmit(async (v) => {
        try {
          await onDone(v.password);
        } catch (e) {
          setErr((e as Error).message);
        }
      })}
      className="space-y-5"
      noValidate
    >
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="text-[13px] text-muted-foreground">{description}</p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="pw">Nova senha</Label>
        <Input id="pw" type="password" autoComplete="new-password" className="h-10" {...form.register("password")} />
        {form.formState.errors.password && <p className="text-xs text-danger">{form.formState.errors.password.message}</p>}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="pw2">Confirmar senha</Label>
        <Input id="pw2" type="password" autoComplete="new-password" className="h-10" {...form.register("confirm")} />
        {form.formState.errors.confirm && <p className="text-xs text-danger">{form.formState.errors.confirm.message}</p>}
      </div>
      {err && <p className="text-xs text-danger">{err}</p>}
      <Button type="submit" variant="brand" size="lg" className="w-full" loading={form.formState.isSubmitting}>
        {cta}
      </Button>
    </form>
  );
}

type LinkState = "checking" | "ok" | "invalid" | "expired";

/** Lê os métodos de autenticação (amr) do token da sessão atual. */
function sessionAmr(token: string): { method: string; timestamp: number }[] {
  try {
    const part = token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/");
    return (JSON.parse(atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), "="))).amr ?? []) as never;
  } catch {
    return [];
  }
}

const LINK_MAX_AGE_S = 60 * 60;

/**
 * Só permite definir senha numa sessão aberta agora por um link de e-mail (convite ou recuperação).
 * Uma sessão aberta com senha (usuário já logado que abre um link forjado) é recusada.
 */
function useEmailLinkSession(): LinkState {
  const [state, setState] = useState<LinkState>("checking");
  useEffect(() => {
    let alive = true;
    (async () => {
      const hash = new URLSearchParams(initialUrlHash.replace(/^#/, ""));
      if (hash.get("error") || hash.get("error_code")) return alive && setState("expired");
      const { data } = await supabase().auth.getSession();
      const token = data.session?.access_token;
      if (!token) return alive && setState("invalid");
      const link = sessionAmr(token).find((a) => a.method !== "password" && a.method !== "oauth" && a.method !== "totp");
      if (!link) return alive && setState("invalid");
      if (Date.now() / 1000 - link.timestamp > LINK_MAX_AGE_S) return alive && setState("expired");
      if (alive) setState("ok");
    })().catch(() => alive && setState("invalid"));
    return () => {
      alive = false;
    };
  }, []);
  return state;
}

function LinkProblem({ state, kind }: { state: LinkState; kind: "invite" | "reset" }) {
  if (state === "checking") return <p className="text-[13px] text-muted-foreground">Verificando link…</p>;
  const invite = kind === "invite";
  return (
    <Notice icon={ShieldAlert} title={state === "expired" ? "Link expirado" : "Link inválido"} tone="warning">
      <p>
        {invite
          ? "Este convite expirou ou não é válido. Peça ao administrador da sua organização para gerar um novo convite."
          : "Este link de redefinição expirou ou não é válido. Solicite um novo link."}
      </p>
      <Button asChild variant="secondary" className="w-full">
        <Link to={invite ? "/login" : "/forgot-password"}>{invite ? "Ir para o login" : "Solicitar novo link"}</Link>
      </Button>
    </Notice>
  );
}

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const link = useEmailLinkSession();
  return (
    <AuthLayout>
      {link !== "ok" ? (
        <LinkProblem state={link} kind="reset" />
      ) : (
      <PasswordForm
        title="Redefinir senha"
        description="Crie uma nova senha forte para sua conta."
        cta="Salvar nova senha"
        onDone={async (pw) => {
          const { error } = await supabase().auth.updateUser({ password: pw });
          if (error) throw new Error("Link expirado ou inválido. Solicite um novo.");
          navigate("/login");
        }}
      />
      )}
    </AuthLayout>
  );
}

export function AcceptInvitePage() {
  const navigate = useNavigate();
  const link = useEmailLinkSession();
  // Organização e perfil vêm do vínculo real no banco, nunca da URL.
  const { organizations } = useSession();
  const org = organizations.length === 1 ? organizations[0] : null;
  if (link !== "ok") {
    return (
      <AuthLayout>
        <LinkProblem state={link} kind="invite" />
      </AuthLayout>
    );
  }
  return (
    <AuthLayout>
      {org && (
        <div className="mb-6 flex items-center gap-3 rounded-md border border-border bg-surface p-3">
          <OrgMark name={org.name} size={36} />
          <div>
            <p className="text-[13px] font-medium">Convite para {org.name}</p>
            <p className="text-xs text-muted-foreground">Perfil: {ROLE_LABEL[org.role] ?? "Atendente"}</p>
          </div>
        </div>
      )}
      <PasswordForm
        title="Aceitar convite"
        description="Defina sua senha para ativar o acesso. O cadastro na plataforma é feito apenas por convite."
        cta="Ativar acesso"
        onDone={async (pw) => {
          const { error } = await supabase().auth.updateUser({ password: pw });
          if (error) throw new Error("Convite expirado ou inválido.");
          navigate("/select-organization");
        }}
      />
    </AuthLayout>
  );
}

export function SelectOrganizationPage() {
  const { status, organizations, switchOrg, profile, signOut } = useSession();
  const navigate = useNavigate();
  if (status === "loading") return <FullScreenLoader />;
  if (status === "signed_out") return <Navigate to="/login" replace />;
  return (
    <AuthLayout>
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Selecione a organização</h1>
        <p className="text-[13px] text-muted-foreground">
          Olá, {profile?.full_name.split(" ")[0]}. Você tem acesso a {organizations.length} {organizations.length === 1 ? "organização" : "organizações"}.
        </p>
      </div>
      <div className="mt-6 space-y-2">
        {organizations.length === 0 && <p className="text-[13px] text-muted-foreground">Nenhuma organização ativa vinculada à sua conta.</p>}
        {organizations.map((o) => (
          <button
            key={o.id}
            onClick={() => {
              switchOrg(o.id);
              navigate("/app/inbox");
            }}
            className="group flex w-full items-center gap-3 rounded-md border border-border bg-surface p-3 text-left transition-colors hover:border-primary/40 hover:bg-surface-elevated"
          >
            <OrgMark name={o.name} size={36} />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">{o.name}</span>
              <span className="block text-xs text-muted-foreground">{ROLE_LABEL[o.role]}</span>
            </span>
            <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
          </button>
        ))}
        {profile?.is_platform_admin && (
          <Button variant="secondary" className="mt-2 w-full" onClick={() => navigate("/admin/dashboard")}>
            Painel global Metrica IA
          </Button>
        )}
        <Button variant="subtle" className="w-full" onClick={() => void signOut()}>
          Sair
        </Button>
      </div>
    </AuthLayout>
  );
}

export function SessionExpiredPage() {
  return (
    <AuthLayout>
      <Notice icon={Clock} title="Sua sessão expirou" tone="warning">
        <p>Por segurança, sua sessão foi encerrada após um período de inatividade. Entre novamente para continuar.</p>
        <Button asChild variant="brand" className="w-full">
          <Link to="/login">Entrar novamente</Link>
        </Button>
      </Notice>
    </AuthLayout>
  );
}

export function UnauthorizedPage() {
  const [params] = useSearchParams();
  const suspended = params.get("reason") === "suspended";
  return (
    <AuthLayout>
      <Notice icon={ShieldAlert} title={suspended ? "Organização suspensa" : "Acesso não autorizado"} tone="danger">
        <p>{suspended ? "O acesso desta organização está temporariamente suspenso. Entre em contato com a Metrica IA." : "Você não tem permissão para acessar este recurso. Se acredita que isso é um erro, fale com o administrador da sua organização."}</p>
        <Button asChild variant="secondary" className="w-full">
          <Link to="/app/inbox">Voltar ao início</Link>
        </Button>
      </Notice>
    </AuthLayout>
  );
}
