import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { Check, Minus, Plus, Sparkles, Trash2, X } from "lucide-react";
import { Aviso, reais } from "@/components/Formulario";
import { mensagemDeErro, supabase } from "@/lib/supabase";
import { enviarFoto } from "@/lib/imagens";
import { DIAS_SEMANA } from "@/lib/beneficio";

export type Modalidade = "preco" | "combo" | "leve_pague";
export type TipoNovo = Modalidade | "cupom";

interface ItemBase {
  id: string;
  nome: string;
  preco: number | null;
  foto_url: string | null;
  categoria: string | null;
}

export interface PromoCardapio {
  id?: string;
  modalidade: Modalidade;
  titulo: string;
  descricao: string;
  selo: string;
  foto_url: string;
  preco_combo: string;
  leve: string;
  pague: string;
  inicio: string;
  fim: string;
  dias: number[];
  hora_inicio: string;
  hora_fim: string;
  banner: boolean;
  destaque: boolean;
  avisar: boolean;
  avisado: boolean;
  max_por_pedido: string;
  limite_total: string;
  situacao: "ativa" | "pausada" | "encerrada";
  itens: { item_id: string; quantidade: number; preco: string }[];
}

const NOME: Record<Modalidade, string> = { preco: "Preço promocional", combo: "Combo", leve_pague: "Leve mais, pague menos" };
const SELOS = ["", "Happy hour", "Oferta", "Só hoje", "Novidade", "Combo", "Imperdível"];
const num = (t: string) => (t.trim() === "" ? null : Number(t.replace(",", ".")));
const hojeIso = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

export const promoVazia = (m: Modalidade): PromoCardapio => ({
  modalidade: m,
  titulo: "",
  descricao: "",
  selo: m === "combo" ? "Combo" : "",
  foto_url: "",
  preco_combo: "",
  leve: m === "leve_pague" ? "3" : "",
  pague: m === "leve_pague" ? "2" : "",
  inicio: hojeIso(),
  fim: "",
  dias: [],
  hora_inicio: "",
  hora_fim: "",
  banner: true,
  destaque: m !== "leve_pague",
  avisar: false,
  avisado: false,
  max_por_pedido: "",
  limite_total: "",
  situacao: "ativa",
  itens: [],
});

/** Carrega uma promoção do cardápio para edição. */
export async function carregarPromoCardapio(id: string): Promise<PromoCardapio> {
  const { data, error } = await supabase
    .from("promocoes")
    .select("id, modalidade, titulo, descricao, selo, foto_url, preco_combo, leve, pague, inicio, fim, dias, hora_inicio, hora_fim, banner, destaque, avisar, avisado_em, max_por_pedido, limite_total, situacao, itens:promocao_itens(item_id, quantidade, preco)")
    .eq("id", id)
    .single();
  if (error) throw error;
  const p = data as Record<string, unknown> & { itens: { item_id: string; quantidade: number; preco: number | null }[] };
  const data10 = (v: unknown) => {
    if (!v) return "";
    const d = new Date(String(v));
    const z = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
  };
  const txt = (v: unknown) => (v == null ? "" : String(v));
  return {
    id: String(p.id),
    modalidade: p.modalidade as Modalidade,
    titulo: txt(p.titulo),
    descricao: txt(p.descricao),
    selo: txt(p.selo),
    foto_url: txt(p.foto_url),
    preco_combo: txt(p.preco_combo),
    leve: txt(p.leve),
    pague: txt(p.pague),
    inicio: data10(p.inicio),
    fim: data10(p.fim),
    dias: (p.dias as number[] | null) ?? [],
    hora_inicio: txt(p.hora_inicio).slice(0, 5),
    hora_fim: txt(p.hora_fim).slice(0, 5),
    banner: !!p.banner,
    destaque: !!p.destaque,
    avisar: !!p.avisar,
    avisado: !!p.avisado_em,
    max_por_pedido: txt(p.max_por_pedido),
    limite_total: txt(p.limite_total),
    situacao: p.situacao as PromoCardapio["situacao"],
    itens: (p.itens ?? []).map((x) => ({ item_id: x.item_id, quantidade: x.quantidade, preco: x.preco == null ? "" : String(x.preco) })),
  };
}

