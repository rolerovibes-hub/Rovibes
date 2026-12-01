import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { CameraOff } from "lucide-react";

const PIN_QR = "/marca/rovibes-pin-qr.svg";
let pinCarregado: Promise<HTMLImageElement | null> | null = null;
const carregarPin = () =>
  (pinCarregado ??= new Promise((ok) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => ok(null);
    img.src = PIN_QR;
  }));

/**
 * Desenha o QR do RoVibes: preto e branco, com o pin (copo de drink) no centro, integrado aos módulos.
 * Usa correção de erro alta, então o centro pode ficar livre sem atrapalhar a leitura.
 */
export async function qrComMarca(texto: string, largura: number): Promise<string> {
  const qr = QRCode.create(texto, { errorCorrectionLevel: "H" });
  const n = qr.modules.size;
  const borda = 1;
  const tam = Math.max(1, Math.floor(largura / (n + borda * 2)));
  const lado = tam * (n + borda * 2);
  const tela = document.createElement("canvas");
  tela.width = lado;
  tela.height = lado;
  const ctx = tela.getContext("2d")!;
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, lado, lado);
  // Área do pin (proporção 150 × 200), com uma folga de meio módulo.
  const alto = Math.round(n * 0.3);
  const largo = Math.round(alto * 0.75);
  const c = (n - 1) / 2;
  const livre = (x: number, y: number) => Math.abs(x - c) <= largo / 2 + 0.6 && Math.abs(y - c) <= alto / 2 + 0.6;
  ctx.fillStyle = "#111318";
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) if (qr.modules.get(y, x) && !livre(x, y)) ctx.fillRect((x + borda) * tam, (y + borda) * tam, tam, tam);
  const pin = await carregarPin();
  if (pin) {
    const h = alto * tam;
    const w = h * 0.75;
    ctx.drawImage(pin, (lado - w) / 2, (lado - h) / 2, w, h);
  }
  return tela.toDataURL("image/png");
}

/** QR code do RoVibes (preto sobre branco, com a marca no centro). */
export function QrCode({ texto, tamanho = 220 }: { texto: string; tamanho?: number }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let ativo = true;
    qrComMarca(texto, tamanho * 2)
      .then((u) => ativo && setUrl(u))
      .catch(() => ativo && setUrl(""));
    return () => {
      ativo = false;
    };
  }, [texto, tamanho]);
  return (
    <span className="inline-block rounded-xl bg-white p-3">
      {url ? (
        <img loading="lazy" src={url} alt="QR code" width={tamanho} height={tamanho} />
      ) : (
        <span className="block" style={{ width: tamanho, height: tamanho }} />
      )}
    </span>
  );
}

/** Leitor de QR pela câmera. Chama aoLer uma vez por código lido. */
export function LeitorQr({ aoLer }: { aoLer: (texto: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [erro, setErro] = useState("");
  const ultimo = useRef<{ t: string; em: number } | null>(null);
  const callback = useRef(aoLer);
  callback.current = aoLer;

  useEffect(() => {
    let fluxo: MediaStream | null = null;
    let quadro = 0;
    let parado = false;
    const tela = document.createElement("canvas");
    const ctx = tela.getContext("2d", { willReadFrequently: true });
    // O leitor de QR só é baixado quando a câmera abre (não pesa a abertura do app).
    let jsQR: typeof import("jsqr").default | null = null;
    void import("jsqr").then((m) => (jsQR = m.default));
    let ultimaLeitura = 0;

    const ler = () => {
      if (parado) return;
      const v = video.current;
      // Lê ~7 vezes por segundo (antes era a cada quadro: esquentava o celular e deixava tudo lento).
      const agoraMs = performance.now();
      if (agoraMs - ultimaLeitura < 140) {
        quadro = requestAnimationFrame(ler);
        return;
      }
      ultimaLeitura = agoraMs;
      if (v && ctx && jsQR && v.readyState >= 2 && v.videoWidth) {
        const escala = Math.min(1, 640 / v.videoWidth);
        tela.width = Math.round(v.videoWidth * escala);
        tela.height = Math.round(v.videoHeight * escala);
        ctx.drawImage(v, 0, 0, tela.width, tela.height);
        const img = ctx.getImageData(0, 0, tela.width, tela.height);
        const achado = jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" });
        if (achado?.data) {
          const agora = Date.now();
          if (!ultimo.current || ultimo.current.t !== achado.data || agora - ultimo.current.em > 4000) {
            ultimo.current = { t: achado.data, em: agora };
            callback.current(achado.data);
          }
        }
      }
      quadro = requestAnimationFrame(ler);
    };

    if (!navigator.mediaDevices?.getUserMedia) {
      setErro("Este aparelho não permite usar a câmera aqui. Digite o código.");
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment" }, audio: false })
      .then((s) => {
        if (parado) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        fluxo = s;
        if (video.current) {
          video.current.srcObject = s;
          void video.current.play();
        }
        quadro = requestAnimationFrame(ler);
      })
      .catch(() => setErro("Não foi possível abrir a câmera. Permita o acesso à câmera ou digite o código."));

    return () => {
      parado = true;
      cancelAnimationFrame(quadro);
      fluxo?.getTracks().forEach((t) => t.stop());
      tela.width = tela.height = 0;
    };
  }, []);

  if (erro) {
    return (
      <div className="flex aspect-square w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-borda bg-fundo p-6 text-center text-sm text-suave">
        <CameraOff className="h-6 w-6" />
        {erro}
      </div>
    );
  }
  return (
    <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-black">
      <video ref={video} muted playsInline className="h-full w-full object-cover" />
      <span className="pointer-events-none absolute inset-[18%] rounded-xl border-2 border-white/80" />
    </div>
  );
}
