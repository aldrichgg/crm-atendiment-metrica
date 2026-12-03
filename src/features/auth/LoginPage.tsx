import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowRight, Eye, EyeOff, Headphones } from "lucide-react";
import { useSession } from "@/app/session";
import { BRAND } from "@/config/brand";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox, Label } from "@/components/ui/primitives";
import { AuthLayout } from "./AuthLayout";

const schema = z.object({
  email: z.string().trim().min(1, "Informe seu e-mail.").email("E-mail inválido."),
  password: z.string().min(1, "Informe sua senha."),
  remember: z.boolean(),
});
type Form = z.infer<typeof schema>;

export function LoginPage() {
  const { status, signIn, org } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<Form>({ resolver: zodResolver(schema), defaultValues: { email: "", password: "", remember: true } });
  const from = (location.state as { from?: string } | null)?.from ?? "/app/inbox";

  if (status === "signed_in") return <Navigate to={org ? from : "/select-organization"} replace />;

  const onSubmit = form.handleSubmit(async (v) => {
    setError(null);
    try {
      await signIn(v.email, v.password, v.remember);
      navigate(from, { replace: true });
    } catch (e) {
      setError((e as Error).message);
    }
  });

  return (
    <AuthLayout>
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Bem-vindo à {BRAND.product}.</h1>
        <p className="text-[13px] text-muted-foreground">Conecte pessoas, inteligência e resultados em um único lugar.</p>
      </div>

      <form onSubmit={onSubmit} className="mt-7 space-y-4" noValidate>
        <div className="space-y-1.5">
          <Label htmlFor="email">E-mail</Label>
          <Input id="email" type="email" autoComplete="email" placeholder="voce@empresa.com" className="h-10" aria-invalid={!!form.formState.errors.email} {...form.register("email")} />
          {form.formState.errors.email && <p className="text-xs text-danger">{form.formState.errors.email.message}</p>}
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">Senha</Label>
            <Link to="/forgot-password" className="text-xs text-primary hover:underline dark:text-[#b48af7]">
              Esqueci minha senha
            </Link>
          </div>
          <div className="relative">
            <Input id="password" type={show ? "text" : "password"} autoComplete="current-password" placeholder="••••••••" className="h-10 pr-10" {...form.register("password")} />
            <button type="button" onClick={() => setShow(!show)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-sm p-1 text-muted-foreground hover:text-foreground" aria-label={show ? "Ocultar senha" : "Exibir senha"}>
              {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          {form.formState.errors.password && <p className="text-xs text-danger">{form.formState.errors.password.message}</p>}
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-[13px] text-muted-foreground">
          <Checkbox checked={form.watch("remember")} onCheckedChange={(v) => form.setValue("remember", v === true)} />
          Manter conectado
        </label>
        {error && <p className="rounded-sm border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger" role="alert">{error}</p>}
        <Button type="submit" variant="brand" size="lg" className="w-full" loading={form.formState.isSubmitting}>
          Acessar <ArrowRight />
        </Button>
      </form>


      <p className="mt-8 flex items-center gap-1.5 text-xs text-muted-foreground">
        <Headphones className="h-3.5 w-3.5" />
        Precisa de ajuda? <span className="text-foreground">{BRAND.site}</span>
      </p>
    </AuthLayout>
  );
}
