import { useState } from "react";
import clsx from "clsx";

/** Aviãozinho de papel (compartilhar). */
export function IconeAviao({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" />
    </svg>
  );
}

/** Compartilhar: círculo enquanto ninguém compartilhou; pílula com o número depois. */
export function BotaoCompartilhar({
  total,
  aoCompartilhar,
  variante = "claro",
}: {
  total: number;
  aoCompartilhar: () => Promise<void> | void;
  variante?: "claro" | "foto";
}) {
  const [ocupado, setOcupado] = useState(false);
  return (
    <button
      type="button"
      disabled={ocupado}
      onClick={async (e) => {
        e.stopPropagation();
        setOcupado(true);
        try {
          await aoCompartilhar();
        } finally {
          setOcupado(false);
        }
      }}
      aria-label={total ? `Compartilhar (${total} compartilhamentos)` : "Compartilhar"}
      title="Compartilhar"
      className={clsx(
        "inline-flex h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-full text-[13.5px] font-semibold tabular-nums transition active:scale-95",
        total ? "px-3.5" : "w-[38px]",
        variante === "foto" ? "border border-white/20 bg-white/15 text-white backdrop-blur" : "bg-elevado text-texto",
      )}
    >
      <IconeAviao className="h-[17px] w-[17px]" />
      {!!total && <span className="leading-none">{total}</span>}
    </button>
  );
}
