import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { ProgressoVideo } from "./ProgressoVideo";
import { tocarComSom, useMudo } from "@/lib/som";
import { liberarMidia, useLiberarAoSair } from "@/lib/midiaLeve";

/** Vídeo de publicação: toca sozinho (mudo) quando aparece na tela e pausa quando sai; toque liga o som (ou abre em tela cheia, com `aoAbrir`). */
export function VideoPost({
  src,
  capa,
  className,
  aoAbrir,
  somNoTopo,
  mudo: mudoFora,
  semBotaoSom,
}: {
  src: string;
  capa?: string | null;
  className?: string;
  aoAbrir?: () => void;
  somNoTopo?: boolean;
  /** Som controlado por fora (botão de som na barra de ações do Feed). */
  mudo?: boolean;
  semBotaoSom?: boolean;
}) {
  const v = useRef<HTMLVideoElement>(null);
  const [mudoGlobal, setMudo] = useMudo();
  // Só baixa algo do vídeo quando ele está perto da tela.
  const [perto, setPerto] = useState(false);
  const mudo = mudoFora ?? mudoGlobal;
  const mudoRef = useRef(mudo);
  mudoRef.current = mudo;
  const naTelaRef = useRef(false);
  // Mudou a escolha de som: aplica no vídeo que está tocando.
  useEffect(() => {
    const el = v.current;
    if (el && naTelaRef.current) tocarComSom(el, mudo);
  }, [mudo]);

  useEffect(() => {
    const el = v.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    let naTela = false;
    const obs = new IntersectionObserver(
      ([e]) => {
        naTela = e.isIntersecting && e.intersectionRatio > 0.6;
        naTelaRef.current = naTela;
        if (naTela) tocarComSom(el, mudoRef.current);
        else el.pause();
      },
      { threshold: [0, 0.6, 1] },
    );
    // Voltou do bloqueio de tela: o vídeo que estava na tela volta a tocar.
    const voltar = () => {
      if (document.visibilityState === "visible" && naTela) tocarComSom(el, mudoRef.current);
    };
    document.addEventListener("visibilitychange", voltar);
    obs.observe(el);
    // Perto da tela: carrega. Longe (mais de uma tela e meia): solta da memória do aparelho.
    const aproximar = new IntersectionObserver(
      ([e]) => {
        setPerto(e.isIntersecting);
        if (!e.isIntersecting) liberarMidia(el);
      },
      { rootMargin: "150% 0px" },
    );
    aproximar.observe(el);
    return () => {
      obs.disconnect();
      aproximar.disconnect();
      document.removeEventListener("visibilitychange", voltar);
    };
  }, []);

  useLiberarAoSair(v);
  // Acabou de carregar e já está na tela: começa a tocar.
  useEffect(() => {
    const el = v.current;
    if (perto && el && naTelaRef.current) tocarComSom(el, mudoRef.current);
  }, [perto]);

  return (
    <div className="relative bg-black">
      <video
        ref={v}
        src={perto ? src : undefined}
        poster={capa ?? undefined}
        muted={mudo}
        loop
        playsInline
        preload={perto ? "metadata" : "none"}
        onClick={() => (aoAbrir ? aoAbrir() : setMudo((m) => !m))}
        className={className ?? "max-h-[520px] w-full object-cover"}
      />
      <ProgressoVideo video={v} className="bottom-0" />
      {!semBotaoSom && (
      <button onClick={() => setMudo((m) => !m)} className={clsx("absolute right-3 z-10 rounded-full bg-black/55 p-2 text-white", somNoTopo ? "top-16" : "bottom-3")} aria-label={mudo ? "Ligar o som" : "Tirar o som"}>
        {mudo ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
      </button>
      )}
    </div>
  );
}
