import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { FileText, Image as ImageIcon, Lock, Mic, Paperclip, Send, Smile, Sparkles, Square, Trash2, X, Zap, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { useSession } from "@/app/session";
import { useQuickReplies } from "@/hooks/queries";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/primitives";
import { cn, uid } from "@/lib/utils";
import type { ConversationView, SendMessageInput } from "@/services";
import type { Message, MessageType } from "@/types/domain";
import { drafts } from "./drafts";

const EMOJIS = "😀 😊 😉 😍 🙏 👍 👏 🙌 🤝 💜 💙 ✅ ✨ 🎉 📅 📞 📍 💬 ⏰ 🚀 😅 🤔 😢 👋".split(" ");
const MAX_FILE = 16 * 1024 * 1024;

function applyVariables(text: string, vars: Record<string, string>) {
  return text.replace(/\{\{(\w+)\}\}/g, (_, k: string) => vars[k] ?? `{{${k}}}`);
}

interface Props {
  conversation: ConversationView;
  replyTo: Message | null;
  onClearReply: () => void;
  onSend: (input: Omit<SendMessageInput, "conversation_id">) => Promise<void>;
  onNote: (text: string) => Promise<void>;
  onTakeover: () => void;
  onReopen: () => void;
  takeoverPending?: boolean;
}

export function MessageComposer({ conversation, replyTo, onClearReply, onSend, onNote, onTakeover, onReopen, takeoverPending }: Props) {
  const { ctx, profile, org, can } = useSession();
  const [mode, setMode] = useState<"reply" | "note">("reply");
  const [text, setText] = useState(() => drafts.get(ctx.orgId, conversation.id));
  const [qrIndex, setQrIndex] = useState(0);
  const [recording, setRecording] = useState<{ rec: MediaRecorder; started: number } | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [sending, setSending] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const acceptRef = useRef("*");
  const quick = useQuickReplies();

  // O componente é remontado por conversa (key no pai): cada uma carrega o próprio rascunho.
  useEffect(() => {
    ta.current?.focus();
  }, []);

  useEffect(() => {
    drafts.set(ctx.orgId, conversation.id, text);
  }, [text, conversation.id, ctx.orgId]);

  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = Math.min(el.scrollHeight, 180) + "px";
  }, [text]);

  useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - recording.started) / 1000)), 250);
    return () => clearInterval(t);
  }, [recording]);

  const blockedByAi = mode === "reply" && conversation.handling_mode === "ai";
  const closed = conversation.status === "resolved";
  const canReply = can("inbox.reply");

  const slash = mode === "reply" && text.startsWith("/") && !text.includes(" ");
  const qrMatches = useMemo(() => {
    if (!slash) return [];
    const term = text.slice(1).toLowerCase();
    return (quick.data ?? []).filter((q) => q.shortcut.includes(term) || q.title.toLowerCase().includes(term)).slice(0, 6);
  }, [slash, text, quick.data]);

  const vars = {
    cliente: conversation.contact.name.split(" ")[0]!,
    atendente: profile?.full_name.split(" ")[0] ?? "",
    empresa: org?.name ?? "",
    horario: "de segunda a sexta, das 8h às 18h",
  };

  const pickQuick = (content: string) => {
    setText(applyVariables(content, vars));
    setQrIndex(0);
    ta.current?.focus();
  };

  const submit = async () => {
    const value = text.trim();
    if (!value || sending) return;
    setSending(true);
    try {
      if (mode === "note") {
        await onNote(value);
      } else {
        await onSend({ message_type: "text", content: value, client_message_id: uid(), quoted_message_id: replyTo?.id ?? null });
        onClearReply();
      }
      setText("");
    } catch {
      /* o erro já é exibido pelo chamador; o texto permanece para nova tentativa */
    } finally {
      setSending(false);
      ta.current?.focus();
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (qrMatches.length) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setQrIndex((i) => (i + 1) % qrMatches.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setQrIndex((i) => (i - 1 + qrMatches.length) % qrMatches.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        pickQuick(qrMatches[qrIndex]!.content);
        return;
      }
      if (e.key === "Escape") {
        setText("");
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submit();
    }
  };

  const onFile = async (file?: File | null) => {
    if (!file) return;
    if (file.size > MAX_FILE) {
      toast.error("Arquivo acima de 16 MB.");
      return;
    }
    const type: MessageType = file.type.startsWith("image/") ? "image" : file.type.startsWith("video/") ? "video" : file.type.startsWith("audio/") ? "audio" : "document";
    // No modo live, o arquivo é enviado ao Supabase Storage (bucket privado) antes do envio.
    const url = URL.createObjectURL(file);
    try {
      await onSend({ message_type: type, content: text.trim(), client_message_id: uid(), media: { filename: file.name, mimetype: file.type || "application/octet-stream", size: file.size, url } });
      setText("");
    } catch {
      /* exibido pelo chamador */
    }
  };

  const startRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      toast.error("Gravação de áudio não suportada neste navegador.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const discard = (rec as MediaRecorder & { discard?: boolean }).discard;
        if (discard || !chunks.length) return;
        const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
        const seconds = Math.max(1, Math.round((Date.now() - started) / 1000));
        void onSend({
          message_type: "audio",
          content: "",
          client_message_id: uid(),
          media: { filename: "audio.webm", mimetype: blob.type, size: blob.size, url: URL.createObjectURL(blob), duration_sec: seconds },
        }).catch(() => undefined);
      };
      const started = Date.now();
      rec.start();
      setElapsed(0);
      setRecording({ rec, started });
    } catch {
      toast.error("Permissão de microfone negada.");
    }
  };
  const stopRecording = (discard = false) => {
    if (!recording) return;
    (recording.rec as MediaRecorder & { discard?: boolean }).discard = discard;
    recording.rec.stop();
    setRecording(null);
  };

  if (!canReply) {
    return <div className="border-t border-border px-4 py-3 text-center text-xs text-muted-foreground">Seu perfil tem acesso somente para leitura nesta conversa.</div>;
  }

  return (
    <div className="border-t border-border bg-background p-2.5">
      {closed && (
        <div className="mb-2 flex items-center justify-between gap-3 rounded-sm border border-border bg-surface px-3 py-2 text-xs text-muted-foreground">
          Este atendimento foi finalizado.
          <Button size="xs" variant="secondary" onClick={onReopen}>
            <RotateCcw /> Reabrir atendimento
          </Button>
        </div>
      )}
      {blockedByAi && !closed && (
        <div className="relative mb-2 flex items-center gap-3 overflow-hidden rounded-sm border border-primary/30 bg-primary/[0.07] px-3 py-2">
          <Sparkles className="h-4 w-4 shrink-0 text-primary dark:text-[#b48af7]" />
          <div className="min-w-0 flex-1 text-xs">
            <span className="font-medium">A IA está respondendo esta conversa.</span>
            <span className="text-muted-foreground"> Assuma o atendimento para responder — a IA e os follow-ups automáticos serão pausados.</span>
          </div>
          <Button size="xs" variant="brand" onClick={onTakeover} loading={takeoverPending}>
            Assumir atendimento
          </Button>
        </div>
      )}

      <div className={cn("relative rounded-md border bg-surface transition-colors focus-within:border-primary/50", mode === "note" ? "border-warning/50 bg-warning/[0.05]" : "border-border")}>
        {qrMatches.length > 0 && (
          <div className="absolute bottom-full left-0 right-0 mb-1.5 overflow-hidden rounded-md border border-border bg-surface shadow-pop" role="listbox">
            <div className="flex items-center gap-1.5 border-b border-border px-3 py-1.5 text-[11px] text-muted-foreground">
              <Zap className="h-3 w-3" /> Respostas rápidas · <Kbd>↑</Kbd>
              <Kbd>↓</Kbd> navegar · <Kbd>Enter</Kbd> inserir
            </div>
            {qrMatches.map((q, i) => (
              <button
                key={q.id}
                role="option"
                aria-selected={i === qrIndex}
                onMouseEnter={() => setQrIndex(i)}
                onClick={() => pickQuick(q.content)}
                className={cn("flex w-full items-start gap-3 px-3 py-2 text-left", i === qrIndex && "bg-selected")}
              >
                <span className="rounded-[5px] bg-surface-elevated px-1.5 py-0.5 font-mono text-[11px] text-primary dark:text-[#b48af7]">/{q.shortcut}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium">{q.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">{applyVariables(q.content, vars)}</span>
                </span>
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center gap-1 border-b border-border/60 px-2 pt-1.5">
          {(["reply", "note"] as const).map((m) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              className={cn(
                "-mb-px flex items-center gap-1.5 border-b-2 px-2 pb-1.5 text-xs font-medium transition-colors",
                mode === m ? (m === "note" ? "border-warning text-warning" : "border-primary text-foreground") : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {m === "note" ? <Lock className="h-3 w-3" /> : <Send className="h-3 w-3" />}
              {m === "reply" ? "Responder" : "Nota interna"}
            </button>
          ))}
          <span className="ml-auto hidden pb-1.5 text-[11px] text-muted-foreground sm:block">
            <Kbd>/</Kbd> respostas rápidas · <Kbd>Shift</Kbd>+<Kbd>Enter</Kbd> nova linha
          </span>
        </div>

        {replyTo && mode === "reply" && (
          <div className="mx-2 mt-2 flex items-start gap-2 rounded-[8px] border-l-2 border-accent bg-surface-elevated px-2 py-1.5 text-xs">
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-accent">Respondendo a {replyTo.direction === "inbound" ? conversation.contact.name.split(" ")[0] : (replyTo.sender_name ?? "mensagem")}</div>
              <div className="truncate text-muted-foreground">{replyTo.content || replyTo.media_filename || "Mídia"}</div>
            </div>
            <button onClick={onClearReply} aria-label="Cancelar resposta" className="text-muted-foreground hover:text-foreground">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {recording ? (
          <div className="flex items-center gap-3 px-3 py-3">
            <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-danger" />
            <span className="num text-sm">
              {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}
            </span>
            <span className="text-xs text-muted-foreground">Gravando áudio…</span>
            <div className="ml-auto flex gap-1.5">
              <Button size="icon-sm" variant="ghost" onClick={() => stopRecording(true)} aria-label="Descartar áudio">
                <Trash2 />
              </Button>
              <Button size="icon-sm" onClick={() => stopRecording(false)} aria-label="Enviar áudio">
                <Square className="!size-3" fill="currentColor" />
              </Button>
            </div>
          </div>
        ) : (
          <textarea
            ref={ta}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setQrIndex(0);
            }}
            onKeyDown={onKeyDown}
            disabled={(blockedByAi || closed) && mode === "reply"}
            rows={1}
            placeholder={
              mode === "note"
                ? "Escreva uma nota visível apenas para a equipe…"
                : blockedByAi
                  ? "Assuma o atendimento para responder"
                  : closed
                    ? "Reabra o atendimento para responder"
                    : "Digite sua mensagem…"
            }
            aria-label={mode === "note" ? "Nota interna" : "Mensagem"}
            className="block max-h-[180px] w-full resize-none bg-transparent px-3 py-2.5 text-[13.5px] outline-none placeholder:text-muted-foreground/70 disabled:cursor-not-allowed"
          />
        )}

        <div className="flex items-center gap-0.5 px-1.5 pb-1.5">
          <Popover>
            <PopoverTrigger asChild>
              <Button size="icon-xs" variant="ghost" aria-label="Emojis" disabled={mode === "reply" && (blockedByAi || closed)}>
                <Smile />
              </Button>
            </PopoverTrigger>
            <PopoverContent side="top" align="start" className="grid w-auto grid-cols-8 gap-0.5 p-1.5">
              {EMOJIS.map((e) => (
                <button key={e} onClick={() => setText((t) => t + e)} className="h-8 w-8 rounded-sm text-lg hover:bg-surface-elevated">
                  {e}
                </button>
              ))}
            </PopoverContent>
          </Popover>
          {mode === "reply" && (
            <>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="icon-xs" variant="ghost" aria-label="Anexar" disabled={blockedByAi || closed}>
                    <Paperclip />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent side="top" align="start">
                  <DropdownMenuItem
                    onSelect={() => {
                      acceptRef.current = "image/*,video/*";
                      if (fileRef.current) fileRef.current.accept = acceptRef.current;
                      fileRef.current?.click();
                    }}
                  >
                    <ImageIcon /> Imagem ou vídeo
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => {
                      acceptRef.current = ".pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.zip";
                      if (fileRef.current) fileRef.current.accept = acceptRef.current;
                      fileRef.current?.click();
                    }}
                  >
                    <FileText /> Documento
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <Button size="icon-xs" variant="ghost" aria-label="Respostas rápidas" onClick={() => setText("/")} disabled={blockedByAi || closed}>
                <Zap />
              </Button>
              <Button size="icon-xs" variant="ghost" aria-label="Gravar áudio" onClick={() => void startRecording()} disabled={blockedByAi || closed || !!recording}>
                <Mic />
              </Button>
              <input
                ref={fileRef}
                type="file"
                className="hidden"
                onChange={(e) => {
                  void onFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </>
          )}
          <Button
            size="sm"
            className={cn("ml-auto", mode === "note" && "bg-warning text-white hover:bg-warning/90")}
            onClick={() => void submit()}
            disabled={!text.trim() || (mode === "reply" && (blockedByAi || closed))}
            loading={sending}
          >
            {mode === "note" ? "Salvar nota" : "Enviar"}
            {mode === "reply" && !sending && <Send />}
          </Button>
        </div>
      </div>
    </div>
  );
}
