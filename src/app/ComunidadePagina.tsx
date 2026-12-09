import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, LogOut, MessageCircle, Users } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { Carregando } from "@/components/Carregando";
import { CapaComunidade } from "./Comunidades";

interface Dados {
  id: string;
  nome: string;
  descricao: string | null;
  gosto: string | null;
  emoji: string | null;
  bairro: string | null;
  membros: number;
  sou_membro: boolean;
  papel: string | null;
  conversa_id: string | null;
  rostos: { id: string; nome: string; usuario: string | null; foto_url: string | null }[];
}

/** Página de uma comunidade: quem participa, sobre, e entrar / abrir a conversa / sair. */
export function ComunidadePagina() {
  const { id = "" } = useParams();
  const navegar = useNavigate();
  const [d, setD] = useState<Dados | null | undefined>(undefined);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const carregar = () =>
    supabase.rpc("dados_comunidade", { p_comunidade: id }).then(({ data }) => setD(((data ?? []) as Dados[])[0] ?? null));
  useEffect(() => {
    void carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(() => {
    if (d) document.title = `${d.nome} · RoVibes`;
  }, [d]);

  const entrar = async () => {
    setOcupado(true);
    setErro(null);
    const { data, error } = await supabase.rpc("entrar_comunidade", { p_comunidade: id });
    setOcupado(false);
    if (error) return setErro(error.message);
    navegar(`/chat/${data as string}`);
  };
  const sair = async () => {
    if (!window.confirm("Sair desta comunidade? Você também sai da conversa do grupo.")) return;
    setOcupado(true);
    await supabase.rpc("sair_comunidade", { p_comunidade: id });
    setOcupado(false);
    void carregar();
  };

  if (d === undefined) return <Carregando />;
  if (d === null)
    return (
      <div className="px-6 py-16 text-center">
        <p className="font-semibold">Comunidade não encontrada</p>
        <Link to="/comunidades" className="mt-3 inline-block text-sm font-semibold text-destaque">
          Ver comunidades
        </Link>
      </div>
    );

  return (
    <div className="pb-8">
      <div className="flex items-center gap-2 px-2 pt-3">
        <button onClick={() => navegar(-1)} className="rounded-full p-2 hover:bg-elevado" aria-label="Voltar">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <h1 className="text-lg font-semibold">Comunidade</h1>
      </div>
      <div className="flex flex-col items-center px-6 pt-4 text-center">
        <CapaComunidade c={d} tamanho="h-24 w-24 text-5xl" />
        <h2 className="mt-3 text-[22px] font-bold">{d.nome}</h2>
        <p className="mt-1 text-[14px] text-suave">{[d.gosto, d.bairro].filter(Boolean).join(" · ")}</p>
        <p className="mt-1 inline-flex items-center gap-1 text-[14px] text-suave">
          <Users className="h-4 w-4" />
          {d.membros} {d.membros === 1 ? "membro" : "membros"}
        </p>
        {d.rostos.length > 0 && (
          <div className="mt-3 flex justify-center">
            {d.rostos.slice(0, 8).map((p, i) => (
              <Link key={p.id} to={p.usuario ? `/p/${p.usuario}` : "#"} className={i > 0 ? "-ml-2" : ""}>
                {p.foto_url ? (
                  <img src={p.foto_url} alt={p.nome} className="h-9 w-9 rounded-full object-cover ring-2 ring-fundo" />
                ) : (
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-elevado text-sm font-semibold ring-2 ring-fundo">{p.nome.slice(0, 1)}</span>
                )}
              </Link>
            ))}
          </div>
        )}
      </div>
      {d.descricao && <p className="mx-4 mt-5 whitespace-pre-line rounded-2xl bg-superficie p-4 text-[15px]">{d.descricao}</p>}
      <div className="mx-4 mt-5 space-y-2">
        {d.sou_membro && d.conversa_id ? (
          <>
            <Link to={`/chat/${d.conversa_id}`} className="botao-principal flex h-12 w-full items-center justify-center gap-2 rounded-full text-[15px]">
              <MessageCircle className="h-4 w-4" />
              Abrir conversa do grupo
            </Link>
            <button onClick={() => void sair()} disabled={ocupado} className="botao flex h-11 w-full items-center justify-center gap-2 rounded-full text-[14px] text-red-500">
              <LogOut className="h-4 w-4" />
              Sair da comunidade
            </button>
          </>
        ) : (
          <button onClick={() => void entrar()} disabled={ocupado} className="botao-principal h-12 w-full rounded-full text-[15px]">
            {ocupado ? "Entrando..." : "Entrar na comunidade"}
          </button>
        )}
        {erro && <p className="text-center text-sm text-red-500">{erro}</p>}
      </div>
    </div>
  );
}
