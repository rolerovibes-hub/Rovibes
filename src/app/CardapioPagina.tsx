import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import clsx from "clsx";
import { Armchair, ArrowLeft, ChevronRight, Flame, Minus, PencilLine, Plus, ReceiptText, ScanLine, Search, Tag, TrendingUp, UtensilsCrossed, X } from "lucide-react";
import { reais } from "@/components/Formulario";
import { guardarCarrinho, LinhaGuardada } from "@/lib/salao";
import { buscarModelo, ModeloAtendimento } from "@/lib/salao";
import { mensagemDeErro, supabase } from "@/lib/supabase";
import { descreverBeneficio } from "@/lib/beneficio";
import { useAcessoRapido } from "./estadoAcesso";
import { Carregando } from "@/components/Carregando";
import { agruparCardapio, ItemCardapio } from "./dados";
import { LugarNaoEncontrado, useLugar } from "./LugarPagina";
import { buscarCarteira, buscarPromocoes, Cupom, Promocao } from "./carteira";
import { carrinhoParaBanco } from "@/components/MontarPedido";
import { FluxoPagamento, MeioPagamento } from "@/components/Pagamento";
import { useSessao } from "@/lib/sessao";
import { pagarPedido } from "@/lib/salao";

interface Opcao {
  id: string;
  grupo_id: string;
  nome: string;
  preco: number;
}
interface GrupoOpcoes {
  id: string;
  item_id: string;
  nome: string;
  minimo: number;
  maximo: number;
  opcoes: Opcao[];
}
type Carrinho = Record<string, LinhaGuardada>;
/** Item como aparece no App: preço que vale agora, preço de antes (riscado) e selo da promoção. */
type ItemVenda = ItemCardapio & { antes?: number | null; selo?: string | null; leve?: number | null; pague?: number | null };
interface PromoCardapio {
  id: string;
  modalidade: "preco" | "combo" | "leve_pague" | "cupom";
  titulo: string;
  descricao: string | null;
  selo: string | null;
  foto_url: string | null;
  banner: boolean;
  destaque: boolean;
  preco_combo: number | null;
  leve: number | null;
  pague: number | null;
  item_combo_id: string | null;
  hora_inicio: string | null;
  hora_fim: string | null;
  itens: { item_id: string; quantidade: number; preco: number | null }[];
}

/** Opções de todos os itens do lugar (uma busca só). Sem a atualização 065, volta vazio. */
function useOpcoes(estab: string) {
  const [grupos, setGrupos] = useState<Map<string, GrupoOpcoes[]>>(new Map());
  useEffect(() => {
    void Promise.all([
      supabase.from("cardapio_opcoes_grupos").select("id, item_id, nome, minimo, maximo, ordem").eq("estabelecimento_id", estab).order("ordem"),
      supabase.from("cardapio_opcoes").select("id, grupo_id, nome, preco, ordem").eq("estabelecimento_id", estab).eq("disponivel", true).order("ordem"),
    ]).then(([g, o]) => {
      if (g.error || o.error) return;
      const ops = (o.data ?? []).map((x) => ({ ...x, preco: Number(x.preco) })) as Opcao[];
      const mapa = new Map<string, GrupoOpcoes[]>();
      for (const gr of (g.data ?? []) as Omit<GrupoOpcoes, "opcoes">[]) {
        const lista = mapa.get(gr.item_id) ?? [];
        lista.push({ ...gr, opcoes: ops.filter((x) => x.grupo_id === gr.id) });
        mapa.set(gr.item_id, lista);
      }
      setGrupos(mapa);
    });
  }, [estab]);
  return grupos;
}

const noBalcao = (m: ModeloAtendimento) => m.balcao ?? !m.tem_mesas;

const chaveLinha = (item: string, opcoes: string[], obs: string) => (opcoes.length || obs.trim() ? `${item}#${[...opcoes].sort().join(",")}#${obs.trim()}` : item);

