import { PreparoTela } from "@/components/Esqueleto";
import { registrarExposicao } from "@/lib/medicao";
import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { CircleMarker, useMap } from "react-leaflet";
import { LocateFixed, Search, X } from "lucide-react";
import { Navegacao } from "./Navegacao";
import { MapaBase, Recentralizar, UBERLANDIA, corDoTema } from "@/components/MapaBase";
import { PinsLugares, SeloMapa } from "./PinsMapa";
import { supabase } from "@/lib/supabase";
import { abertoAgora } from "@/lib/horarios";
import { useSessao } from "@/lib/sessao";
import { usePresencaAmigos } from "@/lib/agora";
import { atendeFiltro, distanciaKm, FILTROS_FIXOS, Lugar, nomesVibes, pedirLocalizacao, useVitrine } from "./dados";
import { CartaoLugarAgora } from "./CartaoLugarAgora";
import { PresentesNoLugar } from "./PresentesNoLugar";
import { useLugaresAoVivo } from "@/components/LivesCartoes";

const semAcento = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * Busca no mapa: nome, tipo, bairro, vibes e o selo do momento (promoção, evento hoje, lotado).
 * Ficam os que batem com mais palavras do que foi digitado (todas, se algum lugar tiver todas; senão, os mais próximos disso).
 */
function resultadoBusca(lugares: Lugar[], termo: string, selos?: Map<string, SeloMapa>): Set<string> | null {
  const palavras = semAcento(termo).split(/\s+/).filter((p) => p.length > 1);
  if (!palavras.length) return null;
  const notas = lugares.map((l) => {
    const texto = semAcento([l.nome, l.categoria?.nome, l.bairro, ...nomesVibes(l), selos?.get(l.id)?.texto].filter(Boolean).join(" "));
    return { id: l.id, nota: palavras.filter((p) => texto.includes(p)).length };
  });
  const melhor = Math.max(0, ...notas.map((n) => n.nota));
  return new Set(melhor ? notas.filter((n) => n.nota === melhor).map((n) => n.id) : []);
}

/**
 * Aproxima o mapa dos lugares encontrados na busca, a cada letra digitada, com movimento suave
 * (afasta ou aproxima até enquadrar todos; com um só, aproxima nele como antes).
 */
