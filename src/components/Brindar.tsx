import { useEffect, useId, useRef, useState } from "react";
import { gravar, ler } from "@/lib/armazenamento";
import clsx from "clsx";

// Som do brinde: começa direto no "tim" (sem silêncio antes), tocando no instante do toque.
let somBrinde: HTMLAudioElement | null = null;
const prepararSom = () => {
  if (somBrinde || typeof Audio === "undefined") return;
  somBrinde = new Audio("/sons/brinde-timtim2.mp3");
  somBrinde.preload = "auto";
  somBrinde.volume = 0.7;
};
export const somBrindeLigado = () => ler<boolean>("som_brinde", true);
export const ligarSomBrinde = (v: boolean) => gravar("som_brinde", v);
function tocarBrinde() {
  if (!somBrindeLigado()) return;
  prepararSom();
  if (!somBrinde) return;
  try {
    somBrinde.currentTime = 0;
    void somBrinde.play().catch(() => undefined);
  } catch {
    /* sem som */
  }
}

const TACA = "M4.5 6.2h8.2M19 6.2l-7 7.6-7.5-7.6M12 13.8v6.4M8.6 20.6c2.2-.5 4.6-.5 6.8 0";
const LIQUIDO = "M7.6 8.6h8.8L12 13.4z";
const ESTRELA = "M18.5 1.6l.9 1.9 2.1.3-1.5 1.5.4 2.1-1.9-1-1.9 1 .4-2.1-1.5-1.5 2.1-.3z";

function Degrade({ id }: { id: string }) {
  return (
    <defs>
      <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#9333EA" />
        <stop offset=".55" stopColor="#EC4899" />
        <stop offset="1" stopColor="#F97316" />
      </linearGradient>
    </defs>
  );
}

/** Taça do "Brindar" (no lugar do coração de curtir): vazia = ainda não brindou; cheia com estrela = brindou. */
export function IconeTaca({ cheia = false, className, sobreFoto = false, corDoTexto = false }: { cheia?: boolean; className?: string; sobreFoto?: boolean; corDoTexto?: boolean }) {
  const id = useId().replace(/:/g, "");
  const cor = cheia && !corDoTexto ? `url(#${id})` : "currentColor";
  return (
    <svg viewBox="0 0 24 24" className={clsx("taca-icone overflow-visible", !cheia && !corDoTexto && (sobreFoto ? "text-white" : "text-suave"), className)} aria-hidden="true">
      <Degrade id={id} />
      {cheia && <path className="taca-liquido" d={LIQUIDO} fill={cor} />}
      <path d={TACA} fill="none" stroke={cor} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
      {cheia && <path className="taca-estrela" d={ESTRELA} fill={cor} />}
    </svg>
  );
}

/** Duas taças batendo ("tim-tim") — aparece por 1 segundo ao brindar. */
function DuasTacas() {
  const id = useId().replace(/:/g, "");
  const taca = (
    <>
      <path d={LIQUIDO} fill={`url(#${id})`} />
      <path d={TACA} fill="none" stroke={`url(#${id})`} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
    </>
  );
  return (
    <svg viewBox="0 0 44 26" className="brinde-duas" aria-hidden="true">
      <Degrade id={id} />
      <g className="brinde-esq">
        <g transform="translate(2 2)">{taca}</g>
      </g>
      <g className="brinde-dir">
        <g transform="translate(42 2) scale(-1 1)">{taca}</g>
      </g>
      <path className="brinde-tim" d="M22 1v3M17.5 2.5l1.6 2.4M26.5 2.5l-1.6 2.4" fill="none" stroke="#F59E0B" strokeWidth={1.6} strokeLinecap="round" />
      {[0, 1, 2, 3].map((i) => (
        <circle key={i} className={`brinde-faisca brinde-faisca-${i}`} cx="22" cy="9" r="1.3" />
      ))}
    </svg>
  );
}

/**
 * Botão de brindar (curtir). Ao brindar, duas taças fazem "tim-tim" e volta uma taça cheia.
 * `tamanho`: md no feed, lg na tela cheia, sm nos comentários.
 */