/** Cardápio do App: página de vendas dos produtos do lugar. */
export function CardapioPagina() {
  const { id = "" } = useParams();
  const navegar = useNavigate();
  const dados = useLugar(id);
  const opcoes = useOpcoes(id);
  const [aberto, setAberto] = useState<ItemVenda | null>(null);
  const [promoCard, setPromoCard] = useState<{ ativas: PromoCardapio[]; combos_fora: string[] }>({ ativas: [], combos_fora: [] });
  const [modelo, setModelo] = useState<ModeloAtendimento | null | undefined>(undefined);
  const [escolhendoMesa, setEscolhendoMesa] = useState(false);
  const [abrindo, setAbrindo] = useState(false);
  const [erro, setErro] = useState("");
  const [carrinho, setCarrinho] = useState<Carrinho>({});
  const [checkout, setCheckout] = useState(false);
  const [ultimo, setUltimo] = useState<string | null>(null);
  const [fluxo, setFluxo] = useState<{ pedido: string; comanda: string; valor: number; meio: MeioPagamento } | null>(null);
  const { sessao } = useSessao();
  const [buscando, setBuscando] = useState(false);
  const [termo, setTermo] = useState("");
  const [promocoes, setPromocoes] = useState<Promocao[]>([]);
  const [maisPedidos, setMaisPedidos] = useState<{ periodo: "hoje" | "mes"; itens: { item_id: string; qtd: number }[] } | null>(null);
  const [aviso, setAviso] = useState("");
  const { setLendo } = useAcessoRapido();

  useEffect(() => {
    buscarModelo(id).then(setModelo);
    void buscarPromocoes(id).then(setPromocoes);
    void supabase.rpc("promocoes_do_cardapio", { p_estab: id }).then(({ data, error }) => !error && data && setPromoCard(data as typeof promoCard));
    void supabase.rpc("cardapio_mais_pedidos", { p_estab: id }).then(({ data, error }) => !error && data && setMaisPedidos(data as typeof maisPedidos));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const itens = useMemo<ItemVenda[]>(() => {
    const base = dados?.itens ?? [];
    const porBase = new Map(base.map((i) => [i.id, i]));
    const preco = new Map<string, number>();
    const leve = new Map<string, PromoCardapio>();
    const combo = new Map<string, PromoCardapio>();
    for (const p of promoCard.ativas) {
      if (p.modalidade === "preco") for (const x of p.itens) if (x.preco != null && (preco.get(x.item_id) ?? Infinity) > Number(x.preco)) preco.set(x.item_id, Number(x.preco));
      if (p.modalidade === "leve_pague") for (const x of p.itens) leve.set(x.item_id, p);
      if (p.modalidade === "combo" && p.item_combo_id) combo.set(p.item_combo_id, p);
    }
    const fora = new Set(promoCard.combos_fora);
    return base
      .filter((i) => !fora.has(i.id))
      .map((i) => {
        const p = preco.get(i.id);
        const c = combo.get(i.id);
        const l = leve.get(i.id);
        if (p != null && i.preco != null && p < i.preco) return { ...i, preco: p, antes: i.preco, selo: `−${Math.round((1 - p / i.preco) * 100)}%` };
        if (c) {
          const soma = c.itens.reduce((t, x) => t + (porBase.get(x.item_id)?.preco ?? 0) * x.quantidade, 0);
          return { ...i, antes: soma > (i.preco ?? 0) ? soma : null, selo: c.selo || "Combo" };
        }
        if (l) return { ...i, selo: `Leve ${l.leve}, pague ${l.pague}`, leve: l.leve, pague: l.pague };
        return i;
      });
  }, [dados, promoCard]);
  const porId = useMemo(() => new Map(itens.map((i) => [i.id, i])), [itens]);
  // Vindo de um produto do perfil do lugar (?item=): já abre o detalhe dele.
  const [busca, setBusca] = useSearchParams();
  const itemPedido = busca.get("item");
  useEffect(() => {
    if (!itemPedido) return;
    const i = porId.get(itemPedido);
    if (!i) return;
    setAberto(i);
    busca.delete("item");
    setBusca(busca, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemPedido, porId]);
  const grupos = useMemo(() => (dados ? agruparCardapio(dados.categorias, itens) : []), [dados, itens]);
  const emDestaque = new Set(promoCard.ativas.filter((p) => p.destaque).flatMap((p) => (p.item_combo_id ? [p.item_combo_id] : p.itens.map((x) => x.item_id))));
  const destaques = itens.filter((i) => (i.destaque || emDestaque.has(i.id)) && i.preco != null);
  const ranking = (maisPedidos?.itens ?? []).map((m) => ({ ...m, item: porId.get(m.item_id) })).filter((m) => m.item && m.item.preco != null).slice(0, 3);
  const promoPorItem = useMemo(() => new Map(promocoes.filter((p) => p.item_id).map((p) => [p.item_id as string, p])), [promocoes]);
  const bannersCardapio = promoCard.ativas.filter((p) => p.banner);
  const temParaVoce = promocoes.length > 0 || bannersCardapio.length > 0 || destaques.length > 0 || ranking.length > 0;

  // Entra na comanda (mesa da lista ou balcão) e já abre a revisão do pedido.
  const abrirComanda = async (rpc: "entrar_na_mesa_id" | "abrir_pedido_balcao", args: Record<string, string>) => {
    setAbrindo(true);
    setErro("");
    const { data, error } = await supabase.rpc(rpc, args);
    setAbrindo(false);
    if (error) return setErro(mensagemDeErro(error));
    if (rpc === "entrar_na_mesa_id") {
      setModelo((m) => (m ? { ...m, minha_comanda: data as string } : m));
      setEscolhendoMesa(false);
      return setCheckout(true);
    }
    guardarCarrinho(id, carrinho);
    navegar(`/comanda/${data as string}?pedir=1`);
  };

  // Checkout: garante a comanda (balcão ou a que já existe), faz o pedido e já abre o pagamento escolhido.
  const pagar = async (meio: MeioPagamento, cupom: string, valor: number) => {
    setErro("");
    let comanda = modelo?.minha_comanda ?? null;
    if (!comanda) {
      if (modelo && noBalcao(modelo)) {
        setAbrindo(true);
        const r = await supabase.rpc("abrir_pedido_balcao", { p_estab: id });
        if (r.error) {
          setAbrindo(false);
          return setErro(mensagemDeErro(r.error));
        }
        comanda = r.data as string;
        setModelo((m) => (m ? { ...m, minha_comanda: comanda } : m));
      } else {
        setCheckout(false);
        guardarCarrinho(id, carrinho);
        if (modelo && !modelo.exige_qr) return setEscolhendoMesa(true);
        return setLendo(true);
      }
    }
    setAbrindo(true);
    const { data: pedido, error } = await supabase.rpc("fazer_pedido", {
      p_comanda: comanda,
      p_itens: carrinhoParaBanco(carrinho),
      p_observacao: null,
      p_cupom: cupom || null,
      p_modalidade: null,
    });
    if (error) {
      setAbrindo(false);
      return setErro(mensagemDeErro(error));
    }
    setCarrinho({});
    guardarCarrinho(id, {});
    const prepago = !!modelo && (noBalcao(modelo) || modelo.pagamento === "prepago" || !modelo.tem_mesas);
    if (!prepago) {
      setAbrindo(false);
      return navegar(`/comanda/${comanda}`);
    }
    if (valor <= 0) {
      await pagarPedido(pedido as string).catch((e) => setErro(mensagemDeErro(e)));
      setAbrindo(false);
      return navegar(`/comanda/${comanda}`);
    }
    setAbrindo(false);
    setCheckout(false);
    setFluxo({ pedido: pedido as string, comanda, valor, meio });
  };

  const mudarLinha = useCallback(
    (chave: string, d: number, base?: Omit<LinhaGuardada, "quantidade">) =>
      setCarrinho((c) => {
        const atual = c[chave] ?? { quantidade: 0, observacao: "", ...base };
        const n = Math.max(0, Math.min(50, atual.quantidade + d));
        const novo = { ...c };
        if (n === 0) delete novo[chave];
        else novo[chave] = { ...atual, quantidade: n };
        return novo;
      }),
    [],
  );
  const qtdDoItem = (item: string) => Object.entries(carrinho).reduce((s, [k, l]) => s + ((l.item_id ?? k) === item ? l.quantidade : 0), 0);
  const temOpcoes = (item: string) => (opcoes.get(item)?.length ?? 0) > 0;
  // "+" rápido: item sem opções entra direto; com opções, abre o detalhe para escolher.
  const adicionarRapido = (i: ItemVenda) => {
    if (temOpcoes(i.id)) return setAberto(i);
    setUltimo(i.id);
    mudarLinha(i.id, 1);
  };

  if (!dados) return <Carregando />;
  if (!dados.lugar) return <LugarNaoEncontrado />;
  const podePedir = !!modelo && grupos.length > 0;
  const linhas = Object.entries(carrinho);
  const qtdTotal = linhas.reduce((s, [, l]) => s + l.quantidade, 0);
  const valorTotal = linhas.reduce((s, [k, l]) => s + ((porId.get(l.item_id ?? k)?.preco ?? 0) + (l.extra ?? 0)) * l.quantidade, 0);
  const contexto = modelo?.minha_comanda ? "Na sua comanda" : modelo && noBalcao(modelo) ? "Retirada no balcão" : modelo && !modelo.exige_qr ? "Escolha a mesa ao pedir" : "Pedido pela mesa";

  const filtrados = termo.trim().length >= 2 ? itens.filter((i) => `${i.nome} ${i.descricao ?? ""}`.toLowerCase().includes(termo.trim().toLowerCase())) : null;
  const abas = [...(temParaVoce ? [{ id: "para-voce", nome: "Para você" }] : []), ...grupos.map((g) => ({ id: g.id, nome: g.nome }))];

  const pegarCupom = async (p: Promocao) => {
    setAviso("");
    const { error } = await supabase.rpc("resgatar_cupom", { p_promocao: p.id });
    setAviso(error ? mensagemDeErro(error) : "Cupom guardado na sua carteira. Use ao confirmar o pedido.");
  };

  return (
    <div className="pb-40">
      <Cabecalho
        lugar={dados.lugar.nome}
        contexto={podePedir ? contexto : null}
        abas={filtrados ? [] : abas}
        buscando={buscando}
        termo={termo}
        setTermo={setTermo}
        abrirBusca={() => setBuscando(true)}
        fecharBusca={() => {
          setBuscando(false);
          setTermo("");
        }}
        voltar={() => navegar(-1)}
      />

      {modelo === null && grupos.length > 0 && (
        <p className="mx-4 mt-3 rounded-xl border border-borda bg-superficie px-3 py-2.5 text-[13px] text-suave">Este lugar ainda não recebe pedidos pelo App. Confira os produtos e peça no local.</p>
      )}

      {grupos.length === 0 ? (
        <div className="px-6 py-20 text-center">
          <UtensilsCrossed className="mx-auto h-8 w-8 text-suave" />
          <p className="mt-3 font-medium">Cardápio ainda não publicado</p>
        </div>
      ) : filtrados ? (
        <section className="pt-2">
          {filtrados.length === 0 ? (
            <p className="px-6 py-12 text-center text-sm text-suave">Nada encontrado para "{termo}".</p>
          ) : (
            <ul>
              {filtrados.map((i) => (
                <LinhaProduto key={i.id} item={i} promo={promoPorItem.get(i.id)} qtd={qtdDoItem(i.id)} comOpcoes={temOpcoes(i.id)} podePedir={podePedir} abrir={() => setAberto(i)} mais={() => adicionarRapido(i)} menos={() => mudarLinha(i.id, -1)} />
              ))}
            </ul>
          )}
        </section>
      ) : (
        <>
          {temParaVoce && (
            <section id="sec-para-voce" data-aba="para-voce" className="scroll-mt-28 pt-3">
              {(promocoes.length > 0 || bannersCardapio.length > 0) && (
                <Banners promocoes={promocoes} cardapio={bannersCardapio} porId={porId} pegar={(p) => void pegarCupom(p)} abrir={(i) => setAberto(i)} />
              )}
              {aviso && <p className="mx-4 mt-2 rounded-xl bg-elevado px-3 py-2 text-[13px]">{aviso}</p>}
              {destaques.length > 0 && (
                <>
                  <Titulo
                    icone={<Flame className="h-[17px] w-[17px]" />}
                    texto="Destaques"
                    verTodos={grupos[0] ? () => document.getElementById(`sec-${grupos[0].id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }) : undefined}
                  />
                  <div className="flex gap-2.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
                    {destaques.map((i) => (
                      <CartaoDestaque key={i.id} item={i} promo={promoPorItem.get(i.id)} maisPedido={ranking[0]?.item_id === i.id} qtd={qtdDoItem(i.id)} podePedir={podePedir} abrir={() => setAberto(i)} mais={() => adicionarRapido(i)} />
                    ))}
                  </div>
                </>
              )}
              {ranking.length > 0 && (
                <>
                  <Titulo icone={<TrendingUp className="h-[17px] w-[17px]" />} texto={maisPedidos?.periodo === "hoje" ? "Mais pedidos hoje" : "Mais pedidos"} />
                  <ol className="mx-4 overflow-hidden rounded-2xl border border-borda bg-superficie">
                    {ranking.map((r, n) => (
                      <li key={r.item_id} className="flex items-center gap-3 border-borda px-3 py-2.5 [&+&]:border-t">
                        <span className="w-5 text-center text-[15px] font-extrabold text-suave">{n + 1}</span>
                        <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => setAberto(r.item!)}>
                          <Foto url={r.item!.foto_url} className="h-[52px] w-[52px] rounded-xl" />
                          <span className="min-w-0">
                            <b className="block truncate text-[14px] font-semibold">{r.item!.nome}</b>
                            <span className="text-[12px] text-suave">
                              {reais(r.item!.preco ?? 0)} · {r.qtd} {r.qtd === 1 ? "pedido" : "pedidos"}
                            </span>
                          </span>
                        </button>
                        {podePedir && !r.item!.esgotado && (
                          <button onClick={() => adicionarRapido(r.item!)} className="flex h-8 w-8 items-center justify-center rounded-[10px] border border-borda text-destaque" aria-label={`Adicionar ${r.item!.nome}`}>
                            <Plus className="h-4 w-4" strokeWidth={2.6} />
                          </button>
                        )}
                      </li>
                    ))}
                  </ol>
                </>
              )}
            </section>
          )}

          {grupos.map((g) => (
            <section key={g.id} id={`sec-${g.id}`} data-aba={g.id} className="scroll-mt-28 pt-2">
              <div className="flex items-center justify-between px-4 pb-1 pt-5">
                <h2 className="text-[16px] font-bold">{g.nome}</h2>
                <span className="text-[12.5px] text-suave">
                  {g.itens.length} {g.itens.length === 1 ? "item" : "itens"}
                </span>
              </div>
              <ul>
                {g.itens.map((i) => (
                  <LinhaProduto key={i.id} item={i} promo={promoPorItem.get(i.id)} qtd={qtdDoItem(i.id)} comOpcoes={temOpcoes(i.id)} podePedir={podePedir} abrir={() => setAberto(i)} mais={() => adicionarRapido(i)} menos={() => mudarLinha(i.id, -1)} />
                ))}
              </ul>
            </section>
          ))}
        </>
      )}

      {aberto && (
        <DetalheProduto
          item={aberto}
          grupos={opcoes.get(aberto.id) ?? []}
          promo={promoPorItem.get(aberto.id)}
          porId={porId}
          podePedir={podePedir}
          fechar={() => setAberto(null)}
          adicionar={(qtd, ops, obs, extra, rotulo) => {
            const chave = chaveLinha(aberto.id, ops, obs);
            mudarLinha(chave, qtd, { observacao: obs.trim(), item_id: aberto.id, opcoes: ops, extra, rotulo });
            setUltimo(aberto.id);
            setAberto(null);
          }}
          adicionarJunto={(i) => (temOpcoes(i.id) ? setAberto(i) : mudarLinha(i.id, 1))}
          qtdJunto={qtdDoItem}
        />
      )}

      {/* Barra do pedido (ou o jeito de começar a pedir, quando ainda não tem itens) */}
      {podePedir && qtdTotal > 0 && (
        <div className="fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-30 mx-auto max-w-xl px-3 pb-3">
          {erro && <p className="mb-2 rounded-lg bg-perigo/10 px-3 py-2 text-sm text-perigo">{erro}</p>}
          <button className="flex h-[54px] w-full items-center gap-3 rounded-2xl bg-marca px-3.5 text-marca-texto shadow-[0_10px_30px_rgb(124_58_237/0.35)]" disabled={abrindo} onClick={() => setCheckout(true)}>
            <span className="flex h-7 min-w-7 items-center justify-center rounded-[9px] bg-white/15 px-1.5 text-[13px] font-extrabold">{qtdTotal}</span>
            <span className="flex-1 text-left text-[15px] font-semibold">{abrindo ? "Abrindo..." : "Ver pedido"}</span>
            <span className="text-[15px] font-bold">{reais(valorTotal)}</span>
            <ChevronRight className="h-[18px] w-[18px]" />
          </button>
        </div>
      )}

      {checkout && qtdTotal > 0 && modelo && (
        <Checkout
          lugar={dados.lugar.nome}
          contexto={contexto}
          carrinho={carrinho}
          porId={porId}
          leves={promoCard.ativas.filter((p) => p.modalidade === "leve_pague")}
          ultimo={ultimo}
          reserva={[...destaques, ...ranking.map((r) => r.item!)]}
          usuario={sessao?.user.id ?? null}
          estab={id}
          prepago={noBalcao(modelo) || modelo.pagamento === "prepago" || !modelo.tem_mesas}
          botaoSemComanda={modelo.minha_comanda || noBalcao(modelo) ? null : modelo.exige_qr ? "Ler o QR da mesa" : "Escolher a mesa"}
          ocupado={abrindo}
          erro={erro}
          mudarLinha={mudarLinha}
          adicionar={adicionarRapido}
          temOpcoes={temOpcoes}
          fechar={() => {
            setErro("");
            setCheckout(false);
          }}
          pagar={(meio, cupom, valor) => void pagar(meio, cupom, valor)}
        />
      )}

      {fluxo && (
        <FluxoPagamento
          direto={fluxo.meio}
          valor={fluxo.valor}
          titulo={dados.lugar.nome}
          subtitulo="retirada no balcão"
          iniciar={(m) => pagarPedido(fluxo.pedido, m)}
          conferir={(r) => ({ pagamento: (r as { pagamento?: string }).pagamento ?? "" })}
          aoAprovar={() => navegar(`/comanda/${fluxo.comanda}`)}
          fechar={() => navegar(`/comanda/${fluxo.comanda}`)}
        />
      )}

      {podePedir && qtdTotal === 0 && modelo && !modelo.minha_comanda && !noBalcao(modelo) && modelo.exige_qr && (
        <div className="fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-30 mx-auto max-w-xl px-3 pb-3">
          <button className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-borda bg-superficie text-[14.5px] font-semibold shadow-lg" onClick={() => setLendo(true)}>
            <ScanLine className="h-5 w-5 text-destaque" />
            Já está no lugar? Leia o QR da mesa
          </button>
        </div>
      )}
      {podePedir && qtdTotal === 0 && modelo?.minha_comanda && (
        <div className="fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-30 mx-auto max-w-xl px-3 pb-3">
          <button className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-borda bg-superficie text-[14.5px] font-semibold shadow-lg" onClick={() => navegar(`/comanda/${modelo.minha_comanda}`)}>
            <ReceiptText className="h-5 w-5 text-destaque" />
            Ver a sua comanda
          </button>
        </div>
      )}

      {escolhendoMesa && modelo?.mesas && (
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/50 sm:items-center" role="dialog" aria-modal="true" aria-label="Escolher a mesa" onClick={() => setEscolhendoMesa(false)}>
          <div className="folha max-h-[80vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-superficie p-4 pb-[max(16px,env(safe-area-inset-bottom))] sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-bold">Em qual mesa você está?</h2>
              <button onClick={() => setEscolhendoMesa(false)} className="-mr-2 rounded-full p-2 hover:bg-elevado" aria-label="Fechar">
                <X className="h-5 w-5" />
              </button>
            </div>
            {modelo.mesas.length === 0 ? (
              <p className="py-6 text-center text-sm text-suave">Este lugar ainda não cadastrou as mesas.</p>
            ) : (
              <ul className="grid grid-cols-4 gap-2">
                {modelo.mesas.map((m) => (
                  <li key={m.id}>
                    <button
                      disabled={abrindo}
                      onClick={() => void abrirComanda("entrar_na_mesa_id", { p_mesa: m.id })}
                      className="flex h-16 w-full flex-col items-center justify-center rounded-xl border border-borda hover:border-marca hover:bg-destaque-suave"
                    >
                      <Armchair className="mb-0.5 h-3.5 w-3.5 text-suave" />
                      <span className="text-lg font-semibold leading-none">{m.numero}</span>
                      {m.area && <span className="max-w-full truncate px-1 text-[10px] text-suave">{m.area}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================
// Partes
// ============================================================

function Cabecalho({
  lugar,
  contexto,
  abas,
  buscando,
  termo,
  setTermo,
  abrirBusca,
  fecharBusca,
  voltar,
}: {
  lugar: string;
  contexto: string | null;
  abas: { id: string; nome: string }[];
  buscando: boolean;
  termo: string;
  setTermo: (t: string) => void;
  abrirBusca: () => void;
  fecharBusca: () => void;
  voltar: () => void;
}) {
  const [ativa, setAtiva] = useState(abas[0]?.id ?? "");
  const trilho = useRef<HTMLDivElement>(null);
  const indo = useRef(0);

  // A aba acompanha a rolagem (a seção mais perto do topo).
  useEffect(() => {
    if (!abas.length) return;
    const secoes = abas.map((a) => document.getElementById(`sec-${a.id}`)).filter(Boolean) as HTMLElement[];
    const obs = new IntersectionObserver(
      (entradas) => {
        if (Date.now() < indo.current) return;
        const visivel = entradas.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (visivel) setAtiva((visivel.target as HTMLElement).dataset.aba ?? "");
      },
      { rootMargin: "-140px 0px -55% 0px" },
    );
    secoes.forEach((s) => obs.observe(s));
    return () => obs.disconnect();
  }, [abas]);
  useEffect(() => {
    trilho.current?.querySelector<HTMLElement>(`[data-id="${ativa}"]`)?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [ativa]);

  const irPara = (a: string) => {
    setAtiva(a);
    indo.current = Date.now() + 800;
    document.getElementById(`sec-${a}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="sticky top-0 z-20 bg-fundo/95 pt-[env(safe-area-inset-top)] backdrop-blur">
      <div className="flex items-center gap-3 px-4 py-2.5">
        {buscando ? (
          <>
            <span className="flex h-10 flex-1 items-center gap-2 rounded-xl border border-borda bg-superficie px-3">
              <Search className="h-4 w-4 text-suave" />
              <input autoFocus className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-suave" placeholder="Buscar no cardápio" value={termo} onChange={(e) => setTermo(e.target.value)} />
            </span>
            <button onClick={fecharBusca} className="text-[14px] font-semibold text-destaque">
              Cancelar
            </button>
          </>
        ) : (
          <>
            <button onClick={voltar} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-borda bg-superficie" aria-label="Voltar">
              <ArrowLeft className="h-[18px] w-[18px]" />
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-[17px] font-bold leading-tight">Cardápio</h1>
              <p className="truncate text-[12.5px] text-suave">
                {lugar}
                {contexto && <span> · {contexto}</span>}
              </p>
            </div>
            <button onClick={abrirBusca} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-borda bg-superficie" aria-label="Buscar no cardápio">
              <Search className="h-[18px] w-[18px]" />
            </button>
          </>
        )}
      </div>
      {abas.length > 1 && (
        <div ref={trilho} className="flex gap-5 overflow-x-auto border-b border-borda px-4 [scrollbar-width:none]" role="tablist">
          {abas.map((a) => (
            <button
              key={a.id}
              data-id={a.id}
              role="tab"
              aria-selected={ativa === a.id}
              onClick={() => irPara(a.id)}
              className={clsx("shrink-0 whitespace-nowrap pb-2.5 pt-1.5 text-[14px] font-semibold", ativa === a.id ? "text-texto shadow-[inset_0_-2px_0_rgb(var(--destaque))]" : "text-suave")}
            >
              {a.nome}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Titulo({ icone, texto, verTodos }: { icone: React.ReactNode; texto: string; verTodos?: () => void }) {
  return (
    <div className="flex items-center justify-between px-4 pb-2.5 pt-5">
      <h2 className="flex items-center gap-2 text-[16px] font-bold">
        <span className="text-destaque">{icone}</span>
        {texto}
      </h2>
      {verTodos && (
        <button onClick={verTodos} className="text-[12.5px] font-semibold text-destaque">
          Ver todos
        </button>
      )}
    </div>
  );
}

function Foto({ url, className }: { url: string | null; className?: string }) {
  return url ? (
    <img src={url} alt="" loading="lazy" className={clsx("shrink-0 bg-elevado object-cover", className)} />
  ) : (
    <span className={clsx("flex shrink-0 items-center justify-center bg-elevado text-suave", className)}>
      <UtensilsCrossed className="h-5 w-5" />
    </span>
  );
}

function Passo({ n, menos, mais, grande }: { n: number; menos: () => void; mais: () => void; grande?: boolean }) {
  return (
    <span className={clsx("flex items-center rounded-xl border border-borda", grande ? "h-12 gap-3 px-3" : "h-8 gap-1.5 px-1.5")} onClick={(e) => e.stopPropagation()}>
      <button onClick={menos} className="flex h-7 w-7 items-center justify-center" aria-label="Menos">
        <Minus className="h-4 w-4" />
      </button>
      <span className="codigo w-5 text-center font-bold">{n}</span>
      <button onClick={mais} className="flex h-7 w-7 items-center justify-center text-destaque" aria-label="Mais">
        <Plus className="h-4 w-4" />
      </button>
    </span>
  );
}

const seloPromo = (p?: Promocao) => (p ? (p.tipo === "percentual" && p.valor ? `−${Math.round(p.valor)}%` : "Promoção") : null);

function CartaoDestaque({
  item,
  promo,
  maisPedido,
  qtd,
  podePedir,
  abrir,
  mais,
}: {
  item: ItemVenda;
  promo?: Promocao;
  maisPedido: boolean;
  qtd: number;
  podePedir: boolean;
  abrir: () => void;
  mais: () => void;
}) {
  const selo = item.selo ?? seloPromo(promo) ?? (maisPedido ? "Mais pedido" : null);
  return (
    <div className="w-[152px] shrink-0">
      <div className="relative h-[176px] overflow-hidden rounded-2xl bg-elevado">
        <button onClick={abrir} className="absolute inset-0" aria-label={item.nome}>
          {item.foto_url ? (
            <img src={item.foto_url} alt="" loading="lazy" className="h-full w-full object-cover" />
          ) : (
            <span className="flex h-full w-full items-center justify-center text-suave">
              <UtensilsCrossed className="h-7 w-7" />
            </span>
          )}
          <span className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/60 to-transparent" />
        </button>
        {selo && (
          <span className={clsx("absolute left-2 top-2 rounded-lg border border-white/15 px-2 py-1 text-[10.5px] font-bold tracking-wide text-white backdrop-blur", promo || item.selo ? "bg-rose-700" : "bg-black/60")}>
            {selo}
          </span>
        )}
        {podePedir && !item.esgotado && (
          <button onClick={mais} className="absolute bottom-2 right-2 flex h-8 min-w-8 items-center justify-center rounded-[10px] bg-white px-1.5 text-[#4c1d95] shadow-[0_2px_8px_rgb(0_0_0/0.25)]" aria-label={`Adicionar ${item.nome}`}>
            {qtd > 0 ? <span className="text-[13px] font-extrabold">{qtd}</span> : <Plus className="h-[18px] w-[18px]" strokeWidth={2.4} />}
          </button>
        )}
      </div>
      <button onClick={abrir} className="mt-2 block w-full text-left">
        <b className="block truncate text-[13.5px] font-semibold">{item.nome}</b>
        <span className="text-[13.5px] font-bold">{item.preco != null ? reais(item.preco) : "Consulte"}</span>
        {item.antes != null && <span className="ml-1.5 text-[12px] font-medium text-suave line-through">{reais(item.antes)}</span>}
      </button>
    </div>
  );
}

function LinhaProduto({
  item,
  promo,
  qtd,
  comOpcoes,
  podePedir,
  abrir,
  mais,
  menos,
}: {
  item: ItemVenda;
  promo?: Promocao;
  qtd: number;
  comOpcoes: boolean;
  podePedir: boolean;
  abrir: () => void;
  mais: () => void;
  menos: () => void;
}) {
  const esg = !!item.esgotado;
  return (
    <li className={clsx("flex gap-3.5 border-b border-borda px-4 py-3.5", esg && "opacity-45")}>
      <button onClick={abrir} className="min-w-0 flex-1 text-left">
        <b className="text-[14.5px] font-semibold">{item.nome}</b>
        {esg && <span className="ml-1.5 rounded-md border border-borda px-1.5 py-0.5 align-[2px] text-[10.5px] font-bold text-suave">ESGOTADO</span>}
        {item.descricao && <p className="mt-0.5 line-clamp-2 text-[12.5px] leading-snug text-suave">{item.descricao}</p>}
        {item.leve && item.pague && item.preco != null ? (
          <>
            <span className="mt-1.5 flex items-center gap-2">
              <span className="text-[14px] font-bold">
                {item.leve} por {reais(item.pague * item.preco)}
              </span>
              <span className="text-[12px] text-suave line-through">{reais(item.leve * item.preco)}</span>
            </span>
            <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[12px] text-suave">
              ou {reais(item.preco)} a unidade
              <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 px-1.5 py-0.5 text-[11px] font-bold text-rose-400">
                <Tag className="h-3 w-3" />
                {item.selo}
              </span>
            </span>
          </>
        ) : (
        <span className="mt-1.5 flex items-center gap-2">
          <span className="text-[14px] font-bold">{item.preco != null ? reais(item.preco) : "Consulte"}</span>
          {item.antes != null && <span className="text-[12px] text-suave line-through">{reais(item.antes)}</span>}
          {item.selo && !promo && (
            <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 px-1.5 py-0.5 text-[11px] font-bold text-rose-400">
              <Tag className="h-3 w-3" />
              {item.selo}
            </span>
          )}
          {promo && (
            <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 px-1.5 py-0.5 text-[11px] font-bold text-rose-400">
              <Tag className="h-3 w-3" />
              {seloPromo(promo)}
            </span>
          )}
        </span>
        )}
      </button>
      <div className="relative shrink-0">
        <button onClick={abrir} aria-label={item.nome}>
          <Foto url={item.foto_url} className="h-[92px] w-[92px] rounded-2xl" />
        </button>
        {podePedir && !esg && item.preco != null && (
          qtd > 0 && !comOpcoes ? (
            <span className="absolute -bottom-1.5 -right-1.5 flex h-[30px] items-center gap-1.5 rounded-[10px] border-2 border-fundo bg-marca px-1.5 text-[13px] font-bold text-marca-texto">
              <button onClick={menos} aria-label="Menos">
                <Minus className="h-3.5 w-3.5" strokeWidth={2.8} />
              </button>
              {qtd}
              <button onClick={mais} aria-label="Mais">
                <Plus className="h-3.5 w-3.5" strokeWidth={2.8} />
              </button>
            </span>
          ) : (
            <button onClick={mais} className="absolute -bottom-1.5 -right-1.5 flex h-[30px] min-w-[30px] items-center justify-center rounded-[10px] border-2 border-fundo bg-white px-1 text-[#4c1d95]" aria-label={`Adicionar ${item.nome}`}>
              {qtd > 0 ? <span className="text-[12.5px] font-extrabold">{qtd}</span> : <Plus className="h-4 w-4" strokeWidth={2.6} />}
            </button>
          )
        )}
      </div>
    </li>
  );
}

const horaCurta = (h: string | null) => (h ? h.slice(0, 5).replace(":00", "H").replace(":", "H") : "");

function Banners({
  promocoes,
  cardapio,
  porId,
  pegar,
  abrir,
}: {
  promocoes: Promocao[];
  cardapio: PromoCardapio[];
  porId: Map<string, ItemVenda>;
  pegar: (p: Promocao) => void;
  abrir: (i: ItemVenda) => void;
}) {
  const [atual, setAtual] = useState(0);
  const trilho = useRef<HTMLDivElement>(null);
  const cartoes = [
    ...cardapio.map((p) => {
      const item = porId.get(p.item_combo_id ?? p.itens[0]?.item_id ?? "");
      const tipo = p.modalidade === "combo" ? "Combo" : p.modalidade === "preco" ? "Preço especial" : `Leve ${p.leve}, pague ${p.pague}`;
      const quando = p.hora_inicio && p.hora_fim ? ` · ${horaCurta(p.hora_inicio)} às ${horaCurta(p.hora_fim)}` : "";
      const unico = p.modalidade === "preco" && p.itens.length === 1 && p.itens[0].preco != null ? Number(p.itens[0].preco) : null;
      const preco = p.modalidade === "combo" && p.preco_combo != null ? Number(p.preco_combo) : unico;
      const pacote = p.modalidade === "leve_pague" && p.itens.length === 1 && item?.preco != null && p.leve && p.pague ? `${p.leve} ${item.nome} por ${reais(p.pague * item.preco)}` : null;
      return { id: p.id, rotulo: `${p.selo || tipo}${quando}`, titulo: pacote ?? (preco != null ? `${p.titulo} por ${reais(preco)}` : p.titulo), foto: p.foto_url ?? item?.foto_url ?? null, botao: "Pedir agora", acao: () => item && abrir(item), ativo: !!item };
    }),
    ...promocoes.map((p) => {
      const item = p.item_id ? porId.get(p.item_id) : undefined;
      return { id: p.id, rotulo: descreverBeneficio(p), titulo: p.titulo, foto: item?.foto_url ?? null, botao: item ? "Pedir agora" : "Pegar cupom", acao: () => (item ? abrir(item) : pegar(p)), ativo: true };
    }),
  ].filter((c) => c.ativo);
  useEffect(() => {
    if (cartoes.length < 2) return;
    const t = window.setInterval(() => {
      const el = trilho.current;
      if (!el || document.hidden) return;
      const prox = (Math.round(el.scrollLeft / el.clientWidth) + 1) % cartoes.length;
      el.scrollTo({ left: prox * el.clientWidth, behavior: "smooth" });
    }, 5000);
    return () => window.clearInterval(t);
  }, [cartoes.length]);
  if (!cartoes.length) return null;
  return (
    <div>
      <div
        ref={trilho}
        onScroll={(e) => setAtual(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
        className="flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none]"
      >
        {cartoes.map((c) => (
          <div key={c.id} className="w-full shrink-0 snap-center px-4">
            <div className="relative h-[150px] overflow-hidden rounded-[18px] bg-gradient-to-br from-[#4c1d95] to-[#be185d]">
              {c.foto && <img src={c.foto} alt="" className="absolute inset-0 h-full w-full object-cover" />}
              <span className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/50 to-transparent" />
              <div className="absolute inset-y-4 left-4 flex w-[62%] flex-col justify-between text-white">
                <span className="text-[11px] font-bold uppercase tracking-wider text-rose-300">{c.rotulo}</span>
                <b className="line-clamp-2 text-[18px] font-bold leading-tight">{c.titulo}</b>
                <button onClick={c.acao} className="self-start rounded-[10px] bg-white px-3.5 py-1.5 text-[13px] font-bold text-[#4c1d95]">
                  {c.botao}
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
      {cartoes.length > 1 && (
        <div className="mt-3 flex justify-center">
          <div className="flex items-center gap-[7px] rounded-full border border-borda bg-superficie px-2.5 py-1.5">
            {cartoes.map((c, n) => (
              <span key={c.id} className={clsx("h-2 rounded-full transition-all", n === atual ? "w-[22px] bg-marca" : "w-2 bg-texto/25")} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function DetalheProduto({
  item,
  grupos,
  promo,
  porId,
  podePedir,
  fechar,
  adicionar,
  adicionarJunto,
  qtdJunto,
}: {
  item: ItemVenda;
  grupos: GrupoOpcoes[];
  promo?: Promocao;
  porId: Map<string, ItemVenda>;
  podePedir: boolean;
  fechar: () => void;
  adicionar: (qtd: number, opcoes: string[], obs: string, extra: number, rotulo: string) => void;
  adicionarJunto: (i: ItemVenda) => void;
  qtdJunto: (id: string) => number;
}) {
  const [qtd, setQtd] = useState(1);
  const [obs, setObs] = useState("");
  const temPacote = !!(item.leve && item.pague && item.preco != null);
  const [pacote, setPacote] = useState(temPacote);
  const [escolhas, setEscolhas] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(grupos.map((g) => [g.id, g.minimo >= 1 && g.maximo === 1 && g.opcoes[0] ? [g.opcoes[0].id] : []])),
  );
  const [junto, setJunto] = useState<string[]>([]);
  useEffect(() => {
    void supabase.rpc("cardapio_peca_junto", { p_item: item.id }).then(({ data, error }) => !error && setJunto(((data ?? []) as string[]).filter((x) => porId.has(x))));
  }, [item.id, porId]);
  useEffect(() => {
    const antes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = antes;
    };
  }, []);

  const todas = grupos.flatMap((g) => g.opcoes);
  const ids = Object.values(escolhas).flat();
  const extra = ids.reduce((s, o) => s + (todas.find((x) => x.id === o)?.preco ?? 0), 0);
  const faltando = grupos.find((g) => (escolhas[g.id]?.length ?? 0) < g.minimo);
  const rotulo = grupos
    .flatMap((g) => g.opcoes.filter((o) => escolhas[g.id]?.includes(o.id)).map((o) => o.nome))
    .join(", ");
  const unidade = (item.preco ?? 0) + extra;
  const porPacote = pacote && temPacote;
  const total = porPacote ? unidade * item.pague! * qtd : unidade * qtd;
  const pode = podePedir && item.preco != null && !item.esgotado;

  const tocar = (g: GrupoOpcoes, o: Opcao) =>
    setEscolhas((e) => {
      const atual = e[g.id] ?? [];
      if (g.maximo === 1) return { ...e, [g.id]: atual.includes(o.id) && g.minimo === 0 ? [] : [o.id] };
      if (atual.includes(o.id)) return { ...e, [g.id]: atual.filter((x) => x !== o.id) };
      if (atual.length >= g.maximo) return e;
      return { ...e, [g.id]: [...atual, o.id] };
    });

  return (
    <div className="fixed inset-0 z-[75] flex items-end justify-center bg-black/60 sm:items-center" role="dialog" aria-modal="true" aria-label={item.nome} onClick={fechar}>
      <div className="folha flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl bg-fundo sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="overflow-y-auto">
          <div className="relative">
            {item.foto_url ? <img src={item.foto_url} alt="" className="h-[240px] w-full object-cover" /> : <span className="flex h-28 items-center justify-center bg-elevado text-suave"><UtensilsCrossed className="h-7 w-7" /></span>}
            <button onClick={fechar} className="absolute right-3.5 top-3.5 flex h-9 w-9 items-center justify-center rounded-xl bg-black/55 text-white backdrop-blur" aria-label="Fechar">
              <X className="h-[18px] w-[18px]" />
            </button>
          </div>
          <div className="px-[18px] pb-4 pt-4">
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-[19px] font-bold leading-tight">{item.nome}</h2>
              <span className="shrink-0 text-right">
                <span className="block text-[17px] font-bold">{porPacote ? reais(item.preco! * item.pague!) : item.preco != null ? reais(item.preco) : "Consulte"}</span>
                {porPacote ? (
                  <span className="text-[12.5px] text-suave line-through">{reais(item.preco! * item.leve!)}</span>
                ) : (
                  item.antes != null && <span className="text-[12.5px] text-suave line-through">{reais(item.antes)}</span>
                )}
              </span>
            </div>
            {item.descricao && <p className="mt-1.5 text-[13.5px] leading-relaxed text-suave">{item.descricao}</p>}
            {item.selo && !promo && (
              <span className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-rose-500/15 px-2.5 py-1.5 text-[12.5px] font-semibold text-rose-400">
                <Tag className="h-3.5 w-3.5" />
                {temPacote
                  ? `${item.selo}: você economiza ${reais(item.preco! * (item.leve! - item.pague!))}`
                  : item.antes != null && item.preco != null
                    ? `Promoção: de ${reais(item.antes)} por ${reais(item.preco)}`
                    : item.selo}
              </span>
            )}

            {temPacote && podePedir && (
              <fieldset className="mt-4">
                <legend className="text-[13.5px] font-bold">Como quer levar?</legend>
                {[
                  { on: true, nome: `Promoção · ${item.leve} unidades`, sub: `sai ${reais((item.preco! * item.pague!) / item.leve!)} cada`, v: item.preco! * item.pague!, antes: item.preco! * item.leve! },
                  { on: false, nome: "1 unidade", sub: "", v: item.preco!, antes: null as number | null },
                ].map((o) => (
                  <button
                    key={o.nome}
                    onClick={() => setPacote(o.on)}
                    className={clsx("mt-2 flex w-full items-center gap-3 rounded-xl border-[1.5px] bg-superficie px-3 py-2.5 text-left", pacote === o.on ? "border-marca bg-destaque-suave" : "border-borda")}
                  >
                    <span className={clsx("h-5 w-5 shrink-0 rounded-full border-2", pacote === o.on ? "border-[6px] border-marca" : "border-borda")} />
                    <span className="flex-1 text-[14px]">
                      {o.nome}
                      {o.sub && <span className="block text-[12px] text-suave">{o.sub}</span>}
                    </span>
                    <span className="text-right text-[14px] font-bold">
                      {reais(o.v)}
                      {o.antes != null && <span className="block text-[12px] font-normal text-suave line-through">{reais(o.antes)}</span>}
                    </span>
                  </button>
                ))}
              </fieldset>
            )}
            {promo && (
              <span className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-rose-500/15 px-2.5 py-1.5 text-[12.5px] font-semibold text-rose-400">
                <Tag className="h-3.5 w-3.5" />
                {promo.titulo} · {descreverBeneficio(promo)}
              </span>
            )}

            {grupos.map((g) => (
              <fieldset key={g.id} className="mt-4">
                <legend className="flex w-full items-center justify-between">
                  <b className="text-[13.5px] font-bold">{g.nome}</b>
                  <span className={clsx("rounded-md px-1.5 py-0.5 text-[11px] font-semibold", g.minimo > 0 ? "bg-elevado text-texto" : "text-suave")}>
                    {g.minimo > 0 ? "Obrigatório" : "Opcional"}
                    {g.maximo > 1 ? ` · até ${g.maximo}` : ""}
                  </span>
                </legend>
                <ul className="mt-1">
                  {g.opcoes.map((o) => {
                    const on = escolhas[g.id]?.includes(o.id) ?? false;
                    return (
                      <li key={o.id}>
                        <button onClick={() => tocar(g, o)} className="flex w-full items-center justify-between border-b border-borda py-3 text-left text-[14px]">
                          <span>
                            {o.nome}
                            {o.preco > 0 && <span className="text-suave"> + {reais(o.preco)}</span>}
                          </span>
                          <span className={clsx("h-5 w-5 shrink-0 border-2", g.maximo === 1 ? "rounded-full" : "rounded-md", on ? "border-[6px] border-marca" : "border-borda")} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </fieldset>
            ))}

            {pode && junto.length > 0 && (
              <div className="mt-4">
                <b className="text-[13.5px] font-bold">Peça junto</b>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {junto.slice(0, 2).map((jid) => {
                    const j = porId.get(jid)!;
                    const q = qtdJunto(jid);
                    return (
                      <button key={jid} onClick={() => adicionarJunto(j)} className={clsx("flex items-center gap-2 rounded-xl border bg-superficie p-1.5 text-left", q ? "border-marca" : "border-borda")}>
                        <Foto url={j.foto_url} className="h-10 w-10 rounded-[9px]" />
                        <span className="min-w-0 flex-1 text-[12px] leading-tight">
                          <b className="line-clamp-2 font-semibold">{j.nome}</b>
                          <span className="text-suave">+ {reais(j.preco ?? 0)}</span>
                        </span>
                        {q > 0 ? <span className="mr-1 text-[12px] font-extrabold text-destaque">{q}×</span> : <Plus className="mr-1 h-4 w-4 text-destaque" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {pode && (
              <label className="mt-4 flex items-center gap-2 rounded-xl border border-borda bg-superficie px-3">
                <PencilLine className="h-4 w-4 shrink-0 text-suave" />
                <input maxLength={200} className="h-11 min-w-0 flex-1 bg-transparent text-[13.5px] outline-none placeholder:text-suave" placeholder="Alguma observação? Ex.: sem gelo" value={obs} onChange={(e) => setObs(e.target.value)} />
              </label>
            )}
          </div>
        </div>
        {pode && (
          <div className="flex gap-2.5 border-t border-borda bg-fundo px-[18px] pb-[max(16px,env(safe-area-inset-bottom))] pt-3.5">
            <Passo grande n={qtd} menos={() => setQtd((q) => Math.max(1, q - 1))} mais={() => setQtd((q) => Math.min(50, q + 1))} />
            <button
              disabled={!!faltando}
              onClick={() => adicionar(porPacote ? qtd * item.leve! : qtd, ids, obs, extra, rotulo)}
              className="flex h-12 flex-1 items-center justify-between rounded-xl bg-marca px-4 text-[15px] font-semibold text-marca-texto disabled:opacity-60"
            >
              <span>{faltando ? `Escolha: ${faltando.nome}` : "Adicionar"}</span>
              <span>{reais(total)}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================
// Checkout: tudo numa tela só, do "Adicionar" ao "Pagar"
// ============================================================

/** Desconto de "leve X, pague Y" (mesma conta do servidor: a cada X unidades, as mais baratas saem de graça). */
function descontosLeve(carrinho: Carrinho, porId: Map<string, ItemVenda>, leves: PromoCardapio[]) {
  return leves
    .map((p) => {
      const ids = new Set(p.itens.map((x) => x.item_id));
      let qtd = 0;
      let menor = Infinity;
      for (const [k, l] of Object.entries(carrinho)) {
        const item = l.item_id ?? k;
        if (!ids.has(item)) continue;
        qtd += l.quantidade;
        menor = Math.min(menor, (porId.get(item)?.preco ?? 0) + (l.extra ?? 0));
      }
      const valor = p.leve && p.pague && qtd >= p.leve ? Math.round(Math.floor(qtd / p.leve) * (p.leve - p.pague) * menor * 100) / 100 : 0;
      return { titulo: `Leve ${p.leve}, pague ${p.pague}`, valor };
    })
    .filter((d) => d.valor > 0);
}

function estimarCupom(c: Cupom | undefined, total: number, carrinho: Carrinho, porId: Map<string, ItemVenda>) {
  if (!c) return 0;
  if (c.pedido_minimo && total < c.pedido_minimo) return 0;
  if (c.tipo === "percentual") return Math.round(total * (c.valor ?? 0)) / 100;
  if (c.tipo === "valor") return Math.min(c.valor ?? 0, total);
  const tem = Object.entries(carrinho).some(([k, l]) => (l.item_id ?? k) === c.item_id);
  return tem ? Math.min(porId.get(c.item_id ?? "")?.preco ?? 0, total) : 0;
}

function Checkout({
  lugar,
  contexto,
  carrinho,
  porId,
  leves,
  ultimo,
  reserva,
  usuario,
  estab,
  prepago,
  botaoSemComanda,
  ocupado,
  erro,
  mudarLinha,
  adicionar,
  temOpcoes,
  fechar,
  pagar,
}: {
  lugar: string;
  contexto: string;
  carrinho: Carrinho;
  porId: Map<string, ItemVenda>;
  leves: PromoCardapio[];
  ultimo: string | null;
  reserva: ItemVenda[];
  usuario: string | null;
  estab: string;
  prepago: boolean;
  botaoSemComanda: string | null;
  ocupado: boolean;
  erro: string;
  mudarLinha: (chave: string, d: number) => void;
  adicionar: (i: ItemVenda) => void;
  temOpcoes: (id: string) => boolean;
  fechar: () => void;
  pagar: (meio: MeioPagamento, cupom: string, valor: number) => void;
}) {
  const [meio, setMeio] = useState<MeioPagamento>("pix");
  const [cupons, setCupons] = useState<Cupom[]>([]);
  const [cupom, setCupom] = useState("");
  const [junto, setJunto] = useState<string[]>([]);

  useEffect(() => {
    if (!usuario) return;
    void buscarCarteira(usuario).then((c) =>
      setCupons(c.cupons.filter((x) => x.estabelecimento?.id === estab && x.situacao === "disponivel" && Date.parse(x.validade) > Date.now())),
    );
  }, [usuario, estab]);
  useEffect(() => {
    if (!ultimo) return;
    void supabase.rpc("cardapio_peca_junto", { p_item: ultimo }).then(({ data, error }) => !error && setJunto((data ?? []) as string[]));
  }, [ultimo]);
  useEffect(() => {
    const antes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = antes;
    };
  }, []);

  const linhas = Object.entries(carrinho);
  const noCarrinho = new Set(linhas.map(([k, l]) => l.item_id ?? k));
  const sugestoes = [...junto.map((j) => porId.get(j)).filter(Boolean), ...reserva]
    .filter((i, n, a) => i && i.preco != null && !i.esgotado && !noCarrinho.has(i.id) && a.findIndex((x) => x?.id === i.id) === n)
    .slice(0, 2) as ItemVenda[];

  const bruto = linhas.reduce((s, [k, l]) => {
    const i = porId.get(l.item_id ?? k);
    return s + ((i?.antes ?? i?.preco ?? 0) + (l.extra ?? 0)) * l.quantidade;
  }, 0);
  const liquido = linhas.reduce((s, [k, l]) => s + ((porId.get(l.item_id ?? k)?.preco ?? 0) + (l.extra ?? 0)) * l.quantidade, 0);
  const leve = descontosLeve(carrinho, porId, leves);
  const totalLeve = leve.reduce((s, d) => s + d.valor, 0);
  const escolhido = cupons.find((c) => c.id === cupom);
  const descCupom = estimarCupom(escolhido, liquido - totalLeve, carrinho, porId);
  const total = Math.max(0, liquido - totalLeve - descCupom);
  const promoPreco = bruto - liquido;

  const rotuloBotao = ocupado
    ? "Aguarde..."
    : botaoSemComanda ?? (prepago ? (total <= 0 ? "Confirmar pedido" : meio === "pix" ? "Pagar com Pix" : "Pagar com cartão") : "Enviar pedido");

  return (
    <div className="fixed inset-0 z-[72] flex flex-col bg-fundo" role="dialog" aria-modal="true" aria-label="Seu pedido">
      <header className="mx-auto flex w-full max-w-xl items-center gap-3 px-4 pb-2 pt-[max(14px,env(safe-area-inset-top))]">
        <button onClick={fechar} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] border border-borda bg-superficie" aria-label="Fechar">
          <X className="h-5 w-5" />
        </button>
        <span className="min-w-0">
          <b className="block text-[19px] font-semibold leading-tight">Seu pedido</b>
          <span className="block truncate text-[13px] text-suave">
            {lugar} · {contexto}
          </span>
        </span>
      </header>

      <div className="mx-auto w-full max-w-xl flex-1 overflow-y-auto px-4 pb-6">
        <section className="mt-2 rounded-2xl border border-borda bg-superficie px-3.5">
          <ul className="divide-y divide-borda">
            {linhas.map(([k, l]) => {
              const i = porId.get(l.item_id ?? k);
              if (!i) return null;
              const un = (i.preco ?? 0) + (l.extra ?? 0);
              return (
                <li key={k} className="flex items-center gap-3 py-3">
                  <Foto url={i.foto_url} className="h-12 w-12 rounded-xl" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14.5px] font-medium">{i.nome}</span>
                    {(l.rotulo || l.observacao) && <span className="block truncate text-[12px] text-suave">{[l.rotulo, l.observacao].filter(Boolean).join(" · ")}</span>}
                    <span className="block text-[13px] text-suave">
                      {reais(un * l.quantidade)}
                      {i.antes != null && <span className="ml-1.5 line-through">{reais((i.antes + (l.extra ?? 0)) * l.quantidade)}</span>}
                    </span>
                  </span>
                  <Passo n={l.quantidade} menos={() => mudarLinha(k, -1)} mais={() => mudarLinha(k, 1)} />
                </li>
              );
            })}
          </ul>
          <button onClick={fechar} className="block w-full border-t border-borda py-3 text-center text-[14px] font-semibold text-destaque">
            + Continuar comprando
          </button>
        </section>

        {sugestoes.length > 0 && (
          <>
            <p className="mb-2 mt-4 text-[13px] font-semibold text-suave">Peça junto</p>
            <div className="grid grid-cols-2 gap-2">
              {sugestoes.map((j) => (
                <button key={j.id} onClick={() => (temOpcoes(j.id) || j.leve ? adicionar(j) : mudarLinha(j.id, 1))} className="flex items-center gap-2 rounded-xl border border-borda bg-superficie p-1.5 text-left">
                  <Foto url={j.foto_url} className="h-10 w-10 rounded-[9px]" />
                  <span className="min-w-0 flex-1 text-[12.5px] leading-tight">
                    <span className="line-clamp-1">{j.nome}</span>
                    <b>{reais(j.preco ?? 0)}</b>
                  </span>
                  <Plus className="mr-1 h-4 w-4 shrink-0 text-destaque" />
                </button>
              ))}
            </div>
          </>
        )}

        {cupons.map((c) => (
          <button
            key={c.id}
            onClick={() => setCupom(cupom === c.id ? "" : c.id)}
            className={clsx("mt-3 flex w-full items-center justify-between gap-3 rounded-xl border border-dashed px-3 py-2.5 text-left text-[13.5px]", cupom === c.id ? "border-marca bg-destaque-suave" : "border-destaque/50 bg-superficie")}
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <Tag className="h-4 w-4 shrink-0 text-destaque" />
              <span className="truncate">Cupom: {descreverBeneficio(c)}</span>
            </span>
            <b className="shrink-0 text-destaque">{cupom === c.id ? "Usando ✓" : "Usar"}</b>
          </button>
        ))}

        {prepago && !botaoSemComanda && total > 0 && (
          <>
            <p className="mb-2 mt-4 text-[13px] font-semibold text-suave">Pagamento</p>
            <div className="grid grid-cols-2 gap-2">
              {(["pix", "cartao"] as MeioPagamento[]).map((m) => (
                <button
                  key={m}
                  onClick={() => setMeio(m)}
                  className={clsx("flex items-center gap-2.5 rounded-xl border-[1.5px] bg-superficie px-3 py-3 text-[14.5px] font-semibold", meio === m ? "border-marca bg-destaque-suave" : "border-borda")}
                >
                  <span className={clsx("h-5 w-5 rounded-full border-2", meio === m ? "border-[6px] border-marca" : "border-borda")} />
                  {m === "pix" ? "Pix" : "Cartão"}
                </button>
              ))}
            </div>
          </>
        )}

        <section className="mt-4 rounded-2xl border border-borda bg-superficie px-3.5 text-[14.5px]">
          <p className="flex justify-between border-b border-borda py-3">
            <span>Itens</span>
            <span>{reais(bruto)}</span>
          </p>
          {promoPreco > 0.004 && (
            <p className="flex justify-between border-b border-borda py-3 font-semibold text-ok">
              <span>Promoções</span>
              <span>− {reais(promoPreco)}</span>
            </p>
          )}
          {leve.map((d) => (
            <p key={d.titulo} className="flex justify-between border-b border-borda py-3 font-semibold text-ok">
              <span className="flex items-center gap-1.5">
                <Tag className="h-4 w-4" />
                {d.titulo}
              </span>
              <span>− {reais(d.valor)}</span>
            </p>
          ))}
          {descCupom > 0 && (
            <p className="flex justify-between border-b border-borda py-3 font-semibold text-ok">
              <span>Cupom</span>
              <span>− {reais(descCupom)}</span>
            </p>
          )}
          <p className="flex justify-between py-3.5 text-[18px] font-bold">
            <span>Total</span>
            <span>{reais(total)}</span>
          </p>
        </section>
        {erro && <p className="mt-3 rounded-xl bg-perigo/10 px-3 py-2.5 text-sm text-perigo">{erro}</p>}
      </div>

      <footer className="mx-auto w-full max-w-xl border-t border-borda px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-3">
        <button
          disabled={ocupado || linhas.length === 0}
          onClick={() => pagar(meio, cupom, total)}
          className="flex h-[52px] w-full items-center justify-between rounded-2xl bg-marca px-4 text-[16px] font-semibold text-marca-texto disabled:opacity-60"
        >
          <span>{rotuloBotao}</span>
          {!botaoSemComanda && <span>{reais(total)}</span>}
        </button>
      </footer>
    </div>
  );
}
