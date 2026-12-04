import { memo } from "react";
import { AlertCircle, Check, CheckCheck, Clock, CornerUpLeft, Download, FileText, Forward, ImageOff, Loader2, Lock, RotateCw, Sparkles } from "lucide-react";
import { toast } from "sonner";
import type { Message } from "@/types/domain";
import { timeOnly } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Tooltip } from "@/components/ui/primitives";
import { AgentAvatar } from "@/components/common/UserAvatar";
import { errorMessage, useMessageMedia } from "@/hooks/queries";
import { GatewayError } from "@/types/api";
import { AudioPlayer } from "./AudioPlayer";

const URL_RE = /(https?:\/\/[^\s]+)/g;

/** Renderiza texto com links clicáveis. Sem innerHTML — o React escapa todo o conteúdo. */
function RichText({ text }: { text: string }) {
  const parts = text.split(URL_RE);
  return (
    <>
      {parts.map((p, i) =>
        URL_RE.test(p) ? (
          <a key={i} href={p} target="_blank" rel="noopener noreferrer nofollow" className="break-all underline underline-offset-2">
            {p}
          </a>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

export function MessageStatus({ m, light }: { m: Message; light?: boolean }) {
  const base = light ? "text-white/75" : "text-muted-foreground";
  switch (m.status) {
    case "pending":
      return (
        <Tooltip content="Aguardando envio">
          <Clock className={cn("h-3 w-3", base)} aria-label="Aguardando envio" />
        </Tooltip>
      );
    case "sent":
      return (
        <Tooltip content="Enviada">
          <Check className={cn("h-3.5 w-3.5", base)} aria-label="Enviada" />
        </Tooltip>
      );
    case "delivered":
      return (
        <Tooltip content="Entregue">
          <CheckCheck className={cn("h-3.5 w-3.5", base)} aria-label="Entregue" />
        </Tooltip>
      );
    case "read":
      return (
        <Tooltip content="Lida">
          <CheckCheck className={cn("h-3.5 w-3.5", light ? "text-[#7fdcff]" : "text-accent")} aria-label="Lida" />
        </Tooltip>
      );
    case "failed":
      return (
        <Tooltip content={m.error ?? "Falha no envio"}>
          <AlertCircle className="h-3.5 w-3.5 text-danger" aria-label="Falha no envio" />
        </Tooltip>
      );
  }
}

function formatSize(b?: number | null) {
  if (!b) return "";
  return b > 1_000_000 ? `${(b / 1_000_000).toFixed(1)} MB` : `${Math.round(b / 1000)} KB`;
}

function download(url: string, filename?: string | null) {
  const a = document.createElement("a");
  a.href = url;
  a.download = filename ?? "arquivo";
  a.rel = "noopener";
  a.click();
}

/** Mídia que não pôde ser carregada (expirada no WhatsApp, falha de rede…). */
function MediaFallback({ label, loading, onRetry, light, reason }: { label: string; loading: boolean; onRetry?: () => void; light: boolean; reason?: string }) {
  return (
    <div title={reason} className={cn("mb-1 flex w-[260px] max-w-full items-center gap-2 rounded-[8px] p-3 text-xs", light ? "bg-white/15 text-white/85" : "bg-foreground/5 text-muted-foreground")}>
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImageOff className="h-4 w-4" />}
      <span className="flex-1">{loading ? `Carregando ${label}…` : `${label[0]!.toUpperCase()}${label.slice(1)} indisponível`}</span>
      {!loading && onRetry && (
        <button onClick={onRetry} className="inline-flex items-center gap-1 font-medium hover:underline">
          <RotateCw className="h-3 w-3" /> Tentar de novo
        </button>
      )}
    </div>
  );
}

interface Props {
  m: Message;
  quoted?: Message | null;
  grouped?: boolean;
  onReply?: (m: Message) => void;
  onOpenImage?: (src: string) => void;
  onRetry?: (m: Message) => void;
}

export const ChatMessage = memo(function ChatMessage({ m, quoted, grouped, onReply, onOpenImage, onRetry }: Props) {
  const mediaQ = useMessageMedia(m);

  if (m.message_type === "event") {
    return (
      <div className="my-2 flex justify-center px-4">
        <span className="max-w-[80%] rounded-full border border-border bg-surface/90 px-3 py-1 text-center text-[11px] text-muted-foreground">
          {m.content} · {timeOnly(m.created_at)}
        </span>
      </div>
    );
  }

  if (m.message_type === "note") {
    return (
      <div className="my-2 flex justify-end px-4">
        <div className="max-w-[min(560px,85%)] rounded-md border border-dashed border-warning/40 bg-warning/[0.08] px-3 py-2">
          <div className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-warning">
            <Lock className="h-3 w-3" />
            Nota interna · {m.sender_name ?? "Equipe"}
            <span className="font-normal text-muted-foreground">· não enviada ao cliente</span>
          </div>
          <p className="whitespace-pre-wrap text-[13px]">{m.content}</p>
          <div className="mt-1 text-right text-[10px] text-muted-foreground">{timeOnly(m.created_at)}</div>
        </div>
      </div>
    );
  }

  const out = m.direction === "outbound";
  const ai = m.sender_type === "ai";
  // URL pública do provedor (se houver) ou link assinado do bucket privado, gerado sob demanda.
  const media = m.media_url || mediaQ.data?.url || null;
  const mediaLoading = mediaQ.isLoading;
  const retryMedia = () => void mediaQ.refetch();
  // Motivo da falha (passe o mouse): ajuda a diagnosticar, com o código de rastreio do servidor.
  const mediaReason = mediaQ.error
    ? `${errorMessage(mediaQ.error)}${mediaQ.error instanceof GatewayError && mediaQ.error.trace_id ? ` (rastreio ${mediaQ.error.trace_id})` : ""}`
    : undefined;
  const bubble = cn(
    "relative max-w-[min(560px,82%)] rounded-[12px] px-3 py-2 text-[13.5px] leading-relaxed shadow-soft",
    out
      ? ai
        ? "bg-surface-elevated text-foreground ring-gradient-brand rounded-br-[4px]"
        : "bg-primary text-white rounded-br-[4px]"
      : "bg-surface text-foreground border border-border rounded-bl-[4px]",
    m.status === "failed" && "ring-1 ring-danger/50",
    grouped && (out ? "rounded-br-[12px]" : "rounded-bl-[12px]"),
  );
  const light = out && !ai;

  return (
    <div className={cn("group flex items-end gap-2 px-4", out ? "justify-end" : "justify-start", grouped ? "mt-0.5" : "mt-2.5")}>
      {out && onReply && (
        <button onClick={() => onReply(m)} className="mb-2 rounded-full p-1 text-muted-foreground opacity-0 transition hover:bg-surface-elevated group-hover:opacity-100" aria-label="Responder">
          <CornerUpLeft className="h-3.5 w-3.5" />
        </button>
      )}
      <div className={bubble}>
        {!grouped && out && (
          <div className={cn("mb-0.5 flex items-center gap-1 text-[11px] font-semibold", ai ? "text-primary dark:text-[#b48af7]" : "text-white/80")}>
            {ai ? (
              <>
                <AgentAvatar size={13} />
                {m.sender_name ?? "Agente de IA"}
                <Sparkles className="h-3 w-3" />
              </>
            ) : (
              m.sender_name
            )}
          </div>
        )}
        {m.forwarded && (
          <div className={cn("mb-1 flex items-center gap-1 text-[11px] italic", light ? "text-white/70" : "text-muted-foreground")}>
            <Forward className="h-3 w-3" /> Encaminhada
          </div>
        )}
        {quoted && (
          <div className={cn("mb-1.5 rounded-[8px] border-l-2 px-2 py-1 text-xs", light ? "border-white/60 bg-white/10 text-white/85" : "border-accent bg-foreground/[0.04] text-muted-foreground")}>
            <div className="font-semibold">{quoted.direction === "inbound" ? "Cliente" : (quoted.sender_name ?? "Você")}</div>
            <div className="line-clamp-2">{quoted.content || (quoted.message_type === "audio" ? "Mensagem de voz" : quoted.media_filename ?? "Mídia")}</div>
          </div>
        )}

        {m.message_type === "image" &&
          (media ? (
            <button onClick={() => onOpenImage?.(media)} className="mb-1 block overflow-hidden rounded-[8px]" aria-label="Abrir imagem">
              <img src={media} alt={m.media_filename ?? "Imagem"} className="max-h-64 w-full object-cover transition hover:opacity-90" loading="lazy" />
            </button>
          ) : (
            <MediaFallback label="imagem" loading={mediaLoading} onRetry={retryMedia} light={light} reason={mediaReason} />
          ))}
        {m.message_type === "video" &&
          (media ? (
            <video src={media} controls preload="metadata" className="mb-1 max-h-72 w-[320px] max-w-full rounded-[8px] bg-black" />
          ) : (
            <MediaFallback label="vídeo" loading={mediaLoading} onRetry={retryMedia} light={light} reason={mediaReason} />
          ))}
        {m.message_type === "audio" && (
          <>
            <AudioPlayer src={media} duration={m.media_duration_sec} outbound={light} seed={m.id} />
            {!media && !mediaLoading && (
              <button onClick={retryMedia} title={mediaReason} className={cn("mt-0.5 inline-flex items-center gap-1 text-[11px] hover:underline", light ? "text-white/80" : "text-muted-foreground")}>
                <RotateCw className="h-3 w-3" /> Áudio indisponível · tentar de novo
              </button>
            )}
          </>
        )}
        {m.message_type === "document" && (
          <button
            onClick={() => {
              if (media) download(media, m.media_filename);
              else if (mediaLoading) toast.info("Preparando o arquivo…");
              else retryMedia();
            }}
            className={cn("mb-1 flex w-[260px] max-w-full items-center gap-2.5 rounded-[8px] p-2 text-left transition", light ? "bg-white/15 hover:bg-white/20" : "bg-foreground/[0.04] hover:bg-foreground/[0.07]")}
          >
            <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px]", light ? "bg-white/20" : "bg-primary/10 text-primary dark:text-[#b48af7]")}>
              <FileText className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium">{m.media_filename ?? mediaQ.data?.file_name ?? "Documento"}</span>
              <span className={cn("block truncate text-[11px]", light ? "text-white/70" : "text-muted-foreground")}>
                {!media && !mediaLoading && mediaQ.isError
                  ? "Indisponível · toque para tentar de novo"
                  : [m.media_mimetype?.split(";")[0]?.split("/")[1]?.toUpperCase(), formatSize(m.media_size)].filter(Boolean).join(" · ")}
              </span>
            </span>
            {mediaLoading ? <Loader2 className="h-4 w-4 animate-spin opacity-70" /> : <Download className="h-4 w-4 opacity-70" />}
          </button>
        )}

        {m.content && m.message_type !== "audio" && (
          <p className="whitespace-pre-wrap break-words">
            <RichText text={m.content} />
          </p>
        )}

        <div className={cn("mt-0.5 flex items-center justify-end gap-1 text-[10px]", light ? "text-white/70" : "text-muted-foreground")}>
          {timeOnly(m.created_at)}
          {out && <MessageStatus m={m} light={light} />}
        </div>
        {m.status === "failed" && (
          <div className="mt-1 flex items-center gap-2 border-t border-danger/30 pt-1 text-[11px] text-danger">
            <span className={cn("flex-1", light && "text-white")}>{m.error ?? "Não foi possível enviar."}</span>
            {onRetry && (
              <button onClick={() => onRetry(m)} className={cn("inline-flex items-center gap-1 font-medium hover:underline", light && "text-white")}>
                <RotateCw className="h-3 w-3" /> Reenviar
              </button>
            )}
          </div>
        )}
      </div>
      {!out && onReply && (
        <button onClick={() => onReply(m)} className="mb-2 rounded-full p-1 text-muted-foreground opacity-0 transition hover:bg-surface-elevated group-hover:opacity-100" aria-label="Responder">
          <CornerUpLeft className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
});