/* ------------------------------------------------------------------ */
/* Escolher o tipo                                                     */
/* ------------------------------------------------------------------ */

export function EscolherTipo({ cancelar, continuar }: { cancelar: () => void; continuar: (t: TipoNovo) => void }) {
  const [tipo, setTipo] = useState<TipoNovo>("preco");
  const cartoes: { t: TipoNovo; icone: string; nome: string; texto: string; ex1: string; ex2: React.ReactNode }[] = [
    { t: "preco", icone: "%", nome: "Preço promocional", texto: "Muda o preço de um ou mais produtos enquanto a promoção vale. Aparece no cardápio com o preço antigo riscado.", ex1: "Chopp 500ml", ex2: <><b>R$ 12,90</b> <s className="text-suave">R$ 15,90</s></> },
    { t: "combo", icone: "+", nome: "Combo", texto: "Junta produtos e vende por um preço fechado. Vira um item do cardápio, na categoria Combos.", ex1: "2 Drinks Tropicais", ex2: <><b>R$ 34,90</b> <s className="text-suave">R$ 39,80</s></> },
    { t: "leve_pague", icone: "3×2", nome: "Leve mais, pague menos", texto: "Leve X, pague Y nos produtos escolhidos. O desconto entra sozinho no pedido.", ex1: "Long necks", ex2: <b>Leve 3, pague 2</b> },
    { t: "cupom", icone: "✦", nome: "Cupom", texto: "A pessoa pega o cupom no App e usa no pedido: % de desconto, valor fixo ou item grátis, com pedido mínimo e limite.", ex1: "10% na conta", ex2: <span className="text-suave">acima de R$ 80</span> },
  ];
  return (
    <section className="cartao p-6">
      <h2 className="text-[22px] font-bold">Nova promoção</h2>
      <p className="mt-1 text-sm text-suave">Escolha como a promoção funciona. Todas podem ter dias, horário e aparecer como banner no cardápio do App.</p>
      <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cartoes.map((c) => (
          <button
            key={c.t}
            type="button"
            onClick={() => setTipo(c.t)}
            onDoubleClick={() => continuar(c.t)}
            className={clsx("flex flex-col rounded-2xl border p-4 text-left transition", tipo === c.t ? "border-marca bg-destaque-suave/40" : "border-borda hover:bg-elevado")}
          >
            <span className={clsx("grid h-10 w-10 place-items-center rounded-xl text-[17px] font-bold", tipo === c.t ? "bg-marca text-white" : "bg-elevado text-destaque")}>{c.icone}</span>
            <b className="mt-3 text-[16px]">{c.nome}</b>
            <span className="mt-1 flex-1 text-[13px] leading-snug text-suave">{c.texto}</span>
            <span className="mt-3 block rounded-xl border border-borda bg-fundo px-3 py-2 text-[13px]">
              <span className="block">{c.ex1}</span>
              <span className="block">{c.ex2}</span>
            </span>
          </button>
        ))}
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <button className="botao" onClick={cancelar}>
          Cancelar
        </button>
        <button className="botao-principal min-w-[180px]" onClick={() => continuar(tipo)}>
          Continuar
        </button>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Editor                                                              */
/* ------------------------------------------------------------------ */

function Bloco({ n, titulo, resumo, children, ancora }: { n: number; titulo: string; resumo?: string; children: React.ReactNode; ancora: string }) {
  return (
    <section id={ancora} className="cartao scroll-mt-4 p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2.5 text-[16px] font-semibold">
          <span className="grid h-6 w-6 place-items-center rounded-md bg-elevado text-[12px] text-suave">{n}</span>
          {titulo}
        </h3>
        {resumo && <span className="text-[13px] text-suave">{resumo}</span>}
      </div>
      {children}
    </section>
  );
}

function Chave({ ligado, mudar, children }: { ligado: boolean; mudar: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 py-2">
      <span className="text-[14px]">{children}</span>
      <button
        type="button"
        role="switch"
        aria-checked={ligado}
        onClick={() => mudar(!ligado)}
        className={clsx("relative h-6 w-11 shrink-0 rounded-full transition", ligado ? "bg-marca" : "bg-elevado ring-1 ring-borda")}
      >
        <span className={clsx("absolute top-1 h-4 w-4 rounded-full bg-white transition-all", ligado ? "left-6" : "left-1")} />
      </button>
    </label>
  );
}

const rotuloCurto = (t: string) => t.slice(0, 1).toUpperCase() + t.slice(1, 3);

function resumoQuando(p: PromoCardapio) {
  const dias = p.dias.length && p.dias.length < 7 ? [...p.dias].sort() : [];
  let d = "Todos os dias";
  if (dias.length) {
    const seguidos = dias.every((x, i) => i === 0 || x === dias[i - 1] + 1);
    d = seguidos && dias.length > 2 ? `${rotuloCurto(DIAS_SEMANA[dias[0]])}–${rotuloCurto(DIAS_SEMANA[dias[dias.length - 1]])}` : dias.map((x) => rotuloCurto(DIAS_SEMANA[x])).join(", ");
  }
  const h = p.hora_inicio && p.hora_fim ? ` · ${p.hora_inicio.replace(":00", "h").replace(":", "h")}–${p.hora_fim.replace(":00", "h").replace(":", "h")}` : "";
  return d + h;
}

export function EditorPromoCardapio({
  estab,
  nomeLugar,
  inicial,
  fechar,
  salvo,
}: {
  estab: string;
  nomeLugar: string;
  inicial: PromoCardapio;
  fechar: () => void;
  salvo: () => void;
}) {
  const [p, setP] = useState<PromoCardapio>(inicial);
  const [base, setBase] = useState<ItemBase[]>([]);
  const [busca, setBusca] = useState("");
  const [escolhendo, setEscolhendo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const m = p.modalidade;
  const mudar = (x: Partial<PromoCardapio>) => setP((v) => ({ ...v, ...x }));

  useEffect(() => {
    void supabase
      .from("cardapio_itens")
      .select("id, nome, preco, foto_url, promocao_id, categoria:cardapio_categorias(nome)")
      .eq("estabelecimento_id", estab)
      .is("promocao_id", null)
      .order("nome")
      .then(({ data }) =>
        setBase(
          ((data ?? []) as unknown as { id: string; nome: string; preco: number | null; foto_url: string | null; categoria: { nome: string } | null }[]).map((i) => ({
            id: i.id,
            nome: i.nome,
            preco: i.preco == null ? null : Number(i.preco),
            foto_url: i.foto_url,
            categoria: i.categoria?.nome ?? null,
          })),
        ),
      );
  }, [estab]);

  const porId = useMemo(() => new Map(base.map((i) => [i.id, i])), [base]);
  const escolhidos = p.itens.map((x) => ({ ...x, item: porId.get(x.item_id) })).filter((x) => x.item);
  const somaAvulsa = escolhidos.reduce((t, x) => t + (x.item!.preco ?? 0) * x.quantidade, 0);
  const precoCombo = num(p.preco_combo);
  const economia = m === "combo" && precoCombo != null && somaAvulsa > precoCombo ? somaAvulsa - precoCombo : 0;
  const foto = p.foto_url || escolhidos.find((x) => x.item!.foto_url)?.item!.foto_url || "";

  const completo = {
    oque: p.titulo.trim().length >= 2,
    itens: escolhidos.length > 0,
    preco:
      m === "combo"
        ? precoCombo != null && precoCombo > 0
        : m === "preco"
          ? escolhidos.length > 0 && escolhidos.every((x) => num(x.preco) != null)
          : Number(p.leve) > Number(p.pague) && Number(p.pague) >= 1,
    quando: !!p.inicio && !!p.hora_inicio === !!p.hora_fim,
  };

  const adicionar = (id: string) => {
    if (!p.itens.some((x) => x.item_id === id)) {
      const it = porId.get(id);
      mudar({ itens: [...p.itens, { item_id: id, quantidade: 1, preco: m === "preco" && it?.preco != null ? (it.preco * 0.85).toFixed(2) : "" }] });
    }
    setEscolhendo(false);
    setBusca("");
  };
  const qtd = (id: string, d: number) =>
    mudar({ itens: p.itens.map((x) => (x.item_id === id ? { ...x, quantidade: Math.max(1, Math.min(20, x.quantidade + d)) } : x)) });
  const tirar = (id: string) => mudar({ itens: p.itens.filter((x) => x.item_id !== id) });
  const alternarDia = (d: number) => mudar({ dias: p.dias.includes(d) ? p.dias.filter((x) => x !== d) : [...p.dias, d] });

  const subirFoto = async (arq: File | undefined) => {
    if (!arq) return;
    try {
      const { url } = await enviarFoto(estab, arq, "promocao");
      mudar({ foto_url: url });
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
  };

  const salvar = async (situacao?: PromoCardapio["situacao"]) => {
    setErro(null);
    setOcupado(true);
    try {
      const inicio = p.inicio ? new Date(`${p.inicio}T00:00`).toISOString() : null;
      const fim = p.fim ? new Date(`${p.fim}T23:59:59`).toISOString() : null;
      if (fim && inicio && fim <= inicio) throw new Error("O fim precisa ser depois do início.");
      const corpo = {
        id: p.id ?? null,
        modalidade: m,
        titulo: p.titulo,
        descricao: p.descricao,
        selo: p.selo,
        foto_url: p.foto_url,
        preco_combo: m === "combo" ? num(p.preco_combo) : null,
        leve: m === "leve_pague" ? Number(p.leve) : null,
        pague: m === "leve_pague" ? Number(p.pague) : null,
        inicio,
        fim,
        dias: p.dias.length < 7 ? [...p.dias].sort() : [],
        hora_inicio: p.hora_inicio || null,
        hora_fim: p.hora_fim || null,
        banner: p.banner,
        destaque: p.destaque,
        avisar: p.avisar,
        max_por_pedido: p.max_por_pedido,
        limite_total: p.limite_total,
        situacao: situacao ?? p.situacao,
        itens: p.itens.map((x) => ({ item_id: x.item_id, quantidade: m === "combo" ? x.quantidade : 1, preco: m === "preco" ? num(x.preco) : null })),
      };
      const { error } = await supabase.rpc("salvar_promocao_cardapio", { p_estab: estab, p: corpo });
      if (error) throw error;
      salvo();
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  };

  const passos = [
    { a: "oque", nome: "O que é", ok: completo.oque, r: completo.oque ? "Completo" : "Falta o nome" },
    { a: "itens", nome: "Itens", ok: completo.itens, r: `${escolhidos.length} ${escolhidos.length === 1 ? "item" : "itens"}` },
    { a: "preco", nome: "Preço", ok: completo.preco, r: m === "combo" && precoCombo != null ? reais(precoCombo) : m === "leve_pague" ? `Leve ${p.leve || "?"}, pague ${p.pague || "?"}` : completo.preco ? "Definido" : "Falta" },
    { a: "quando", nome: "Quando vale", ok: completo.quando, r: resumoQuando(p) },
    { a: "divulgacao", nome: "Divulgação", ok: true, r: [p.banner && "Banner", p.destaque && "Destaque", p.avisar && "Aviso"].filter(Boolean).join(" + ") || "Só no cardápio" },
    { a: "limites", nome: "Limites", ok: false, r: "Opcional" },
  ];

  const filtrados = base.filter((i) => !p.itens.some((x) => x.item_id === i.id) && i.nome.toLowerCase().includes(busca.toLowerCase())).slice(0, 40);

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_330px]">
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-[22px] font-bold">
            {NOME[m]}
            {p.titulo.trim() && <span> · {p.titulo.trim()}</span>}
          </h2>
          <button className="botao h-9 w-9 px-0" onClick={fechar} aria-label="Fechar">
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="grid grid-cols-3 gap-2 lg:grid-cols-6">
          {passos.map((s) => (
            <a key={s.a} href={`#promo-${s.a}`} className={clsx("rounded-xl border px-3 py-2 text-left", s.ok ? "border-ok/50 bg-ok/5" : "border-borda")}>
              <span className="flex items-center gap-1 text-[13px] font-semibold">
                {s.ok && <Check className="h-3.5 w-3.5 text-ok" />}
                {s.nome}
              </span>
              <span className="block truncate text-[12px] text-suave">{s.r}</span>
            </a>
          ))}
        </nav>

        {erro && <Aviso tipo="erro">{erro}</Aviso>}

        <Bloco n={1} ancora="promo-oque" titulo="O que é" resumo={completo.oque ? "Completo" : undefined}>
          <div className="grid gap-4 sm:grid-cols-[1fr_220px]">
            <label className="block">
              <span className="rotulo mb-1 block">{m === "combo" ? "Nome no cardápio *" : "Nome da promoção *"}</span>
              <input
                className="entrada"
                maxLength={80}
                autoFocus
                placeholder={m === "combo" ? "2 Drinks Tropicais" : m === "preco" ? "Chopp em dobro no happy hour" : "Long necks: leve 3, pague 2"}
                value={p.titulo}
                onChange={(e) => mudar({ titulo: e.target.value })}
              />
            </label>
            <label className="block">
              <span className="rotulo mb-1 block">Selo</span>
              <select className="entrada" value={SELOS.includes(p.selo) ? p.selo : "outro"} onChange={(e) => mudar({ selo: e.target.value === "outro" ? p.selo || " " : e.target.value })}>
                {SELOS.map((s) => (
                  <option key={s} value={s}>
                    {s || "Sem selo"}
                  </option>
                ))}
                <option value="outro">Outro…</option>
              </select>
              {!SELOS.includes(p.selo) && (
                <input className="entrada mt-2" maxLength={24} placeholder="Texto do selo" value={p.selo.trim()} onChange={(e) => mudar({ selo: e.target.value })} />
              )}
            </label>
            <label className="block sm:col-span-2">
              <span className="rotulo mb-1 block">Descrição</span>
              <input className="entrada" maxLength={400} value={p.descricao} onChange={(e) => mudar({ descricao: e.target.value })} />
            </label>
            <div className="flex items-center gap-3 sm:col-span-2">
              {foto ? <img src={foto} alt="" className="h-14 w-14 rounded-xl object-cover" /> : <span className="grid h-14 w-14 place-items-center rounded-xl bg-elevado text-suave"><Sparkles className="h-5 w-5" /></span>}
              <label className="botao cursor-pointer">
                {p.foto_url ? "Trocar foto" : "Foto própria"}
                <input type="file" accept="image/*" className="hidden" onChange={(e) => void subirFoto(e.target.files?.[0])} />
              </label>
              {p.foto_url && (
                <button className="text-[13px] text-suave hover:text-texto" onClick={() => mudar({ foto_url: "" })}>
                  Usar a foto do produto
                </button>
              )}
            </div>
          </div>
        </Bloco>

        <Bloco
          n={2}
          ancora="promo-itens"
          titulo={m === "combo" ? "Itens do combo" : m === "preco" ? "Produtos com preço promocional" : "Produtos que entram"}
          resumo={m === "combo" && somaAvulsa > 0 ? `Soma avulsa: ${reais(somaAvulsa)}` : undefined}
        >
          <div className="divide-y divide-borda">
            {escolhidos.map((x) => {
              const it = x.item!;
              const novo = num(x.preco);
              return (
                <div key={x.item_id} className="flex items-center gap-3 py-2.5">
                  {it.foto_url ? <img src={it.foto_url} alt="" className="h-10 w-10 rounded-lg object-cover" /> : <span className="h-10 w-10 rounded-lg bg-elevado" />}
                  <span className="min-w-0 flex-1">
                    <b className="block truncate text-[14px]">{it.nome}</b>
                    <span className="text-[13px] text-suave">
                      {it.preco != null ? reais(it.preco) : "Sem preço"}
                      {it.categoria && ` · ${it.categoria}`}
                    </span>
                  </span>
                  {m === "combo" && (
                    <span className="flex items-center gap-2 rounded-lg border border-borda px-2 py-1">
                      <button type="button" aria-label="Menos" onClick={() => qtd(x.item_id, -1)}>
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <b className="w-4 text-center text-[14px]">{x.quantidade}</b>
                      <button type="button" aria-label="Mais" onClick={() => qtd(x.item_id, 1)}>
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </span>
                  )}
                  {m === "preco" && (
                    <span className="flex items-center gap-2">
                      <span className="text-[13px] text-suave">por</span>
                      <input
                        className="entrada w-28"
                        inputMode="decimal"
                        placeholder="R$"
                        value={x.preco}
                        onChange={(e) => mudar({ itens: p.itens.map((y) => (y.item_id === x.item_id ? { ...y, preco: e.target.value } : y)) })}
                      />
                      {novo != null && it.preco != null && novo < it.preco && <span className="w-12 text-[13px] font-semibold text-ok">−{Math.round((1 - novo / it.preco) * 100)}%</span>}
                    </span>
                  )}
                  <button type="button" className="text-suave hover:text-perigo" aria-label="Tirar" onClick={() => tirar(x.item_id)}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              );
            })}
          </div>
          {escolhendo ? (
            <div className="mt-3 rounded-xl border border-borda p-3">
              <input className="entrada" autoFocus placeholder="Buscar no cardápio" value={busca} onChange={(e) => setBusca(e.target.value)} />
              <div className="mt-2 max-h-64 overflow-y-auto">
                {filtrados.map((i) => (
                  <button key={i.id} type="button" onClick={() => adicionar(i.id)} className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-elevado">
                    {i.foto_url ? <img src={i.foto_url} alt="" className="h-8 w-8 rounded-md object-cover" /> : <span className="h-8 w-8 rounded-md bg-elevado" />}
                    <span className="flex-1 truncate text-[14px]">{i.nome}</span>
                    <span className="text-[13px] text-suave">{i.preco != null ? reais(i.preco) : ""}</span>
                  </button>
                ))}
                {!filtrados.length && <p className="px-2 py-3 text-[13px] text-suave">Nada encontrado.</p>}
              </div>
              <button className="mt-2 text-[13px] text-suave" onClick={() => setEscolhendo(false)}>
                Fechar
              </button>
            </div>
          ) : (
            <button type="button" className={clsx("text-[14px] font-semibold text-destaque", escolhidos.length && "mt-2 border-t border-borda pt-3 w-full text-left")} onClick={() => setEscolhendo(true)}>
              + Adicionar produto do cardápio
            </button>
          )}
        </Bloco>

        <Bloco n={3} ancora="promo-preco" titulo="Preço" resumo={m === "combo" && precoCombo != null ? reais(precoCombo) : undefined}>
          {m === "combo" && (
            <div className="grid items-end gap-4 sm:grid-cols-[220px_1fr]">
              <label className="block">
                <span className="rotulo mb-1 block">Preço do combo *</span>
                <input className="entrada" inputMode="decimal" placeholder="R$ 0,00" value={p.preco_combo} onChange={(e) => mudar({ preco_combo: e.target.value })} />
              </label>
              {economia > 0 && (
                <p className="rounded-xl bg-ok/10 px-4 py-2.5 text-[13.5px] font-medium text-ok">
                  O cliente economiza {reais(economia)} ({Math.round((economia / somaAvulsa) * 100)}%). No App aparece "de {reais(somaAvulsa)} por {reais(precoCombo!)}".
                </p>
              )}
            </div>
          )}
          {m === "preco" && <p className="text-[14px] text-suave">O preço de cada produto fica no passo 2. No App aparece o preço antigo riscado.</p>}
          {m === "leve_pague" && (
            <div className="flex flex-wrap items-end gap-3">
              <label className="block">
                <span className="rotulo mb-1 block">Leve</span>
                <input type="number" min={2} max={20} className="entrada w-24" value={p.leve} onChange={(e) => mudar({ leve: e.target.value })} />
              </label>
              <label className="block">
                <span className="rotulo mb-1 block">Pague</span>
                <input type="number" min={1} max={19} className="entrada w-24" value={p.pague} onChange={(e) => mudar({ pague: e.target.value })} />
              </label>
              <p className="pb-2.5 text-[13.5px] text-suave">Pode misturar os produtos escolhidos. Os mais baratos saem de graça.</p>
            </div>
          )}
        </Bloco>

        <Bloco n={4} ancora="promo-quando" titulo="Quando vale" resumo={resumoQuando(p)}>
          <div className="grid gap-4 lg:grid-cols-[1fr_1fr_1.6fr]">
            <label className="block">
              <span className="rotulo mb-1 block">Começa em</span>
              <input type="date" className="entrada" value={p.inicio} onChange={(e) => mudar({ inicio: e.target.value })} />
            </label>
            <label className="block">
              <span className="rotulo mb-1 block">Termina em</span>
              <input type="date" className="entrada" value={p.fim} onChange={(e) => mudar({ fim: e.target.value })} />
            </label>
            <div>
              <span className="rotulo mb-1 block">Dias da semana</span>
              <div className="flex flex-wrap gap-1.5">
                {DIAS_SEMANA.map((d, i) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={p.dias.includes(i)}
                    onClick={() => alternarDia(i)}
                    className={clsx("h-8 rounded-full border px-3 text-[13px] capitalize", p.dias.includes(i) ? "border-marca bg-destaque-suave font-semibold text-destaque" : "border-borda text-suave hover:bg-elevado")}
                  >
                    {rotuloCurto(d)}
                  </button>
                ))}
              </div>
            </div>
            <label className="block">
              <span className="rotulo mb-1 block">Das</span>
              <input type="time" className="entrada" value={p.hora_inicio} onChange={(e) => mudar({ hora_inicio: e.target.value })} />
            </label>
            <label className="block">
              <span className="rotulo mb-1 block">Até</span>
              <input type="time" className="entrada" value={p.hora_fim} onChange={(e) => mudar({ hora_fim: e.target.value })} />
            </label>
            <p className="self-end pb-2.5 text-[13px] text-suave">
              {m === "combo" ? "Fora do horário o combo some do cardápio sozinho." : "Fora do horário volta o preço normal sozinho."}
            </p>
          </div>
        </Bloco>

        <Bloco n={5} ancora="promo-divulgacao" titulo="Divulgação no App" resumo={passos[4].r}>
          <Chave ligado={p.banner} mudar={(v) => mudar({ banner: v })}>
            Mostrar como banner no topo do cardápio
          </Chave>
          <Chave ligado={p.destaque} mudar={(v) => mudar({ destaque: v })}>
            Mostrar em Destaques
          </Chave>
          <Chave ligado={p.avisar} mudar={(v) => mudar({ avisar: v })}>
            Avisar quem segue ou salvou o lugar <span className="text-suave">{p.avisado ? "(já avisado)" : "(notificação)"}</span>
          </Chave>
        </Bloco>

        <Bloco n={6} ancora="promo-limites" titulo="Limites" resumo="Opcional">
          <div className="grid max-w-xl gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="rotulo mb-1 block">Máximo por pedido</span>
              <input type="number" min={1} max={50} className="entrada" placeholder="Sem limite" value={p.max_por_pedido} onChange={(e) => mudar({ max_por_pedido: e.target.value })} />
            </label>
            {m === "combo" && (
              <label className="block">
                <span className="rotulo mb-1 block">Total de combos</span>
                <input type="number" min={1} className="entrada" placeholder="Sem limite" value={p.limite_total} onChange={(e) => mudar({ limite_total: e.target.value })} />
              </label>
            )}
          </div>
        </Bloco>
      </div>

      <aside className="xl:sticky xl:top-4 xl:self-start">
        <p className="mb-2 text-center text-[12px] font-semibold uppercase tracking-wider text-suave">Prévia no App · ao vivo</p>
        <Previa p={p} lugar={nomeLugar} foto={foto} escolhidos={escolhidos.map((x) => ({ ...x.item!, quantidade: x.quantidade, novo: num(x.preco) }))} soma={somaAvulsa} />
        <div className="mt-4 flex gap-2">
          {p.id && p.situacao === "ativa" && (
            <button className="botao" disabled={ocupado} onClick={() => void salvar("pausada")}>
              Pausar
            </button>
          )}
          {p.id && p.situacao === "pausada" && (
            <button className="botao" disabled={ocupado} onClick={() => void salvar("ativa")}>
              Reativar
            </button>
          )}
          <button className="botao-principal flex-1" disabled={ocupado} onClick={() => void salvar()}>
            Salvar promoção
          </button>
        </div>
      </aside>
    </div>
  );
}

function Previa({
  p,
  lugar,
  foto,
  escolhidos,
  soma,
}: {
  p: PromoCardapio;
  lugar: string;
  foto: string;
  escolhidos: (ItemBase & { quantidade: number; novo: number | null })[];
  soma: number;
}) {
  const m = p.modalidade;
  const precoCombo = num(p.preco_combo);
  const hora = p.hora_inicio && p.hora_fim ? ` · ${p.hora_inicio.replace(":00", "H").replace(":", "H")} às ${p.hora_fim.replace(":00", "H").replace(":", "H")}` : "";
  const tipo = m === "combo" ? "Combo" : m === "preco" ? "Preço especial" : `Leve ${p.leve}, pague ${p.pague}`;
  const titulo = p.titulo.trim() || (m === "combo" ? "Nome do combo" : "Nome da promoção");
  const tituloBanner = m === "combo" && precoCombo != null ? `${titulo} por ${reais(precoCombo)}` : titulo;
  const categoria = m === "combo" ? "Combos" : escolhidos[0]?.categoria ?? "Cardápio";
  const linhas =
    m === "combo"
      ? [{ id: "c", nome: titulo, desc: p.descricao, preco: precoCombo, antes: soma > (precoCombo ?? 0) ? soma : null, foto, selo: null as string | null }]
      : escolhidos.slice(0, 3).map((i) => ({
          id: i.id,
          nome: i.nome,
          desc: "",
          preco: m === "preco" ? i.novo ?? i.preco : i.preco,
          antes: m === "preco" && i.novo != null && i.preco != null && i.novo < i.preco ? i.preco : null,
          foto: i.foto_url ?? "",
          selo: m === "leve_pague" ? `Leve ${p.leve}, pague ${p.pague}` : null,
        }));
  return (
    <div className="mx-auto w-[300px] rounded-[34px] border-[6px] border-black bg-[#111318] p-3 pb-6 text-white shadow-xl">
      <div className="px-1 pt-1">
        <b className="text-[15px]">Cardápio</b> <span className="text-[11px] text-white/50">· {lugar}</span>
        <div className="mt-1.5 flex gap-4 border-b border-white/10 text-[12px]">
          <span className="border-b-2 border-violet-500 pb-1.5 font-semibold">Para você</span>
          <span className="text-white/60">{categoria}</span>
        </div>
      </div>
      {p.banner && (
        <div className="relative mt-3 h-[118px] overflow-hidden rounded-2xl bg-gradient-to-br from-[#4c1d95] to-[#be185d]">
          {foto && <img src={foto} alt="" className="absolute inset-0 h-full w-full object-cover" />}
          <span className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/50 to-transparent" />
          <div className="absolute inset-y-3 left-3 flex w-[68%] flex-col justify-between">
            <span className="text-[9.5px] font-bold uppercase tracking-wider text-rose-300">
              {(p.selo.trim() || tipo) + hora}
            </span>
            <b className="line-clamp-2 text-[14px] leading-tight">{tituloBanner}</b>
            <span className="self-start rounded-md bg-white px-2 py-1 text-[10.5px] font-bold text-[#4c1d95]">Pedir agora</span>
          </div>
        </div>
      )}
      <p className="mt-3 px-1 text-[13px] font-semibold">{categoria}</p>
      <div className="divide-y divide-white/10">
        {linhas.map((l) => (
          <div key={l.id} className="flex gap-3 px-1 py-2.5">
            <span className="min-w-0 flex-1">
              <b className="block truncate text-[12.5px]">{l.nome}</b>
              {l.desc && <span className="line-clamp-1 text-[11px] text-white/55">{l.desc}</span>}
              <span className="text-[12px]">
                <b>{l.preco != null ? reais(l.preco) : "R$ —"}</b>
                {l.antes != null && <s className="ml-1 text-white/45">{reais(l.antes)}</s>}
              </span>
              {l.selo && <span className="mt-1 block w-fit rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-bold text-rose-300">{l.selo}</span>}
            </span>
            {l.foto ? <img src={l.foto} alt="" className="h-14 w-14 rounded-xl object-cover" /> : <span className="h-14 w-14 rounded-xl bg-white/10" />}
          </div>
        ))}
        {!linhas.length && <p className="px-1 py-6 text-center text-[12px] text-white/40">Escolha os produtos para ver a prévia.</p>}
      </div>
    </div>
  );
}
