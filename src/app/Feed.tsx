import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { BotaoRole } from "@/components/BotaoRole";
import { LivesNoFeed } from "@/components/LivesCartoes";
import { IconePapo } from "@/components/IconesRoVibes";
import { BotaoCompartilhar } from "@/components/BotaoCompartilhar";
import { Link, useSearchParams } from "react-router-dom";
import clsx from "clsx";
import { Ban, CalendarDays, EyeOff, Flag, MapPin, MoreVertical, Newspaper, Plus, Store, Volume2, VolumeX } from "lucide-react";
import { carregarPreferenciasFeed, desfazerPreferencia, guardarPreferencia, PreferenciasFeed } from "@/lib/preferenciasFeed";
import { registrarSinal } from "@/lib/sinais";
import { JanelaDenuncia } from "@/components/Denunciar";
import { contarComentarios, FolhaComentarios } from "@/components/Comentarios";
import { Carregando } from "@/components/Carregando";
import { PreparoTela } from "@/components/Esqueleto";
import { TextoComMencoes } from "@/components/Mencoes";
import { Avatar } from "@/components/Avatar";
import { useSessao } from "@/lib/sessao";
import { supabase } from "@/lib/supabase";
import { seguirPessoa } from "@/lib/pessoas";
import { distanciaKm, Lugar, pedirLocalizacao, quando, useVitrine } from "./dados";
import { useResumos } from "./presenca";
import { alternarCurtida, buscarFeed, buscarStories, seguirLugar, buscarStoriesPessoas, GrupoStories, PublicacaoApp, tempoAtras } from "./conteudo";
import { NovoStory } from "./NovoStory";
import { VisorStories } from "./VisorStories";
import { CartaoSugestao, chaveSugestao, montarSugestoes, Pilar, pesosDosPilares, Sugestao } from "./FeedSugestoes";
import { EventoParaMim, eventosParaMim } from "@/lib/eventosPessoa";
import { VideoPost } from "@/components/VideoPost";

