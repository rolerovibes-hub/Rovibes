import { PreparoTela } from "@/components/Esqueleto";
import { useEffect, useMemo, useRef, useState } from "react";
import { BotaoRole } from "@/components/BotaoRole";
import { Link, useNavigate } from "react-router-dom";
import clsx from "clsx";
import { Bookmark, CalendarDays, Clock, Lock, Search, Store, User, X } from "lucide-react";
import { registrarSinal } from "@/lib/sinais";
import { Avatar } from "@/components/Avatar";
import { supabase } from "@/lib/supabase";
import { PessoaResumo } from "@/lib/pessoas";
import { Carregando } from "@/components/Carregando";
import { MedidorMovimento } from "@/components/Marca";
import { useResumos } from "./presenca";
import { NotaCompacta } from "./Avaliacoes";
import { abertoAgora, resumoHorario } from "@/lib/horarios";
import { distanciaKm, ehHoje, km, Lugar, nomesVibes, pedirLocalizacao, quando, useVitrine } from "./dados";
import { useSessao } from "@/lib/sessao";
import { usePresencaAmigos } from "@/lib/agora";

const sem = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** Sugestões e filtros quando o campo de busca está vazio. */
function Explorar() {
  const { lugares, eventos, carregando, erro } = useVitrine();
  const { resumos } = useResumos(null);
  const [filtro, setFiltro] = useState("Tudo");
  const busca = "";
  const [eu, setEu] = useState<[number, number] | null>(null);
  const [avisoLocal, setAvisoLocal] = useState("");
  const { sessao } = useSessao();
  const navegar = useNavigate();
  const amigos = usePresencaAmigos(
    lugares.slice(0, 300).map((l) => l.id),
    sessao?.user.id ?? "",
  );
  const comAmigos = (id: string) => {
    const a = amigos.get(id);
    return !!a && (a.identificados > 0 || a.anonimos > 0);
  };
  const temAlgumAmigo = lugares.some((l) => comAmigos(l.id));
  const [salvos, setSalvos] = useState<Set<string>>(new Set());
  const eu_id = sessao?.user.id ?? "";
  useEffect(() => {
    if (!eu_id) return;
    void supabase
      .from("salvos")
      .select("estabelecimento_id")
      .eq("usuario_id", eu_id)
      .then(({ data }) => setSalvos(new Set(((data ?? []) as { estabelecimento_id: string }[]).map((x) => x.estabelecimento_id))));
  }, [eu_id]);
  const salvar = async (lugar: string) => {
    if (!eu_id) return;
    const tinha = salvos.has(lugar);
    const trocar = () =>
      setSalvos((s) => {
        const n = new Set(s);
        if (n.has(lugar)) n.delete(lugar);
        else n.add(lugar);
        return n;
      });
    trocar();
    const { error } = tinha
      ? await supabase.from("salvos").delete().eq("usuario_id", eu_id).eq("estabelecimento_id", lugar)
      : await supabase.from("salvos").insert({ estabelecimento_id: lugar });
    if (error) trocar();
    else if (!tinha) registrarSinal(lugar, "salvou");
  };

  // Filtros: fixos + as vibes que existem nos lugares.
  const filtros = useMemo(() => {
    const vibes = new Set(lugares.flatMap(nomesVibes));
    return ["Tudo", ...(temAlgumAmigo ? ["Amigos agora"] : []), "Perto de mim", "Aberto agora", "Eventos hoje", ...[...vibes].sort()];
  }, [lugares, temAlgumAmigo]);

  const escolher = async (f: string) => {
    setFiltro(f);
    setAvisoLocal("");
    if (f === "Perto de mim" && !eu) {
      try {
        setEu(await pedirLocalizacao());
      } catch (e) {
        setAvisoLocal((e as Error).message);
      }
    }
  };

  const distancia = (l: Lugar) => (eu && l.latitude != null && l.longitude != null ? distanciaKm(eu, [l.latitude, l.longitude]) : null);

  const visiveis = useMemo(() => {
    const t = sem(busca.trim());
    let lista = lugares.filter(
      (l) => !t || sem(`${l.nome} ${l.bairro ?? ""} ${l.categoria?.nome ?? ""} ${nomesVibes(l).join(" ")}`).includes(t),
    );
    if (filtro === "Amigos agora") lista = lista.filter((l) => comAmigos(l.id));
    else if (filtro === "Aberto agora") lista = lista.filter((l) => abertoAgora(l.horarios));
    else if (filtro === "Eventos hoje") {
      const comEvento = new Set(eventos.filter((e) => ehHoje(e.inicio)).map((e) => e.estabelecimento?.id));
      lista = lista.filter((l) => comEvento.has(l.id));
    } else if (!["Tudo", "Perto de mim"].includes(filtro)) lista = lista.filter((l) => nomesVibes(l).includes(filtro));
    if (filtro === "Perto de mim" && eu) {
      lista = [...lista].sort((a, b) => (distancia(a) ?? 9e9) - (distancia(b) ?? 9e9));
    }
    return lista;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lugares, eventos, filtro, busca, eu, amigos]);

  const eventosVisiveis = useMemo(() => {
    const t = sem(busca.trim());
    return eventos
      .filter((e) => !t || sem(`${e.nome} ${e.estabelecimento?.nome ?? ""}`).includes(t))
      .filter((e) => filtro !== "Eventos hoje" || ehHoje(e.inicio));
  }, [eventos, busca, filtro]);

  return (
    <div className="space-y-7">
      <div className="flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]" role="tablist" aria-label="Filtros">
        {filtros.map((f) => (
          <button
            key={f}
            role="tab"
            aria-selected={filtro === f}
            onClick={() => void escolher(f)}
            className={clsx(
              "shrink-0 rounded-full border px-3.5 py-1.5 text-sm transition-colors",
              filtro === f ? "border-marca bg-marca font-medium text-marca-texto" : "border-borda bg-superficie hover:bg-elevado",
            )}
          >
            {f}
          </button>
        ))}
      </div>
      {avisoLocal && <p className="px-4 text-sm text-alerta">{avisoLocal}</p>}

      {carregando ? (
        <Carregando compacto />
      ) : erro ? (
        <p className="px-4 text-sm text-perigo">Não foi possível carregar agora. Verifique a conexão e tente de novo.</p>
      ) : (
        <>
          {eventosVisiveis.length > 0 && (
            <section>
              <h2 className="mb-3 px-4 font-semibold">Próximos eventos</h2>
              <ul className="flex gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
                {eventosVisiveis.map((e) => (
                  <li key={e.id} className="w-60 shrink-0">
                    <Link to={`/evento/${e.id}`} className="cartao block overflow-hidden hover:bg-elevado">
                      {e.capa_url ? (
                        <img src={e.capa_url} alt="" className="h-28 w-full object-cover" loading="lazy" />
                      ) : (
                        <div className="flex h-28 items-center justify-center bg-elevado text-suave" aria-hidden="true">
                          <CalendarDays className="h-6 w-6" />
                        </div>
                      )}
                      <div className="p-3.5">
                        <p className={clsx("text-[13px] font-medium", ehHoje(e.inicio) ? "text-magenta" : "text-destaque")}>{quando(e.inicio)}</p>
                        <h3 className="mt-0.5 truncate font-semibold">{e.nome}</h3>
                        <p className="truncate text-[13px] text-suave">{e.estabelecimento?.nome}</p>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="px-4">
            <div className="mb-3 flex items-baseline justify-between">
              <h2 className="font-semibold">Lugares</h2>
              <span className="text-[13px] text-suave">Uberlândia</span>
            </div>
            {visiveis.length === 0 ? (
              <div className="cartao px-6 py-12 text-center">
                <Store className="mx-auto h-7 w-7 text-suave" />
                <p className="mt-3 font-medium">{lugares.length === 0 ? "Os primeiros lugares estão chegando" : "Nada com esse filtro"}</p>
                <p className="mt-1 text-sm text-suave">
                  {lugares.length === 0 ? "Assim que os estabelecimentos forem aprovados, eles aparecem aqui." : "Tente outro filtro ou outra busca."}
                </p>
              </div>
            ) : (
              <ul className="space-y-3.5">
                {visiveis.map((l) => {
                  const d = distancia(l);
                  const horario = resumoHorario(l.horarios);
                  const aberto = abertoAgora(l.horarios);
                  const r = resumos.get(l.id);
                  const vibes = nomesVibes(l);
                  const am = amigos.get(l.id);
                  const evento = eventos.find((e) => e.estabelecimento?.id === l.id && ehHoje(e.inicio));
                  return (
                    <li key={l.id} data-medir={`descobrir|${l.id}|`} className="overflow-hidden rounded-[20px] border border-borda bg-superficie">
                      <div className="relative">
                      <Link to={`/lugar/${l.id}`} className="relative block h-[178px] bg-gradient-to-br from-[#4c1d95] to-[#be185d]">
                        {l.capa_url && <img src={l.capa_url} alt="" className="absolute inset-0 h-full w-full object-cover" loading="lazy" />}
                        <span className="absolute inset-0 bg-[linear-gradient(180deg,rgb(0_0_0/0.25),transparent_35%,transparent_45%,rgb(0_0_0/0.8))]" />
                        {horario && (
                          <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-black/55 px-2.5 py-1 text-[12px] font-semibold text-white backdrop-blur">
                            <span className={clsx("h-[7px] w-[7px] rounded-full", aberto ? "bg-emerald-400" : "bg-gray-400")} />
                            {horario}
                          </span>
                        )}
                        <span className="absolute inset-x-3 bottom-3 flex items-center gap-2.5 text-white">
                          {(l.logo_url || l.capa_url) && <img src={l.logo_url ?? l.capa_url!} alt="" className="h-[42px] w-[42px] shrink-0 rounded-xl border-2 border-white/85 object-cover" loading="lazy" />}
                          <span className="min-w-0">
                            <b className="block truncate text-[18px] font-bold leading-tight">{l.nome}</b>
                            <span className="block truncate text-[12.5px] text-white/85">
                              {[l.categoria?.nome, l.bairro, l.faixa_preco ? "$".repeat(l.faixa_preco) : null, d != null ? km(d) : null].filter(Boolean).join(" · ")}
                            </span>
                          </span>
                        </span>
                      </Link>
                      <button
                        onClick={() => void salvar(l.id)}
                        className={clsx(
                          "absolute right-3 top-3 flex h-[34px] w-[34px] items-center justify-center rounded-[11px] backdrop-blur",
                          salvos.has(l.id) ? "bg-marca text-marca-texto" : "bg-black/45 text-white",
                        )}
                        aria-label={salvos.has(l.id) ? "Tirar dos salvos" : "Salvar lugar"}
                        aria-pressed={salvos.has(l.id)}
                      >
                        <Bookmark className={clsx("h-[17px] w-[17px]", salvos.has(l.id) && "fill-current")} />
                      </button>
                      </div>
                      <div className="px-3.5 pb-3 pt-2.5">
                        {(r?.nota || r?.movimento) && (
                          <div className="flex items-center gap-3">
                            <NotaCompacta nota={r?.nota ?? null} total={r?.avaliacoes ?? 0} />
                            {r?.movimento && <MedidorMovimento nivel={r.movimento} />}
                          </div>
                        )}
                        {vibes.length > 0 && (
                          <div className={clsx("flex flex-wrap gap-1.5", (r?.nota || r?.movimento) && "mt-2")}>
                            {vibes.slice(0, 3).map((v) => (
                              <span key={v} className="rounded-lg bg-elevado px-2 py-1 text-[12px] font-medium text-suave">
                                {v}
                              </span>
                            ))}
                            {vibes.length > 3 && <span className="px-1 py-1 text-[12px] text-suave">+{vibes.length - 3}</span>}
                          </div>
                        )}
                        <div className="mt-2.5 flex items-center gap-2 border-t border-borda pt-2.5">
                          <div className="min-w-0 flex-1">
                            {comAmigos(l.id) && am ? (
                              <span className="flex items-center gap-2 text-[12.5px] text-suave">
                                {am.pessoas.length > 0 && (
                                  <span className="flex shrink-0">
                                    {am.pessoas.slice(0, 3).map((p, n) => (
                                      <span key={p.id} className={clsx("h-6 w-6 overflow-hidden rounded-lg border-2 border-superficie bg-elevado", n > 0 && "-ml-1.5")}>
                                        {p.foto_url && <img src={p.foto_url} alt="" className="h-full w-full object-cover" />}
                                      </span>
                                    ))}
                                  </span>
                                )}
                                <span className="truncate">
                                  {am.pessoas[0]
                                    ? `${am.pessoas[0].nome.split(" ")[0]}${am.identificados + am.anonimos > 1 ? ` e +${am.identificados + am.anonimos - 1}` : ""} lá agora`
                                    : `${am.anonimos} que você segue lá`}
                                </span>
                              </span>
                            ) : evento ? (
                              <Link to={`/evento/${evento.id}`} className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-magenta">
                                <CalendarDays className="h-3.5 w-3.5" />
                                Evento hoje · {new Date(evento.inicio).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }).replace(":00", "h")}
                              </Link>
                            ) : null}
                          </div>
                          <BotaoRole
                            lugar={l}
                            className="inline-flex shrink-0 items-center gap-1.5 rounded-[11px] bg-destaque-suave px-3 py-1.5 text-[13px] font-semibold text-destaque"
                          />
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}

interface Resultado {
  tipo: "lugar" | "evento" | "pessoa";
  id: string;
  titulo: string;
  subtitulo: string | null;
  imagem: string | null;
  chave: string;
  distancia_m: number | null;
  pontos: number;
  extra: { inicio?: string; privado?: boolean; sigo?: string | null };
}

const TIPOS: { id: Resultado["tipo"]; nome: string }[] = [
  { id: "lugar", nome: "Lugares" },
  { id: "evento", nome: "Eventos" },
  { id: "pessoa", nome: "Pessoas" },
];
const CHAVE_RECENTES = "rovibes:buscas";
const lerRecentes = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(CHAVE_RECENTES) ?? "[]") as string[];
  } catch {
    return [];
  }
};
const guardarRecentes = (l: string[]) => {
  try {
    localStorage.setItem(CHAVE_RECENTES, JSON.stringify(l.slice(0, 8)));
  } catch {
    /* sem armazenamento: segue sem recentes */
  }
};
const linkDe = (r: Resultado) => (r.tipo === "lugar" ? `/lugar/${r.id}` : r.tipo === "evento" ? `/evento/${r.id}` : `/p/${r.chave}`);

function LinhaResultado({ r, aoAbrir }: { r: Resultado; aoAbrir: () => void }) {
  const redondo = r.tipo === "pessoa";
  return (
    <Link to={linkDe(r)} onClick={aoAbrir} className="flex items-center gap-3 px-4 py-2.5 hover:bg-elevado">
      {r.tipo === "pessoa" ? (
        <Avatar nome={r.titulo} foto={r.imagem} />
      ) : r.imagem ? (
        <img src={r.imagem} alt="" className={clsx("h-11 w-11 shrink-0 object-cover", redondo ? "rounded-full" : "rounded-lg")} loading="lazy" />
      ) : (
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-elevado text-suave">
          {r.tipo === "evento" ? <CalendarDays className="h-5 w-5" /> : <Store className="h-5 w-5" />}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 truncate font-medium">
          {r.titulo}
          {r.extra.privado && <Lock className="h-3.5 w-3.5 shrink-0 text-suave" aria-label="Perfil privado" />}
        </span>
        <span className="block truncate text-[13px] text-suave">
          {r.tipo === "evento" && r.extra.inicio ? `${quando(r.extra.inicio)} · ` : ""}
          {r.subtitulo}
        </span>
      </span>
      <span className="shrink-0 text-right text-[12px] text-suave">
        {r.distancia_m != null ? km(r.distancia_m / 1000) : r.tipo === "pessoa" && r.extra.sigo === "ativo" ? "Seguindo" : ""}
      </span>
    </Link>
  );
}

/** Pesquisar: um único campo. Os resultados vêm misturados por tipo (lugares, eventos, pessoas) enquanto digita. */
export function Descobrir() {
  const { carregando: vitrineCarregando } = useVitrine();
  const [termo, setTermo] = useState("");
  const [resultados, setResultados] = useState<Resultado[] | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [erro, setErro] = useState("");
  const [recentes, setRecentes] = useState<string[]>(lerRecentes);
  const [sugeridas, setSugeridas] = useState<PessoaResumo[]>([]);
  const [pos, setPos] = useState<[number, number] | null>(null);
  const ultima = useRef("");

  // Posição só se já liberada (não pede permissão sozinho).
  useEffect(() => {
    navigator.permissions
      ?.query({ name: "geolocation" as PermissionName })
      .then((s) => {
        if (s.state === "granted") pedirLocalizacao().then(setPos).catch(() => undefined);
      })
      .catch(() => undefined);
    supabase.rpc("pessoas_sugeridas").then(({ data }) => setSugeridas(((data ?? []) as PessoaResumo[]).slice(0, 10)));
  }, []);

  useEffect(() => {
    const t = termo.trim();
    ultima.current = t;
    if (t.replace(/^@/, "").length < 2) {
      setResultados(null);
      setBuscando(false);
      return;
    }
    setBuscando(true);
    const id = window.setTimeout(async () => {
      const { data, error } = await supabase.rpc("buscar_tudo", { p_termo: t, p_lat: pos?.[0] ?? null, p_lng: pos?.[1] ?? null });
      if (ultima.current !== t) return;
      setErro(error ? (/function|schema cache/i.test(error.message) ? "Falta aplicar a atualização 023 do banco (busca)." : "Não foi possível buscar agora.") : "");
      setResultados(((data ?? []) as Resultado[]).map((r) => ({ ...r, pontos: Number(r.pontos), extra: r.extra ?? {} })));
      setBuscando(false);
      // Busca que não achou nada (e a pessoa parou de digitar): ajuda a equipe a ver o que falta no RoVibes.
      if (!error && !(data ?? []).length && t.length >= 3) {
        window.setTimeout(() => {
          if (ultima.current === t) void supabase.rpc("registrar_busca_vazia", { p_termo: t });
        }, 1500);
      }
    }, 250);
    return () => window.clearTimeout(id);
  }, [termo, pos]);

  const lembrar = () => {
    const t = termo.trim();
    if (t.length < 2) return;
    const l = [t, ...recentes.filter((x) => x.toLowerCase() !== t.toLowerCase())];
    setRecentes(l.slice(0, 8));
    guardarRecentes(l);
  };

  const melhores = useMemo(() => [...(resultados ?? [])].sort((a, b) => b.pontos - a.pontos).slice(0, 4), [resultados]);
  const porTipo = (tipo: Resultado["tipo"]) => (resultados ?? []).filter((r) => r.tipo === tipo && !melhores.includes(r));

  return (
    <PreparoTela tipo="busca" pronto={!vitrineCarregando}>
    <div className="space-y-5 py-4">
      <div className="space-y-3 px-4">
        <h1 className="text-[22px] font-semibold leading-tight">Para onde hoje?</h1>
        <label className="relative block">
          <span className="sr-only">Buscar lugares, eventos e pessoas</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-suave" />
          <input
            type="search"
            value={termo}
            onChange={(e) => setTermo(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && lembrar()}
            placeholder="Lugares, eventos, pessoas, vibes"
            autoCapitalize="none"
            enterKeyHint="search"
            className="h-11 w-full rounded-cartao border border-borda bg-superficie pl-10 pr-10 placeholder:text-suave focus:border-marca focus:outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          {termo && (
            <button onClick={() => setTermo("")} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-suave hover:bg-elevado" aria-label="Limpar busca">
              <X className="h-4 w-4" />
            </button>
          )}
        </label>
      </div>

      {erro && <p className="px-4 text-sm text-perigo">{erro}</p>}

      {resultados === null && !buscando ? (
        <>
          {recentes.length > 0 && (
            <section className="px-4">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="font-semibold">Buscas recentes</h2>
                <button
                  className="text-[13px] text-suave hover:text-texto"
                  onClick={() => {
                    setRecentes([]);
                    guardarRecentes([]);
                  }}
                >
                  Limpar
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {recentes.map((r) => (
                  <button key={r} onClick={() => setTermo(r)} className="inline-flex items-center gap-1.5 rounded-full border border-borda bg-superficie px-3 py-1.5 text-sm hover:bg-elevado">
                    <Clock className="h-3.5 w-3.5 text-suave" />
                    {r}
                  </button>
                ))}
              </div>
            </section>
          )}
          {sugeridas.length > 0 && (
            <section>
              <h2 className="mb-2 px-4 font-semibold">Pessoas que talvez você conheça</h2>
              <ul className="flex gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
                {sugeridas.map((p) => (
                  <li key={p.id} className="w-[84px] shrink-0">
                    <Link to={`/p/${p.usuario}`} className="flex flex-col items-center gap-1.5 text-center">
                      <Avatar nome={p.nome} foto={p.foto_url} tamanho="story" />
                      <span className="w-full truncate text-[12px] font-medium">{p.nome}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <Explorar />
        </>
      ) : buscando && !resultados ? (
        <Carregando compacto />
      ) : resultados && resultados.length === 0 ? (
        <div className="px-6 py-14 text-center">
          <Search className="mx-auto h-7 w-7 text-suave" />
          <p className="mt-3 font-medium">Nada encontrado para “{termo.trim()}”</p>
          <p className="mt-1 text-sm text-suave">Tente outro nome, um bairro ou uma vibe.</p>
        </div>
      ) : (
        <div className={clsx("space-y-5 transition-opacity", buscando && "opacity-60")}>
          {melhores.length > 0 && (
            <section>
              <h2 className="mb-1 px-4 font-semibold">Melhores resultados</h2>
              <ul className="divide-y divide-borda">
                {melhores.map((r) => (
                  <li key={`${r.tipo}-${r.id}`} data-medir={r.tipo === "lugar" ? `descobrir|${r.id}|` : undefined}>
                    <LinhaResultado r={r} aoAbrir={lembrar} />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {TIPOS.map((t) => {
            const lista = porTipo(t.id);
            if (!lista.length) return null;
            return (
              <section key={t.id}>
                <h2 className="mb-1 flex items-center gap-2 px-4 font-semibold">
                  {t.id === "pessoa" ? <User className="h-4 w-4 text-suave" /> : t.id === "evento" ? <CalendarDays className="h-4 w-4 text-suave" /> : <Store className="h-4 w-4 text-suave" />}
                  {t.nome}
                </h2>
                <ul className="divide-y divide-borda">
                  {lista.map((r) => (
                    <li key={`${r.tipo}-${r.id}`} data-medir={r.tipo === "lugar" ? `descobrir|${r.id}|` : undefined}>
                      <LinhaResultado r={r} aoAbrir={lembrar} />
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </div>
    </PreparoTela>
  );
}
