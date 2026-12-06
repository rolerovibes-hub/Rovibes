import { FormEvent, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import clsx from "clsx";
import { Eye, Flag, Radio, Send, Volume2, VolumeX, X } from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { JanelaDenuncia } from "@/components/Denunciar";
import { useSessao } from "@/lib/sessao";
import { supabase } from "@/lib/supabase";
import { assistir, Live, useSalaLive } from "@/lib/lives";
import { seVisivel } from "@/lib/visivel";

/** Assistir uma live: /live/:id. Fecha sozinha quando quem transmite encerra ou o tempo acaba. */
export function AssistirLive() {
  const { id = "" } = useParams();
  const navegar = useNavigate();
  const { sessao, perfil } = useSessao();
  const tela = useRef<HTMLVideoElement>(null);
  const [live, setLive] = useState<Live | null | undefined>(undefined);
  const [conectado, setConectado] = useState(false);
  const [mudo, setMudo] = useState(true);
  const [texto, setTexto] = useState("");
  const [denunciando, setDenunciando] = useState(false);
  const [erro, setErro] = useState("");
  const eu = sessao && perfil ? { id: sessao.user.id, nome: perfil.usuario || perfil.nome } : null;
  const sala = useSalaLive(live ? id : null, eu, false);
  const terminou = live === null || sala.acabou;

  const sair = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navegar(-1);
    else navegar("/", { replace: true });
  };

  // Dados da live; confere de novo a cada 20 s (se acabou ou passou do tempo, some).
  useEffect(() => {
    let vivo = true;
    const ver = async () => {
      const { data, error } = await supabase.rpc("live_para_assistir", { p_id: id });
      if (!vivo) return;
      const l = error ? null : (((data ?? []) as Live[])[0] ?? null);
      setLive((antes) => (antes && l && antes.id === l.id ? antes : l));
    };
    void ver();
    const t = window.setInterval(seVisivel(ver), 20000);
    return () => {
      vivo = false;
      window.clearInterval(t);
    };
  }, [id]);

  // Conecta ao vídeo (se a live acabou de começar, tenta de novo algumas vezes).
  const qual = live?.id;
  useEffect(() => {
    if (!qual || terminou) return;
    let conexao: Awaited<ReturnType<typeof assistir>> | null = null;
    let vivo = true;
    let espera = 0;
    const tentar = (n: number) =>
      assistir(qual, (fluxo) => {
        if (!tela.current) return;
        tela.current.srcObject = fluxo;
        void tela.current.play().catch(() => undefined);
        setConectado(true);
      })
        .then((c) => (vivo ? (conexao = c) : c.parar()))
        .catch((e) => {
          if (!vivo) return;
          if (n < 5) espera = window.setTimeout(() => void tentar(n + 1), 3000);
          else setErro((e as Error).message);
        });
    void tentar(0);
    return () => {
      vivo = false;
      window.clearTimeout(espera);
      conexao?.parar();
    };
  }, [qual, terminou]);

  const comentar = (e: FormEvent) => {
    e.preventDefault();
    sala.comentar(texto);
    setTexto("");
  };

  if (live === undefined) return <div className="fixed inset-0 z-[90] bg-black" />;

  return (
    <div className="fixed inset-0 z-[90] flex justify-center bg-black text-white" role="dialog" aria-modal="true" aria-label="Live">
      <div className="relative h-[100dvh] w-full max-w-md overflow-hidden">
        <video ref={tela} muted={mudo} playsInline className="absolute inset-0 h-full w-full object-cover" />

        {terminou ? (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center px-8 text-center">
            <Radio className="h-9 w-9 text-white/70" />
            <p className="mt-3 text-[17px] font-semibold">Esta live terminou</p>
            <p className="mt-1 text-sm text-white/75">As lives do RoVibes não ficam gravadas.</p>
            <button onClick={sair} className="mt-5 rounded-2xl bg-white px-5 py-2.5 text-sm font-semibold text-[#1b2130]">
              Voltar
            </button>
          </div>
        ) : (
          !conectado && <p className="absolute inset-x-0 top-1/2 z-10 -translate-y-1/2 text-center text-sm text-white/80">{erro || "Conectando à live..."}</p>
        )}

        {live && !terminou && (
          <>
            <div className="absolute inset-x-3 top-[max(12px,env(safe-area-inset-top))] z-10 flex items-center gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <Avatar nome={live.nome} foto={live.foto_url} tamanho="sm" quadrado />
                <span className="min-w-0 text-[13px] leading-tight">
                  <Link to={live.usuario ? `/p/${live.usuario}` : "#"} className="block truncate font-bold">
                    {live.usuario ?? live.nome}
                  </Link>
                  <Link to={`/lugar/${live.estabelecimento_id}`} className="block truncate text-white/80">
                    {live.lugar}
                  </Link>
                </span>
              </div>
              <span className="rounded-md bg-[#e24b4a] px-2 py-0.5 text-[12px] font-bold tracking-wide">AO VIVO</span>
              <span className="flex items-center gap-1 rounded-full bg-black/45 px-2.5 py-1 text-[12px]">
                <Eye className="h-3.5 w-3.5" />
                {sala.assistindo}
              </span>
              <span className="flex-1" />
              <button onClick={sair} className="rounded-full bg-black/40 p-2" aria-label="Fechar">
                <X className="h-5 w-5" />
              </button>
            </div>

            {conectado && (
              <button onClick={() => setMudo((m) => !m)} className="absolute right-3 top-[max(64px,calc(env(safe-area-inset-top)+52px))] z-10 rounded-full bg-black/45 p-2" aria-label={mudo ? "Ligar som" : "Desligar som"}>
                {mudo ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
              </button>
            )}

            <div className="absolute inset-x-3 bottom-[max(14px,env(safe-area-inset-bottom))] z-10">
              <ul className="mb-2 flex max-h-[38vh] flex-col justify-end gap-1.5 overflow-hidden">
                {sala.recados.map((r) => (
                  <li key={r.id} className={clsx("surgir w-max max-w-[85%] rounded-xl px-2.5 py-1.5 text-[13px]", r.dono ? "bg-[#e24b4a]/90" : "bg-black/45")}>
                    <b>{r.nome}</b>
                    {r.dono && <span className="ml-1 rounded-[4px] bg-white px-1 align-[1px] text-[9px] font-bold text-[#a32d2d]">AO VIVO</span>}{" "}
                    {r.tipo === "brinde" ? "brindou 🥂" : r.texto}
                  </li>
                ))}
              </ul>
              <form onSubmit={comentar} className="flex items-center gap-2">
                <input
                  value={texto}
                  onChange={(e) => setTexto(e.target.value.slice(0, 200))}
                  placeholder="Comentar..."
                  aria-label="Comentar na live"
                  className="h-11 min-w-0 flex-1 rounded-full border border-white/25 bg-black/45 px-4 text-[14px] text-white outline-none placeholder:text-white/60"
                />
                {texto.trim() ? (
                  <button className="rounded-full bg-black/45 p-3" aria-label="Enviar">
                    <Send className="h-4 w-4" />
                  </button>
                ) : (
                  <button type="button" onClick={sala.brindar} className="rounded-full bg-black/45 px-3 py-2.5 text-[18px] leading-none" aria-label="Brindar">
                    🥂
                  </button>
                )}
                <button type="button" onClick={() => setDenunciando(true)} className="rounded-full bg-black/45 p-3" aria-label="Denunciar live">
                  <Flag className="h-4 w-4" />
                </button>
              </form>
            </div>
          </>
        )}
      </div>
      {denunciando && live && <JanelaDenuncia tipo="perfil" alvo={live.usuario_id} titulo={`Denunciar a live de ${live.usuario ?? live.nome}`} fechar={() => setDenunciando(false)} />}
    </div>
  );
}
