import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { seVisivel } from "./visivel";

/**
 * Lives ao vivo (Cloudflare Realtime por WebRTC, serviço "rovibes-lives" em live.rovibes.com.br).
 * Criar e encerrar a live: banco (atualização 074). Vídeo: o celular conversa com o serviço, que confere no banco
 * quem pode transmitir ou assistir. Comentários, brindes e contagem de quem assiste passam pelo canal em tempo real
 * do Supabase, sem gravar nada no banco.
 */
export const DURACAO_MAXIMA_MIN = 60;
export const LIVE_URL = ((import.meta.env.VITE_LIVE_URL as string | undefined) ?? "https://live.rovibes.com.br").replace(/\/$/, "");

export interface Live {
  id: string;
  usuario_id: string;
  nome: string;
  usuario: string | null;
  foto_url: string | null;
  estabelecimento_id: string;
  lugar: string;
  logo_url: string | null;
  iniciada_em: string;
  termina_em: string;
}

export interface LiveIniciada {
  id: string;
  termina_em: string;
  lugar: string;
  estabelecimento_id: string;
}

const ICE: RTCIceServer[] = [{ urls: "stun:stun.cloudflare.com:3478" }];

const faltaBanco = (m: string) => /function|schema cache|does not exist/i.test(m);

export async function iniciarLive(): Promise<LiveIniciada> {
  const { data, error } = await supabase.rpc("iniciar_live");
  if (error) {
    const e = new Error(faltaBanco(error.message) ? "Falta aplicar a atualização 074 do banco." : error.message);
    (e as Error & { semCheckin?: boolean }).semCheckin = /check-in/i.test(error.message);
    throw e;
  }
  const l = ((data ?? []) as LiveIniciada[])[0];
  if (!l) throw new Error("Não foi possível começar a live.");
  return l;
}

export async function encerrarLive(id: string) {
  const { error } = await supabase.rpc("encerrar_live", { p_id: id });
  if (error) throw new Error(error.message);
}

