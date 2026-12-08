import { RefObject, useEffect } from "react";

/**
 * Solta o vídeo/áudio da memória do aparelho. Só tirar o elemento da tela não basta no iPhone:
 * o decodificador continua preso e, depois de alguns vídeos, o próximo demora a começar ou o app trava.
 */
export function liberarMidia(el: HTMLMediaElement | null | undefined) {
  if (!el) return;
  try {
    el.pause();
    if (el.getAttribute("src")) {
      el.removeAttribute("src");
      el.load();
    }
  } catch {
    /* elemento já saiu da tela */
  }
}

/** Libera o vídeo/áudio quando o componente sai da tela (ou quando `chave` muda). */
export function useLiberarAoSair(ref: RefObject<HTMLMediaElement>, chave?: unknown) {
  useEffect(() => {
    const el = ref.current;
    return () => liberarMidia(el);
  }, [ref, chave]);
}
