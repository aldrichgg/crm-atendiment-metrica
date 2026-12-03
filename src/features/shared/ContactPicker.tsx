import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSession } from "@/app/session";
import { repo } from "@/services";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { UserAvatar } from "@/components/common/UserAvatar";
import { formatPhone } from "@/lib/phone";
import type { Contact } from "@/types/domain";

export function ContactPicker({ open, onOpenChange, onPick, title = "Selecionar contato" }: { open: boolean; onOpenChange: (v: boolean) => void; onPick: (c: Contact) => void; title?: string }) {
  const { ctx } = useSession();
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 200);
    return () => clearTimeout(t);
  }, [search]);
  const q = useQuery({
    queryKey: ["contacts", ctx.orgId, "picker", debounced],
    queryFn: () => repo.listContacts(ctx, { search: debounced, page: 1, pageSize: 8, sort: { field: "last_interaction_at", dir: "desc" } }),
    enabled: open,
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent hideClose className="max-w-md overflow-hidden p-0">
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <Command shouldFilter={false}>
          <CommandInput placeholder={`${title}…`} value={search} onValueChange={setSearch} />
          <CommandList>
            <CommandEmpty>Nenhum contato.</CommandEmpty>
            {q.data?.items.map((c) => (
              <CommandItem
                key={c.id}
                value={c.id}
                onSelect={() => {
                  onPick(c);
                  onOpenChange(false);
                }}
              >
                <UserAvatar name={c.name} size="xs" />
                {c.name}
                <span className="num ml-auto text-xs text-muted-foreground">{formatPhone(c.phone)}</span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
