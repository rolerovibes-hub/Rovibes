import { useMemo } from "react";
import { Link } from "react-router-dom";
import { Radio } from "lucide-react";
import { Avatar } from "./Avatar";
import { useLivesAgora } from "@/lib/lives";

const SELO = "rounded-[5px] bg-[#e24b4a] px-1.5 text-[10px] font-bold leading-[16px] tracking-wide text-white";

/** Lives no topo do feed, junto dos stories (borda vermelha e selo AO VIVO). */
export function LivesNoFeed() {
  const lives = useLivesAgora();
  return (
    <>
      {lives.map((l) => {
        const nome = l.usuario || l.nome;
        return (
          <li key={l.id} className="shrink-0">
            <Link to={`/live/${l.id}`} className="block h-[150px] w-[92px] rounded-2xl bg-[#e24b4a] p-[2px]" aria-label={`Live de ${nome} no ${l.lugar}`}>
              <span className="relative block h-full w-full overflow-hidden rounded-[14px] bg-elevado">
                {l.foto_url ? (
                  <img src={l.foto_url} alt="" className="h-full w-full object-cover" loading="lazy" />
                ) : (
                  <span className="flex h-full items-center justify-center">
                    <Avatar nome={l.nome} tamanho="lg" />
                  </span>
                )}
                <span className={`absolute left-1.5 top-1.5 ${SELO}`}>AO VIVO</span>
                <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-2 pb-1.5 pt-5 text-left text-white">
                  <span className="block truncate text-[12.5px] font-semibold">{nome}</span>
                  <span className="block truncate text-[11px] text-white/80">{l.lugar}</span>
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </>
  );
}

/** Página do lugar: quem está transmitindo de lá agora. */
export function LivesDoLugar({ estab }: { estab: string }) {
  const lives = useLivesAgora(estab);
  if (!lives.length) return null;
  return (
    <div className="mt-3 rounded-2xl border border-[#e24b4a]/40 bg-[#e24b4a]/[0.06] p-3">
      <p className="flex items-center gap-2 text-[14px] font-semibold">
        <span className={SELO}>AO VIVO</span>
        {lives.length === 1 ? "1 pessoa transmitindo daqui" : `${lives.length} pessoas transmitindo daqui`}
      </p>
      <ul className="mt-2.5 flex gap-3 overflow-x-auto pb-0.5 [scrollbar-width:none]">
        {lives.map((l) => (
          <li key={l.id} className="shrink-0">
            <Link to={`/live/${l.id}`} className="flex w-16 flex-col items-center gap-1 text-center text-[11px]">
              <span className="rounded-[18px] bg-[#e24b4a] p-[2px]">
                <span className="block rounded-[16px] bg-fundo p-[2px]">
                  <Avatar nome={l.nome} foto={l.foto_url} tamanho="lg" quadrado />
                </span>
              </span>
              <span className="flex w-full items-center justify-center gap-0.5 truncate">
                <Radio className="h-3 w-3 shrink-0 text-[#e24b4a]" />
                <span className="truncate">{l.usuario || l.nome}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Lugares com live agora (para o mapa marcar o pin). */
export function useLugaresAoVivo() {
  const lives = useLivesAgora();
  return useMemo(() => new Set(lives.map((l) => l.estabelecimento_id)), [lives]);
}
