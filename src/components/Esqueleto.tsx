import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { Carregando } from "./Carregando";

/**
 * Carregamento com esqueleto (aprovado): enquanto a tela prepara a estrutura e o conteúdo de verdade,
 * o pin "Carregando a vibe" fica na frente e, atrás de um vidro leve, aparece o formato da tela que vai abrir
 * (blocos cinza com brilho passando, sem conteúdo inventado). A tela só aparece quando está completa.
 */
export type TipoEsqueleto = "feed" | "perfil" | "lugar" | "busca" | "notificacoes" | "mapa";

const B = ({ className, style }: { className?: string; style?: React.CSSProperties }) => <span className={clsx("esq-bloco block", className)} style={style} />;

export function Esqueleto({ tipo }: { tipo: TipoEsqueleto }) {
  if (tipo === "feed")
    return (
      <div className="pb-4" aria-hidden="true">
        <div className="flex gap-2 px-3 pb-3 pt-1.5">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="w-[100px] shrink-0 overflow-hidden rounded-2xl border border-borda/60 bg-superficie pb-2.5">
              <B className="h-[118px] rounded-none" />
              <B className="mx-auto mt-2.5 h-2.5 w-3/5" />
            </div>
          ))}
        </div>
        {[0, 1].map((i) => (
          <div key={i} className="mx-2.5 mb-3 overflow-hidden rounded-[20px] border border-borda/60 bg-superficie">
            <div className="flex items-center gap-3 p-3.5">
              <B className="h-12 w-12 rounded-[14px]" />
              <div className="flex-1">
                <B className="h-3.5 w-1/2" />
                <B className="mt-2 h-2.5 w-1/3" />
              </div>
            </div>
            <B className="h-[300px] rounded-none" />
            <div className="flex gap-2 p-3">
              <B className="h-8 w-16 rounded-full" />
              <B className="h-8 w-16 rounded-full" />
              <B className="h-8 w-16 rounded-full" />
            </div>
          </div>
        ))}
      </div>
    );
  if (tipo === "perfil")
    return (
      <div className="px-4 pt-5" aria-hidden="true">
        <div className="flex flex-col items-center">
          <B className="h-24 w-24 rounded-[26px]" />
          <B className="mt-4 h-4 w-40" />
          <B className="mt-2.5 h-3 w-24" />
          <div className="mt-5 flex gap-8">
            {[0, 1, 2].map((i) => (
              <B key={i} className="h-9 w-14 rounded-[10px]" />
            ))}
          </div>
          <B className="mt-5 h-10 w-full rounded-full" />
        </div>
        <div className="mt-6 grid grid-cols-3 gap-1.5">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <B key={i} className="aspect-[4/5] rounded-[12px]" />
          ))}
        </div>
      </div>
    );
  if (tipo === "lugar")
    return (
      <div aria-hidden="true">
        <B className="h-[300px] rounded-none" />
        <div className="px-4">
          <B className="-mt-12 h-24 w-24 rounded-[26px] ring-4 ring-fundo" />
          <B className="mt-4 h-6 w-2/3" />
          <B className="mt-3 h-3.5 w-1/2" />
          <B className="mt-4 h-3.5 w-4/5" />
          <B className="mt-2.5 h-3.5 w-1/3" />
          <div className="mt-5 flex gap-2.5">
            <B className="h-12 flex-[2] rounded-full" />
            <B className="h-12 flex-1 rounded-full" />
          </div>
          <B className="mt-4 h-20 w-full rounded-2xl" />
        </div>
      </div>
    );
  if (tipo === "busca")
    return (
      <div className="px-4 pt-3" aria-hidden="true">
        <B className="h-11 w-full rounded-full" />
        <div className="mt-3 flex gap-2">
          {[0, 1, 2, 3].map((i) => (
            <B key={i} className="h-8 w-20 rounded-full" />
          ))}
        </div>
        {[0, 1].map((i) => (
          <div key={i} className="mt-4 overflow-hidden rounded-[20px] border border-borda/60 bg-superficie">
            <B className="h-44 rounded-none" />
            <div className="p-3.5">
              <B className="h-4 w-1/2" />
              <B className="mt-2.5 h-3 w-2/3" />
            </div>
          </div>
        ))}
      </div>
    );
  if (tipo === "notificacoes")
    return (
      <div className="px-4 pt-3" aria-hidden="true">
        <div className="flex gap-2">
          {[0, 1, 2, 3].map((i) => (
            <B key={i} className="h-8 w-20 rounded-full" />
          ))}
        </div>
        <B className="mt-5 h-4 w-16" />
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="mt-5 flex items-center gap-4 pl-4">
            <B className="h-14 w-14 rounded-[15px]" />
            <div className="flex-1">
              <B className="h-3.5 w-4/5" />
              <B className="mt-2 h-3 w-1/4" />
            </div>
          </div>
        ))}
      </div>
    );
  // mapa
  return (
    <div className="esq-mapa relative h-[calc(100dvh-8rem)]" aria-hidden="true">
      {[
        [22, 30],
        [60, 22],
        [45, 52],
        [72, 64],
        [30, 72],
      ].map(([x, y], i) => (
        <B key={i} className="absolute h-10 w-8 rounded-[50%_50%_50%_50%/40%_40%_60%_60%]" style={{ left: `${x}%`, top: `${y}%` }} />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// A tela só aparece quando está pronta.
// ---------------------------------------------------------------------------
const Ctx = createContext<((parte: string) => void) | null>(null);

/** Partes de uma tela avisam quando o conteúdo delas chegou (ex.: cabeçalho e grade do Perfil). */
export function useAvisarPronto(parte: string, pronto: boolean) {
  const avisar = useContext(Ctx);
  useEffect(() => {
    if (pronto) avisar?.(parte);
  }, [avisar, parte, pronto]);
}

/**
 * Mostra o esqueleto (com o pin na frente) até a tela estar completa: `pronto` verdadeiro e todas as `partes` avisadas.
 * A tela de verdade já é montada por baixo (invisível) para ir carregando; por segurança, aparece depois de 10 s.
 */
export function PreparoTela({ tipo, pronto = true, partes = [], sobre = false, children }: { tipo: TipoEsqueleto; pronto?: boolean; partes?: string[]; sobre?: boolean; children: ReactNode }) {
  const [avisadas, setAvisadas] = useState<Set<string>>(new Set());
  const [tempoEsgotado, setTempoEsgotado] = useState(false);
  const jaMostrou = useRef(false);
  const avisar = useCallback((p: string) => setAvisadas((s) => (s.has(p) ? s : new Set(s).add(p))), []);
  useEffect(() => {
    const t = window.setTimeout(() => setTempoEsgotado(true), 10000);
    return () => window.clearTimeout(t);
  }, []);
  const completa = tempoEsgotado || jaMostrou.current || (pronto && partes.every((p) => avisadas.has(p)));
  if (completa) jaMostrou.current = true; // depois de aparecer, não volta para o esqueleto (ex.: ao puxar para atualizar)
  // `sobre`: a tela fica no lugar (ex.: o mapa precisa medir o espaço) e o esqueleto cobre por cima.
  if (sobre)
    return (
      <Ctx.Provider value={avisar}>
        <div className="relative">
          {children}
          {!completa && (
            <div className="absolute inset-0 z-[55] overflow-hidden bg-fundo">
              <Carregando esqueleto={tipo} />
            </div>
          )}
        </div>
      </Ctx.Provider>
    );
  return (
    <Ctx.Provider value={avisar}>
      {!completa && <Carregando esqueleto={tipo} />}
      <div className={clsx(!completa && "pointer-events-none fixed left-[-200vw] top-0 w-full opacity-0")} aria-hidden={!completa}>
        {children}
      </div>
    </Ctx.Provider>
  );
}