/** Chamada ao serviço de vídeo, com o login da pessoa. */
async function servico<T>(caminho: string, metodo: "POST" | "PUT", corpo: unknown): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Entre na sua conta.");
  let r: Response;
  try {
    r = await fetch(LIVE_URL + caminho, { method: metodo, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
  } catch {
    throw new Error("O serviço das lives não respondeu. Confira a internet ou tente de novo.");
  }
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((dados as { erro?: string }).erro ?? "Não foi possível conectar à live.");
  return dados as T;
}

/** Espera o navegador juntar os caminhos de conexão (no máximo ~2,5 s). */
function esperarIce(pc: RTCPeerConnection) {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise<void>((ok) => {
    const fim = () => {
      pc.removeEventListener("icegatheringstatechange", ver);
      ok();
    };
    const ver = () => pc.iceGatheringState === "complete" && fim();
    pc.addEventListener("icegatheringstatechange", ver);
    window.setTimeout(fim, 2500);
  });
}

/** Quem transmite: manda câmera e microfone para o serviço de vídeo. */
export async function transmitir(liveId: string, fluxo: MediaStream) {
  const pc = new RTCPeerConnection({ iceServers: ICE, bundlePolicy: "max-bundle" });
  const envios = fluxo.getTracks().map((faixa) => ({ tipo: faixa.kind as "video" | "audio", t: pc.addTransceiver(faixa, { direction: "sendonly", streams: [fluxo] }) }));
  await pc.setLocalDescription(await pc.createOffer());
  await esperarIce(pc);
  const faixas = envios.filter((e) => e.t.mid).map((e) => ({ tipo: e.tipo, mid: e.t.mid! }));
  try {
    const r = await servico<{ sdp: string }>(`/transmitir/${liveId}`, "POST", { sdp: pc.localDescription!.sdp, faixas });
    await pc.setRemoteDescription({ type: "answer", sdp: r.sdp });
  } catch (e) {
    pc.close();
    throw e;
  }
  return {
    pc,
    /** Troca a câmera (frente/trás) sem derrubar a transmissão. */
    trocarVideo: (nova: MediaStreamTrack) => pc.getSenders().find((s) => s.track?.kind === "video")?.replaceTrack(nova),
    parar: () => pc.close(),
  };
}

/** Quem assiste: o serviço manda a oferta, o celular responde e o vídeo começa. */
export async function assistir(liveId: string, aoChegar: (fluxo: MediaStream) => void) {
  const pc = new RTCPeerConnection({ iceServers: ICE, bundlePolicy: "max-bundle" });
  const fluxo = new MediaStream();
  pc.ontrack = (e) => {
    fluxo.addTrack(e.track);
    aoChegar(fluxo);
  };
  try {
    const oferta = await servico<{ sessao: string; sdp: string }>(`/assistir/${liveId}`, "POST", {});
    await pc.setRemoteDescription({ type: "offer", sdp: oferta.sdp });
    await pc.setLocalDescription(await pc.createAnswer());
    await esperarIce(pc);
    await servico(`/assistir/${liveId}/${oferta.sessao}`, "PUT", { sdp: pc.localDescription!.sdp });
  } catch (e) {
    pc.close();
    throw e;
  }
  return { pc, parar: () => pc.close() };
}

/** Lives no ar (todas ou de um lugar), atualizadas a cada 30 s com a tela à vista. */
export function useLivesAgora(estab?: string | null, ligado = true) {
  const [lives, setLives] = useState<Live[]>([]);
  const carregar = useCallback(async () => {
    if (!ligado) return;
    const { data, error } = await supabase.rpc("lives_agora", { p_estab: estab ?? null });
    setLives(error ? [] : ((data ?? []) as Live[]));
  }, [estab, ligado]);
  useEffect(() => {
    void carregar();
    const t = window.setInterval(seVisivel(carregar), 30000);
    return () => window.clearInterval(t);
  }, [carregar]);
  return lives;
}

export interface Recado {
  id: string;
  tipo: "comentario" | "brinde";
  nome: string;
  texto?: string;
  /** Mensagem de quem está transmitindo (aparece destacada). */
  dono?: boolean;
}

/** Sala da live: quantos estão assistindo, comentários e brindes em tempo real (nada fica gravado). */
export function useSalaLive(liveId: string | null, eu: { id: string; nome: string } | null, dono: boolean) {
  const [assistindo, setAssistindo] = useState(0);
  const [recados, setRecados] = useState<Recado[]>([]);
  const [acabou, setAcabou] = useState(false);
  const canal = useRef<RealtimeChannel | null>(null);

  useEffect(() => {
    if (!liveId || !eu) return;
    const c = supabase.channel(`live:${liveId}`, { config: { presence: { key: eu.id }, broadcast: { self: true } } });
    const novo = (r: Omit<Recado, "id">) => setRecados((l) => [...l.slice(-29), { ...r, id: Math.random().toString(36).slice(2) }]);
    c.on("presence", { event: "sync" }, () => {
      const estado = c.presenceState<{ dono?: boolean }>();
      setAssistindo(Object.values(estado).filter((p) => !p[0]?.dono).length);
    })
      .on("broadcast", { event: "comentario" }, ({ payload }) => novo({ tipo: "comentario", nome: String(payload?.nome ?? ""), texto: String(payload?.texto ?? "").slice(0, 200), dono: payload?.dono === true }))
      .on("broadcast", { event: "brinde" }, ({ payload }) => novo({ tipo: "brinde", nome: String(payload?.nome ?? "") }))
      .on("broadcast", { event: "fim" }, () => setAcabou(true))
      .subscribe((s) => {
        if (s === "SUBSCRIBED") void c.track({ dono });
      });
    canal.current = c;
    return () => {
      canal.current = null;
      void supabase.removeChannel(c);
    };
  }, [liveId, eu?.id, eu?.nome, dono]); // eslint-disable-line

  const comentar = useCallback(
    (texto: string) => {
      const t = texto.trim().slice(0, 200);
      if (t && eu) void canal.current?.send({ type: "broadcast", event: "comentario", payload: { nome: eu.nome, texto: t, dono } });
    },
    [eu, dono],
  );
  const brindar = useCallback(() => {
    if (eu) void canal.current?.send({ type: "broadcast", event: "brinde", payload: { nome: eu.nome } });
  }, [eu]);
  const avisarFim = useCallback(() => {
    void canal.current?.send({ type: "broadcast", event: "fim", payload: {} });
  }, []);

  return { assistindo, recados, acabou, comentar, brindar, avisarFim };
}

/** "12:08" desde o início. */
export function tempoDeLive(desde: number, agora: number) {
  const s = Math.max(0, Math.floor((agora - desde) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