export function BotaoBrindar({
  ativo,
  total,
  aoBrindar,
  tamanho = "md",
  sobreFoto = false,
  rotulo = "publicação",
  className,
  aoVerQuem,
  nome,
  pilula,
}: {
  ativo: boolean;
  total?: number;
  aoBrindar: () => void;
  /** feed: 20% maior que md, para os cards do Feed. */
  tamanho?: "sm" | "md" | "feed" | "lg" | "xl";
  sobreFoto?: boolean;
  rotulo?: string;
  className?: string;
  /** Toque no número abre a lista de quem brindou. */
  aoVerQuem?: () => void;
  /** Texto ao lado da taça (ex.: "Brindar", nos cartões do Feed). */
  nome?: string;
  /** Pílula (barra de ações do Feed e da tela cheia). Tocar e segurar mostra quem brindou. */
  pilula?: "claro" | "foto";
}) {
  const [animacao, setAnimacao] = useState(0);
  const segurar = useRef<{ t: number; foi: boolean }>({ t: 0, foi: false });
  useEffect(prepararSom, []);

  if (pilula) {
    const brindar = () => {
      if (!ativo) {
        setAnimacao((n) => n + 1);
        tocarBrinde();
        try {
          navigator.vibrate?.(12);
        } catch {
          /* sem vibração */
        }
      }
      aoBrindar();
    };
    return (
      <button
        type="button"
        onPointerDown={() => {
          segurar.current.foi = false;
          if (!aoVerQuem || !total) return;
          segurar.current.t = window.setTimeout(() => {
            segurar.current.foi = true;
            aoVerQuem();
          }, 500);
        }}
        onPointerUp={() => window.clearTimeout(segurar.current.t)}
        onPointerLeave={() => window.clearTimeout(segurar.current.t)}
        onContextMenu={(e) => e.preventDefault()}
        onClick={(e) => {
          e.stopPropagation();
          if (segurar.current.foi) return;
          brindar();
        }}
        aria-pressed={ativo}
        aria-label={ativo ? `Tirar brinde da ${rotulo}` : `Brindar ${rotulo}`}
        title={total ? "Toque para brindar · segure para ver quem brindou" : "Brindar"}
        className={clsx(
          "relative inline-flex h-[38px] select-none items-center justify-center gap-1.5 rounded-full border px-3.5 text-[13.5px] font-bold tabular-nums transition active:scale-95",
          ativo
            ? "border-transparent bg-gradient-to-r from-[#9333EA] to-[#DB2777] text-white shadow-[0_4px_14px_rgba(192,38,211,0.35)]"
            : pilula === "foto"
              ? "border-white/20 bg-white/15 text-white backdrop-blur"
              : "border-marca/25 bg-marca/[0.07] text-marca dark:text-destaque",
          className,
        )}
      >
        <span key={animacao} className={clsx("relative inline-flex", animacao > 0 && ativo && "brindando")}>
          <IconeTaca cheia={ativo} corDoTexto className="h-[19px] w-[19px]" />
          {animacao > 0 && ativo && <DuasTacas />}
        </span>
        {!!total && <span className="leading-none">{total}</span>}
      </button>
    );
  }
  const medida = tamanho === "sm" ? "h-4 w-4" : tamanho === "lg" ? "h-6 w-6" : tamanho === "xl" ? "h-8 w-8" : tamanho === "feed" ? "h-[26px] w-[26px]" : "h-[22px] w-[22px]";
  const texto = tamanho === "feed" ? "text-[17px]" : "text-sm";

  const botao = (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        if (!ativo) {
          setAnimacao((n) => n + 1);
          tocarBrinde();
          try {
            navigator.vibrate?.(12);
          } catch {
            /* sem vibração */
          }
        }
        aoBrindar();
      }}
      aria-pressed={ativo}
      aria-label={ativo ? `Tirar brinde da ${rotulo}` : `Brindar ${rotulo}`}
      className={clsx("inline-flex items-center gap-1.5 rounded-lg px-1 py-1", texto, className)}
    >
      <span key={animacao} className={clsx("relative inline-flex", animacao > 0 && ativo && "brindando")}>
        <IconeTaca cheia={ativo} sobreFoto={sobreFoto} className={medida} />
        {animacao > 0 && ativo && <DuasTacas />}
      </span>
      {nome && <span className={clsx("font-semibold", ativo ? "text-destaque" : "text-texto/90")}>{nome}</span>}
      {total !== undefined && !(aoVerQuem && total > 0) && (
        <span className={clsx(ativo ? "font-medium" : sobreFoto ? "" : "text-suave", sobreFoto && "font-medium")}>{total}</span>
      )}
    </button>
  );
  if (!aoVerQuem || !total) return botao;
  return (
    <span className="inline-flex items-center">
      {botao}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          aoVerQuem();
        }}
        className={clsx("-ml-1 rounded-lg px-1 py-1 underline-offset-2 hover:underline", texto, ativo || sobreFoto ? "font-medium" : "text-suave")}
        aria-label={`Ver quem brindou (${total})`}
      >
        {total}
      </button>
    </span>
  );
}
