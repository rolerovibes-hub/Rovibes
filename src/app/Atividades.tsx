import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, ChevronRight } from "lucide-react";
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

const dataCurta = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });

/** Perfil › Configurações › Atividades: uma lista por tipo (brindes, salvos, vistos...). */
export function Atividades() {
  const { tipo = "" } = useParams();
  const navegar = useNavigate();
  const info = TIPOS[tipo];
  const [itens, setItens] = useState<Item[] | null>(null);
  const [erro, setErro] = useState("");

  useEffect(() => {
    if (!info) return;
    document.title = `${info.titulo} · RoVibes`;
    setItens(null);
    setErro("");
    supabase.rpc("minhas_atividades", { p_tipo: tipo, p_limite: 100 }).then(({ data, error }) => {
      if (error) {
        setErro(/function|schema cache/i.test(error.message) ? "Falta aplicar a atualização 071 do banco." : mensagemDeErro(error));
        return setItens([]);
      }
      setItens((data ?? []) as Item[]);
    });
  }, [tipo, info]);

  if (!info) return <Navigate to="/perfil" replace />;

  return (
    <div className="mx-auto max-w-xl pb-10">
      <div className="flex items-center gap-3 px-3 pt-3">
        <button onClick={() => navegar(-1)} className="flex h-9 w-9 items-center justify-center rounded-full bg-elevado" aria-label="Voltar">
          <ArrowLeft className="h-4 w-4" />
        </button>
        <h1 className="text-[17px] font-semibold">{info.titulo}</h1>
      </div>
      <div className="px-4 pt-4">
        {itens === null ? (
          <Carregando />
        ) : erro ? (
          <p className="cartao px-4 py-4 text-sm text-perigo">{erro}</p>
        ) : itens.length === 0 ? (
          <p className="cartao px-4 py-4 text-sm text-suave">{info.vazio}</p>
        ) : (
          <ul className="cartao divide-y divide-borda overflow-hidden">
            {itens.map((i) => (
              <li key={i.chave}>
                <Link to={i.link} className="flex items-center gap-3 px-3 py-2.5 hover:bg-elevado">
                  {i.imagem ? (
                    <img src={i.imagem} alt="" loading="lazy" className="h-12 w-12 shrink-0 rounded-xl bg-elevado object-cover" />
                  ) : (
                    <span className="h-12 w-12 shrink-0 rounded-xl bg-elevado" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{i.titulo}</span>
                    {i.detalhe && <span className="block truncate text-[13px] text-suave">{i.detalhe}</span>}
                  </span>
                  <span className="shrink-0 text-[12px] text-suave">{dataCurta(i.quando)}</span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-suave" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
