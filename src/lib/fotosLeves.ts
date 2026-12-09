import { MIDIA_URL, urlNoTamanho } from "./midias";

/**
 * Fotos do serviço de mídia (R2) são salvas em 5 tamanhos, mas as telas pediam sempre a maior (1280 px),
 * até para avatares de 40 px. Com muitas fotos grandes abertas ao mesmo tempo, o celular fica sem memória
 * e o app trava. Aqui, toda <img> do R2 passa a pedir o tamanho certo para o espaço que ocupa na tela.
 * Se a versão menor não existir (envio interrompido), volta sozinha para a principal.
 */
const VERSAO = /\/(160|320|640|960|1280)\.(webp|jpg)$/;
const pendentes = new Set<HTMLImageElement>();
let agendado = false;

function ajustar() {
  agendado = false;
  const lista = [...pendentes];
  pendentes.clear();
  // Primeiro lê todas as larguras (uma medição só), depois troca os endereços.
  const larguras = lista.map((img) => (img.isConnected ? img.getBoundingClientRect().width : 0));
  lista.forEach((img, i) => {
    const original = img.dataset.rvOrig!;
    const w = larguras[i];
    if (!w) return;
    const melhor = urlNoTamanho(original, w);
    if (melhor && melhor !== img.getAttribute("src")) {
      img.dataset.rvAtual = melhor;
      img.setAttribute("src", melhor);
    }
  });
}

/**
 * Fotos muito longe da tela (mais de 2 telas e meia) soltam a imagem da memória e voltam ao se aproximar.
 * Com muitas publicações, o iPhone guardava dezenas de fotos grandes e, ao voltar do segundo plano,
 * redesenhava todas de uma vez: o app ficava parado alguns segundos. O espaço da foto fica reservado.
 */
const VAZIA = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
let longe: IntersectionObserver | null = null;
function vigiarDistancia(img: HTMLImageElement) {
  if (img.dataset.rvLonge !== undefined || typeof IntersectionObserver === "undefined") return;
  img.dataset.rvLonge = "";
  longe ??= new IntersectionObserver(
    (entradas) => {
      for (const e of entradas) {
        const el = e.target as HTMLImageElement;
        const guardada = el.dataset.rvGuardada;
        if (e.isIntersecting) {
          if (!guardada) continue;
          delete el.dataset.rvGuardada;
          el.dataset.rvAtual = guardada;
          el.setAttribute("src", guardada);
          el.addEventListener("load", () => (el.style.minHeight = ""), { once: true });
        } else if (!guardada && el.complete && el.naturalWidth > 1) {
          const atual = el.getAttribute("src") ?? "";
          if (!atual.startsWith(MIDIA_URL)) continue;
          const altura = el.getBoundingClientRect().height;
          if (!altura) continue;
          el.style.minHeight = `${altura}px`;
          el.dataset.rvGuardada = atual;
          el.setAttribute("src", VAZIA);
        }
      }
    },
    // Na horizontal a margem é maior para não soltar as fotos vizinhas de um carrossel.
    { rootMargin: "250% 400%" },
  );
  longe.observe(img);
}

function considerar(img: HTMLImageElement) {
  const src = img.getAttribute("src") ?? "";
  if (!src.startsWith(MIDIA_URL) || !VERSAO.test(src)) return;
  if (!img.getAttribute("decoding")) img.setAttribute("decoding", "async");
  vigiarDistancia(img);
  if (img.dataset.rvAtual === src) return; // fomos nós que trocamos
  img.dataset.rvOrig = src;
  delete img.dataset.rvAtual;
  if (!img.dataset.rvErro) {
    img.dataset.rvErro = "1";
    img.addEventListener("error", () => {
      const orig = img.dataset.rvOrig;
      if (orig && img.getAttribute("src") !== orig) {
        img.dataset.rvAtual = orig;
        img.setAttribute("src", orig);
      }
    });
  }
  pendentes.add(img);
  if (!agendado) {
    agendado = true;
    requestAnimationFrame(ajustar);
  }
}

export function instalarFotosLeves() {
  if (!MIDIA_URL || typeof MutationObserver === "undefined") return;
  const obs = new MutationObserver((mudancas) => {
    for (const m of mudancas) {
      if (m.type === "attributes" && m.target instanceof HTMLImageElement) considerar(m.target);
      else
        m.addedNodes.forEach((n) => {
          if (n instanceof HTMLImageElement) considerar(n);
          else if (n instanceof Element) n.querySelectorAll("img").forEach(considerar);
        });
    }
  });
  obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["src"] });
  document.querySelectorAll("img").forEach(considerar);
}
