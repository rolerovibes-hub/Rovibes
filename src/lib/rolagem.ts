/**
 * O App rola dentro de uma caixa própria (#rolagem), e não a página inteira.
 * No iPhone (app na Tela de Início), rolar a página inteira deslocava a barra de abas fixa
 * para o meio da tela. Com a caixa, a barra fica sempre no rodapé.
 * Fora do App (Business, Gestão) continua valendo a rolagem da página.
 */
export const caixaDeRolagem = (): HTMLElement | null => document.getElementById("rolagem");

export function rolagemAtual() {
  const c = caixaDeRolagem();
  return c ? c.scrollTop : document.scrollingElement?.scrollTop ?? window.scrollY;
}

export function rolarAte(y: number) {
  const c = caixaDeRolagem();
  if (c) c.scrollTo(0, y);
  else window.scrollTo(0, y);
}
