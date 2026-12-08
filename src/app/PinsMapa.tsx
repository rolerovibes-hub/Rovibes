import { ComponentProps, useLayoutEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import { Marker, useMapEvents } from "react-leaflet";
import type { Amigos } from "@/lib/agora";
import type { Lugar } from "./dados";

/** Altura do pin conforme as presenças (check-ins válidos agora): proporcional, entre o mínimo e o máximo. */
export const PIN_MIN = 26;
export const PIN_MAX = 64;
const BOLA = 28; // círculo de amigo e quadrado da logo têm o mesmo tamanho

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const iniciais = (nome: string) =>
  nome
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");

export function alturaPin(checkins: number, maximo: number) {
  if (maximo <= 0 || checkins <= 0) return PIN_MIN;
  return Math.round(PIN_MIN + (PIN_MAX - PIN_MIN) * Math.min(1, checkins / maximo));
}

// Posições dos círculos de amigos ao redor do pin (em relação ao topo-centro do pin), do lado esquerdo e em cima.
const POSICOES = [
  { x: -1.05, y: 0.15 },
  { x: -0.75, y: -0.55 },
  { x: -0.05, y: -0.95 },
  { x: -1.35, y: 0.75 },
];

const cacheIcones = new Map<string, L.DivIcon>();

/** Selo do pin (atualização 080): promoção agora › evento hoje › lotado agora. */
export interface SeloMapa {
  tipo: "promocao" | "evento" | "lotado";
  texto: string;
}
const ICONE_SELO: Record<SeloMapa["tipo"], string> = { promocao: "%", evento: "★", lotado: "🔥" };

function montarIcone(l: Lugar, h: number, amigos: Amigos | undefined, opts: { foco: boolean; comNome: boolean; aoVivo?: boolean; selo?: SeloMapa }) {
  const chave = [l.id, l.logo_url, l.nome, h, opts.foco, opts.comNome, opts.aoVivo, opts.selo?.tipo, opts.selo?.texto, amigos?.identificados, amigos?.anonimos, ...(amigos?.pessoas ?? []).map((p) => p.id)].join("|");
  const pronto = cacheIcones.get(chave);
  if (pronto) return pronto;
  if (cacheIcones.size > 800) cacheIcones.clear();
  const icone = criarIcone(l, h, amigos, opts);
  cacheIcones.set(chave, icone);
  return icone;
}

function criarIcone(l: Lugar, h: number, amigos: Amigos | undefined, opts: { foco: boolean; comNome: boolean; aoVivo?: boolean; selo?: SeloMapa }) {
  const w = Math.round(h * 0.75);
  const pessoas = amigos?.pessoas ?? [];
  const extra = (amigos ? amigos.identificados - Math.min(pessoas.length, 3) + amigos.anonimos : 0);
  const bolas: string[] = pessoas.slice(0, 3).map((p) =>
    p.foto_url
      ? `<img loading="lazy" src="${esc(p.foto_url)}" alt="" draggable="false" />`
      : `<span class="pin-inicial">${esc(iniciais(p.nome) || "?")}</span>`,
  );
  if (extra > 0) bolas.push(`<span class="pin-mais">+${extra > 99 ? 99 : extra}</span>`);
  const raio = Math.max(h * 0.55, 30);
  // Mais de 3 amigos no local: 3 fotos sobrepostas em fila acima do pin + "+N" à direita (toque abre a lista).
  const empilhar = (amigos ? amigos.identificados + amigos.anonimos : 0) > 3 && pessoas.length >= 3;
  const PASSO = 17;
  const htmlAmigos = empilhar
    ? bolas
        .map((b, i) => {
          const left = w / 2 - (PASSO * 3 + BOLA) / 2 + i * PASSO;
          const top = -BOLA - 2;
          return `<span class="pin-amigo pin-amigo-fila" style="left:${left.toFixed(0)}px;top:${top}px;z-index:${i === 3 ? 7 : 6 - i}">${b}</span>`;
        })
        .join("")
    : bolas
        .map((b, i) => {
          const p = POSICOES[i];
          const left = w / 2 + p.x * raio - BOLA / 2;
          const top = p.y * raio + h * 0.2 - BOLA / 2;
          return `<span class="pin-amigo" style="left:${left.toFixed(0)}px;top:${top.toFixed(0)}px;animation-delay:${(i * 0.45).toFixed(2)}s">${b}</span>`;
        })
        .join("");
  const logo = l.logo_url ? `<img loading="lazy" src="${esc(l.logo_url)}" alt="" draggable="false" />` : `<span class="pin-inicial">${esc(iniciais(l.nome))}</span>`;
  const selo = opts.selo;
  const nome = opts.comNome
    ? selo
      ? `<span class="pin-nome-col"><span class="pin-nome">${esc(l.nome)}</span><span class="pin-selo pin-selo-${selo.tipo}">${ICONE_SELO[selo.tipo]} ${esc(selo.texto)}</span></span>`
      : `<span class="pin-nome">${esc(l.nome)}</span>`
    : selo
      ? `<span class="pin-selo-icone pin-selo-${selo.tipo}">${ICONE_SELO[selo.tipo]}</span>`
      : "";
  const etiqueta = `<span class="pin-etiqueta" style="left:${w + 2}px;top:${Math.round(h * 0.18 - BOLA / 2)}px"><span class="pin-logo">${logo}</span>${nome}</span>`;
  return L.divIcon({
    className: `pin-rovibes pin-lugar${opts.foco ? " pin-foco" : ""}${opts.aoVivo ? " pin-ao-vivo" : ""}`,
    // pin-corpo: escala e transparência do filtro animadas por CSS (o ícone não é recriado ao trocar de filtro).
    html: `<div class="pin-corpo" style="width:${w}px;height:${h}px"><img loading="lazy" class="pin-marca" src="/marca/rovibes-pin.webp" alt="" width="${w}" height="${h}" draggable="false" />${htmlAmigos}${etiqueta}</div>`,
    iconSize: [w, h],
    iconAnchor: [w / 2, h],
  });
}

/**
 * Pins dos lugares: o tamanho acompanha quantas pessoas estão lá agora (check-ins válidos),
 * com os amigos flutuando em volta e uma etiqueta com a logo e o nome (o nome aparece com mais zoom).
 */
export function PinsLugares({
  lugares,
  amigos,
  selecionado,
  apagado,
  destaque,
  aoVivo,
  selos,
  filtrando,
  aoClicar,
  aoClicarAmigos,
}: {
  /** Selo de cada lugar (promoção, evento hoje, lotado). */
  selos?: Map<string, SeloMapa>;
  lugares: Lugar[];
  amigos: Map<string, Amigos>;
  selecionado: string | null;
  apagado: (l: Lugar) => boolean;
  /** Resultado da busca no mapa: pin um pouco maior e com o nome sempre à mostra. */
  destaque?: (l: Lugar) => boolean;
  /** Lugares com live agora: pin com borda vermelha. */
  aoVivo?: Set<string>;
  /** Filtro de categoria ligado: quem se encaixa fica 20% maior; quem não se encaixa, 20% menor (e apagado). */
  filtrando?: boolean;
  aoClicar: (id: string) => void;
  /** Toque nos círculos de amigos: abre a lista de quem está lá. */
  aoClicarAmigos: (id: string) => void;
}) {
  const [zoom, setZoom] = useState(13);
  useMapEvents({ zoomend: (e) => setZoom(e.target.getZoom()) });
  const comNome = zoom >= 14;
  const maximo = useMemo(() => Math.max(0, ...lugares.map((l) => amigos.get(l.id)?.presentes ?? 0)), [lugares, amigos]);

  return (
    <>
      {lugares.map((l) => {
        const a = amigos.get(l.id);
        const foco = l.id === selecionado;
        const realce = !foco && !!destaque?.(l);
        const fora = apagado(l);
        const h = alturaPin(a?.presentes ?? 0, maximo) + (foco ? 8 : realce ? 6 : 0);
        const icone = montarIcone(l, h, a, { foco, comNome: comNome || foco || realce, aoVivo: !!aoVivo?.has(l.id), selo: selos?.get(l.id) });
        return (
          <PinLugar
            key={l.id}
            escala={filtrando ? (fora ? 0.8 : 1.2) : 1}
            fora={fora}
            position={[l.latitude!, l.longitude!]}
            icon={icone}
            title={l.nome}
            zIndexOffset={foco ? 2000 : realce ? 1500 : Math.round(h * 10) + (filtrando ? (fora ? -1000 : 1000) : 0)}
            bubblingMouseEvents={false}
            eventHandlers={{
              click: (e) => {
                const alvo = (e.originalEvent?.target ?? null) as HTMLElement | null;
                if (alvo?.closest?.(".pin-amigo")) aoClicarAmigos(l.id);
                else aoClicar(l.id);
              },
            }}
          />
        );
      })}
    </>
  );
}

/** Marcador de lugar que anima (cresce/encolhe e esmaece) ao trocar de filtro, sem recriar o ícone. */
function PinLugar({ escala, fora, ...props }: { escala: number; fora: boolean } & ComponentProps<typeof Marker>) {
  const ref = useRef<L.Marker | null>(null);
  useLayoutEffect(() => {
    const el = ref.current?.getElement();
    if (!el) return;
    el.style.setProperty("--escala", String(escala));
    el.classList.toggle("pin-apagado", fora);
  }, [escala, fora, props.icon]);
  return <Marker ref={ref} {...props} />;
}
