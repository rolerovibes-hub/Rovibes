import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { seVisivel } from "./visivel";

/**
 * Lives ao vivo (Cloudflare Stream por WebRTC).
 * Envio do vídeo: WHIP (endereço secreto, só de quem transmite). Para assistir: WHEP (atualização 074 + função "lives").
 * Comentários, brindes e contagem de quem assiste passam pelo canal em tempo real do Supabase, sem gravar nada no banco.
 */
export const DURACAO_MAXIMA_MIN = 60;

export interface Live {
  id: string;
  usuario_id: string;
  nome: string;
  usuario: string | null;
  foto_url: string | null;
  estabelecimento_id: string;
  lugar: string;
  logo_url: string | null;
  whep_url: string;
  iniciada_em: string;
  termina_em: string;
}

export interface LiveIniciada {
  id: string;
  whip: string;
  termina_em: string;
  lugar: string;
  estabelecimento_id: string;
}

const ICE: RTCIceServer[] = [{ urls: "stun:stun.cloudflare.com:3478" }];

async function chamarFuncao<T>(corpo: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("lives", { body: corpo });
  if (error) {
    // A função devolve { erro } com status de erro: mostra a mensagem dela.
    const ctx = (error as { context?: Response }).context;
    const dados = ctx && typeof ctx.json === "function" ? await ctx.json().catch(() => null) : null;
    const e = new Error(dados?.erro ?? (/not found|404/i.test(error.message) ? "As lives ainda não foram ligadas no servidor." : "Não foi possível falar com o servidor da live."));
    (e as Error & { semCheckin?: boolean }).semCheckin = !!dados?.semCheckin;
    throw e;
  }
  return data as T;
}

export const iniciarLive = () => chamarFuncao<LiveIniciada>({ acao: "iniciar" });
export const encerrarLive = (id: string) => chamarFuncao<{ ok: true }>({ acao: "encerrar", id });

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

async function negociar(pc: RTCPeerConnection, url: string) {
  await pc.setLocalDescription(await pc.createOffer());
  await esperarIce(pc);
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/sdp" }, body: pc.localDescription!.sdp });
  if (!r.ok) throw new Error(r.status === 409 || r.status === 404 ? "A live não está mais disponível." : "Não foi possível conectar à live.");
  await pc.setRemoteDescription({ type: "answer", sdp: await r.text() });
  const local = r.headers.get("location");
  return local ? new URL(local, url).toString() : null;
}

/** Quem transmite: manda câmera e microfone para a Cloudflare. */
export async function transmitir(whip: string, fluxo: MediaStream) {
  const pc = new RTCPeerConnection({ iceServers: ICE, bundlePolicy: "max-bundle" });
  for (const faixa of fluxo.getTracks()) pc.addTransceiver(faixa, { direction: "sendonly", streams: [fluxo] });
  const recurso = await negociar(pc, whip);
  return {
    pc,
    /** Troca a câmera (frente/trás) sem derrubar a transmissão. */
    trocarVideo: (nova: MediaStreamTrack) => pc.getSenders().find((s) => s.track?.kind === "video")?.replaceTrack(nova),
    parar: () => {
      if (recurso) void fetch(recurso, { method: "DELETE" }).catch(() => undefined);
      pc.close();
    },
  };
}

/** Quem assiste: recebe o vídeo da Cloudflare. */
export async function assistir(whep: string, aoChegar: (fluxo: MediaStream) => void) {
  const pc = new RTCPeerConnection({ iceServers: ICE, bundlePolicy: "max-bundle" });
  pc.addTransceiver("video", { direction: "recvonly" });
  pc.addTransceiver("audio", { direction: "recvonly" });
  const fluxo = new MediaStream();
  pc.ontrack = (e) => {
    fluxo.addTrack(e.track);
    aoChegar(fluxo);
  };
  const recurso = await negociar(pc, whep);
  return {
    pc,
    parar: () => {
      if (recurso) void fetch(recurso, { method: "DELETE" }).catch(() => undefined);
      pc.close();
    },
  };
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
      .on("broadcast", { event: "comentario" }, ({ payload }) => novo({ tipo: "comentario", nome: String(payload?.nome ?? ""), texto: String(payload?.texto ?? "").slice(0, 200) }))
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
      if (t && eu) void canal.current?.send({ type: "broadcast", event: "comentario", payload: { nome: eu.nome, texto: t } });
    },
    [eu],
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
