import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { mensagemDeErro, supabase } from "@/lib/supabase";
import { Carregando } from "@/components/Carregando";

const TIPOS: Record<string, { titulo: string; vazio: string }> = {
  brindes: { titulo: "Brindes", vazio: "As publicações que você brindar aparecem aqui." },
  salvos: { titulo: "Salvos", vazio: "Toque em Salvar na página de um lugar para guardá-lo aqui." },
  vistos: { titulo: "Vistos", vazio: "Os lugares e eventos que você abrir aparecem aqui." },
  checkins: { titulo: "Check-ins", vazio: "Seus check-ins aparecem aqui." },
  resenhas: { titulo: "Resenhas", vazio: "Seus comentários nas publicações aparecem aqui." },
  interesses: { titulo: "Interesses", vazio: "Os eventos em que você marcar interesse aparecem aqui." },
  compartilhados: { titulo: "Compartilhados", vazio: "As publicações que você compartilhar aparecem aqui." },
};

interface Item {
  chave: string;
  titulo: string;
  detalhe: string | null;
  imagem: string | null;
  link: string;
  quando: string;
}

const POR_VEZ = 30;
const MAXIMO = 200;

/** Toque leva à interação em si: a resenha abre a publicação já no comentário. */
const destino = (tipo: string, i: Item) => (tipo === "resenhas" ? `${i.link}?comentario=${i.chave}` : i.link);

/** Perfil › Configurações › Atividades: uma lista por tipo (brindes, salvos, vistos...). */
export function Atividades() {
  const { tipo = "" } = useParams();
  const navegar = useNavigate();
  // Volta para a última tela; se abriu direto aqui (link), volta para as Configurações.
  const voltar = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navegar(-1);
    else navegar("/perfil?config=atividades", { replace: true });
  };
  const info = TIPOS[tipo];
  const [itens, setItens] = useState<Item[] | null>(null);
  const [limite, setLimite] = useState(POR_VEZ);
  const [erro, setErro] = useState("");
  const fim = useRef<HTMLDivElement>(null);
  const temMais = !!itens && itens.length >= limite && limite < MAXIMO;

  useEffect(() => {
    setItens(null);
    setLimite(POR_VEZ);
  }, [tipo]);

  useEffect(() => {
    if (!info) return;
    document.title = `${info.titulo} · RoVibes`;
    setErro("");
    let ativo = true;
    supabase.rpc("minhas_atividades", { p_tipo: tipo, p_limite: limite }).then(({ data, error }) => {
      if (!ativo) return;
      if (error) {
        setErro(/function|schema cache/i.test(error.message) ? "Falta aplicar a atualização 071 do banco." : mensagemDeErro(error));
        return setItens([]);
      }
      setItens((data ?? []) as Item[]);
    });
    return () => {
      ativo = false;
    };
  }, [tipo, info, limite]);

  // Rolou até o fim: carrega mais.
  useEffect(() => {
    const alvo = fim.current;
    if (!alvo || !temMais) return;
    const obs = new IntersectionObserver((e) => e[0]?.isIntersecting && setLimite((l) => Math.min(MAXIMO, l + POR_VEZ)), { rootMargin: "300px" });
    obs.observe(alvo);
    return () => obs.disconnect();
  }, [temMais, itens]);

  if (!info) return <Navigate to="/perfil" replace />;

  return (
    <div className="mx-auto max-w-xl pb-10">
      <div className="flex items-center gap-3 px-3 pt-3">
        <button onClick={voltar} className="flex h-9 w-9 items-center justify-center rounded-full bg-elevado" aria-label="Voltar">
          <ArrowLeft className="h-4 w-4" />
        </button>
        <h1 className="text-[17px] font-semibold">{info.titulo}</h1>
      </div>
      <div className="px-2 pt-3">
        {itens === null ? (
          <Carregando />
        ) : erro ? (
          <p className="cartao px-4 py-4 text-sm text-perigo">{erro}</p>
        ) : itens.length === 0 ? (
          <p className="cartao px-4 py-4 text-sm text-suave">{info.vazio}</p>
        ) : (
          <>
            <ul className="grid grid-cols-3 gap-1.5">
              {itens.map((i) => (
                <li key={i.chave}>
                  <Link to={destino(tipo, i)} className="relative block aspect-[3/4] w-full overflow-hidden rounded-xl bg-elevado" aria-label={i.titulo}>
                    {i.imagem ? (
                      <img src={i.imagem} alt="" loading="lazy" className="h-full w-full object-cover" />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center p-2 text-center text-[12px] font-semibold leading-tight text-suave">{i.titulo}</span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
            {temMais && <div ref={fim} className="h-10" />}
          </>
        )}
      </div>
    </div>
  );
}
