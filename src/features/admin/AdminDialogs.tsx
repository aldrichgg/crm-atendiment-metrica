import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { useSession } from "@/app/session";
import { useAction } from "@/hooks/queries";
import { repo, type NewOrganizationInput } from "@/services";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/primitives";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const PLATFORM = [["platform"]];
export const PLAN_LABEL: Record<string, string> = { starter: "Starter", professional: "Professional", enterprise: "Enterprise" };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const slugify = (v: string) =>
  v
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

/** Link de convite com botão de copiar (o projeto não envia e-mail: o link é repassado pelo admin). */
function InviteLink({ link, email, orgName }: { link: string; email: string; orgName: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-2">
      <p className="text-[13px] text-muted-foreground">
        Envie este link para {email}. Ao abrir, a pessoa define a senha e entra como administradora de {orgName}. O link vale por 1 hora.
      </p>
      <div className="flex gap-2">
        <Input readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Link do convite" />
        <Button
          variant="secondary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link);
              setCopied(true);
            } catch {
              toast.error("Não foi possível copiar. Selecione o link e copie manualmente.");
            }
          }}
        >
          {copied ? <Check /> : <Copy />} {copied ? "Copiado" : "Copiar"}
        </Button>
      </div>
    </div>
  );
}

/** Nova organização: cria a organização com o funil padrão e, se informado, convida o administrador. */
export function NewOrganizationDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { ctx } = useSession();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [plan, setPlan] = useState<NewOrganizationInput["plan"]>("starter");
  const [email, setEmail] = useState("");
  const [result, setResult] = useState<{ org: string; link: string | null; added: boolean } | null>(null);

  const reset = () => {
    setName("");
    setSlug("");
    setSlugEdited(false);
    setPlan("starter");
    setEmail("");
    setResult(null);
    onClose();
  };

  const create = useAction(
    async () => {
      const org = await repo.createOrganization(ctx, { name: name.trim(), slug, plan });
      if (!email.trim()) return { org: org.name, link: null, added: false };
      try {
        const inv = await repo.inviteMember({ orgId: org.id, userId: ctx.userId }, { email: email.trim(), role: "org_admin" });
        return { org: org.name, link: inv.invite_link, added: inv.status === "added" };
      } catch {
        toast.error("Organização criada, mas o convite falhou.", { description: "Abra a organização e use “Convidar administrador”." });
        return { org: org.name, link: null, added: false };
      }
    },
    { invalidate: PLATFORM, success: "Organização criada.", onSuccess: (r) => (r.link || r.added ? setResult(r) : reset()) },
  );

  const validEmail = !email.trim() || EMAIL_RE.test(email.trim());
  const valid = name.trim().length >= 2 && /^[a-z0-9-]{2,60}$/.test(slug) && validEmail;

  return (
    <Dialog open={open} onOpenChange={(v) => !v && reset()}>
      <DialogContent className="max-w-md">
        {result ? (
          <>
            <DialogHeader>
              <DialogTitle>{result.org} criada</DialogTitle>
              {result.added && <DialogDescription>{email} já tinha conta e foi adicionado como administrador. Ele entra com a senha que já usa.</DialogDescription>}
            </DialogHeader>
            {result.link && <InviteLink link={result.link} email={email} orgName={result.org} />}
            <DialogFooter>
              <Button onClick={reset}>Concluir</Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Nova organização</DialogTitle>
              <DialogDescription>Cria o ambiente do cliente com o funil de vendas padrão.</DialogDescription>
            </DialogHeader>
            <form
              id="new-org"
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (valid && !create.isPending) create.mutate(undefined);
              }}
            >
              <div className="space-y-1">
                <Label>Nome</Label>
                <Input
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (!slugEdited) setSlug(slugify(e.target.value));
                  }}
                  maxLength={120}
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Identificador</Label>
                  <Input
                    value={slug}
                    onChange={(e) => {
                      setSlugEdited(true);
                      setSlug(slugify(e.target.value));
                    }}
                    placeholder="nome-do-cliente"
                  />
                </div>
                <div className="space-y-1">
                  <Label>Plano</Label>
                  <Select value={plan} onValueChange={(v) => setPlan(v as typeof plan)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(PLAN_LABEL).map(([k, v]) => (
                        <SelectItem key={k} value={k}>
                          {v}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-1">
                <Label>E-mail do administrador (opcional)</Label>
                <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="admin@cliente.com" />
                {!validEmail && <p className="text-[11px] text-danger">E-mail inválido.</p>}
              </div>
            </form>
            <DialogFooter>
              <Button variant="secondary" onClick={reset}>
                Cancelar
              </Button>
              <Button type="submit" form="new-org" disabled={!valid || create.isPending}>
                {create.isPending ? "Criando…" : "Criar organização"}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Convidar o administrador de uma organização existente. */
export function InviteAdminDialog({ org, onClose }: { org: { id: string; name: string } | null; onClose: () => void }) {
  const { ctx } = useSession();
  const [email, setEmail] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const close = () => {
    setEmail("");
    setLink(null);
    onClose();
  };
  const invite = useAction(() => repo.inviteMember({ orgId: org!.id, userId: ctx.userId }, { email: email.trim(), role: "org_admin" }), {
    invalidate: PLATFORM,
    onSuccess: (r) => {
      if (r.invite_link) setLink(r.invite_link);
      else {
        toast.success("Administrador adicionado.", { description: "A conta já existia: ele entra com a senha que já usa." });
        close();
      }
    },
  });
  const valid = EMAIL_RE.test(email.trim());
  return (
    <Dialog open={!!org} onOpenChange={(v) => !v && close()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Convidar administrador</DialogTitle>
          <DialogDescription>{org?.name}</DialogDescription>
        </DialogHeader>
        {link ? (
          <InviteLink link={link} email={email} orgName={org?.name ?? ""} />
        ) : (
          <form
            id="invite-admin"
            onSubmit={(e) => {
              e.preventDefault();
              if (valid && !invite.isPending) invite.mutate(undefined);
            }}
            className="space-y-1"
          >
            <Label>E-mail</Label>
            <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="admin@cliente.com" required />
          </form>
        )}
        <DialogFooter>
          {link ? (
            <Button onClick={close}>Concluir</Button>
          ) : (
            <>
              <Button variant="secondary" onClick={close}>
                Cancelar
              </Button>
              <Button type="submit" form="invite-admin" disabled={!valid || invite.isPending}>
                {invite.isPending ? "Gerando convite…" : "Gerar convite"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Suspender ou reativar a organização inteira. */
export function OrgStatusDialog({ org, onClose }: { org: { id: string; name: string; status: string } | null; onClose: () => void }) {
  const { ctx } = useSession();
  const suspend = org?.status === "active";
  const [confirm, setConfirm] = useState("");
  const close = () => {
    setConfirm("");
    onClose();
  };
  const run = useAction(() => repo.setOrganizationStatus(ctx, org!.id, suspend ? "suspended" : "active"), {
    invalidate: PLATFORM,
    success: suspend ? "Organização suspensa." : "Organização reativada.",
    onSuccess: close,
  });
  const ok = !suspend || confirm.trim() === org?.name;
  return (
    <Dialog open={!!org} onOpenChange={(v) => !v && close()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{suspend ? "Suspender acesso" : "Reativar organização"}</DialogTitle>
          <DialogDescription>
            {suspend
              ? `Todos os usuários de ${org?.name} perdem o acesso ao CRM imediatamente. O atendimento automático do WhatsApp não é afetado.`
              : `Os usuários de ${org?.name} voltam a acessar o CRM.`}
          </DialogDescription>
        </DialogHeader>
        {suspend && (
          <div className="space-y-1">
            <Label>Digite o nome da organização para confirmar</Label>
            <Input value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder={org?.name} />
          </div>
        )}
        <DialogFooter>
          <Button variant="secondary" onClick={close}>
            Cancelar
          </Button>
          <Button variant={suspend ? "danger" : "default"} onClick={() => run.mutate(undefined)} disabled={!ok || run.isPending}>
            {run.isPending ? "Salvando…" : suspend ? "Suspender" : "Reativar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
