import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import clsx from "clsx";
import { ArrowLeft, Plus, Search, Users, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { Carregando } from "@/components/Carregando";

/**
 * Comunidades (passo 8 do plano do algoritmo, versão inicial): pessoas reunidas por um interesse e, se quiser, um bairro.
 * Cada comunidade tem uma conversa em grupo. Entrar na comunidade = entrar na conversa.
 */
export interface ComunidadeResumo {
  id: string;
  nome: string;
  descricao: string | null;
  gosto: string | null;
  emoji: string | null;
  bairro: string | null;
  membros: number;
  amigos?: number;
  sou_membro?: boolean;
  conversa_id?: string | null;
  motivo: string | null;
}

/** Capa da comunidade: o emoji do interesse num fundo da marca (ou a inicial do nome). */
export function CapaComunidade({ c, tamanho = "h-14 w-14 text-2xl" }: { c: Pick<ComunidadeResumo, "nome" | "emoji">; tamanho?: string }) {
  return (
    <span className={clsx("flex shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#7c3aed] to-[#db2777] font-bold text-white", tamanho)}>
      {c.emoji || c.nome.slice(0, 1).toUpperCase()}
    </span>
  );
}

const linhaDe = (c: ComunidadeResumo) =>
  [c.gosto, c.bairro, `${c.membros} ${c.membros === 1 ? "membro" : "membros"}`].filter(Boolean).join(" · ");

/** Cartão de sugestão no feed (1 a cada 20 posts, só para contas com 7 dias ou mais). */
export function CartaoComunidade({ c }: { c: ComunidadeResumo }) {
  const navegar = useNavigate();
  const [entrando, setEntrando] = useState(false);
  const entrar = async () => {
    setEntrando(true);
    const { data, error } = await supabase.rpc("entrar_comunidade", { p_comunidade: c.id });
    setEntrando(false);
    if (!error && data) navegar(`/chat/${data as string}`);
  };
  return (
    <li className="relative overflow-hidden rounded-[20px] border border-borda/60 bg-superficie">
      <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-3.5">
        <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-suave">
          <Users className="h-4 w-4 text-destaque" />
          Comunidade para você
        </span>
        <Link to="/comunidades" className="text-[13px] font-semibold text-destaque">
          Ver todas
        </Link>
      </div>
      <Link to={`/comunidade/${c.id}`} className="flex gap-3 px-3 pb-3">
        <CapaComunidade c={c} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[16px] font-semibold">{c.nome}</span>
          <span className="block truncate text-[13px] text-suave">{linhaDe(c)}</span>
          {c.motivo && <span className="mt-1.5 inline-flex rounded-lg bg-destaque-suave px-2 py-1 text-[12px] font-semibold text-destaque">{c.motivo}</span>}
        </span>
      </Link>
      <div className="px-3 pb-3">
        <button onClick={() => void entrar()} disabled={entrando} className="botao-principal h-11 w-full rounded-full text-[15px]">
          {entrando ? "Entrando..." : "Entrar na comunidade"}
        </button>
      </div>
    </li>
  );
}

function LinhaComunidade({ c }: { c: ComunidadeResumo }) {
  return (
    <li>
      <Link to={`/comunidade/${c.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-elevado">
        <CapaComunidade c={c} tamanho="h-12 w-12 text-xl" />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{c.nome}</span>
          <span className="block truncate text-[13px] text-suave">{linhaDe(c)}</span>
          {!c.sou_membro && c.motivo && <span className="block truncate text-[12px] font-semibold text-destaque">{c.motivo}</span>}
        </span>
      </Link>
    </li>
  );
}

type Gosto = { id: number; nome: string; emoji: string | null };

function FolhaCriar({ fechar }: { fechar: () => void }) {
  const navegar = useNavigate();
  const [nome, setNome] = useState("");
  const [descricao, setDescricao] = useState("");
  const [bairro, setBairro] = useState("");
  const [gosto, setGosto] = useState<number | null>(null);
  const [gostos, setGostos] = useState<Gosto[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  useEffect(() => {
    supabase
      .from("gostos")
      .select("id, nome, emoji")
      .eq("ativo", true)
      .order("ordem")
      .then(({ data }) => setGostos((data ?? []) as Gosto[]));
  }, []);
  const criar = async () => {
    setErro(null);
    setSalvando(true);
    const { data, error } = await supabase.rpc("criar_comunidade", { p_nome: nome, p_descricao: descricao, p_gosto: gosto, p_bairro: bairro });
    setSalvando(false);
    if (error) return setErro(error.message);
    navegar(`/comunidade/${data as string}`, { replace: true });
  };
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50" onClick={fechar}>
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-superficie p-5 pb-seguro" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">Criar comunidade</h2>
          <button onClick={fechar} className="rounded-full p-2 hover:bg-elevado" aria-label="Fechar">
            <X className="h-5 w-5" />
          </button>
        </div>
        <label className="block text-sm font-medium">
          Nome
          <input value={nome} onChange={(e) => setNome(e.target.value)} maxLength={50} placeholder="Ex.: Samba de domingo" className="entrada mt-1 w-full" />
        </label>
        <label className="mt-3 block text-sm font-medium">
          Sobre a comunidade (opcional)
          <textarea value={descricao} onChange={(e) => setDescricao(e.target.value)} maxLength={300} rows={3} className="entrada mt-1 w-full" />
        </label>
        <p className="mt-3 text-sm font-medium">Interesse</p>
        <div className="mt-1.5 flex flex-wrap gap-2">
          {gostos.map((g) => (
            <button
              key={g.id}
              onClick={() => setGosto((x) => (x === g.id ? null : g.id))}
              className={clsx("rounded-full border px-3 py-1.5 text-[13px]", gosto === g.id ? "border-marca bg-marca text-marca-texto" : "border-borda")}
            >
              {g.emoji ? `${g.emoji} ` : ""}
              {g.nome}
            </button>
          ))}
        </div>
        <label className="mt-3 block text-sm font-medium">
          Bairro (opcional)
          <input value={bairro} onChange={(e) => setBairro(e.target.value)} maxLength={60} className="entrada mt-1 w-full" />
        </label>
        {erro && <p className="mt-3 text-sm text-red-500">{erro}</p>}
        <button onClick={() => void criar()} disabled={salvando || nome.trim().length < 3} className="botao-principal mt-5 h-12 w-full rounded-full">
          {salvando ? "Criando..." : "Criar comunidade"}
        </button>
      </div>
    </div>
  );
}

export function Comunidades() {
  const navegar = useNavigate();
  const [termo, setTermo] = useState("");
  const [lista, setLista] = useState<ComunidadeResumo[] | null>(null);
  const [criando, setCriando] = useState(false);
  useEffect(() => {
    document.title = "Comunidades · RoVibes";
  }, []);
  useEffect(() => {
    const t = window.setTimeout(() => {
      supabase.rpc("listar_comunidades", { p_termo: termo.trim() || null, p_limite: 60 }).then(({ data }) => setLista((data ?? []) as ComunidadeResumo[]));
    }, 250);
    return () => window.clearTimeout(t);
  }, [termo]);
  const minhas = (lista ?? []).filter((c) => c.sou_membro);
  const outras = (lista ?? []).filter((c) => !c.sou_membro);
  return (
    <div className="pb-6">
      <div className="flex items-center gap-2 px-2 pt-3">
        <button onClick={() => navegar(-1)} className="rounded-full p-2 hover:bg-elevado" aria-label="Voltar">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <h1 className="flex-1 text-lg font-semibold">Comunidades</h1>
        <button onClick={() => setCriando(true)} className="rounded-full p-2 text-destaque hover:bg-elevado" aria-label="Criar comunidade">
          <Plus className="h-5 w-5" />
        </button>
      </div>
      <div className="px-4 pt-2">
        <label className="flex items-center gap-2 rounded-full bg-elevado px-4 py-2.5">
          <Search className="h-4 w-4 text-suave" />
          <input value={termo} onChange={(e) => setTermo(e.target.value)} placeholder="Buscar por nome, interesse ou bairro" className="w-full bg-transparent text-[15px] outline-none" />
        </label>
      </div>
      {lista === null ? (
        <Carregando compacto />
      ) : (
        <>
          {minhas.length > 0 && (
            <section className="mt-4">
              <h2 className="px-4 font-semibold">Suas comunidades</h2>
              <ul className="mt-1 divide-y divide-borda">{minhas.map((c) => <LinhaComunidade key={c.id} c={c} />)}</ul>
            </section>
          )}
          <section className="mt-4">
            <h2 className="px-4 font-semibold">{termo.trim() ? "Resultados" : "Para você"}</h2>
            {outras.length ? (
              <ul className="mt-1 divide-y divide-borda">{outras.map((c) => <LinhaComunidade key={c.id} c={c} />)}</ul>
            ) : (
              <div className="px-6 py-10 text-center">
                <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-destaque-suave text-destaque">
                  <Users className="h-5 w-5" />
                </span>
                <p className="mt-3 text-sm text-suave">{termo.trim() ? "Nenhuma comunidade encontrada." : "Ainda não há comunidades por aqui. Que tal criar a primeira?"}</p>
                <button onClick={() => setCriando(true)} className="botao-principal mx-auto mt-4 h-11 rounded-full px-6">
                  Criar comunidade
                </button>
              </div>
            )}
          </section>
        </>
      )}
      {criando && <FolhaCriar fechar={() => setCriando(false)} />}
    </div>
  );
}
