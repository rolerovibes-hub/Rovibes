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
  void el.play().catch((e: DOMException) => {
    if (e?.name !== "NotAllowedError" || el.muted) return;
    el.muted = true;
    void el.play().catch(() => undefined);
  });
}