function EnquadrarBusca({ pontos }: { pontos: [number, number][] }) {
  const mapa = useMap();
  const chave = pontos.map((p) => p.join(",")).join("|");
  useEffect(() => {
    if (!pontos.length) return;
    if (pontos.length === 1) mapa.flyTo(pontos[0], Math.max(mapa.getZoom(), 15), { duration: 0.5 });
    else mapa.flyToBounds(pontos, { padding: [48, 48], maxZoom: 16, duration: 0.5 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave, mapa]);
  return null;
}

export function Mapa() {
  const { lugares, eventos, carregando: vitrineCarregando } = useVitrine();
  const { sessao } = useSessao();
  const [filtro, setFiltro] = useState("Tudo");
  const [selecionado, setSelecionado] = useState<string | null>(null);
  const [eu, setEu] = useState<[number, number] | null>(null);
  const [aviso, setAviso] = useState("");
  const [navegando, setNavegando] = useState(false);
  const [presentes, setPresentes] = useState<string | null>(null);
  const aoVivo = useLugaresAoVivo();
  // Selos dos pins (promoção agora, evento hoje, lotado), atualizados a cada 5 minutos.
  const [selos, setSelos] = useState<Map<string, SeloMapa>>(new Map());
  useEffect(() => {
    const buscar = () =>
      void supabase.rpc("selos_do_mapa").then(({ data, error }) => {
        if (!error) setSelos(new Map(((data ?? []) as ({ estabelecimento_id: string } & SeloMapa)[]).map((s) => [s.estabelecimento_id, { tipo: s.tipo, texto: s.texto }])));
      });
    buscar();
    const t = window.setInterval(buscar, 5 * 60 * 1000);
    return () => window.clearInterval(t);
  }, []);
  const [busca, setBusca] = useState("");
  const [termo, setTermo] = useState("");
  // O mapa acompanha cada letra digitada (só espera um instante para juntar letras digitadas muito rápido).
  useEffect(() => {
    const t = window.setTimeout(() => setTermo(busca), 90);
    return () => window.clearTimeout(t);
  }, [busca]);

  const comLocal = lugares.filter((l) => l.latitude != null && l.longitude != null);
  const lugar = comLocal.find((l) => l.id === selecionado) ?? null;
  const amigos = usePresencaAmigos(
    comLocal.map((l) => l.id),
    sessao?.user.id ?? "",
  );
  const comAmigos = (id: string) => {
    const a = amigos.get(id);
    return !!a && (a.identificados > 0 || a.anonimos > 0);
  };
  const temAlgumAmigo = comLocal.some((l) => comAmigos(l.id));
  const filtros = useMemo(
    () => [FILTROS_FIXOS[0], ...(temAlgumAmigo ? ["Amigos agora"] : []), ...FILTROS_FIXOS.slice(1), ...[...new Set(lugares.flatMap(nomesVibes))].sort()],
    [lugares, temAlgumAmigo],
  );
  const atende = (l: Lugar) => (filtro === "Amigos agora" ? comAmigos(l.id) : atendeFiltro(l, filtro, eventos, (x) => abertoAgora(x.horarios)));
  const achados = useMemo(() => resultadoBusca(comLocal, termo, selos), [comLocal, termo, selos]);
  const combina = (l: Lugar) => (filtro === "Tudo" || atende(l)) && (!achados || achados.has(l.id));
  const quantos = comLocal.filter(combina).length;
  const pontosBusca = achados ? comLocal.filter(combina).map((l) => [l.latitude!, l.longitude!] as [number, number]) : [];


  const localizar = async () => {
    setAviso("");
    try {
      setEu(await pedirLocalizacao());
    } catch (e) {
      setAviso((e as Error).message);
    }
  };

  return (
    <PreparoTela tipo="mapa" pronto={!vitrineCarregando} sobre>
    <div className="relative h-[calc(100dvh-56px-64px)] min-h-[420px]">
      <MapaBase centro={UBERLANDIA} zoom={13} className="h-full w-full" aoClicar={() => setSelecionado(null)}>
        <Recentralizar centro={eu} zoom={15} />
        {/* Tamanho do pin = pessoas lá agora; fora do filtro fica apagado. */}
        <PinsLugares
          lugares={comLocal}
          amigos={amigos}
          selecionado={selecionado}
          apagado={(l) => (filtro !== "Tudo" || !!achados) && !combina(l)}
          destaque={achados ? combina : undefined}
          aoVivo={aoVivo}
          selos={selos}
          filtrando={filtro !== "Tudo" && !achados}
          aoClicar={(id: string) => {
            setSelecionado(id);
            registrarExposicao("mapa", id, "abriu");
          }}
          aoClicarAmigos={setPresentes}
        />
        <EnquadrarBusca pontos={pontosBusca} />
        {eu && <CircleMarker center={eu} radius={7} pathOptions={{ color: "#fff", weight: 3, fillColor: corDoTema("azul"), fillOpacity: 1 }} />}
      </MapaBase>

      <div className="pointer-events-none absolute inset-x-0 top-0 z-[500] space-y-2 p-3">
        <label className="pointer-events-auto flex h-11 items-center gap-2 rounded-2xl border border-borda bg-superficie px-3 shadow-sm">
          <Search className="h-[18px] w-[18px] shrink-0 text-suave" />
          <input
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar no mapa"
            aria-label="Buscar lugares no mapa"
            enterKeyHint="search"
            onKeyDown={(e) => e.key === "Enter" && (e.currentTarget.blur(), setTermo(busca))}
            className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-suave [&::-webkit-search-cancel-button]:hidden"
          />
          {busca && (
            <button type="button" onClick={() => (setBusca(""), setTermo(""))} className="-mr-1 rounded-full p-1 text-suave" aria-label="Limpar busca">
              <X className="h-4 w-4" />
            </button>
          )}
        </label>
        <div className="pointer-events-auto flex gap-2 overflow-x-auto pb-1 pr-12 [scrollbar-width:none]" role="tablist" aria-label="Filtros do mapa">
          {filtros.map((f) => (
            <button
              key={f}
              role="tab"
              aria-selected={filtro === f}
              onClick={() => setFiltro(f)}
              className={clsx(
                "shrink-0 rounded-full border px-3.5 py-1.5 text-sm shadow-sm transition-colors",
                filtro === f ? "border-marca bg-marca font-medium text-marca-texto" : "border-borda bg-superficie hover:bg-elevado",
              )}
            >
              {f}
            </button>
          ))}
        </div>
        {(filtro !== "Tudo" || achados) && (
          <p className="pointer-events-auto inline-block rounded-md bg-superficie/95 px-2.5 py-1 text-[13px] text-suave shadow-sm">
            {quantos === 0 ? (achados ? "Nenhum lugar encontrado" : "Nenhum lugar com esse filtro") : `${quantos} ${quantos === 1 ? "lugar" : "lugares"} em destaque`}
          </p>
        )}
        {aviso && <p className="cartao pointer-events-auto px-3 py-2 text-sm text-alerta">{aviso}</p>}
      </div>

      <button
        onClick={() => void localizar()}
        className="botao absolute bottom-4 right-4 z-[500] h-11 w-11 px-0 shadow-sm"
        style={lugar ? { bottom: "15.5rem" } : undefined}
        aria-label="Mostrar minha localização"
      >
        <LocateFixed className="h-[18px] w-[18px]" />
      </button>

      {lugar ? (
        <div className="absolute inset-x-3 bottom-3 z-[500]">
          <CartaoLugarAgora
            key={lugar.id}
            lugar={lugar}
            distanciaKm={eu ? distanciaKm(eu, [lugar.latitude!, lugar.longitude!]) : null}
            amigos={amigos.get(lugar.id)}
            fechar={() => setSelecionado(null)}
            comoChegar={() => setNavegando(true)}
            verPresentes={() => setPresentes(lugar.id)}
          />
        </div>
      ) : (
        comLocal.length === 0 && (
          <p className="cartao absolute inset-x-4 bottom-4 z-[500] p-4 text-center text-sm text-suave">
            Os lugares aprovados aparecem aqui assim que marcarem a localização.
          </p>
        )
      )}
      {presentes && (
        <PresentesNoLugar estab={presentes} nome={comLocal.find((l) => l.id === presentes)?.nome ?? ""} fechar={() => setPresentes(null)} />
      )}
      {navegando && lugar && <Navegacao destino={{ nome: lugar.nome, lat: lugar.latitude!, lng: lugar.longitude! }} fechar={() => setNavegando(false)} />}
    </div>
    </PreparoTela>
  );
}
