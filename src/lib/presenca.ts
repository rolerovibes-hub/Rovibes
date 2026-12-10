import { useEffect, useState } from "react";
import { supabase } from "./supabase";

/**
 * Quem está online (aprovado): enquanto o App está aberto, avisa "estou aqui" a cada 45 s.
 * O mesmo aviso marca como "recebidas" as mensagens novas das conversas (✓✓ cinza para quem enviou).
 */
let iniciado = false;
export function iniciarPresenca() {
  if (iniciado || typeof document === "undefined") return;
  iniciado = true;
  const avisar = () => {
    if (document.visibilityState === "visible") void supabase.rpc("estou_online").then(() => undefined, () => undefined);
  };
  avisar();
  window.setInterval(avisar, 45000);
  document.addEventListener("visibilitychange", avisar);
  // Mensagem nova chegando pelo tempo real: confirma o recebimento logo.
  window.addEventListener("rovibes:mensagem-nova", avisar);
}

export type Presenca = { online: boolean; visto_em: string | null };

/** "online agora", "visto há 12 min", "visto hoje às 14:20", "visto em 08/12". */
export function textoPresenca(p: Presenca | undefined): string | null {
  if (!p) return null;
  if (p.online) return "online agora";
  if (!p.visto_em) return null;
  const d = new Date(p.visto_em);
  const min = Math.round((Date.now() - d.getTime()) / 60000);
  if (min < 60) return `visto há ${Math.max(1, min)} min`;
  const hoje = new Date();
  const hora = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === hoje.toDateString()) return `visto hoje às ${hora}`;
  const ontem = new Date(hoje.getTime() - 86400000);
  if (d.toDateString() === ontem.toDateString()) return `visto ontem às ${hora}`;
  return `visto em ${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}`;
}

/** Presença de algumas pessoas, atualizada a cada minuto. */
export function usePresenca(ids: string[]): Map<string, Presenca> {
  const [mapa, setMapa] = useState<Map<string, Presenca>>(new Map());
  const chave = [...ids].sort().join(",");
  useEffect(() => {
    if (!chave) return;
    let vivo = true;
    const ler = () =>
      supabase.rpc("presenca", { p_ids: chave.split(",") }).then(({ data }) => {
        if (vivo) setMapa(new Map(((data ?? []) as ({ id: string } & Presenca)[]).map((x) => [x.id, { online: x.online, visto_em: x.visto_em }])));
      });
    void ler();
    const t = window.setInterval(ler, 60000);
    return () => {
      vivo = false;
      window.clearInterval(t);
    };
  }, [chave]);
  return mapa;
}
