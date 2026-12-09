import { useEffect, useState } from "react";
import { distanciaKm, pedirLocalizacao } from "@/app/dados";
import { useAcessoRapido } from "@/app/estadoAcesso";
import { supabase } from "./supabase";

/**
 * Ação principal dos cartões de lugar:
 *   longe → "Marcar rolê"; até 300 m (mesmo limite do check-in) → "Fazer check-in"; com check-in feito ali → "Cardápio".
 * A localização só é lida se a pessoa já liberou (nunca abre o pedido de permissão sozinha).
 */
export type AcaoRole = "marcar" | "checkin" | "cardapio";
export const PERTO_KM = 0.3;

// ---- Posição do aparelho, compartilhada por todos os cartões (uma leitura a cada 2 min no máximo).
let posicao: [number, number] | null = null;
let lidaEm = 0;
let lendo = false;
const ouvintes = new Set<() => void>();

async function atualizarPosicao() {
  if (lendo || Date.now() - lidaEm < 120000) return;
  lendo = true;
  try {
    const estado = await navigator.permissions?.query({ name: "geolocation" as PermissionName }).catch(() => null);
    if (estado?.state === "granted") {
      posicao = await pedirLocalizacao();
      lidaEm = Date.now();
      ouvintes.forEach((f) => f());
    }
  } catch {
    /* sem localização: fica "Marcar rolê" */
  } finally {
    lendo = false;
  }
}

function usePosicao() {
  const [p, setP] = useState(posicao);
  useEffect(() => {
    const f = () => setP(posicao);
    ouvintes.add(f);
    void atualizarPosicao();
    const t = window.setInterval(() => document.visibilityState === "visible" && void atualizarPosicao(), 120000);
    return () => {
      ouvintes.delete(f);
      window.clearInterval(t);
    };
  }, []);
  return p;
}

// ---- Coordenadas de lugares que vêm sem elas (ex.: publicações do feed), buscadas juntas e guardadas.
const coords = new Map<string, [number, number] | null>();
const pedidos = new Set<string>();
let agendado = 0;
function buscarCoords(id: string) {
  if (coords.has(id) || pedidos.has(id)) return;
  pedidos.add(id);
  window.clearTimeout(agendado);
  agendado = window.setTimeout(async () => {
    const ids = [...pedidos];
    pedidos.clear();
    const { data } = await supabase.from("estabelecimentos").select("id, latitude, longitude").in("id", ids);
    for (const id of ids) coords.set(id, null);
    for (const l of (data ?? []) as { id: string; latitude: number | null; longitude: number | null }[])
      coords.set(l.id, l.latitude != null && l.longitude != null ? [l.latitude, l.longitude] : null);
    ouvintes.forEach((f) => f());
  }, 50);
}

export interface LugarAcao {
  id: string;
  latitude?: number | null;
  longitude?: number | null;
}

/** `presente`: a própria tela já sabe se há check-in ali (vale na hora, sem esperar a lista geral se atualizar). */
export function useAcaoRole(lugar: LugarAcao | null | undefined, presente?: boolean): AcaoRole {
  const { ondeEstou } = useAcessoRapido();
  const pos = usePosicao();
  const [, redesenhar] = useState(0);
  const id = lugar?.id;
  const temCoords = lugar?.latitude != null && lugar?.longitude != null;
  useEffect(() => {
    if (!id || temCoords || !posicao) return;
    const f = () => redesenhar((n) => n + 1);
    ouvintes.add(f);
    buscarCoords(id);
    return () => void ouvintes.delete(f);
  }, [id, temCoords, pos]);
  if (!lugar) return "marcar";
  if (presente ?? ondeEstou?.id === lugar.id) return "cardapio";
  const ponto: [number, number] | null | undefined = temCoords ? [lugar.latitude!, lugar.longitude!] : coords.get(lugar.id);
  if (pos && ponto && distanciaKm(pos, ponto) <= PERTO_KM) return "checkin";
  return "marcar";
}
