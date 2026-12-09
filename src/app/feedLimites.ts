import type { PublicacaoApp } from "./conteudo";
import { supabase } from "@/lib/supabase";

/**
 * Ordem do feed com limites e alternância (plano do algoritmo, passo 2):
 *  1. nunca 2 vídeos seguidos;
 *  2. no máximo 3 posts de lugares a cada 10, e o mesmo lugar só 1 vez a cada 20;
 *  3. a mesma pessoa no máximo 1 vez a cada 5.
 * Promoção/ingresso (sugestões de evento) já entram no máximo 1 a cada 10, fora das 2 primeiras posições.
 * Nada some: o que passaria do limite desce. Se nenhum post cabe em todas as regras, entra o que quebra menos.
 */
const ehVideo = (p: PublicacaoApp) => !!p.video_url;
const ehLugar = (p: PublicacaoApp) => p.tipo !== "pessoa";
const autor = (p: PublicacaoApp) => (ehLugar(p) ? `l:${p.estabelecimento?.id}` : `p:${p.pessoa?.id ?? p.id}`);

function quebras(p: PublicacaoApp, saida: PublicacaoApp[]) {
  let n = 0;
  const ultimo = saida[saida.length - 1];
  if (ultimo && ehVideo(ultimo) && ehVideo(p)) n++;
  if (ehLugar(p)) {
    if (saida.slice(-9).filter(ehLugar).length >= 3) n++;
    if (saida.slice(-19).some((x) => autor(x) === autor(p))) n++;
  } else if (saida.slice(-4).some((x) => autor(x) === autor(p))) n++;
  return n;
}

export function ordenarComLimites(lista: PublicacaoApp[]): PublicacaoApp[] {
  const fila = [...lista];
  const saida: PublicacaoApp[] = [];
  while (fila.length) {
    let melhor = 0;
    let menor = Infinity;
    // Olha só os próximos 30 da fila: o que é mais novo continua perto do topo.
    for (let i = 0; i < Math.min(fila.length, 30); i++) {
      const q = quebras(fila[i], saida);
      if (q < menor) {
        menor = q;
        melhor = i;
        if (q === 0) break;
      }
    }
    saida.push(fila.splice(melhor, 1)[0]);
  }
  return saida;
}

/**
 * Passo 6 do plano: cada post ganha uma nota (relevância × frescor × qualidade × contexto − penalidades),
 * calculada no banco, e o feed sai da maior para a menor nota (em vez de só por data).
 * Se o banco não responder, mantém a ordem que veio.
 */
export async function ordenarPorNota(lista: PublicacaoApp[]): Promise<PublicacaoApp[]> {
  if (lista.length < 2) return lista;
  const { data, error } = await supabase.rpc("feed_notas", { p_itens: lista.map((p) => ({ tipo: p.tipo === "pessoa" ? "pessoa" : "lugar", id: p.id })) });
  if (error || !data) return lista;
  const nota = new Map(((data ?? []) as { tipo: string; id: string; nota: number }[]).map((x) => [`${x.tipo}:${x.id}`, Number(x.nota)]));
  return lista
    .map((p, i) => ({ p, i, n: nota.get(`${p.tipo === "pessoa" ? "pessoa" : "lugar"}:${p.id}`) ?? -1 }))
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .map((x) => x.p);
}
