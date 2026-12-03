import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { MessageSquare, Moon, Plus, Sun, User } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command";
import { useSession } from "@/app/session";
import { useTheme } from "@/app/theme";
import { NAVIGATION } from "@/config/navigation";
import { repo } from "@/services";
import { formatPhone } from "@/lib/phone";
import { UserAvatar } from "@/components/common/UserAvatar";

export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { ctx, can, profile } = useSession();
  const { setPreference, resolved } = useTheme();
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 200);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => {
    if (!open) setSearch("");
  }, [open]);

  const contacts = useQuery({
    queryKey: ["contacts", ctx.orgId, "palette", debounced],
    queryFn: () => repo.listContacts(ctx, { search: debounced, page: 1, pageSize: 6, sort: { field: "last_interaction_at", dir: "desc" } }),
    enabled: open && debounced.length >= 2 && can("contacts.view"),
  });
  const convs = useQuery({
    queryKey: ["conversations", ctx.orgId, "palette", debounced],
    queryFn: () => repo.listConversations(ctx, { tab: "all", search: debounced }),
    enabled: open && debounced.length >= 2 && can("inbox.view"),
  });

  const go = (to: string) => {
    onOpenChange(false);
    navigate(to);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent hideClose className="max-w-xl overflow-hidden p-0">
        <DialogTitle className="sr-only">Busca global</DialogTitle>
        <Command shouldFilter={false}>
          <CommandInput placeholder="Buscar contatos, conversas, páginas…" value={search} onValueChange={setSearch} />
          <CommandList>
            <CommandEmpty>Nenhum resultado.</CommandEmpty>
            {debounced.length >= 2 && (convs.data?.items.length ?? 0) > 0 && (
              <CommandGroup heading="Conversas">
                {convs.data!.items.slice(0, 5).map((c) => (
                  <CommandItem key={c.id} value={`conv-${c.id}`} onSelect={() => go(`/app/inbox/${c.id}`)}>
                    <MessageSquare />
                    <span className="truncate">{c.contact.name}</span>
                    <span className="ml-auto truncate text-xs text-muted-foreground">{c.last_message_preview.slice(0, 40)}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {debounced.length >= 2 && (contacts.data?.items.length ?? 0) > 0 && (
              <CommandGroup heading="Contatos">
                {contacts.data!.items.map((c) => (
                  <CommandItem key={c.id} value={`ct-${c.id}`} onSelect={() => go(`/app/contacts/${c.id}`)}>
                    <UserAvatar name={c.name} size="xs" />
                    <span className="truncate">{c.name}</span>
                    <span className="ml-auto text-xs text-muted-foreground">{formatPhone(c.phone)}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            <CommandGroup heading="Navegação">
              {NAVIGATION.flatMap((s) => s.items)
                .filter((i) => (!i.permission || can(i.permission)) && (!search || i.label.toLowerCase().includes(search.toLowerCase())))
                .map((i) => (
                  <CommandItem key={i.to} value={i.to} onSelect={() => go(i.to)}>
                    <i.icon />
                    {i.label}
                  </CommandItem>
                ))}
            </CommandGroup>
            <CommandSeparator />
            <CommandGroup heading="Ações">
              {can("contacts.edit") && (
                <CommandItem value="new-contact" onSelect={() => go("/app/contacts?new=1")}>
                  <Plus /> Novo contato
                </CommandItem>
              )}
              <CommandItem value="theme" onSelect={() => { setPreference(resolved === "dark" ? "light" : "dark", profile?.id); onOpenChange(false); }}>
                {resolved === "dark" ? <Sun /> : <Moon />} Alternar tema
              </CommandItem>
              <CommandItem value="profile" onSelect={() => go("/app/settings?tab=preferences")}>
                <User /> Minhas preferências
              </CommandItem>
            </CommandGroup>
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
