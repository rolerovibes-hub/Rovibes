import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import clsx from "clsx";
import { ArrowRight, Ban, CalendarDays, Compass, EyeOff, Flame, Heart, MapPin, MoreVertical, Music2, Navigation, PartyPopper, Sparkles, Star, Store, Users } from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { alternarInteresse, InteresseEvento, interesseEvento } from "@/lib/eventos";
import { dataEvento, EventoParaMim, NOME_TIPO } from "@/lib/eventosPessoa";
import type { Resumo } from "./presenca";
import { EventoResumo, km, Lugar, quando } from "./dados";

/** Cartões de lugares e eventos que entram no meio das publicações do Feed. */
export type Sugestao =
  | { tipo: "perto"; lugar: Lugar; resumo?: Resumo; distancia: number | null; destaque: string | null; pilar?: Pilar; motivo?: string | null }
  | { tipo: "combina"; lugar: Lugar; motivos: string[]; destaque: string | null; distancia: number | null }
  | { tipo: "evento"; evento: EventoResumo }
  | { tipo: "galera"; evento: EventoParaMim };

/** Os 3 pilares do algoritmo: dos seus lugares, novo que combina com você, algo diferente. */
export type Pilar = "conhecido" | "afinidade" | "possibilidade";
const PILAR = {
  conhecido: { titulo: "Dos seus lugares", icone: Heart, selo: "bg-marca/10 text-destaque" },
  afinidade: { titulo: "Combina com você", icone: Sparkles, selo: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400" },
  possibilidade: { titulo: "Que tal algo diferente?", icone: Compass, selo: "bg-amber-500/15 text-amber-700 dark:text-amber-400" },
} as const;

/**
 * Proporção dos pilares no momento (plano do algoritmo):
 * base 40/40/20 · conta nova (até 7 dias) 10/50/40 · sexta e sábado, 18h às 2h, 30/45/25 · segunda a quinta, 9h às 18h, 55/35/10.
 */
export function pesosDosPilares(contaNova: boolean, agora = new Date(), menos?: Set<string>): Record<Pilar, number> {
  const base = pesosBase(contaNova, agora);
  if (!menos?.size) return base;
  // "Ver menos sugestões assim": o pilar escolhido cai para 40% do peso (sem sumir), e os outros se ajustam.
  const ajust = { ...base };
  for (const p of Object.keys(ajust) as Pilar[]) if (menos.has(p)) ajust[p] *= 0.4;
  const total = ajust.conhecido + ajust.afinidade + ajust.possibilidade;
  return { conhecido: ajust.conhecido / total, afinidade: ajust.afinidade / total, possibilidade: ajust.possibilidade / total };
}

function pesosBase(contaNova: boolean, agora: Date): Record<Pilar, number> {
  if (contaNova) return { conhecido: 0.1, afinidade: 0.5, possibilidade: 0.4 };
  const dia = agora.getDay();
  const hora = agora.getHours();
  const noiteDeFimDeSemana = ((dia === 5 || dia === 6) && hora >= 18) || ((dia === 6 || dia === 0) && hora < 2);
  if (noiteDeFimDeSemana) return { conhecido: 0.3, afinidade: 0.45, possibilidade: 0.25 };
  if (dia >= 1 && dia <= 4 && hora >= 9 && hora < 18) return { conhecido: 0.55, afinidade: 0.35, possibilidade: 0.1 };
  return { conhecido: 0.4, afinidade: 0.4, possibilidade: 0.2 };
}

export const chaveSugestao = (s: Sugestao) => (s.tipo === "perto" || s.tipo === "combina" ? `${s.tipo}-${s.lugar.id}` : `${s.tipo}-${s.evento.id}`);

function Cabeca({ icone: Icone, titulo, link, rotulo, comMenu }: { icone: typeof MapPin; titulo: string; link: string; rotulo: string; comMenu?: boolean }) {
  return (
    <div className={clsx("flex items-center gap-2 pb-2.5 pl-3.5 pt-3", comMenu ? "pr-10" : "pr-3.5")}>
      <Icone className="h-[18px] w-[18px] shrink-0 text-destaque" />
      <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{titulo}</span>
      <Link to={link} className="inline-flex shrink-0 items-center gap-1 text-[13px] font-semibold text-destaque">
        {rotulo}
        <ArrowRight className="h-3.5 w-3.5" />
      </Link>
    </div>
  );
}

function Imagem({ src, largura = "w-[118px]" }: { src: string | null; largura?: string }) {
  return src ? (
    <img src={src} alt="" loading="lazy" className={clsx("h-[88px] shrink-0 rounded-xl object-cover", largura)} />
  ) : (
    <span className={clsx("flex h-[88px] shrink-0 items-center justify-center rounded-xl bg-elevado text-suave", largura)}>
      <Store className="h-6 w-6" />
    </span>
  );
}

const rotaPara = (l: Lugar) =>
  l.latitude != null && l.longitude != null
    ? `https://www.google.com/maps/dir/?api=1&destination=${l.latitude},${l.longitude}`
    : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${l.endereco ?? l.nome}, Uberlândia`)}`;

const BOTAO = "flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full text-[13px] font-semibold";

function CartaoLugar({ s, menu }: { s: Extract<Sugestao, { tipo: "perto" | "combina" }>; menu?: MenuSugestao }) {
  const l = s.lugar;
  const [aberto, setAberto] = useState(false);
  const linha = [l.categoria?.nome, l.bairro, s.distancia != null ? km(s.distancia) : null].filter(Boolean).join(" · ");
  const mov = s.tipo === "perto" ? s.resumo?.movimento : null;
  const vibe =
    mov === "cheio" ? "Bombando agora" : mov === "moderado" ? "Movimentado agora" : s.tipo === "perto" && (s.resumo?.pessoas_2h ?? 0) > 0 ? "Tem vibe por aqui" : null;
  const pilar = s.tipo === "perto" && s.pilar ? PILAR[s.pilar] : null;
  const motivo = s.tipo === "perto" ? s.motivo : null;
  return (
    <>
      {pilar ? (
        <div className="relative">
          <Cabeca icone={pilar.icone} titulo={pilar.titulo} link={`/lugar/${l.id}`} rotulo="Ver lugar" comMenu={!!menu} />
          {menu && (
            <>
              <button onClick={() => setAberto((a) => !a)} className="absolute right-1 top-2 rounded-full p-1.5 text-suave hover:bg-elevado" aria-label="Mais opções">
                <MoreVertical className="h-[18px] w-[18px]" />
              </button>
              {aberto && (
                <div className="absolute right-3 top-11 z-20 min-w-[240px] overflow-hidden rounded-xl border border-borda bg-superficie shadow-xl">
                  <button
                    onClick={() => {
                      setAberto(false);
                      menu.aoOcultar();
                    }}
                    className="flex w-full items-center gap-2.5 border-b border-borda px-4 py-3 text-left text-sm hover:bg-elevado"
                  >
                    <Ban className="h-4 w-4 shrink-0" />
                    <span>
                      Não quero ver este lugar
                      <span className="block text-[12px] text-suave">Some das sugestões por 30 dias</span>
                    </span>
                  </button>
                  <button
                    onClick={() => {
                      setAberto(false);
                      menu.aoVerMenos();
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-3 text-left text-sm hover:bg-elevado"
                  >
                    <EyeOff className="h-4 w-4 shrink-0" />
                    <span>
                      Ver menos sugestões assim
                      <span className="block text-[12px] text-suave">Menos "{pilar.titulo}" por 1 semana</span>
                    </span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      ) : s.tipo === "perto" ? (
        <Cabeca icone={MapPin} titulo="Rolês acontecendo perto de você" link="/mapa" rotulo="Ver mapa" />
      ) : (
        <Cabeca icone={Sparkles} titulo="Combina com você" link={`/lugar/${l.id}`} rotulo="Ver lugar" />
      )}
      <Link to={`/lugar/${l.id}`} className="flex gap-3 px-3 pb-3">
        <Imagem src={l.capa_url ?? l.logo_url} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15.5px] font-semibold">{l.nome}</span>
          {linha && <span className="block truncate text-[12.5px] text-suave">{linha}</span>}
          {pilar && motivo && (
            <span className={clsx("mt-1.5 inline-flex max-w-full items-center gap-1 truncate rounded-lg px-2 py-1 text-[12px] font-semibold", pilar.selo)}>
              <pilar.icone className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{motivo}</span>
            </span>
          )}
          {s.destaque && (
            <span className="mt-1 flex items-center gap-1 truncate text-[12.5px] text-destaque">
              <Music2 className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{s.destaque}</span>
            </span>
          )}
          {s.tipo === "combina" && s.motivos[0] && (
            <span className="mt-1 flex items-center gap-1 truncate text-[12.5px] text-destaque">
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{s.motivos.slice(0, 2).join(" · ")}</span>
            </span>
          )}
          {vibe && vibe !== motivo && (
            <span className="mt-1 flex items-center gap-1 text-[12.5px] text-ok">
              <Flame className="h-3.5 w-3.5 shrink-0" />
              {vibe}
            </span>
          )}
        </span>
      </Link>
      <div className="flex gap-2 px-3 pb-3">
        <Link to={`/lugar/${l.id}/role`} className={clsx(BOTAO, "bg-marca text-marca-texto")}>
          <PartyPopper className="h-4 w-4" />
          Marcar rolê
        </Link>
        <a href={rotaPara(l)} target="_blank" rel="noreferrer" className={clsx(BOTAO, "border-[1.5px] border-marca/70 text-destaque")}>
          <Navigation className="h-4 w-4" />
          Como chegar
        </a>
      </div>
    </>
  );
}

function CartaoEvento({ e }: { e: EventoResumo }) {
  const [interesse, setInteresse] = useState<InteresseEvento | null>(null);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    void interesseEvento(e.id).then(setInteresse);
  }, [e.id]);
  const lugar = [e.local_nome ?? e.estabelecimento?.nome, e.estabelecimento?.bairro].filter(Boolean).join(" · ");
  const alternar = async () => {
    if (!interesse || ocupado) return;
    const antes = interesse;
    setOcupado(true);
    setInteresse({ ...interesse, eu: !interesse.eu, total: interesse.total + (interesse.eu ? -1 : 1) });
    try {
      await alternarInteresse(e.id);
      setInteresse(await interesseEvento(e.id));
    } catch {
      setInteresse(antes);
    } finally {
      setOcupado(false);
    }
  };
  return (
    <>
      <Cabeca icone={CalendarDays} titulo="Evento em destaque" link={`/evento/${e.id}`} rotulo="Ver detalhes" />
      <Link to={`/evento/${e.id}`} className="flex gap-3 px-3 pb-3">
        <Imagem src={e.capa_url} largura="w-[140px]" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15.5px] font-semibold">{e.nome}</span>
          <span className="mt-0.5 flex items-center gap-1 text-[12.5px] text-suave">
            <CalendarDays className="h-3.5 w-3.5 shrink-0" />
            {quando(e.inicio)}
          </span>
          {lugar && (
            <span className="flex items-center gap-1 truncate text-[12.5px] text-suave">
              <MapPin className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{lugar}</span>
            </span>
          )}
          {interesse && interesse.total > 0 && (
            <span className="mt-1 flex items-center gap-1.5 text-[12px] text-suave">
              {interesse.amigos.length > 0 && (
                <span className="flex">
                  {interesse.amigos.slice(0, 3).map((a, i) => (
                    <span key={a.id} className={clsx("rounded-full ring-2 ring-superficie", i > 0 && "-ml-2")}>
                      <Avatar nome={a.nome} foto={a.foto_url} tamanho="sm" />
                    </span>
                  ))}
                </span>
              )}
              {interesse.total} com interesse
            </span>
          )}
        </span>
      </Link>
      {interesse && (
        <div className="px-3 pb-3">
          <button
            onClick={() => void alternar()}
            disabled={ocupado}
            aria-pressed={interesse.eu}
            className={clsx(BOTAO, "w-full", interesse.eu ? "border-[1.5px] border-marca bg-marca/10 text-destaque" : "bg-marca text-marca-texto")}
          >
            <Star className={clsx("h-4 w-4", interesse.eu && "fill-current")} />
            {interesse.eu ? "Você tem interesse" : "Tenho interesse"}
          </button>
        </div>
      )}
    </>
  );
}

function CartaoGalera({ e }: { e: EventoParaMim }) {
  return (
    <>
      <Cabeca icone={Users} titulo="A galera vai" link={`/evento-pessoa/${e.id}`} rotulo="Ver rolê" />
      <Link to={`/evento-pessoa/${e.id}`} className="flex gap-3 px-3 pb-3">
        {e.capa_url ? (
          <Imagem src={e.capa_url} />
        ) : (
          <span className="flex h-[88px] w-[118px] shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#6D28D9] to-[#DB2777] text-3xl">{NOME_TIPO[e.tipo]?.emoji}</span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15.5px] font-semibold">{e.titulo}</span>
          <span className="block truncate text-[12.5px] text-suave">
            {dataEvento(e.inicio)}
            {e.bairro ? ` · ${e.bairro}` : ""}
          </span>
          <span className="mt-1.5 flex items-center gap-1.5 text-[12px] text-suave">
            <Avatar nome={e.anfitriao.nome} foto={e.anfitriao.foto_url} tamanho="sm" />
            <span className="truncate">{e.motivo}</span>
          </span>
        </span>
      </Link>
      <div className="px-3 pb-3">
        <Link to={`/evento-pessoa/${e.id}`} className={clsx(BOTAO, "w-full bg-marca text-marca-texto")}>
          <PartyPopper className="h-4 w-4" />
          Marcar rolê
        </Link>
      </div>
    </>
  );
}

export interface MenuSugestao {
  aoOcultar: () => void;
  aoVerMenos: () => void;
}

export function CartaoSugestao({ s, menu }: { s: Sugestao; menu?: MenuSugestao }) {
  // Medição (passo 7): qual lugar foi mostrado e de qual pilar.
  const estab = s.tipo === "perto" || s.tipo === "combina" ? s.lugar.id : s.tipo === "evento" ? s.evento.estabelecimento?.id : null;
  const medir = estab ? `feed_sugestao|${estab}|${s.tipo === "perto" ? s.pilar ?? "" : ""}` : undefined;
  return (
    <li data-medir={medir} className="relative overflow-hidden rounded-[20px] border border-borda/60 bg-superficie">
      {s.tipo === "evento" ? <CartaoEvento e={s.evento} /> : s.tipo === "galera" ? <CartaoGalera e={s.evento} /> : <CartaoLugar s={s} menu={menu} />}
    </li>
  );
}

/**
 * Monta a sequência de cartões: alterna os tipos (perto → evento → combina → galera) sem repetir o mesmo lugar.
 */
export function montarSugestoes(filas: Record<Sugestao["tipo"], Sugestao[]>): Sugestao[] {
  const ordem: Sugestao["tipo"][] = ["perto", "evento", "combina", "galera"];
  const usados = new Set<string>();
  const posicao: Record<string, number> = {};
  const saida: Sugestao[] = [];
  let vazias = 0;
  for (let i = 0; vazias < ordem.length && saida.length < 24; i++) {
    const tipo = ordem[i % ordem.length];
    if (i % ordem.length === 0) vazias = 0;
    const fila = filas[tipo];
    let achou = false;
    while ((posicao[tipo] ?? 0) < fila.length) {
      const s = fila[posicao[tipo] ?? 0];
      posicao[tipo] = (posicao[tipo] ?? 0) + 1;
      const lugarId = s.tipo === "perto" || s.tipo === "combina" ? s.lugar.id : s.tipo === "evento" ? `ev-${s.evento.id}` : `gl-${s.evento.id}`;
      if (usados.has(lugarId)) continue;
      usados.add(lugarId);
      saida.push(s);
      achou = true;
      break;
    }
    if (!achou) vazias++;
  }
  return saida;
}
