import { FormEvent, useCallback, useEffect, useState } from "react";
import clsx from "clsx";
import { Star } from "lucide-react";
import { mensagemDeErro, supabase } from "@/lib/supabase";
import { useSessao } from "@/lib/sessao";

interface Avaliacao {
  id: string;
  nota: number;
  comentario: string | null;
  atualizado_em: string;
  autor: string;
  minha: boolean | null;
}

export function Estrelas({ nota, tamanho = "h-4 w-4" }: { nota: number; tamanho?: string }) {
  return (
    <span className="inline-flex gap-0.5" aria-label={`${nota} de 5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} className={clsx(tamanho, i <= Math.round(nota) ? "fill-current text-alerta" : "text-borda")} />
      ))}
    </span>
  );
}

/** "★ 4,8 (12)" compacto para cartões. */
export function NotaCompacta({ nota, total }: { nota: number | null; total: number }) {
  if (!nota || !total) return null;
  return (
    <span className="inline-flex items-center gap-1 text-[13px]">
      <Star className="h-3.5 w-3.5 fill-current text-alerta" />
      <span className="font-medium">{nota.toLocaleString("pt-BR", { minimumFractionDigits: 1 })}</span>
      <span className="text-suave">({total})</span>
    </span>
  );
}

export function SecaoAvaliacoes({ estabelecimentoId, versao, aoMudar }: { estabelecimentoId: string; versao: number; aoMudar: () => void }) {
  const { sessao } = useSessao();
  const [lista, setLista] = useState<Avaliacao[]>([]);
  const [resumo, setResumo] = useState<{ nota: number | null; avaliacoes_30d: number; total: number } | null>(null);
  const [todas, setTodas] = useState(false);
  const [podeAvaliar, setPodeAvaliar] = useState(false);
  const [editando, setEditando] = useState(false);
  const [nota, setNota] = useState(0);
  const [comentario, setComentario] = useState("");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);

  const carregar = useCallback(async () => {
    const [a, p, r] = await Promise.all([
      supabase.rpc("avaliacoes_do_lugar", { p_estab: estabelecimentoId, p_limite: todas ? 200 : 2 }),
      sessao ? supabase.rpc("pode_avaliar", { p_estab: estabelecimentoId }) : Promise.resolve({ data: false }),
      supabase.rpc("nota_lugar", { p_estab: estabelecimentoId }),
    ]);
    setLista((a.data ?? []) as Avaliacao[]);
    setPodeAvaliar(!!p.data);
    const linha = ((r.data ?? []) as { nota: number | null; avaliacoes_30d: number; total: number }[])[0];
    setResumo(linha ? { nota: linha.nota == null ? null : Number(linha.nota), avaliacoes_30d: linha.avaliacoes_30d, total: linha.total } : null);
  }, [estabelecimentoId, sessao, todas]);

  useEffect(() => {
    void carregar();
  }, [carregar, versao]);

  const abrir = () => {
    setNota(0);
    setComentario("");
    setErro("");
    setEditando(true);
  };

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (!nota) {
      setErro("Escolha de 1 a 5 estrelas.");
      return;
    }
    setEnviando(true);
    setErro("");
    const { error } = await supabase.rpc("avaliar_lugar", { p_estab: estabelecimentoId, p_nota: nota, p_comentario: comentario.trim() || null });
    setEnviando(false);
    if (error) {
      setErro(/function|schema cache/i.test(error.message) ? "Falta aplicar a atualização 077 do banco." : mensagemDeErro(error));
      return;
    }
    setEditando(false);
    await carregar();
    aoMudar();
  };

  const total = resumo?.total ?? lista.length;

  return (
    <section className="px-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[17px] font-semibold">Avaliações</h2>
          {resumo?.nota != null && resumo.avaliacoes_30d > 0 && (
            <p className="flex flex-wrap items-center gap-x-1.5 text-[13px] text-suave">
              <Estrelas nota={resumo.nota} tamanho="h-3.5 w-3.5" />
              <span className="font-semibold text-texto">{resumo.nota.toLocaleString("pt-BR", { minimumFractionDigits: 1 })}</span>
              <span>
                · {resumo.avaliacoes_30d} {resumo.avaliacoes_30d === 1 ? "avaliação" : "avaliações"} nos últimos 30 dias
              </span>
            </p>
          )}
        </div>
        {podeAvaliar && !editando && (
          <button onClick={abrir} className="botao h-8 shrink-0 text-[13px]">
            Avaliar
          </button>
        )}
      </div>

      {editando && (
        <form onSubmit={enviar} className="cartao mb-3 space-y-3 p-4">
          <div className="flex gap-1" role="radiogroup" aria-label="Nota">
            {[1, 2, 3, 4, 5].map((i) => (
              <button key={i} type="button" role="radio" aria-checked={nota === i} aria-label={`${i} estrela${i > 1 ? "s" : ""}`} onClick={() => setNota(i)} className="p-1">
                <Star className={clsx("h-7 w-7", i <= nota ? "fill-current text-alerta" : "text-borda")} />
              </button>
            ))}
          </div>
          <textarea
            rows={3}
            maxLength={500}
            value={comentario}
            onChange={(e) => setComentario(e.target.value)}
            placeholder="Conte como foi (opcional)"
            className="entrada"
          />
          {erro && (
            <p role="alert" className="text-sm text-perigo">
              {erro}
            </p>
          )}
          <div className="flex gap-2">
            <button type="submit" disabled={enviando} className="botao-principal">
              {enviando ? "Enviando…" : "Publicar avaliação"}
            </button>
            <button type="button" onClick={() => setEditando(false)} className="botao">
              Cancelar
            </button>
          </div>
        </form>
      )}

      {lista.length === 0 ? (
        <p className="cartao px-4 py-6 text-center text-sm text-suave">
          Ainda sem avaliações. Quem faz check-in aqui pode avaliar.
        </p>
      ) : (
        <>
          <ul className="cartao divide-y divide-borda">
            {lista.map((a) => (
              <li key={a.id} className="px-4 py-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-medium">
                    {a.autor}
                    {a.minha ? <span className="ml-1.5 text-[12px] font-normal text-suave">(você)</span> : null}
                  </span>
                  <span className="text-[12px] text-suave">{new Date(a.atualizado_em).toLocaleDateString("pt-BR")}</span>
                </div>
                <Estrelas nota={a.nota} tamanho="h-3.5 w-3.5" />
                {a.comentario && <p className="mt-1 text-sm">{a.comentario}</p>}
              </li>
            ))}
          </ul>
          {!todas && total > lista.length && (
            <button className="botao mt-2 h-10 w-full" onClick={() => setTodas(true)}>
              Ver avaliações ({total})
            </button>
          )}
        </>
      )}
    </section>
  );
}
