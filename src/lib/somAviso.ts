/**
 * Som das notificações com o App aberto: o mesmo "tim-tim" do brinde.
 * Usa o áudio "de efeito" do navegador (Web Audio): respeita a chave de silencioso do iPhone e não pausa
 * a música que a pessoa estiver ouvindo. O iPhone só libera esse áudio depois de um toque na tela,
 * então ele é preparado no primeiro toque (sem tocar nada).
 */
const ARQUIVO = "/sons/brinde-timtim2.mp3";
let ctx: AudioContext | null = null;
let som: AudioBuffer | null = null;
let carregando = false;

function preparar() {
  if (typeof window === "undefined") return;
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return;
  if (!ctx) ctx = new Ctx();
  if (ctx.state === "suspended") void ctx.resume().catch(() => undefined);
  if (!som && !carregando) {
    carregando = true;
    void fetch(ARQUIVO)
      .then((r) => r.arrayBuffer())
      .then((b) => new Promise<AudioBuffer>((ok, erro) => ctx!.decodeAudioData(b, ok, erro)))
      .then((b) => (som = b))
      .catch(() => undefined)
      .finally(() => (carregando = false));
  }
}

if (typeof document !== "undefined") {
  const aoTocar = () => {
    preparar();
    if (ctx?.state === "running" && som) {
      document.removeEventListener("touchend", aoTocar, true);
      document.removeEventListener("click", aoTocar, true);
    }
  };
  document.addEventListener("touchend", aoTocar, { capture: true, passive: true });
  document.addEventListener("click", aoTocar, { capture: true, passive: true });
}

export function tocarSomAviso() {
  try {
    preparar();
    if (!ctx || !som || ctx.state !== "running") return;
    const fonte = ctx.createBufferSource();
    const volume = ctx.createGain();
    volume.gain.value = 0.7;
    fonte.buffer = som;
    fonte.connect(volume).connect(ctx.destination);
    fonte.start();
  } catch {
    /* sem som */
  }
}
