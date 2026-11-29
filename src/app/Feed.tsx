import { ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { IconeConvite, IconePapo } from "@/components/IconesRoVibes";
import { Link, useSearchParams } from "react-router-dom";
import clsx from "clsx";
import { CalendarDays, ChevronRight, Flag, LocateFixed, MapPin, MoreVertical, Newspaper, PartyPopper, Plus, Store, Volume2, VolumeX } from "lucide-react";
import { JanelaDenuncia } from "@/components/Denunciar";
import { contarComentarios, FolhaComentarios } from "@/components/Comentarios";
import { Carregando } from "@/components/Carregando";
import { Avatar } from "@/components/Avatar";
import { useSessao } from "@/lib/sessao";
import { supabase } from "@/lib/supabase";
import { seguirPessoa } from "@/lib/pessoas";
import { distanciaKm, km, Lugar, pedirLocalizacao, quando, useVitrine } from "./dados";
import { useResumos } from "./presenca";
import { alternarCurtida, buscarFeed, buscarStories, seguirLugar, buscarStoriesPessoas, GrupoStories, PublicacaoApp, tempoAtras } from "./conteudo";
import { NovoStory } from "./NovoStory";
import { VisorStories } from "./VisorStories";
import { ParaVoceAgora } from "./ParaVoce";
import { EventosDaGalera } from "./EventosDaGalera";
import { VideoPost } from "@/components/VideoPost";

/** Compartilhar uma publicação (link que abre direto nela). */
async function compartilharPub(tipo: "pessoa" | "lugar", id: string, lugar?: string | null) {
  const url = `${window.location.origin}/publicacao/${tipo}/${id}`;
  try {
    if (navigator.share) await navigator.share({ title: "RoVibes", text: lugar ? `Olha o rolê no ${lugar}` : "Olha isso no RoVibes", url });
    else await navigator.clipboard.writeText(url);
  } catch {
    /* cancelou */
  }
}

import { VisorPublicacao } from "@/components/VisorPublicacao";
import { Carrossel as CarrosselFotos } from "@/components/Carrossel";
import { ChipMusica, pararPrevia, tocarPrevia } from "@/components/Musicas";
import { VideosEmSequencia } from "./VideosEmSequencia";
import type { Corte } from "./VibeCut";
import { BotaoBrindar } from "@/components/Brindar";
import { PedirNotificacoes } from "@/components/PedirNotificacoes";
import { QuemBrindou } from "@/components/QuemBrindou";

/** Posição já liberada (não pede permissão sozinho ao abrir o Feed). */
function usePosicaoSilenciosa() {
  const [pos, setPos] = useState<[number, number] | null>(null);
  useEffect(() => {
    const p = navigator.permissions?.query({ name: "geolocation" as PermissionName });
    p?.then((s) => {
      if (s.state === "granted") pedirLocalizacao().then(setPos).catch(() => undefined);
    }).catch(() => undefined);
  }, []);
  const pedir = () => pedirLocalizacao().then(setPos).catch(() => undefined);
  return { pos, pedir };
}

export function Feed() {
  const { sessao, perfil } = useSessao();
  const usuario = sessao!.user.id;
  const { lugares, carregando } = useVitrine();
  const { resumos } = useResumos(null);
  const { pos, pedir } = usePosicaoSilenciosa();
  const [grupos, setGrupos] = useState<GrupoStories[]>([]);
  const [gruposLugares, setGruposLugares] = useState<GrupoStories[]>([]);
  const [pubs, setPubs] = useState<PublicacaoApp[] | null>(null);
  const [visor, setVisor] = useState<{ lista: "pessoas" | "lugares"; inicio: number } | null>(null);
  const [meuStory, setMeuStory] = useState(false);
  const [totais, setTotais] = useState<Map<string, number>>(new Map());
  const [comentando, setComentando] = useState<{ tipo: "lugar" | "pessoa"; id: string } | null>(null);
  const [abertaId, setAbertaId] = useState<string | null>(null);
  // Som do Feed: uma publicação por vez (vídeo ou fotos com música), pelo botão ao lado da taça.
  const [somDe, setSomDe] = useState<string | null>(null);
  const alternarSom = (p: PublicacaoApp) => {
    const ligar = somDe !== p.id;
    pararPrevia();
    if (ligar && !p.video_url && p.musica) tocarPrevia(p.musica.arquivo_url);
    setSomDe(ligar ? p.id : null);
  };
  useEffect(() => () => pararPrevia(), []);
  const [videoAberto, setVideoAberto] = useState<string | null>(null);
  const [quemBrindou, setQuemBrindou] = useState<{ tipo: "pessoa" | "lugar"; id: string } | null>(null);
  const [menuDe, setMenuDe] = useState<string | null>(null);
  const [denunciando, setDenunciando] = useState<PublicacaoApp | null>(null);
  // Link de notificação: /?comentarios=pessoa:ID abre os comentários direto.
  const [params, setParams] = useSearchParams();
  const pedidoComentarios = params.get("comentarios");
  useEffect(() => {
    const [t, i] = (pedidoComentarios ?? "").split(":");
    if ((t === "lugar" || t === "pessoa") && i) setComentando({ tipo: t, id: i });
    if (pedidoComentarios) setParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pedidoComentarios]);
  const chaveComentario = (p: PublicacaoApp) => `${p.tipo === "pessoa" ? "pessoa" : "lugar"}:${p.id}`;

  // Total de comentários de cada publicação.
  useEffect(() => {
    if (!pubs?.length) return;
    const deLugar = pubs.filter((p) => p.tipo !== "pessoa").map((p) => p.id);
    const dePessoa = pubs.filter((p) => p.tipo === "pessoa").map((p) => p.id);
    Promise.all([contarComentarios("lugar", deLugar), contarComentarios("pessoa", dePessoa)]).then(([a, b]) => {
      const m = new Map<string, number>();
      a.forEach((v, k) => m.set(`lugar:${k}`, v));
      b.forEach((v, k) => m.set(`pessoa:${k}`, v));
      setTotais(m);
    });
  }, [pubs]);

  // Bolinhas do topo: só pessoas (o seu primeiro). Stories dos lugares vão para o "Em alta".
  const carregarStories = useCallback(
    () =>
      Promise.all([buscarStoriesPessoas(usuario), buscarStories(usuario)]).then(([pessoas, lugares]) => {
        const meu = pessoas.filter((x) => x.meu);
        const outros = pessoas.filter((x) => !x.meu).sort((a, b) => Number(a.vistos) - Number(b.vistos));
        setGrupos([...meu, ...outros]);
        setGruposLugares(lugares);
      }),
    [usuario],
  );
  const temMeu = grupos[0]?.meu === true;
  const outrosGrupos = temMeu ? grupos.slice(1) : grupos;
  useEffect(() => {
    void carregarStories();
  }, [carregarStories]);
  useEffect(() => {
    buscarFeed(usuario).then(setPubs);
    // Nova publicação ou story feitos pelo "+" do topo.
    const atualizar = () => {
      buscarFeed(usuario).then(setPubs);
      void carregarStories();
    };
    window.addEventListener("rovibes:publicou", atualizar);
    return () => window.removeEventListener("rovibes:publicou", atualizar);
  }, [usuario, carregarStories]);

  const dist = useCallback((l: Lugar) => (pos && l.latitude != null && l.longitude != null ? distanciaKm(pos, [l.latitude, l.longitude]) : null), [pos]);

  // Em alta: movimento agora, check-ins recentes, seguidores e nota — e, com a localização liberada, o que está perto pesa mais.
  const emAlta = useMemo(() => {
    const peso = (l: Lugar) => {
      const r = resumos.get(l.id);
      const mov = r?.movimento === "cheio" ? 6 : r?.movimento === "moderado" ? 3 : r?.movimento ? 1 : 0;
      const d = dist(l);
      return (r ? r.pessoas_2h * 4 + mov + r.seguidores * 0.5 + (r.nota ?? 0) * 0.8 : 0) + (d != null ? 8 / (1 + d) : 0);
    };
    return { peso, lista: [...lugares].sort((a, b) => peso(b) - peso(a)).slice(0, 12) };
  }, [lugares, resumos, dist]);

  // Em alta com stories: não vistos primeiro, depois pela força do lugar agora.
  const storiesEmAlta = useMemo(() => {
    const porId = new Map(lugares.map((l) => [l.id, l]));
    return [...gruposLugares].sort((a, b) => {
      if (a.vistos !== b.vistos) return Number(a.vistos) - Number(b.vistos);
      const la = porId.get(a.autor.id);
      const lb = porId.get(b.autor.id);
      return (lb ? emAlta.peso(lb) : 0) - (la ? emAlta.peso(la) : 0);
    });
  }, [gruposLugares, lugares, emAlta]);

  // Pessoas que eu já sigo (ou pedi para seguir): sem o botão Seguir.
  const [sigoPessoas, setSigoPessoas] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!usuario) return;
    void supabase
      .from("seguidores_pessoas")
      .select("seguido_id")
      .eq("seguidor_id", usuario)
      .then(({ data }) => setSigoPessoas(new Set((data ?? []).map((x) => x.seguido_id as string))));
  }, [usuario]);
  const seguirAutor = async (pessoa: string) => {
    setSigoPessoas((s) => new Set(s).add(pessoa));
    try {
      await seguirPessoa(pessoa);
    } catch {
      setSigoPessoas((s) => {
        const n = new Set(s);
        n.delete(pessoa);
        return n;
      });
    }
  };

  const seguir = async (estab: string) => {
    setPubs((l) => l?.map((x) => (x.estabelecimento.id === estab ? { ...x, sigo: true, motivo: null } : x)) ?? null);
    try {
      await seguirLugar(estab);
    } catch {
      setPubs((l) => l?.map((x) => (x.estabelecimento.id === estab ? { ...x, sigo: false } : x)) ?? null);
    }
  };

  const aberta = abertaId ? pubs?.find((x) => x.id === abertaId) ?? null : null;
  const fecharAberta = useCallback(() => setAbertaId(null), []);
  const fecharVideo = useCallback(() => setVideoAberto(null), []);

  // Vídeos do Feed no formato VibeCut (abre no tocado; rola para os próximos).
  const cortes = useMemo<Corte[]>(() => {
    const porId = new Map(lugares.map((l) => [l.id, l]));
    return (pubs ?? [])
      .filter((p) => p.video_url)
      .map((p) => {
        const dePessoa = p.tipo === "pessoa" && !!p.pessoa;
        const marcado = dePessoa ? p.local ?? null : { id: p.estabelecimento.id, nome: p.estabelecimento.nome };
        const lugar = marcado ? porId.get(marcado.id) : undefined;
        const d = lugar ? dist(lugar) : null;
        return {
          id: p.id,
          tipo: dePessoa ? "pessoa" : "lugar",
          video_url: p.video_url!,
          foto_url: p.foto_url,
          texto: p.texto,
          criado_em: p.criado_em,
          autor: dePessoa
            ? { id: p.pessoa!.id, nome: p.pessoa!.nome, usuario: p.pessoa!.usuario, foto_url: p.pessoa!.foto_url, link: p.pessoa!.id === usuario ? "/perfil" : `/p/${p.pessoa!.usuario}` }
            : { id: p.estabelecimento.id, nome: p.estabelecimento.nome, usuario: null, foto_url: p.estabelecimento.logo_url, link: `/lugar/${p.estabelecimento.id}` },
          local: marcado
            ? { id: marcado.id, nome: marcado.nome, logo_url: lugar?.logo_url ?? null, latitude: lugar?.latitude ?? null, longitude: lugar?.longitude ?? null }
            : null,
          musica: p.musica ? { id: p.musica.id, titulo: p.musica.titulo, artista: p.musica.artista } : null,
          tags: p.tags ?? null,
          tocando_agora: null,
          curtidas: p.curtidas,
          curti: p.curti,
          comentarios: totais.get(chaveComentario(p)) ?? 0,
          ao_vivo: !!marcado && Date.now() - Date.parse(p.criado_em) < 2 * 3600 * 1000,
          distancia_km: d == null ? null : Math.round(d * 10) / 10,
        } satisfies Corte;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pubs, lugares, totais, dist, usuario]);

  const curtir = async (p: PublicacaoApp) => {
    setPubs((l) => l?.map((x) => (x.id === p.id ? { ...x, curti: !p.curti, curtidas: x.curtidas + (p.curti ? -1 : 1) } : x)) ?? null);
    const { error } = await alternarCurtida(p.id, usuario, p.curti, p.tipo === "pessoa");
    if (error) setPubs((l) => l?.map((x) => (x.id === p.id ? p : x)) ?? null);
  };

  return (
    <div className="pb-4">
      {/* Stories em cartões altos: o seu primeiro, depois de quem você segue */}
      <section aria-label="Stories">
        <ul className="flex gap-2 overflow-x-auto px-3 pb-3 pt-1.5 [scrollbar-width:none]">
          <li className="shrink-0">
            <div className="relative h-[150px] w-[92px] overflow-hidden rounded-2xl bg-borda/80 p-[2px]">
              <button
                onClick={() => (temMeu ? setVisor({ lista: "pessoas", inicio: 0 }) : setMeuStory(true))}
                className={clsx("relative block h-full w-full overflow-hidden rounded-[14px] bg-superficie", temMeu && "ring-2 ring-marca")}
                aria-label={temMeu ? "Ver seu story" : "Criar story"}
              >
                <span className="absolute inset-x-0 top-0 bottom-[46px] overflow-hidden bg-elevado">
                  {perfil?.foto_url ? (
                    <img src={perfil.foto_url} alt="" className="h-full w-full object-cover" loading="lazy" />
                  ) : (
                    <span className="flex h-full items-center justify-center">
                      <Avatar nome={perfil?.nome || "?"} tamanho="lg" />
                    </span>
                  )}
                </span>
                <span className="absolute inset-x-0 bottom-2.5 text-center text-[12.5px] font-semibold">Seu story</span>
              </button>
              <button
                onClick={() => setMeuStory(true)}
                className="absolute left-1/2 top-[86px] flex h-[34px] w-[34px] -translate-x-1/2 items-center justify-center rounded-full border-[3px] border-superficie bg-marca text-marca-texto"
                aria-label="Novo story"
              >
                <Plus className="h-[18px] w-[18px]" strokeWidth={2.6} />
              </button>
            </div>
          </li>
          {outrosGrupos.map((gr, i) => {
            const capa = gr.stories[0]?.foto_url;
            const nome = gr.tipo === "pessoa" ? gr.autor.usuario || gr.autor.nome : gr.autor.nome;
            return (
              <li key={`${gr.tipo}-${gr.autor.id}`} className="shrink-0">
                <button
                  onClick={() => setVisor({ lista: "pessoas", inicio: temMeu ? i + 1 : i })}
                  className={clsx("block h-[150px] w-[92px] rounded-2xl p-[2px]", gr.vistos ? "bg-borda" : "bg-gradient-to-br from-marca via-fuchsia-400 to-marca")}
                  aria-label={`Story de ${nome}`}
                >
                  <span className="relative block h-full w-full overflow-hidden rounded-[14px] bg-elevado">
                    {capa ? <img src={capa} alt="" className="h-full w-full object-cover" loading="lazy" /> : <Store className="absolute left-1/2 top-1/2 h-6 w-6 -translate-x-1/2 -translate-y-1/2 text-suave" />}
                    <span className="absolute left-1.5 top-1.5 overflow-hidden rounded-full border-2 border-white">
                      {gr.autor.logo_url ? (
                        <img src={gr.autor.logo_url} alt="" className="h-[28px] w-[28px] object-cover" loading="lazy" />
                      ) : (
                        <Avatar nome={gr.autor.nome} tamanho="sm" />
                      )}
                    </span>
                    <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/80 to-transparent px-2 pb-1.5 pt-5 text-left text-[12.5px] font-semibold text-white">
                      {nome}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {carregando ? (
        <Carregando compacto />
      ) : (
        <>
          {storiesEmAlta.length > 0 ? (
            <StoriesEmAlta
              grupos={storiesEmAlta}
              lugares={lugares}
              resumos={resumos}
              distancia={dist}
              abrir={(i) => setVisor({ lista: "lugares", inicio: i })}
              acao={
                !pos && (
                  <button onClick={() => void pedir()} className="inline-flex items-center gap-1 text-[12px] font-medium text-destaque">
                    <LocateFixed className="h-3.5 w-3.5" />
                    Perto de mim
                  </button>
                )
              }
            />
          ) : (
            <Carrossel
              titulo="Em alta"
              acao={
                !pos && (
                  <button onClick={() => void pedir()} className="inline-flex items-center gap-1 text-[12px] font-medium text-destaque">
                    <LocateFixed className="h-3.5 w-3.5" />
                    Perto de mim
                  </button>
                )
              }
              lugares={emAlta.lista}
              distancia={dist}
            />
          )}
        </>
      )}

      <PedirNotificacoes />
      {!carregando && <ParaVoceAgora lugares={lugares} pos={pos} usuario={usuario} />}
      <EventosDaGalera pos={pos} />

      {/* Publicações */}
      <section className="mt-5">
        <h2 className="px-4 text-[17px] font-semibold">Publicações</h2>

        {pubs === null ? (
          <Carregando compacto />
        ) : pubs.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-destaque-suave text-destaque">
              <Newspaper className="h-5 w-5" />
            </span>
            <p className="mt-3 text-sm text-suave">Nenhuma publicação ainda. Publique pelo + no topo ou siga lugares e pessoas.</p>
          </div>
        ) : (
          <>
          <ul className="space-y-3 px-2.5 pt-3">
            {pubs.map((p) => {
              const ehPessoa = p.tipo === "pessoa" && !!p.pessoa;
              const minha = ehPessoa && p.pessoa!.id === usuario;
              const tipoPub = ehPessoa ? "pessoa" : "lugar";
              const linkAutor = ehPessoa ? (minha ? "/perfil" : `/p/${p.pessoa!.usuario}`) : `/lugar/${p.estabelecimento.id}`;
              const ondeFoi = ehPessoa ? p.local : null;
              return (
                <li key={p.id} className="relative overflow-hidden rounded-[20px] border border-borda/60 bg-superficie">
                  {/* Quem publicou, onde e quando */}
                  <div className="flex items-center gap-2.5 px-3 pb-2 pt-3">
                    <Link to={linkAutor} className="flex min-w-0 flex-1 items-center gap-2.5">
                      {ehPessoa ? (
                        <Avatar nome={p.pessoa!.nome} foto={p.pessoa!.foto_url} tamanho="lg" />
                      ) : p.estabelecimento.logo_url ? (
                        <img loading="lazy" src={p.estabelecimento.logo_url} alt="" className="h-11 w-11 shrink-0 rounded-xl object-cover" />
                      ) : (
                        <Avatar nome={p.estabelecimento.nome} tamanho="md" />
                      )}
                      <span className="min-w-0">
                        <span className="block truncate text-[15.5px] font-semibold">{ehPessoa ? p.pessoa!.nome : p.estabelecimento.nome}</span>
                        <span className="flex items-center gap-1 truncate text-[12.5px] text-suave">
                          {ondeFoi && <MapPin className="h-3.5 w-3.5 shrink-0 text-destaque" />}
                          <span className="truncate">
                            {tempoAtras(p.criado_em)}
                            {ondeFoi ? ` · ${ondeFoi.nome}` : !ehPessoa && p.motivo && !p.sigo ? ` · ${p.motivo}` : ""}
                          </span>
                        </span>
                      </span>
                    </Link>
                    {ehPessoa && !minha && !sigoPessoas.has(p.pessoa!.id) && (
                      <button onClick={() => void seguirAutor(p.pessoa!.id)} className="shrink-0 rounded-full bg-marca px-3.5 py-1.5 text-[13px] font-semibold text-marca-texto">
                        Seguir
                      </button>
                    )}
                    {!ehPessoa && p.sigo === false && (
                      <button onClick={() => void seguir(p.estabelecimento.id)} className="shrink-0 rounded-full bg-marca px-3.5 py-1.5 text-[13px] font-semibold text-marca-texto">
                        Seguir
                      </button>
                    )}
                    {!ehPessoa && (
                      <Link to={`/lugar/${p.estabelecimento.id}/role`} className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-borda px-2.5 py-1.5 text-[12.5px] font-semibold hover:bg-elevado">
                        <PartyPopper className="h-3.5 w-3.5 text-magenta" />
                        Marcar rolê
                      </Link>
                    )}
                    {!minha && (
                      <button onClick={() => setMenuDe(menuDe === p.id ? null : p.id)} className="-mr-1 shrink-0 rounded-full p-1.5 text-suave hover:bg-elevado" aria-label="Mais opções">
                        <MoreVertical className="h-5 w-5" />
                      </button>
                    )}
                    {menuDe === p.id && (
                      <div className="absolute right-3 top-12 z-20 min-w-[170px] overflow-hidden rounded-xl border border-borda bg-superficie shadow-xl">
                        <button
                          onClick={() => {
                            setMenuDe(null);
                            setDenunciando(p);
                          }}
                          className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm text-perigo hover:bg-elevado"
                        >
                          <Flag className="h-4 w-4" />
                          Denunciar publicação
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Texto antes da foto, com as hashtags */}
                  {(p.texto || !!p.tags?.length) && (
                    <p className="whitespace-pre-line px-3.5 pb-2.5 text-[15px] leading-snug">
                      {p.texto}
                      {!!p.tags?.length && <span className="font-semibold text-destaque">{`${p.texto ? " " : ""}${p.tags.map((t) => `#${t}`).join(" ")}`}</span>}
                    </p>
                  )}
                  {p.musica && !p.video_url && (
                    <div className="px-3.5 pb-2.5">
                      <ChipMusica musica={p.musica} />
                    </div>
                  )}
                  {p.evento && (
                    <Link to={`/evento/${p.evento.id}`} className="mx-3.5 mb-2.5 flex items-center gap-2.5 rounded-xl border border-borda px-3 py-2 hover:bg-elevado">
                      <CalendarDays className="h-4 w-4 shrink-0 text-destaque" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{p.evento.nome}</span>
                        <span className="block text-[12px] text-suave">{quando(p.evento.inicio)}</span>
                      </span>
                    </Link>
                  )}

                  {/* Foto ou vídeo na largura do cartão */}
                  {p.video_url ? (
                    <div className="relative bg-black">
                      <VideoPost src={p.video_url} capa={p.foto_url} aoAbrir={() => setVideoAberto(p.id)} className="aspect-[4/5] w-full object-cover" mudo={somDe !== p.id} semBotaoSom />
                      <button
                        onClick={() => alternarSom(p)}
                        className="absolute bottom-3 right-3 flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white"
                        aria-label={somDe === p.id ? "Tirar o som" : "Ligar o som"}
                      >
                        {somDe === p.id ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                      </button>
                    </div>
                  ) : (p.fotos?.length ?? 0) > 1 ? (
                    <CarrosselFotos fotos={p.fotos!} aoTocar={() => setAbertaId(p.id)} />
                  ) : (
                    p.foto_url && (
                      <button className="block w-full bg-elevado" onClick={() => setAbertaId(p.id)} aria-label="Abrir publicação em tela cheia">
                        <img src={p.foto_url} alt="" className="max-h-[560px] w-full object-cover" loading="lazy" />
                      </button>
                    )
                  )}

                  {/* Brindar · Resenhas · Compartilhar */}
                  <div className="mx-2.5 mt-1 grid grid-cols-3 items-center">
                    <span className="flex justify-center py-1.5">
                      <BotaoBrindar
                        ativo={p.curti}
                        total={p.curtidas}
                        nome="Brindar"
                        aoBrindar={() => void curtir(p)}
                        aoVerQuem={() => setQuemBrindou({ tipo: tipoPub, id: p.id })}
                        className="text-[14px]"
                      />
                    </span>
                    <button
                      onClick={() => setComentando({ tipo: tipoPub, id: p.id })}
                      className="flex items-center justify-center gap-1.5 border-x border-borda/60 py-2 text-[14px]"
                      aria-label="Resenhas"
                    >
                      <IconePapo className="h-5 w-5 text-suave" />
                      <span className="font-semibold text-texto/90">Resenhas</span>
                      <span className="text-suave">{totais.get(chaveComentario(p)) ?? 0}</span>
                    </button>
                    <button
                      onClick={() => void compartilharPub(tipoPub, p.id, ehPessoa ? p.local?.nome : p.estabelecimento.nome)}
                      className="flex items-center justify-center gap-1.5 py-2 text-[14px] font-semibold text-texto/90"
                    >
                      <IconeConvite className="h-5 w-5 text-suave" />
                      Compartilhar
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
          {denunciando && (
            <JanelaDenuncia
              tipo={denunciando.tipo === "pessoa" ? "post" : "publicacao"}
              alvo={denunciando.id}
              titulo="Denunciar publicação"
              fechar={() => setDenunciando(null)}
            />
          )}
          </>
        )}
      </section>

      {aberta && (
        <VisorPublicacao
          dados={{
            autor:
              aberta.tipo === "pessoa" && aberta.pessoa
                ? { nome: aberta.pessoa.nome, foto: aberta.pessoa.foto_url, link: aberta.pessoa.id === usuario ? "/perfil" : `/p/${aberta.pessoa.usuario}` }
                : { nome: aberta.estabelecimento.nome, foto: aberta.estabelecimento.logo_url, link: `/lugar/${aberta.estabelecimento.id}` },
            local: aberta.tipo === "pessoa" ? aberta.local ?? null : null,
            foto: aberta.foto_url,
            video: aberta.video_url,
            fotos: aberta.fotos ?? null,
            musica: aberta.video_url ? null : aberta.musica ?? null,
            tags: aberta.tags,
            texto: aberta.texto,
            criado_em: aberta.criado_em,
            curtidas: aberta.curtidas,
            curti: aberta.curti,
            comentarios: totais.get(chaveComentario(aberta)) ?? 0,
          }}
          fechar={fecharAberta}
          referencia={{ tipo: aberta.tipo === "pessoa" ? "pessoa" : "lugar", id: aberta.id }}
          aoCurtir={() => void curtir(aberta)}
          aoComentar={() => setComentando({ tipo: aberta.tipo === "pessoa" ? "pessoa" : "lugar", id: aberta.id })}
          extra={
            aberta.tipo !== "pessoa" && (
              <Link
                to={`/lugar/${aberta.estabelecimento.id}/role`}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3.5 py-1.5 text-[13px] font-medium backdrop-blur"
              >
                <PartyPopper className="h-4 w-4" />
                Marcar rolê
              </Link>
            )
          }
        >
          {comentando && (
            <FolhaComentarios
              tipo={comentando.tipo}
              id={comentando.id}
              fechar={() => setComentando(null)}
              aoMudarTotal={(n) => setTotais((m) => new Map(m).set(`${comentando.tipo}:${comentando.id}`, n))}
            />
          )}
        </VisorPublicacao>
      )}

      {videoAberto && cortes.some((c) => c.id === videoAberto) && (
        <VideosEmSequencia
          lista={cortes}
          inicio={Math.max(0, cortes.findIndex((c) => c.id === videoAberto))}
          fechar={fecharVideo}
          aoMudar={(id, m) => {
            const p = pubs?.find((x) => x.id === id);
            if (m.comentarios !== undefined && p) setTotais((t) => new Map(t).set(chaveComentario(p), m.comentarios!));
            if (m.curti !== undefined || m.curtidas !== undefined)
              setPubs((l) => l?.map((x) => (x.id === id ? { ...x, curti: m.curti ?? x.curti, curtidas: m.curtidas ?? x.curtidas } : x)) ?? null);
          }}
        />
      )}

      {quemBrindou && <QuemBrindou tipo={quemBrindou.tipo} id={quemBrindou.id} fechar={() => setQuemBrindou(null)} />}
      {comentando && !aberta && (
        <FolhaComentarios
          tipo={comentando.tipo}
          id={comentando.id}
          fechar={() => setComentando(null)}
          aoMudarTotal={(n) => setTotais((m) => new Map(m).set(`${comentando.tipo}:${comentando.id}`, n))}
        />
      )}

      {visor !== null && (
        <VisorStories
          grupos={visor.lista === "pessoas" ? grupos : storiesEmAlta}
          inicio={visor.inicio}
          usuario={usuario}
          fechar={() => {
            setVisor(null);
            void carregarStories();
          }}
        />
      )}

      {meuStory && (
        <NovoStory
          lugares={lugares}
          fechar={() => setMeuStory(false)}
          publicado={() => {
            setMeuStory(false);
            void carregarStories();
          }}
        />
      )}
    </div>
  );
}

function Carrossel({ titulo, acao, lugares, distancia }: { titulo: string; acao?: ReactNode; lugares: Lugar[]; distancia: (l: Lugar) => number | null }) {
  if (!lugares.length) return null;
  return (
    <section className="mt-4">
      <div className="mb-2.5 flex items-center justify-between gap-2 px-4">
        <Link to="/pesquisar" className="inline-flex items-center gap-1 text-[17px] font-semibold">
          {titulo}
          <ChevronRight className="h-4 w-4" />
        </Link>
        {acao}
      </div>
      <ul className="flex gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
        {lugares.map((l) => {
          const d = distancia(l);
          const img = l.capa_url ?? l.logo_url;
          return (
            <li key={l.id} className="w-[128px] shrink-0">
              <Link to={`/lugar/${l.id}`} className="cartao block overflow-hidden">
                {img ? (
                  <img src={img} alt="" className="aspect-[4/3] w-full object-cover" loading="lazy" />
                ) : (
                  <span className="flex aspect-[4/3] w-full items-center justify-center bg-elevado text-suave">
                    <Store className="h-7 w-7" />
                  </span>
                )}
                <span className="block px-2.5 py-2">
                  <span className="block truncate text-[14px] font-semibold">{l.nome}</span>
                  <span className="block truncate text-[12px] text-suave">{l.categoria?.nome ?? l.bairro ?? ""}</span>
                  <span className="codigo mt-1 block text-[12px] text-suave">{d != null ? km(d) : l.bairro ?? " "}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const NOME_MOVIMENTO: Record<string, string> = { cheio: "Cheio", moderado: "Moderado", tranquilo: "Tranquilo" };

/** "Em alta": stories dos estabelecimentos em cards verticais; toque abre em tela cheia. */
function StoriesEmAlta({
  grupos,
  lugares,
  resumos,
  distancia,
  abrir,
  acao,
}: {
  grupos: GrupoStories[];
  lugares: Lugar[];
  resumos: ReturnType<typeof useResumos>["resumos"];
  distancia: (l: Lugar) => number | null;
  abrir: (i: number) => void;
  acao?: ReactNode;
}) {
  const porId = new Map(lugares.map((l) => [l.id, l]));
  return (
    <section className="mt-4" aria-label="Em alta">
      <div className="mb-2.5 flex items-center justify-between gap-2 px-4">
        <Link to="/pesquisar" className="inline-flex items-center gap-1 text-[17px] font-semibold">
          Em alta
          <ChevronRight className="h-4 w-4" />
        </Link>
        {acao}
      </div>
      <ul className="flex gap-2.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
        {grupos.map((g, i) => {
          const l = porId.get(g.autor.id);
          const d = l ? distancia(l) : null;
          const mov = resumos.get(g.autor.id)?.movimento;
          const capa = g.stories[g.stories.length - 1]?.foto_url;
          return (
            <li key={g.autor.id} className="shrink-0">
              <button
                onClick={() => abrir(i)}
                className={clsx("relative block h-[196px] w-[116px] overflow-hidden rounded-2xl bg-elevado text-left", !g.vistos && "ring-2 ring-magenta ring-offset-2 ring-offset-fundo")}
                aria-label={`Stories de ${g.autor.nome}`}
              >
                {capa && <img src={capa} alt="" className="absolute inset-0 h-full w-full object-cover" loading="lazy" />}
                <span className="absolute inset-0 bg-gradient-to-b from-black/45 via-transparent to-black/75" />
                {g.autor.logo_url ? (
                  <img loading="lazy" src={g.autor.logo_url} alt="" className="absolute left-2 top-2 h-9 w-9 rounded-full border-2 border-white object-cover" />
                ) : (
                  <span className="absolute left-2 top-2 flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-elevado text-suave">
                    <Store className="h-4 w-4" />
                  </span>
                )}
                {mov && <span className="absolute right-2 top-2.5 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur">{NOME_MOVIMENTO[mov] ?? mov}</span>}
                <span className="absolute inset-x-2 bottom-2 text-white">
                  <span className="block truncate text-[13px] font-semibold leading-tight">{g.autor.nome}</span>
                  <span className="block truncate text-[11px] opacity-85">{d != null ? km(d) : l?.bairro ?? ""}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
