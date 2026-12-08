import { supabase } from "./supabase";

/** "Não quero ver isso" e "Ver menos" (atualização 079). */
export type TipoPreferencia = "post" | "autor" | "pilar";
export interface PreferenciasFeed {
  posts: Set<string>;
  autores: Set<string>;
  pilares: Set<string>;
}

export async function carregarPreferenciasFeed(): Promise<PreferenciasFeed> {
  const vazio: PreferenciasFeed = { posts: new Set(), autores: new Set(), pilares: new Set() };
  const { data, error } = await supabase.from("preferencias_feed").select("tipo, alvo").gt("ate", new Date().toISOString());
  if (error) return vazio;
  for (const r of (data ?? []) as { tipo: TipoPreferencia; alvo: string }[]) {
    (r.tipo === "post" ? vazio.posts : r.tipo === "autor" ? vazio.autores : vazio.pilares).add(r.alvo);
  }
  return vazio;
}

export async function guardarPreferencia(tipo: TipoPreferencia, alvo: string, dias: number) {
  const ate = new Date(Date.now() + dias * 86400 * 1000).toISOString();
  await supabase.from("preferencias_feed").upsert({ tipo, alvo, ate }, { onConflict: "usuario_id,tipo,alvo" });
}

export async function desfazerPreferencia(tipo: TipoPreferencia, alvo: string) {
  await supabase.from("preferencias_feed").delete().eq("tipo", tipo).eq("alvo", alvo);
}