import { VisorPublicacao } from "@/components/VisorPublicacao";
import { compartilharPublicacao, contarCompartilhamentos } from "@/lib/compartilhamentos";
import { useMudo } from "@/lib/som";
import { ordenarComLimites, ordenarPorNota } from "./feedLimites";
import { CartaoComunidade, ComunidadeResumo } from "./Comunidades";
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
  const { lugares, eventos, carregando } = useVitrine();
  const { resumos } = useResumos(null);
  const { pos } = usePosicaoSilenciosa();
  const [grupos, setGrupos] = useState<GrupoStories[]>([]);
  const [gruposLugares, setGruposLugares] = useState<GrupoStories[]>([]);
  const [storiesProntos, setStoriesProntos] = useState(false);
  const [pubs, setPubs] = useState<PublicacaoApp[] | null>(null);
  const [visor, setVisor] = useState<{ lista: "pessoas" | "lugares"; inicio: number } | null>(null);
  const [meuStory, setMeuStory] = useState(false);
  const [totais, setTotais] = useState<Map<string, number>>(new Map());
  const [compart, setCompart] = useState<Map<string, number>>(new Map());
  // Comunidades sugeridas (passo 8): 1 a cada 20 posts; o banco só devolve para contas com 7 dias ou mais.
  const [comunidades, setComunidades] = useState<ComunidadeResumo[]>([]);
  useEffect(() => {
    if (!usuario) return;
    supabase.rpc("comunidade_sugerida").then(({ data, error }) => !error && setComunidades((data ?? []) as ComunidadeResumo[]));
  }, [usuario]);
  const [comentando, setComentando] = useState<{ tipo: "lugar" | "pessoa"; id: string } | null>(null);
  const [abertaId, setAbertaId] = useState<string | null>(null);
  // Som do Feed: uma publicação por vez (vídeo ou fotos com música), pelo botão ao lado da taça.
  const [somDe, setSomDe] = useState<string | null>(null);
  const [mudoVideos, setMudoVideos] = useMudo();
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
  // "Não quero ver isso" e "Ver menos" (passo 4 do plano do algoritmo).
  const [prefs, setPrefs] = useState<PreferenciasFeed>({ posts: new Set(), autores: new Set(), pilares: new Set() });
  const [avisos, setAvisos] = useState<Map<string, { tipo: "post" | "autor" | "lugar"; texto: string; desfazer: () => void }>>(new Map());
  useEffect(() => {
    void carregarPreferenciasFeed().then(setPrefs);
  }, []);
  const autorDe = (p: PublicacaoApp) => (p.tipo === "pessoa" && p.pessoa ? `p:${p.pessoa.id}` : `l:${p.estabelecimento.id}`);
  const nomeDe = (p: PublicacaoApp) => (p.tipo === "pessoa" && p.pessoa ? p.pessoa.nome.split(" ")[0] : p.estabelecimento.nome);
  const tirarAviso = (k: string) => setAvisos((m) => { const n = new Map(m); n.delete(k); return n; });
  const naoQueroVer = (p: PublicacaoApp) => {
    const k = `${p.tipo === "pessoa" ? "pessoa" : "lugar"}:${p.id}`;
    void guardarPreferencia("post", k, 365);
    setAvisos((m) => new Map(m).set(k, { tipo: "post", texto: "Publicação ocultada", desfazer: () => { void desfazerPreferencia("post", k); tirarAviso(k); } }));
  };
  const verMenosDe = (p: PublicacaoApp) => {
    const k = `${p.tipo === "pessoa" ? "pessoa" : "lugar"}:${p.id}`;
    const a = autorDe(p);
    void guardarPreferencia("autor", a, 30);
    setAvisos((m) =>
      new Map(m).set(k, {
        tipo: "autor",
        texto: `Você vai ver menos de ${nomeDe(p)}`,
        desfazer: () => {
          void desfazerPreferencia("autor", a);
          tirarAviso(k);
        },
      }),
    );
  };
  // Sugestão de lugar com o menu "Não quero ver este lugar" / "Ver menos sugestões assim".
  const sugestaoComMenu = (s: Sugestao) => {
    if (s.tipo !== "perto" || !s.pilar) return <CartaoSugestao s={s} />;
    const k = `sug:${s.lugar.id}`;
    const aviso = avisos.get(k);
    if (aviso)
      return (
        <li className="flex items-center gap-3 rounded-[20px] border border-dashed border-borda bg-superficie px-4 py-3.5">
          <span className="min-w-0 flex-1 text-[14px]">
            {aviso.texto}
            <span className="block text-[12.5px] text-suave">{aviso.tipo === "lugar" ? "Vale por 30 dias." : "Vale por 1 semana."}</span>
          </span>
          <button onClick={aviso.desfazer} className="shrink-0 text-[14px] font-semibold text-destaque">
            Desfazer
          </button>
        </li>
      );
    const pilar = s.pilar;
    const lugarId = s.lugar.id;
    return (
      <CartaoSugestao
        s={s}
        menu={{
          aoOcultar: () => {
            registrarSinal(lugarId, "ocultou");
            setAvisos((m) =>
              new Map(m).set(k, {
                tipo: "lugar",
                texto: `Você não vai ver ${s.lugar.nome} nas sugestões`,
                desfazer: () => {
                  void supabase.rpc("desfazer_ocultar", { p_estab: lugarId });
                  tirarAviso(k);
                },
              }),
            );
          },
          aoVerMenos: () => {
            void guardarPreferencia("pilar", pilar, 7);
            setAvisos((m) =>
              new Map(m).set(k, {
                tipo: "autor",
                texto: "Você vai ver menos sugestões assim",
                desfazer: () => {
                  void desfazerPreferencia("pilar", pilar);
                  tirarAviso(k);
                },
              }),
            );
          },
        }}
      />
    );
  };
  // Publicações visíveis: sem as escondidas antes; quem a pessoa quer ver menos desce para o fim.
  // (Escolhas feitas agora valem a partir da próxima abertura do feed; na hora, o post vira o aviso com "Desfazer".)
  const lista = useMemo(() => {
    if (!pubs) return pubs;
    const vis = pubs.filter((p) => !prefs.posts.has(`${p.tipo === "pessoa" ? "pessoa" : "lugar"}:${p.id}`));
    return [...vis.filter((p) => !prefs.autores.has(autorDe(p))), ...vis.filter((p) => prefs.autores.has(autorDe(p)))];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pubs, prefs]);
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
    Promise.all([contarCompartilhamentos("lugar", deLugar), contarCompartilhamentos("pessoa", dePessoa)]).then(([a, b]) => {
      const m = new Map<string, number>();
      a.forEach((v, k) => m.set(`lugar:${k}`, v));
      b.forEach((v, k) => m.set(`pessoa:${k}`, v));
      setCompart(m);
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
      }).finally(() => setStoriesProntos(true)),
    [usuario],
  );
  const temMeu = grupos[0]?.meu === true;
  const outrosGrupos = temMeu ? grupos.slice(1) : grupos;
  useEffect(() => {
    void carregarStories();
  }, [carregarStories]);
  useEffect(() => {
    buscarFeed(usuario).then(ordenarPorNota).then((l) => setPubs(ordenarComLimites(l)));
    // Nova publicação ou story feitos pelo "+" do topo.
    const atualizar = () => {
      buscarFeed(usuario).then(ordenarPorNota).then((l) => setPubs(ordenarComLimites(l)));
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

  // Lugares e eventos que entram no meio das publicações.
  const [recomendados, setRecomendados] = useState<{ estabelecimento_id: string; motivos: string[]; evento_nome: string | null; distancia_m: number | null }[]>([]);
  const [daGalera, setDaGalera] = useState<EventoParaMim[]>([]);
  // Pilares do algoritmo (atualização 078): conhecido, novo com afinidade, possibilidade.
  const [afinidade, setAfinidade] = useState<{ estabelecimento_id: string; pilar: Pilar | null; afinidade: number; conhecimento: number; qualidade: number; motivo: string | null }[]>([]);
  const [contaNova, setContaNova] = useState(false);
  useEffect(() => {
    void supabase.auth.getUser().then(({ data }) => {
      const criada = data.user?.created_at ? new Date(data.user.created_at).getTime() : 0;
      setContaNova(!!criada && Date.now() - criada < 7 * 86400 * 1000);
    });
  }, []);
  useEffect(() => {
    void supabase
      .rpc("minha_afinidade_lugares", { p_lat: pos?.[0] ?? null, p_lng: pos?.[1] ?? null })
      .then(({ data, error }) => setAfinidade(error ? [] : ((data ?? []) as typeof afinidade)));
  }, [pos]);
  useEffect(() => {
    void supabase
      .rpc("recomendados", { p_lat: pos?.[0] ?? null, p_lng: pos?.[1] ?? null, p_limite: 10 })
      .then(({ data, error }) => setRecomendados(error ? [] : ((data ?? []) as typeof recomendados)));
    void eventosParaMim(pos).then(setDaGalera);
  }, [pos]);
  const sugestoes = useMemo(() => {
    const porId = new Map(lugares.map((l) => [l.id, l]));
    const agora = Date.now();
    const eventoHoje = new Map<string, string>();
    for (const e of eventos) {
      const t = new Date(e.inicio).getTime();
      if (e.estabelecimento && t - agora < 18 * 3600 * 1000 && !eventoHoje.has(e.estabelecimento.id)) eventoHoje.set(e.estabelecimento.id, e.nome);
    }
    const perto: Sugestao[] = emAlta.lista.slice(0, 6).map((l) => ({ tipo: "perto", lugar: l, resumo: resumos.get(l.id), distancia: dist(l), destaque: eventoHoje.get(l.id) ?? null }));
    const combina: Sugestao[] = recomendados
      .filter((r) => porId.has(r.estabelecimento_id))
      .map((r) => {
        const l = porId.get(r.estabelecimento_id)!;
        return { tipo: "combina", lugar: l, motivos: r.motivos ?? [], destaque: r.evento_nome ?? eventoHoje.get(l.id) ?? null, distancia: r.distancia_m != null ? r.distancia_m / 1000 : dist(l) };
      });
    const destaque: Sugestao[] = eventos.filter((e) => new Date(e.inicio).getTime() - agora < 7 * 86400 * 1000).slice(0, 6).map((e) => ({ tipo: "evento", evento: e }));
    const galera: Sugestao[] = daGalera.slice(0, 6).map((e) => ({ tipo: "galera", evento: e }));
    // Com os pilares: os lugares seguem a proporção do momento (base 40/40/20) e cada cartão diz o motivo.
    const comPilar = afinidade.filter((a) => a.pilar && porId.has(a.estabelecimento_id));
    if (comPilar.length) {
      const filas: Record<Pilar, Sugestao[]> = { conhecido: [], afinidade: [], possibilidade: [] };
      const ordem: Record<Pilar, (a: (typeof comPilar)[number]) => number> = {
        conhecido: (a) => a.conhecimento + emAlta.peso(porId.get(a.estabelecimento_id)!) / 10,
        afinidade: (a) => a.afinidade,
        possibilidade: (a) => a.qualidade,
      };
      for (const p of ["conhecido", "afinidade", "possibilidade"] as Pilar[])
        filas[p] = comPilar
          .filter((a) => a.pilar === p)
          .sort((x, y) => ordem[p](y) - ordem[p](x))
          .map((a) => {
            const l = porId.get(a.estabelecimento_id)!;
            return { tipo: "perto", lugar: l, resumo: resumos.get(l.id), distancia: dist(l), destaque: eventoHoje.get(l.id) ?? null, pilar: p, motivo: a.motivo };
          });
      const pesos = pesosDosPilares(contaNova, new Date(), prefs.pilares);
      const vez: Record<Pilar, number> = { conhecido: 0, afinidade: 0, possibilidade: 0 };
      const lugares: Sugestao[] = [];
      while (lugares.length < 12) {
        const n = lugares.length + 1;
        const livres = (Object.keys(filas) as Pilar[]).filter((p) => vez[p] < filas[p].length);
        if (!livres.length) break;
        const p = livres.sort((a, b) => pesos[b] * n - vez[b] - (pesos[a] * n - vez[a]))[0];
        lugares.push(filas[p][vez[p]++]);
      }
      // Os dois espaços de lugar da sequência (perto e combina) recebem a mesma fila, alternando.
      return montarSugestoes({ perto: lugares.filter((_, i) => i % 2 === 0), evento: destaque, combina: lugares.filter((_, i) => i % 2 === 1), galera });
    }
    return montarSugestoes({ perto, evento: destaque, combina, galera });
  }, [lugares, eventos, emAlta, resumos, dist, recomendados, daGalera, afinidade, contaNova, prefs.pilares]);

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
    <PreparoTela tipo="feed" pronto={pubs !== null && !carregando && storiesProntos}>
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
          <LivesNoFeed />
          {[...outrosGrupos.map((gr, i) => ({ gr, abrir: () => setVisor({ lista: "pessoas", inicio: temMeu ? i + 1 : i }) })), ...storiesEmAlta.map((gr, i) => ({ gr, abrir: () => setVisor({ lista: "lugares", inicio: i }) }))].map(({ gr, abrir }) => {
            const capa = gr.stories[0]?.foto_url;
            const nome = gr.tipo === "pessoa" ? gr.autor.usuario || gr.autor.nome : gr.autor.nome;
            return (
              <li key={`${gr.tipo}-${gr.autor.id}`} className="shrink-0">
                <button
                  onClick={abrir}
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

      <PedirNotificacoes />

      {/* Publicações, com lugares e eventos no meio (1 cartão a cada 2 publicações) */}
      <section className="mt-1">
        {pubs === null || carregando ? (
          <Carregando compacto />
        ) : pubs.length === 0 && sugestoes.length > 0 ? (
          <ul className="space-y-3 px-2.5 pt-2">
            {sugestoes.map((sg) => (
              <Fragment key={chaveSugestao(sg)}>{sugestaoComMenu(sg)}</Fragment>
            ))}
          </ul>
        ) : pubs.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-destaque-suave text-destaque">
              <Newspaper className="h-5 w-5" />
            </span>
            <p className="mt-3 text-sm text-suave">Nenhuma publicação ainda. Publique pelo + no topo ou siga lugares e pessoas.</p>
          </div>
        ) : (
          <>
          <ul className="space-y-3 px-2.5 pt-2">
            {(lista ?? []).map((p, indice) => {
              // A tela sempre começa com publicações; as sugestões entram depois das duas primeiras, a cada duas.
              const sugestao = indice >= 2 && indice % 2 === 0 ? sugestoes[indice / 2 - 1] : undefined;
              const ehPessoa = p.tipo === "pessoa" && !!p.pessoa;
              const minha = ehPessoa && p.pessoa!.id === usuario;
              const tipoPub = ehPessoa ? "pessoa" : "lugar";
              const linkAutor = ehPessoa ? (minha ? "/perfil" : `/p/${p.pessoa!.usuario}`) : `/lugar/${p.estabelecimento.id}`;
              const ondeFoi = ehPessoa ? p.local : null;
              const aviso = avisos.get(`${tipoPub}:${p.id}`);
              return (
                <Fragment key={p.id}>
                {sugestao && sugestaoComMenu(sugestao)}
                {indice % 20 === 10 && comunidades[(indice - 10) / 20] && <CartaoComunidade c={comunidades[(indice - 10) / 20]} />}
                {aviso ? (
                  <li className="flex items-center gap-3 rounded-[20px] border border-dashed border-borda bg-superficie px-4 py-3.5">
                    <span className="min-w-0 flex-1 text-[14px]">
                      {aviso.texto}
                      <span className="block text-[12.5px] text-suave">{aviso.tipo === "post" ? "Você vai ver menos posts assim." : "Vale por 30 dias."}</span>
                    </span>
                    <button onClick={aviso.desfazer} className="shrink-0 text-[14px] font-semibold text-destaque">
                      Desfazer
                    </button>
                  </li>
                ) : (
                <li data-medir={ehPessoa ? (ondeFoi?.id ? `feed|${ondeFoi.id}|` : undefined) : `feed|${p.estabelecimento.id}|`} className="relative overflow-hidden rounded-[20px] border border-borda/60 bg-superficie">
                  {/* Quem publicou, onde e quando */}
                  <div className="flex items-center gap-2.5 px-3 pb-2 pt-3">
                    <Link to={linkAutor} className="flex min-w-0 flex-1 items-center gap-2.5">
                      {ehPessoa ? (
                        <Avatar nome={p.pessoa!.nome} foto={p.pessoa!.foto_url} tamanho="lg" quadrado />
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
                      <BotaoRole
                        lugar={p.estabelecimento}
                        icone="h-3.5 w-3.5"
                        corIcone="text-magenta"
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-borda px-2.5 py-1.5 text-[12.5px] font-semibold hover:bg-elevado"
                      />
                    )}
                    {!minha && (
                      <button onClick={() => setMenuDe(menuDe === p.id ? null : p.id)} className="-mr-1 shrink-0 rounded-full p-1.5 text-suave hover:bg-elevado" aria-label="Mais opções">
                        <MoreVertical className="h-5 w-5" />
                      </button>
                    )}
                    {menuDe === p.id && (
                      <div className="absolute right-3 top-12 z-20 min-w-[230px] overflow-hidden rounded-xl border border-borda bg-superficie shadow-xl">
                        <button
                          onClick={() => {
                            setMenuDe(null);
                            naoQueroVer(p);
                          }}
                          className="flex w-full items-center gap-2.5 border-b border-borda px-4 py-3 text-left text-sm hover:bg-elevado"
                        >
                          <Ban className="h-4 w-4 shrink-0" />
                          <span>
                            Não quero ver isso
                            <span className="block text-[12px] text-suave">Some do seu feed agora</span>
                          </span>
                        </button>
                        <button
                          onClick={() => {
                            setMenuDe(null);
                            verMenosDe(p);
                          }}
                          className="flex w-full items-center gap-2.5 border-b border-borda px-4 py-3 text-left text-sm hover:bg-elevado"
                        >
                          <EyeOff className="h-4 w-4 shrink-0" />
                          <span>
                            Ver menos de {nomeDe(p)}
                            <span className="block text-[12px] text-suave">Aparece menos por 30 dias</span>
                          </span>
                        </button>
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
                      {p.texto && <TextoComMencoes texto={p.texto} />}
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
                      <VideoPost src={p.video_url} capa={p.foto_url} aoAbrir={() => setVideoAberto(p.id)} className="aspect-[4/5] w-full object-cover" mudo={mudoVideos} semBotaoSom />
                      <button
                        onClick={() => {
                          pararPrevia();
                          setSomDe(null);
                          setMudoVideos((m) => !m);
                        }}
                        className="absolute bottom-3 right-3 flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white"
                        aria-label={mudoVideos ? "Ligar o som" : "Tirar o som"}
                      >
                        {!mudoVideos ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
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

                  {/* Brindar · Resenhar · Compartilhar */}
                  <div className="flex items-center justify-between gap-2 px-3.5 py-3">
                    <div className="flex items-center gap-2">
                      <BotaoBrindar
                        pilula="claro"
                        ativo={p.curti}
                        total={p.curtidas}
                        aoBrindar={() => void curtir(p)}
                        aoVerQuem={() => setQuemBrindou({ tipo: tipoPub, id: p.id })}
                      />
                      <button
                        onClick={() => setComentando({ tipo: tipoPub, id: p.id })}
                        className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-full bg-elevado px-3.5 text-[13.5px] font-semibold tabular-nums text-texto transition active:scale-95"
                        aria-label={`Resenhar (${totais.get(chaveComentario(p)) ?? 0} resenhas)`}
                      >
                        <IconePapo className="h-[18px] w-[18px]" strokeWidth={2} />
                        {!!totais.get(chaveComentario(p)) && <span className="leading-none">{totais.get(chaveComentario(p))}</span>}
                      </button>
                    </div>
                    <BotaoCompartilhar
                      total={compart.get(chaveComentario(p)) ?? 0}
                      aoCompartilhar={async () => {
                        const n = await compartilharPublicacao(tipoPub, p.id, ehPessoa ? p.local?.nome : p.estabelecimento.nome);
                        if (n != null) setCompart((m) => new Map(m).set(chaveComentario(p), n));
                      }}
                    />
                  </div>
                </li>
                )}
                </Fragment>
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
          aoCompartilhar={(n) => setCompart((m) => new Map(m).set(chaveComentario(aberta), n))}
          aoCurtir={() => void curtir(aberta)}
          aoComentar={() => setComentando({ tipo: aberta.tipo === "pessoa" ? "pessoa" : "lugar", id: aberta.id })}
          extra={
            aberta.tipo !== "pessoa" && (
              <BotaoRole lugar={aberta.estabelecimento} className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3.5 py-1.5 text-[13px] font-medium backdrop-blur" />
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
    </PreparoTela>
  );
}
