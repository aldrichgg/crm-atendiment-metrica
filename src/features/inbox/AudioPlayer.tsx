import { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { cn } from "@/lib/utils";

function fmt(s: number) {
  if (!isFinite(s)) return "0:00";
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
}

/** Player de áudio integrado com forma de onda estilizada e controle de velocidade. */
export function AudioPlayer({ src, duration, outbound, seed = "x" }: { src: string | null; duration?: number | null; outbound?: boolean; seed?: string }) {
  const ref = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [total, setTotal] = useState(duration ?? 0);
  const [rate, setRate] = useState(1);

  const bars = useMemo(() => {
    let h = 0;
    for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return Array.from({ length: 36 }, (_, i) => 0.25 + (((h >> (i % 16)) ^ (i * 2654435761)) % 100) / 135);
  }, [seed]);

  useEffect(() => {
    const a = ref.current;
    if (!a) return;
    const onTime = () => setTime(a.currentTime);
    const onMeta = () => isFinite(a.duration) && setTotal(a.duration);
    const onEnd = () => {
      setPlaying(false);
      setTime(0);
    };
    a.addEventListener("timeupdate", onTime);
    a.addEventListener("loadedmetadata", onMeta);
    a.addEventListener("ended", onEnd);
    return () => {
      a.removeEventListener("timeupdate", onTime);
      a.removeEventListener("loadedmetadata", onMeta);
      a.removeEventListener("ended", onEnd);
    };
  }, [src]);

  const toggle = () => {
    const a = ref.current;
    if (!a || !src) return;
    if (playing) a.pause();
    else void a.play();
    setPlaying(!playing);
  };
  const progress = total ? time / total : 0;

  return (
    <div className="flex w-[260px] max-w-full items-center gap-2.5 py-0.5">
      {src && <audio ref={ref} src={src} preload="metadata" />}
      <button
        onClick={toggle}
        disabled={!src}
        aria-label={playing ? "Pausar áudio" : "Reproduzir áudio"}
        className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition", outbound ? "bg-white/20 text-white hover:bg-white/30" : "bg-primary text-white hover:bg-primary-hover", !src && "opacity-50")}
      >
        {playing ? <Pause className="h-3.5 w-3.5" fill="currentColor" /> : <Play className="ml-0.5 h-3.5 w-3.5" fill="currentColor" />}
      </button>
      <div className="min-w-0 flex-1">
        <div
          className="flex h-7 cursor-pointer items-center gap-[2px]"
          onClick={(e) => {
            const a = ref.current;
            if (!a || !total) return;
            const r = e.currentTarget.getBoundingClientRect();
            a.currentTime = ((e.clientX - r.left) / r.width) * total;
          }}
        >
          {bars.map((h, i) => (
            <span
              key={i}
              className={cn("w-[3px] rounded-full transition-colors", i / bars.length <= progress ? (outbound ? "bg-white" : "bg-primary dark:bg-[#b48af7]") : outbound ? "bg-white/35" : "bg-muted-foreground/35")}
              style={{ height: `${Math.min(1, h) * 100}%` }}
            />
          ))}
        </div>
        <div className={cn("num flex justify-between text-[10px]", outbound ? "text-white/70" : "text-muted-foreground")}>
          <span>{fmt(playing || time ? time : total)}</span>
          <button
            onClick={() => {
              const next = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1;
              setRate(next);
              if (ref.current) ref.current.playbackRate = next;
            }}
            className="font-semibold"
            aria-label="Velocidade de reprodução"
          >
            {rate}x
          </button>
        </div>
      </div>
    </div>
  );
}
