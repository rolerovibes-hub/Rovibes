import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import clsx from "clsx";
import { Eye, MapPin, MapPinOff, Mic, MicOff, Send, SwitchCamera, X } from "lucide-react";
import { useSessao } from "@/lib/sessao";
import { supabase } from "@/lib/supabase";
import { useAcessoRapido } from "./estadoAcesso";
import { encerrarLive, iniciarLive, tempoDeLive, transmitir, useSalaLive } from "@/lib/lives";

type Etapa = "preparo" | "conectando" | "aovivo" | "fim";

/** Entrar ao vivo do rolê: só com check-in; até 60 min; sem gravação. Aberta pela aba "Live" da Nova publicação. */
export function TransmitirLive({ fechar, voltar }: { fechar: () => void; voltar: (d: "feed" | "story") => void }) {
  const navegar = useNavigate();
  const { sessao, perfil } = useSessao();
  const { ondeEstou } = useAcessoRapido();
  const tela = useRef<HTMLVideoElement>(null);
  const fluxo = useRef<MediaStream | null>(null);
  const conexao = useRef<Awaited<ReturnType<typeof transmitir>> | null>(null);
  const liveId = useRef<string | null>(null);
  const [etapa, setEtapa] = useState<Etapa>("preparo");
  const [frente, setFrente] = useState(false);
  const [mudo, setMudo] = useState(false);
  const [texto, setTexto] = useState("");
  const [trocando, setTrocando] = useState(false);
  const [erro, setErro] = useState("");
  const [semCheckin, setSemCheckin] = useState(false);
  const [lugar, setLugar] = useState<string | null>(null);
  const [id, setId] = useState<string | null>(null);
  const [inicio, setInicio] = useState(0);
  const [termina, setTermina] = useState(0);
  const [agora, setAgora] = useState(Date.now());
  const eu = sessao && perfil ? { id: sessao.user.id, nome: perfil.usuario || perfil.nome } : null;
  const sala = useSalaLive(id, eu, true);

  // Câmera (de trás, para mostrar o rolê) e microfone.
  useEffect(() => {
    let vivo = true;
    if (!navigator.mediaDevices?.getUserMedia) {
      setErro("Este aparelho não liberou a câmera para o RoVibes.");
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } }, audio: true })
      .then((s) => {
        if (!vivo) return s.getTracks().forEach((t) => t.stop());
        fluxo.current = s;
        if (tela.current) {
          tela.current.srcObject = s;
          void tela.current.play().catch(() => undefined);
        }
      })
      .catch(() => setErro("O RoVibes não conseguiu abrir a câmera e o microfone. Libere nas configurações do celular."));
    return () => {
      vivo = false;
      fluxo.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  // Saiu da tela com a live no ar: encerra (para não ficar transmitindo sem querer).
  useEffect(
    () => () => {
      conexao.current?.parar();
      if (liveId.current) void encerrarLive(liveId.current).catch(() => undefined);
    },
    [],
  );

  const encerrar = async () => {
    sala.avisarFim();
    conexao.current?.parar();
    conexao.current = null;
    const qual = liveId.current;
    liveId.current = null;
    setEtapa("fim");
    if (qual) await encerrarLive(qual).catch(() => undefined);
  };

  // Relógio e fim automático no limite de 60 min.
  useEffect(() => {
    if (etapa !== "aovivo") return;
    const t = window.setInterval(() => {
      const n = Date.now();
      setAgora(n);
      if (termina && n >= termina) void encerrar();
    }, 1000);
    return () => window.clearInterval(t);
  }, [etapa, termina]); // eslint-disable-line

  // Encerrada pela moderação (ou o tempo acabou no servidor): confere a cada 20 s e para a transmissão.
  useEffect(() => {
    if (etapa !== "aovivo" || !id) return;
    const t = window.setInterval(async () => {
      const { data, error } = await supabase.rpc("live_para_assistir", { p_id: id });
      if (!error && !((data ?? []) as unknown[]).length) void encerrar();
    }, 20000);
    return () => window.clearInterval(t);
  }, [etapa, id]); // eslint-disable-line

  const comecar = async () => {
    if (!fluxo.current) return;
    setErro("");
    setSemCheckin(false);
    setEtapa("conectando");
    try {
      const live = await iniciarLive();
      liveId.current = live.id;
      setLugar(live.lugar);
      conexao.current = await transmitir(live.id, fluxo.current);
      setId(live.id);
      setInicio(Date.now());
      setTermina(new Date(live.termina_em).getTime());
      setEtapa("aovivo");
    } catch (e) {
      if (liveId.current) void encerrarLive(liveId.current).catch(() => undefined);
      liveId.current = null;
      conexao.current?.parar();
      conexao.current = null;
      setSemCheckin(!!(e as { semCheckin?: boolean }).semCheckin);
      setErro((e as Error).message);
      setEtapa("preparo");
    }
  };

  const trocarCamera = async () => {
    const s = fluxo.current;
    if (!s || trocando) return;
    setTrocando(true);
    const abrir = (modo: "user" | "environment") =>
      navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: modo }, width: { ideal: 1280 }, height: { ideal: 720 } } }).catch(() => null);
    // Muitos celulares não abrem a outra câmera com esta ligada (a imagem ficava preta): desliga a atual antes.
    const velha = s.getVideoTracks()[0];
    if (velha) {
      s.removeTrack(velha);
      velha.stop();
    }
    let virou = true;
    let nova = await abrir(frente ? "environment" : "user");
    if (!nova) {
      // Não conseguiu a outra: volta para a mesma câmera, para a live não ficar sem imagem.
      virou = false;
      nova = await abrir(frente ? "user" : "environment");
    }
    const faixa = nova?.getVideoTracks()[0];
    if (faixa) {
      s.addTrack(faixa);
      await conexao.current?.trocarVideo(faixa);
      // Pré-visualização com um fluxo novo (alguns celulares não atualizam a imagem reaproveitando o mesmo).
      if (tela.current) {
        tela.current.srcObject = new MediaStream([faixa]);
        void tela.current.play().catch(() => undefined);
      }
      if (virou) setFrente((f) => !f);
    }
    setTrocando(false);
  };

  const alternarMudo = () => {
    fluxo.current?.getAudioTracks().forEach((t) => (t.enabled = mudo));
    setMudo((m) => !m);
  };

  const semLugar = !ondeEstou || semCheckin;
  const nomeLugar = lugar ?? ondeEstou?.nome ?? "";

  return (
    <div className="fixed inset-0 z-[90] flex justify-center bg-black text-white" role="dialog" aria-modal="true" aria-label="Live ao vivo">
      <div className="relative h-[100dvh] w-full max-w-md overflow-hidden">
        <video ref={tela} muted playsInline className={clsx("absolute inset-0 h-full w-full object-cover", frente && "-scale-x-100", etapa === "preparo" && semLugar && "opacity-40 grayscale")} />

        {/* Topo */}
        <div className="absolute inset-x-3 top-[max(12px,env(safe-area-inset-top))] z-10 flex items-center gap-2">
          {etapa === "aovivo" ? (
            <>
              <span className="rounded-md bg-[#e24b4a] px-2 py-0.5 text-[12px] font-bold tracking-wide">AO VIVO</span>
              <span className="flex items-center gap-1 rounded-full bg-black/45 px-2.5 py-1 text-[12px]">
                <Eye className="h-3.5 w-3.5" />
                {sala.assistindo}
              </span>
              <span className="rounded-full bg-black/45 px-2.5 py-1 text-[12px] tabular-nums">{tempoDeLive(inicio, agora)}</span>
              <span className="flex-1" />
              <button onClick={() => void encerrar()} className="rounded-full bg-white px-3.5 py-1.5 text-[13px] font-bold text-[#a32d2d]">
                Encerrar
              </button>
            </>
          ) : (
            <>
              <button onClick={fechar} className="rounded-full bg-black/40 p-2" aria-label="Fechar">
                <X className="h-5 w-5" />
              </button>
              <span className="flex-1" />
              {!semLugar && (
                <span className="flex max-w-[70%] items-center gap-1 truncate rounded-full bg-black/45 px-3 py-1 text-[12px]">
                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{nomeLugar} · check-in</span>
                </span>
              )}
            </>
          )}
        </div>

        {/* Sem check-in */}
        {etapa === "preparo" && semLugar && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center px-8 text-center">
            <MapPinOff className="h-9 w-9" />
            <p className="mt-3 text-[17px] font-semibold">Faça check-in para entrar ao vivo</p>
            <p className="mt-1 text-sm text-white/80">A live mostra o rolê do lugar onde você está.</p>
            <button
              onClick={() => {
                fechar();
                navegar("/pesquisar");
              }}
              className="mt-5 rounded-2xl bg-white px-5 py-2.5 text-sm font-semibold text-[#1b2130]"
            >
              Fazer check-in
            </button>
          </div>
        )}

        {etapa === "fim" && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-black/70 px-8 text-center">
            <p className="text-[18px] font-semibold">Live encerrada</p>
            <p className="mt-1 text-sm text-white/80">Ela não fica gravada.</p>
            <button onClick={fechar} className="mt-5 rounded-2xl bg-white px-5 py-2.5 text-sm font-semibold text-[#1b2130]">
              Fechar
            </button>
          </div>
        )}

        {/* Baixo */}
        <div className="absolute inset-x-3 bottom-[max(16px,env(safe-area-inset-bottom))] z-10">
          {etapa === "aovivo" && (
            <>
              <ul className="mb-2 flex max-h-[38vh] flex-col justify-end gap-1.5 overflow-hidden">
                {sala.recados.map((r) => (
                  <li key={r.id} className={clsx("surgir w-max max-w-[85%] rounded-xl px-2.5 py-1.5 text-[13px]", r.dono ? "bg-[#e24b4a]/90" : "bg-black/45")}>
                    <b>{r.nome}</b>
                    {r.dono && <span className="ml-1 rounded-[4px] bg-white px-1 align-[1px] text-[9px] font-bold text-[#a32d2d]">AO VIVO</span>}{" "}
                    {r.tipo === "brinde" ? "brindou 🥂" : r.texto}
                  </li>
                ))}
              </ul>
              <div className="flex items-center gap-2">
                <button onClick={() => void trocarCamera()} disabled={trocando} className="rounded-full bg-black/45 p-2.5 disabled:opacity-50" aria-label="Trocar câmera">
                  <SwitchCamera className="h-5 w-5" />
                </button>
                <button onClick={alternarMudo} className="rounded-full bg-black/45 p-2.5" aria-label={mudo ? "Ligar microfone" : "Desligar microfone"}>
                  {mudo ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
                </button>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    sala.comentar(texto);
                    setTexto("");
                  }}
                  className="flex min-w-0 flex-1 items-center gap-2"
                >
                  <input
                    value={texto}
                    onChange={(e) => setTexto(e.target.value.slice(0, 200))}
                    placeholder="Comentar..."
                    aria-label="Comentar na sua live"
                    className="h-11 min-w-0 flex-1 rounded-full border border-white/25 bg-black/45 px-4 text-[14px] text-white outline-none placeholder:text-white/60"
                  />
                  {texto.trim() && (
                    <button className="rounded-full bg-black/45 p-3" aria-label="Enviar">
                      <Send className="h-4 w-4" />
                    </button>
                  )}
                </form>
              </div>
            </>
          )}

          {(etapa === "preparo" || etapa === "conectando") && (
            <>
              {erro && !semCheckin && <p className="mb-3 rounded-xl bg-black/60 px-3 py-2 text-center text-sm text-red-200">{erro}</p>}
              <div className="mx-auto mb-4 flex w-max rounded-full bg-white/15 p-[3px] text-[13px]" role="tablist" aria-label="Onde publicar">
                <button role="tab" aria-selected={false} onClick={() => voltar("feed")} className="rounded-full px-4 py-1.5">
                  Feed
                </button>
                <button role="tab" aria-selected={false} onClick={() => voltar("story")} className="rounded-full px-4 py-1.5">
                  Story
                </button>
                <button role="tab" aria-selected className="rounded-full bg-white px-4 py-1.5 font-semibold text-[#1b2130]">
                  Live
                </button>
              </div>
              {!semLugar && (
                <>
                  <button
                    onClick={() => void comecar()}
                    disabled={etapa === "conectando" || !!erro && !fluxo.current}
                    className={clsx("mx-auto block h-[74px] w-[74px] rounded-full border-4 border-white bg-[#e24b4a]", etapa === "conectando" && "animate-pulse")}
                    aria-label="Entrar ao vivo"
                  />
                  <p className="mt-2.5 text-center text-[12px] text-white/80">
                    {etapa === "conectando" ? "Conectando..." : `Toque para entrar ao vivo do ${nomeLugar} · até 60 min`}
                  </p>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
