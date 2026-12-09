import { supabase } from "./supabase";

/**
 * Medição do algoritmo (passo 7 do plano): registra quando um lugar aparece na tela ("viu") e quando a pessoa
 * toca nele ("abriu"), com a tela (superfície) e o pilar da sugestão. O painel da Gestão cruza isso com as
 * decisões de rolê (marcar rolê, check-in, salvar, como chegar, pedido, ingresso).
 *
 * Para medir um cartão, basta marcar o elemento: data-medir="superficie|idDoLugar|pilar" (pilar opcional).
 * "abriu" conta quando o toque cai num link dentro do cartão ou num elemento com data-medir-abrir.
 */
export type Superficie = "feed" | "feed_sugestao" | "descobrir" | "mapa" | "vibecut" | "notificacao";
type Item = { superficie: Superficie; estab: string; pilar?: string | null; acao: "viu" | "abriu" };

let fila: Item[] = [];
let agendado = 0;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function enviar() {
  window.clearTimeout(agendado);
  agendado = 0;
  if (!fila.length) return;
  const lote = fila.slice(0, 60);
  fila = fila.slice(60);
  void supabase.rpc("registrar_exposicoes", { p_itens: lote }).then(() => undefined, () => undefined);
  if (fila.length) agendado = window.setTimeout(enviar, 4000);
}

export function registrarExposicao(superficie: Superficie, estab: string | null | undefined, acao: "viu" | "abriu", pilar?: string | null) {
  if (!estab || !UUID.test(estab)) return;
  fila.push({ superficie, estab, pilar: pilar ?? null, acao });
  if (acao === "abriu") enviar();
  else if (!agendado) agendado = window.setTimeout(enviar, 4000);
}

function ler(el: Element) {
  const [superficie, estab, pilar] = (el.getAttribute("data-medir") ?? "").split("|");
  return { superficie: superficie as Superficie, estab, pilar: pilar || null };
}

let instalado = false;
export function instalarMedicao() {
  if (instalado || typeof window === "undefined" || typeof IntersectionObserver === "undefined") return;
  instalado = true;
  const vistos = new WeakMap<Element, string>();
  const io = new IntersectionObserver(
    (entradas) => {
      for (const e of entradas) {
        if (!e.isIntersecting) continue;
        const valor = e.target.getAttribute("data-medir") ?? "";
        if (vistos.get(e.target) === valor) continue;
        vistos.set(e.target, valor);
        const m = ler(e.target);
        registrarExposicao(m.superficie, m.estab, "viu", m.pilar);
      }
    },
    { threshold: 0.6 },
  );
  const observar = (raiz: ParentNode) => {
    if (raiz instanceof Element && raiz.hasAttribute("data-medir")) io.observe(raiz);
    raiz.querySelectorAll?.("[data-medir]").forEach((el) => io.observe(el));
  };
  observar(document);
  new MutationObserver((mudancas) => {
    for (const m of mudancas) {
      m.addedNodes.forEach((n) => n instanceof Element && observar(n));
      if (m.type === "attributes" && m.target instanceof Element) io.observe(m.target);
    }
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-medir"] });
  document.addEventListener(
    "click",
    (e) => {
      const alvo = e.target instanceof Element ? e.target : null;
      const cartao = alvo?.closest("[data-medir]");
      if (!cartao || !alvo) return;
      const m = ler(cartao);
      const link = alvo.closest("a, [data-medir-abrir]");
      if (link && cartao.contains(link)) registrarExposicao(m.superficie, m.estab, "abriu", m.pilar);
    },
    { capture: true, passive: true },
  );
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && enviar());
}
