import { supabase } from "./supabase";

export type TipoPub = "pessoa" | "lugar";

/** Totais de compartilhamentos de várias publicações (Feed). */
export async function contarCompartilhamentos(tipo: TipoPub, ids: string[]): Promise<Map<string, number>> {
  if (!ids.length) return new Map();
  const { data, error } = await supabase.rpc("contar_compartilhamentos", { p_tipo: tipo, p_ids: ids });
  if (error) return new Map();
  return new Map(((data ?? []) as { publicacao_id: string; total: number }[]).map((x) => [x.publicacao_id, x.total]));
}

/**
 * Compartilha uma publicação (menu do celular ou copia o link) e conta o compartilhamento
 * (cada pessoa conta uma vez por publicação). Devolve o total novo, ou null se a pessoa desistiu.
 */
export async function compartilharPublicacao(tipo: TipoPub, id: string, lugar?: string | null): Promise<number | null> {
  const url = `${window.location.origin}/publicacao/${tipo}/${id}`;
  try {
    if (navigator.share) await navigator.share({ title: "RoVibes", text: lugar ? `Olha o rolê no ${lugar}` : "Olha isso no RoVibes", url });
    else await navigator.clipboard.writeText(url);
  } catch {
    return null; // desistiu
  }
  const { data, error } = await supabase.rpc("registrar_compartilhamento", { p_tipo: tipo, p_id: id });
  return error ? null : (data as number);
}
