import { PreparoTela, useAvisarPronto } from "@/components/Esqueleto";
import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { supabase } from "@/lib/supabase";
import { AtSign, Bookmark, ChevronDown, ChevronRight, Grid3x3, Lock, MapPinned, Pencil, UserPlus } from "lucide-react";
import { GradeMarcacoes } from "@/components/GradeMarcacoes";
import clsx from "clsx";
import { GradePublicacoes } from "@/components/GradePublicacoes";
import { Configuracoes } from "./Configuracoes";
import { useSessao } from "@/lib/sessao";
import { buscarPerfilPessoa, PerfilPessoa } from "@/lib/pessoas";
import { EditarPerfil } from "./EditarPerfil";
import { buscarStoriesPessoas, GrupoStories } from "./conteudo";
import { VisorStories } from "./VisorStories";
import { useAbaAtiva } from "@/lib/abaAtiva";

interface ItemLista {
  id: string;
  nome: string;
  detalhe: string;
}

function MinhasListas({ usuario, so }: { usuario: string; so: "salvos" | "checkins" }) {
  const [salvos, setSalvos] = useState<ItemLista[]>([]);
  const [checkins, setCheckins] = useState<ItemLista[]>([]);

  useEffect(() => {
    Promise.all([
      supabase
        .from("salvos")
        .select("criado_em, estabelecimento:estabelecimentos(id, nome, bairro)")
        .eq("usuario_id", usuario)
        .order("criado_em", { ascending: false })
        .limit(30),
      supabase
        .from("checkins")
        .select("id, criado_em, estabelecimento:estabelecimentos(id, nome)")
        .eq("usuario_id", usuario)
        .order("criado_em", { ascending: false })
        .limit(10),
    ]).then(([a, b]) => {
      type Linha = { id?: string; criado_em: string; estabelecimento: { id: string; nome: string; bairro?: string | null } | null };
      setSalvos(
        ((a.data ?? []) as unknown as Linha[])
          .filter((x) => x.estabelecimento)
          .map((x) => ({ id: x.estabelecimento!.id, nome: x.estabelecimento!.nome, detalhe: x.estabelecimento!.bairro ?? "" })),
      );
      setCheckins(
        ((b.data ?? []) as unknown as Linha[])
          .filter((x) => x.estabelecimento)
          .map((x) => ({
            id: x.estabelecimento!.id,
            nome: x.estabelecimento!.nome,
            detalhe: new Date(x.criado_em).toLocaleString("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }),
          })),
      );
    });
  }, [usuario]);

  const lista = (titulo: string, Icone: typeof Bookmark, itens: ItemLista[], vazio: string) => (
    <section>
      <h2 className="mb-2 flex items-center gap-2 font-semibold">
        <Icone className="h-4 w-4 text-destaque" />
        {titulo}
      </h2>
      {itens.length === 0 ? (
        <p className="cartao px-4 py-4 text-sm text-suave">{vazio}</p>
      ) : (
        <ul className="cartao divide-y divide-borda">
          {itens.map((i, n) => (
            <li key={`${i.id}-${n}`}>
              <Link to={`/lugar/${i.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-elevado">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{i.nome}</span>
                  {i.detalhe && <span className="block text-[13px] text-suave">{i.detalhe}</span>}
                </span>
                <ChevronRight className="h-4 w-4 text-suave" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  return so === "salvos"
    ? lista("Lugares salvos", Bookmark, salvos, "Toque em Salvar na página de um lugar para guardá-lo aqui.")
    : lista("Meus check-ins", MapPinned, checkins, "Seus check-ins aparecem aqui.");
}

/** Foto em quadrado arredondado com contorno violeta (com story, abre o story). */
function FotoPerfil({ nome, foto, story, abrirStory, editar }: { nome: string; foto?: string | null; story: boolean; abrirStory: () => void; editar: () => void }) {
  const iniciais = nome
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
  const imagem = foto ? (
    <img src={foto} alt="" className="h-full w-full rounded-[26px] border-[3px] border-fundo object-cover" />
  ) : (
    <span className="flex h-full w-full items-center justify-center rounded-[26px] border-[3px] border-fundo bg-elevado text-3xl font-semibold text-destaque">{iniciais || "?"}</span>
  );
  return (
    <div className="relative">
      <div className={clsx("h-[118px] w-[118px] rounded-[30px] p-[3px]", story ? "bg-gradient-to-br from-marca via-fuchsia-400 to-marca" : "bg-gradient-to-br from-marca via-violet-400 to-marca")}>
        {story ? (
          <button onClick={abrirStory} className="block h-full w-full" aria-label="Ver seu story">
            {imagem}
          </button>
        ) : (
          imagem
        )}
      </div>
      <button
        onClick={editar}
        className="absolute -bottom-1 -right-1 flex h-8 w-8 items-center justify-center rounded-full border-[3px] border-fundo bg-marca text-marca-texto"
        aria-label="Trocar foto e editar perfil"
      >
        <Pencil className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

/** Pílula "Minha vibe": os gostos escolhidos pela pessoa; abre a escolha de gostos. */
function MinhaVibe({ usuario }: { usuario: string }) {
  const [gostos, setGostos] = useState<string[] | null>(null);
  useEffect(() => {
    void supabase
      .from("perfil_gostos")
      .select("gosto:gostos(nome, ordem)")
      .eq("usuario_id", usuario)
      .eq("origem", "escolha")
      .limit(12)
      .then(({ data }) => {
        type L = { gosto: { nome: string; ordem: number } | null };
        const lista = ((data ?? []) as unknown as L[])
          .map((x) => x.gosto)
          .filter((g): g is { nome: string; ordem: number } => !!g)
          .sort((a, b) => a.ordem - b.ordem)
          .map((g) => g.nome);
        setGostos(lista);
      });
  }, [usuario]);
  const texto = gostos === null ? "" : gostos.length ? gostos.slice(0, 2).join(" · ") : "Escolher";
  return (
    <Link
      to="/primeira-vibe?editar=1"
      className="mt-3 inline-flex max-w-full items-center gap-2 rounded-full border-[1.5px] border-marca/70 bg-marca/10 px-4 py-2 text-[14px] font-semibold"
    >
      <IconeVibe className="h-[18px] w-[18px] shrink-0 text-destaque" />
      <span className="truncate">Minha vibe{texto && ` · ${texto}`}</span>
      <ChevronDown className="h-4 w-4 shrink-0 text-destaque" />
    </Link>
  );
}

/** As barras do símbolo do RoVibes. */
function IconeVibe({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" className={className} aria-hidden="true">
      <path d="M6 15v-4M10 18V7M14 15V9M18 13v-2" />
    </svg>
  );
}

function Cabecalho() {
  const { sessao, perfil } = useSessao();
  const [dados, setDados] = useState<PerfilPessoa | null>(null);
  const [pedidos, setPedidos] = useState(0);
  const [stories, setStories] = useState<GrupoStories[]>([]);
  const [visor, setVisor] = useState(false);
  const [editando, setEditando] = useState(false);
  const [carregou, setCarregou] = useState(false);
  useAvisarPronto("cabecalho", carregou);
  const eu = sessao!.user.id;

  const carregar = useCallback(async () => {
    if (!perfil?.usuario) return setCarregou(true);
    const [d, pend, st] = await Promise.all([
      buscarPerfilPessoa(perfil.usuario).catch(() => null),
      supabase.from("seguidores_pessoas").select("seguidor_id", { count: "exact", head: true }).eq("seguido_id", eu).eq("situacao", "pendente"),
      buscarStoriesPessoas(eu, eu),
    ]);
    setDados(d);
    setPedidos(pend.count ?? 0);
    setStories(st);
    setCarregou(true);
  }, [perfil?.usuario, eu]);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  if (!perfil) return null;
  const numero = (n: number | undefined, rotulo: string, tipo: string, icone?: boolean) => (
    <Link to={perfil.usuario ? `/p/${perfil.usuario}/${tipo}` : "#"} className="flex-1 py-0.5 text-center">
      <span className="flex items-center justify-center gap-1.5 text-[20px] font-bold leading-tight">
        {icone && <IconeVibe className="h-5 w-5 text-destaque" />}
        {n ?? "–"}
      </span>
      <span className="block text-[13px] text-suave">{rotulo}</span>
    </Link>
  );

  return (
    <section className="flex flex-col items-center text-center">
      <FotoPerfil nome={perfil.nome || "?"} foto={perfil.foto_url} story={stories.length > 0} abrirStory={() => setVisor(true)} editar={() => setEditando(true)} />
      <h1 className="mt-3.5 text-[23px] font-bold leading-tight tracking-tight">{perfil.nome}</h1>
      {perfil.usuario && (
        <p className="mt-0.5 flex items-center gap-1 text-[15px] text-suave">
          @{perfil.usuario}
          {perfil.privado && <Lock className="h-3.5 w-3.5" aria-label="Perfil privado" />}
        </p>
      )}
      <MinhaVibe usuario={eu} />
      {perfil.bio && <p className="mt-2.5 whitespace-pre-line text-[14.5px] text-texto/85">{perfil.bio}</p>}
      {perfil.suspenso && <p className="mt-2 w-full rounded-lg bg-perigo/10 px-3 py-2 text-sm text-perigo">Sua conta está suspensa pela moderação do RoVibes.</p>}

      <div className="mt-4 flex w-full items-center rounded-2xl border border-borda/70 bg-superficie/85 py-3">
        {numero(dados?.seguidores, dados?.seguidores === 1 ? "seguidor" : "seguidores", "seguidores", true)}
        <span className="h-9 w-px bg-borda" />
        {numero(dados?.seguindo, "seguindo", "seguindo")}
      </div>
      <button
        className="mt-2.5 flex h-[46px] w-full items-center justify-center gap-2.5 rounded-2xl border border-borda/70 bg-superficie/85 text-[15px] font-semibold hover:bg-elevado"
        onClick={() => setEditando(true)}
      >
        <Pencil className="h-[18px] w-[18px]" />
        Editar perfil
      </button>
      {pedidos > 0 && perfil.usuario && (
        <Link to={`/p/${perfil.usuario}/seguidores`} className="cartao mt-3 flex w-full items-center gap-3 border-marca px-4 py-3 text-left hover:bg-elevado">
          <UserPlus className="h-5 w-5 text-destaque" />
          <span className="flex-1 text-sm font-medium">
            {pedidos} {pedidos === 1 ? "pedido" : "pedidos"} para seguir você
          </span>
          <ChevronRight className="h-4 w-4 text-suave" />
        </Link>
      )}
      {editando && (
        <EditarPerfil
          fechar={() => {
            setEditando(false);
            void carregar();
          }}
        />
      )}
      {visor && (
        <VisorStories
          grupos={stories}
          inicio={0}
          usuario={eu}
          fechar={() => {
            setVisor(false);
            void carregar();
          }}
        />
      )}
    </section>
  );
}

type Aba = "publicacoes" | "marcacoes" | "salvos" | "checkins";

export function Perfil() {
  const { sessao, perfil } = useSessao();
  const [busca, setBusca] = useSearchParams();
  const [aba, setAba] = useState<Aba>("publicacoes");
  const ativa = useAbaAtiva();
  if (!sessao || !perfil) return null;
  // Os três pontinhos ficam no topo do app (AppLayout) e abrem as configurações por aqui.
  // ?config=1 abre o início; ?config=atividades (etc.) abre direto naquela tela, para o "voltar" cair onde a pessoa estava.
  const config = ativa && !!busca.get("config");

  return (
    <PreparoTela tipo="perfil" partes={["cabecalho", "grade"]}>
    <div className="relative pb-6">
      {/* Brilho violeta suave no alto da tela */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 -top-14 h-[420px] bg-[radial-gradient(120%_70%_at_50%_0%,rgb(var(--marca)/0.16),transparent_70%)] dark:bg-[radial-gradient(120%_70%_at_50%_0%,rgb(var(--marca)/0.38),transparent_70%)]" />
      <div className="relative px-4 pt-3">
        <Cabecalho />
      </div>

      <div className="relative mt-5 grid grid-cols-4 border-b border-borda/60" role="tablist" aria-label="Conteúdo do perfil">
        {(
          [
            ["publicacoes", Grid3x3, "Publicações"],
            ["marcacoes", AtSign, "Marcações"],
            ["salvos", Bookmark, "Salvos"],
            ["checkins", MapPinned, "Check-ins"],
          ] as const
        ).map(([id, Icone, nome]) => (
          <button
            key={id}
            role="tab"
            aria-selected={aba === id}
            onClick={() => setAba(id)}
            className={clsx("relative flex flex-col items-center justify-center gap-0.5 py-2.5 text-[12.5px]", aba === id ? "font-bold text-destaque" : "text-suave")}
          >
            <Icone className="h-[18px] w-[18px]" />
            {nome}
            {aba === id && <span className="absolute inset-x-[14%] -bottom-px h-[3px] rounded-full bg-marca" />}
          </button>
        ))}
      </div>

      {aba === "publicacoes" ? (
        <GradePublicacoes pessoa={sessao.user.id} autor={{ nome: perfil.nome, usuario: perfil.usuario ?? null, foto_url: perfil.foto_url ?? null }} />
      ) : aba === "marcacoes" ? (
        <GradeMarcacoes pessoa={sessao.user.id} />
      ) : (
        <div className="px-4 pt-4">
          <MinhasListas usuario={sessao.user.id} so={aba} />
        </div>
      )}

      {config && (
        <Configuracoes
          fechar={() => {
            busca.delete("config");
            setBusca(busca, { replace: true });
          }}
        />
      )}
    </div>
    </PreparoTela>
  );
}
