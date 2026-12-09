import { useSyncExternalStore } from "react";

/**
 * Som dos vídeos: uma escolha só para o App inteiro.
 * Ligou o som num vídeo → o próximo (rolando ou tocando sozinho) já vem com som; desligou → todos mudos.
 * Começa mudo (o celular só deixa vídeo tocar sozinho sem som) e vale até fechar o App.
 */
let mudo = true;
try {
  mudo = sessionStorage.getItem("rv_som") !== "ligado";
} catch {
  /* sem armazenamento */
}
const ouvintes = new Set<() => void>();

export function definirMudo(v: boolean | ((atual: boolean) => boolean)) {
  // Toque no botão de som com o som "ligado", mas com vídeo que o celular obrigou a tocar mudo:
  // o toque libera o som desses vídeos em vez de desligar o som de todos.
  if (typeof v === "function" && !mudo && (Date.now() - liberadoEm < 500 || liberarForcados())) return;
  const novo = typeof v === "function" ? v(mudo) : v;
  if (novo === mudo) return;
  mudo = novo;
  try {
    sessionStorage.setItem("rv_som", mudo ? "mudo" : "ligado");
  } catch {
    /* sem armazenamento */
  }
  ouvintes.forEach((f) => f());
}

export function useMudo(): [boolean, typeof definirMudo] {
  const valor = useSyncExternalStore(
    (f) => {
      ouvintes.add(f);
      return () => ouvintes.delete(f);
    },
    () => mudo,
  );
  return [valor, definirMudo];
}

/**
 * Toca o vídeo seguindo a escolha de som. Se o celular não deixar tocar com som
 * (sem toque da pessoa), toca mudo só este vídeo, sem mudar a escolha.
 */
export function tocarComSom(el: HTMLMediaElement, querMudo: boolean) {
  el.muted = querMudo;
  if (querMudo) delete el.dataset.forcadoMudo;
  void el.play().then(
    () => {
      if (!el.muted) delete el.dataset.forcadoMudo;
    },
    (e: DOMException) => {
      if (e?.name !== "NotAllowedError" || el.muted) return;
      el.muted = true;
      el.dataset.forcadoMudo = "1";
      void el.play().catch(() => undefined);
    },
  );
}

/**
 * Vídeos que o celular obrigou a tocar mudo (a pessoa rolou rápido e o iPhone não deixou começar com som):
 * no próximo toque na tela, o som volta neles. Devolve true se havia algum tocando.
 */
function liberarForcados(): boolean {
  if (mudo || typeof document === "undefined") return false;
  const lista = [...document.querySelectorAll<HTMLMediaElement>("[data-forcado-mudo]")].filter((el) => el.isConnected && !el.paused);
  for (const el of lista) {
    el.muted = false;
    delete el.dataset.forcadoMudo;
    // Se o celular ainda não aceitar, volta a tocar mudo (nunca deixa o vídeo parado).
    window.setTimeout(() => {
      if (el.paused && el.isConnected) {
        el.muted = true;
        el.dataset.forcadoMudo = "1";
        void el.play().catch(() => undefined);
      }
    }, 120);
  }
  if (lista.length) liberadoEm = Date.now();
  return lista.length > 0;
}
let liberadoEm = 0;
if (typeof document !== "undefined") {
  const aoTocar = () => void liberarForcados();
  document.addEventListener("touchend", aoTocar, { capture: true, passive: true });
  document.addEventListener("click", aoTocar, { capture: true, passive: true });
}
