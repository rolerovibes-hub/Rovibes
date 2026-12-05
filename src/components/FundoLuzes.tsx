import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { useTema } from "@/lib/tema";

/**
 * Fundo "luzes de boate" do App: holofotes que balançam, brilhos que passeiam e pontos de luz.
 * - Tudo é código (sem imagem nem vídeo): não usa internet.
 * - Leve: as luzes já são desenhadas suaves (sem desfoque calculado a cada quadro) e só mexem
 *   em posição, giro e transparência, que a placa de vídeo do celular faz sozinha.
 * - Para quando o App sai da tela, com bateria baixa ou com "reduzir movimento" ligado.
 * - Aparelho mais simples recebe menos pontos de luz.
 * Valores aprovados: intensidade 75%, velocidade 100%, suavidade equivalente a 12 px.
 */

type Paleta = string[]; // "R,G,B"

const CORES: Record<"claro" | "escuro", Paleta> = {
  escuro: ["232,121,249", "139,92,246", "34,211,238", "244,114,182", "99,102,241"],
  claro: ["192,132,252", "236,72,153", "99,102,241", "217,70,239", "56,189,248"],
};

// [posição x %, cor, duração s, giro inicial, giro final, atraso s]
const FEIXES = [
  [12, 0, 11, -32, 12, -2],
  [37, 1, 14, -16, 28, -7],
  [63, 2, 12, -28, 18, -4],
  [90, 3, 10, -10, 32, -9],
] as const;

// [x %, y %, cor, duração s, desloca x, desloca y, atraso s]
const BRILHOS = [
  [-20, -12, 1, 16, "50px", "70px", -3],
  [45, 50, 3, 19, "-60px", "-50px", -8],
  [-15, 68, 4, 22, "70px", "-40px", -5],
  [55, 5, 0, 18, "-40px", "60px", -11],
] as const;

const PONTOS = Array.from({ length: 16 }, (_, i) => ({
  x: (i * 37 + 7) % 96,
  y: (i * 53 + 11) % 96,
  s: 4 + ((i * 7) % 7),
  c: i % 5,
  d: 5 + (i % 5) * 1.6,
  dl: -(i * 0.9),
}));

const rgba = (c: string, a: number) => `rgba(${c},${Math.round(a * 1000) / 1000})`;

function aparelhoSimples() {
  const n = navigator as Navigator & { deviceMemory?: number };
  return (n.hardwareConcurrency ?? 8) <= 4 || (n.deviceMemory ?? 8) <= 2;
}

type Bateria = { level: number; charging: boolean; addEventListener: (t: string, f: () => void) => void; removeEventListener: (t: string, f: () => void) => void };

export function FundoLuzes({ className }: { className?: string }) {
  const { escuro } = useTema();
  const [escondido, setEscondido] = useState(() => document.hidden);
  const [bateriaBaixa, setBateriaBaixa] = useState(false);
  const simples = useMemo(aparelhoSimples, []);

  // App fora da tela: luzes param.
  useEffect(() => {
    const ver = () => setEscondido(document.hidden);
    document.addEventListener("visibilitychange", ver);
    return () => document.removeEventListener("visibilitychange", ver);
  }, []);

  // Bateria em 20% ou menos e fora da tomada: luzes param (onde o aparelho informa a bateria).
  useEffect(() => {
    const pedir = (navigator as Navigator & { getBattery?: () => Promise<Bateria> }).getBattery;
    if (!pedir) return;
    let bat: Bateria | null = null;
    const ver = () => bat && setBateriaBaixa(!bat.charging && bat.level <= 0.2);
    pedir
      .call(navigator)
      .then((b) => {
        bat = b;
        ver();
        b.addEventListener("levelchange", ver);
        b.addEventListener("chargingchange", ver);
      })
      .catch(() => {});
    return () => {
      bat?.removeEventListener("levelchange", ver);
      bat?.removeEventListener("chargingchange", ver);
    };
  }, []);

  const P = CORES[escuro ? "escuro" : "claro"];
  const forca = escuro ? 1 : 0.5;
  const pontos = simples ? PONTOS.filter((_, i) => i % 3 === 0) : PONTOS;

  return (
    <div aria-hidden="true" className={clsx("luzes", (escondido || bateriaBaixa) && "luzes-paradas", className)}>
      <div className="luzes-camada">
        {BRILHOS.map(([x, y, c, d, tx, ty, dl], i) => (
          <i
            key={`b${i}`}
            className="luz-brilho"
            style={{
              left: `${x}%`,
              top: `${y}%`,
              background: `radial-gradient(circle, ${rgba(P[c], 0.5 * forca)} 0, ${rgba(P[c], 0.18 * forca)} 38%, ${rgba(P[c], 0)} 70%)`,
              animationDuration: `${d}s`,
              animationDelay: `${dl}s`,
              ["--tx" as string]: tx,
              ["--ty" as string]: ty,
            }}
          />
        ))}
        {FEIXES.map(([x, c, d, a, b, dl], i) => (
          <i
            key={`f${i}`}
            className="luz-feixe"
            style={{
              left: `${x}%`,
              background: `conic-gradient(from 165deg at 50% 0%, ${rgba(P[c], 0)} 0deg, ${rgba(P[c], 0.55 * forca)} 15deg, ${rgba(P[c], 0)} 30deg, ${rgba(P[c], 0)} 360deg)`,
              animationDuration: `${d}s`,
              animationDelay: `${dl}s`,
              ["--de" as string]: `${a}deg`,
              ["--ate" as string]: `${b}deg`,
              ["--fonte" as string]: `radial-gradient(circle, ${rgba(P[c], 0.9 * forca)} 0, ${rgba(P[c], 0.35 * forca)} 30%, ${rgba(P[c], 0)} 65%)`,
            }}
          />
        ))}
        {pontos.map((p, i) => (
          <i
            key={`p${i}`}
            className="luz-ponto"
            style={{
              left: `${p.x}%`,
              top: `${p.y}%`,
              width: p.s * 4,
              height: p.s * 4,
              background: `radial-gradient(circle, ${rgba(P[p.c], 0.9 * forca)} 0, ${rgba(P[p.c], 0.4 * forca)} 25%, ${rgba(P[p.c], 0)} 60%)`,
              animationDuration: `${p.d}s`,
              animationDelay: `${p.dl}s`,
            }}
          />
        ))}
      </div>
      <div className="luzes-veu" />
    </div>
  );
}
