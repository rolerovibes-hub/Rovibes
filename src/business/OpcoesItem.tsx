import { useEffect, useState } from "react";
import clsx from "clsx";
import { ListPlus, Plus, Sparkles, Trash2 } from "lucide-react";
import { mensagemDeErro, supabase } from "@/lib/supabase";

interface OpcaoEd {
  id: string;
  nome: string;
  preco: string;
}
interface GrupoEd {
  id: string;
  nome: string;
  obrigatorio: boolean;
  maximo: number;
  opcoes: OpcaoEd[];
}

const novoId = () => crypto.randomUUID();

/**
 * Opções do item (ex.: "Base: Vodka ou Gin + R$ 4,00") e "Peça junto" (sugestões na hora de pedir no App).
 * Aparece no editar item do Cardápio, depois que o item foi salvo.
 */
export function OpcoesItem({ estab, item, outros }: { estab: string; item: string; outros: { id: string; nome: string }[] }) {
  const [grupos, setGrupos] = useState<GrupoEd[] | null>(null);
  const [sugestoes, setSugestoes] = useState<string[]>([]);
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [semBanco, setSemBanco] = useState(false);

  useEffect(() => {
    void (async () => {
      const [g, o, i] = await Promise.all([
        supabase.from("cardapio_opcoes_grupos").select("id, nome, minimo, maximo, ordem").eq("item_id", item).order("ordem"),
        supabase.from("cardapio_opcoes").select("id, grupo_id, nome, preco, ordem").eq("estabelecimento_id", estab).order("ordem"),
        supabase.from("cardapio_itens").select("sugestoes").eq("id", item).maybeSingle(),
      ]);
      if (g.error || o.error) {
        setSemBanco(true);
        return setGrupos([]);
      }
      setGrupos(
        (g.data ?? []).map((x) => ({
          id: x.id as string,
          nome: x.nome as string,
          obrigatorio: (x.minimo as number) > 0,
          maximo: x.maximo as number,
          opcoes: (o.data ?? [])
            .filter((y) => y.grupo_id === x.id)
            .map((y) => ({ id: y.id as string, nome: y.nome as string, preco: Number(y.preco) ? String(y.preco).replace(".", ",") : "" })),
        })),
      );
      setSugestoes(((i.data as { sugestoes?: string[] } | null)?.sugestoes ?? []) as string[]);
    })();
  }, [estab, item]);

  if (!grupos) return null;
  if (semBanco) return <p className="mt-4 text-[13px] text-suave">Opções do item e "Peça junto": falta aplicar a atualização 065 do banco.</p>;

  const mudarGrupo = (gid: string, p: Partial<GrupoEd>) => setGrupos((gs) => gs!.map((g) => (g.id === gid ? { ...g, ...p } : g)));
  const mudarOpcao = (gid: string, oid: string, p: Partial<OpcaoEd>) =>
    setGrupos((gs) => gs!.map((g) => (g.id === gid ? { ...g, opcoes: g.opcoes.map((o) => (o.id === oid ? { ...o, ...p } : o)) } : g)));

  const salvar = async () => {
    setErro("");
    setOk("");
    for (const g of grupos) {
      if (!g.nome.trim()) return setErro("Dê um nome para cada grupo de opções (ex.: Base, Tamanho, Adicionais).");
      if (!g.opcoes.some((o) => o.nome.trim())) return setErro(`O grupo "${g.nome}" precisa de pelo menos uma opção.`);
    }
    setOcupado(true);
    try {
      const ids = grupos.map((g) => g.id);
      const { data: antes } = await supabase.from("cardapio_opcoes_grupos").select("id").eq("item_id", item);
      const remover = (antes ?? []).map((x) => x.id as string).filter((x) => !ids.includes(x));
      if (remover.length) {
        const { error } = await supabase.from("cardapio_opcoes_grupos").delete().in("id", remover);
        if (error) throw error;
      }
      if (grupos.length) {
        const { error } = await supabase.from("cardapio_opcoes_grupos").upsert(
          grupos.map((g, n) => {
            const qtd = g.opcoes.filter((o) => o.nome.trim()).length;
            const maximo = Math.max(1, Math.min(g.maximo, qtd));
            return { id: g.id, estabelecimento_id: estab, item_id: item, nome: g.nome.trim(), minimo: g.obrigatorio ? 1 : 0, maximo, ordem: n };
          }),
        );
        if (error) throw error;
        const opcoes = grupos.flatMap((g) =>
          g.opcoes
            .filter((o) => o.nome.trim())
            .map((o, n) => ({ id: o.id, estabelecimento_id: estab, grupo_id: g.id, nome: o.nome.trim(), preco: Number(o.preco.replace(/\./g, "").replace(",", ".")) || 0, ordem: n })),
        );
        const { data: velhas } = await supabase.from("cardapio_opcoes").select("id").in("grupo_id", ids);
        const tirar = (velhas ?? []).map((x) => x.id as string).filter((x) => !opcoes.some((o) => o.id === x));
        if (tirar.length) {
          const { error: e2 } = await supabase.from("cardapio_opcoes").delete().in("id", tirar);
          if (e2) throw e2;
        }
        const { error: e3 } = await supabase.from("cardapio_opcoes").upsert(opcoes);
        if (e3) throw e3;
      }
      const { error: e4 } = await supabase.from("cardapio_itens").update({ sugestoes }).eq("id", item);
      if (e4) throw e4;
      setOk("Opções salvas.");
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="mt-5 space-y-5 border-t border-borda pt-5">
      <section>
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 font-semibold">
              <ListPlus className="h-4 w-4 text-destaque" />
              Opções do item
            </h3>
            <p className="text-[13px] text-suave">Ex.: Base (Vodka ou Gin + R$ 4,00), Ponto da carne, Adicionais.</p>
          </div>
          <button type="button" className="botao h-9 shrink-0" onClick={() => setGrupos([...grupos, { id: novoId(), nome: "", obrigatorio: true, maximo: 1, opcoes: [{ id: novoId(), nome: "", preco: "" }] }])}>
            <Plus className="h-4 w-4" />
            Grupo de opções
          </button>
        </div>
        <div className="mt-3 space-y-3">
          {grupos.map((g) => (
            <div key={g.id} className="rounded-xl border border-borda p-3">
              <div className="flex flex-wrap items-center gap-2">
                <input className="entrada h-10 min-w-[160px] flex-1" placeholder="Nome do grupo (ex.: Base)" value={g.nome} onChange={(e) => mudarGrupo(g.id, { nome: e.target.value })} />
                <select className="entrada h-10 w-auto" value={g.obrigatorio ? "1" : "0"} onChange={(e) => mudarGrupo(g.id, { obrigatorio: e.target.value === "1" })}>
                  <option value="1">Obrigatório</option>
                  <option value="0">Opcional</option>
                </select>
                <label className="flex items-center gap-1.5 text-[13px] text-suave">
                  Escolher até
                  <input type="number" min={1} max={20} className="entrada codigo h-10 w-16" value={g.maximo} onChange={(e) => mudarGrupo(g.id, { maximo: Math.max(1, Math.min(20, Number(e.target.value) || 1)) })} />
                </label>
                <button type="button" className="botao h-10 w-10 px-0 text-perigo" onClick={() => setGrupos(grupos.filter((x) => x.id !== g.id))} aria-label="Apagar grupo">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <ul className="mt-2 space-y-1.5">
                {g.opcoes.map((o) => (
                  <li key={o.id} className="flex items-center gap-2">
                    <input className="entrada h-9 flex-1" placeholder="Opção (ex.: Gin)" value={o.nome} onChange={(e) => mudarOpcao(g.id, o.id, { nome: e.target.value })} />
                    <span className="flex items-center gap-1 text-[13px] text-suave">
                      + R$
                      <input inputMode="decimal" className="entrada codigo h-9 w-20" placeholder="0,00" value={o.preco} onChange={(e) => mudarOpcao(g.id, o.id, { preco: e.target.value })} />
                    </span>
                    <button type="button" className="rounded p-1.5 text-suave hover:text-perigo" onClick={() => mudarGrupo(g.id, { opcoes: g.opcoes.filter((x) => x.id !== o.id) })} aria-label="Apagar opção">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
              <button type="button" className="mt-2 text-[13px] font-semibold text-destaque" onClick={() => mudarGrupo(g.id, { opcoes: [...g.opcoes, { id: novoId(), nome: "", preco: "" }] })}>
                + Opção
              </button>
            </div>
          ))}
          {grupos.length === 0 && <p className="text-[13px] text-suave">Sem opções: o cliente pede o item como está.</p>}
        </div>
      </section>

      <section>
        <h3 className="flex items-center gap-2 font-semibold">
          <Sparkles className="h-4 w-4 text-destaque" />
          Peça junto
        </h3>
        <p className="text-[13px] text-suave">Até 3 itens sugeridos quando o cliente abre este item. Sem escolha, o RoVibes sugere pelo que mais sai junto.</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {outros
            .filter((x) => x.id !== item)
            .map((x) => {
              const on = sugestoes.includes(x.id);
              return (
                <button
                  type="button"
                  key={x.id}
                  aria-pressed={on}
                  onClick={() => setSugestoes(on ? sugestoes.filter((s) => s !== x.id) : sugestoes.length >= 3 ? sugestoes : [...sugestoes, x.id])}
                  className={clsx("rounded-full border px-3 py-1.5 text-[13px]", on ? "border-marca bg-marca/15 font-semibold text-destaque" : "border-borda text-suave hover:text-texto")}
                >
                  {x.nome}
                </button>
              );
            })}
        </div>
      </section>

      {erro && <p className="text-sm text-perigo">{erro}</p>}
      {ok && <p className="text-sm text-ok">{ok}</p>}
      <button type="button" className="botao-principal" disabled={ocupado} onClick={() => void salvar()}>
        {ocupado ? "Salvando..." : "Salvar opções e sugestões"}
      </button>
    </div>
  );
}
