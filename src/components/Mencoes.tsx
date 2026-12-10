import { Fragment, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import clsx from "clsx";
import { supabase } from "@/lib/supabase";

const MENCAO = /(@[a-z0-9._]{2,30})/gi;

/** Legenda com @menções roxas que levam ao perfil da pessoa. */
export function TextoComMencoes({ texto, claro = false }: { texto: string; claro?: boolean }) {
  const partes = texto.split(MENCAO);
  return (
    <>
      {partes.map((p, i) =>
        i % 2 === 1 ? (
          <Link
            key={i}
            to={`/p/${p.slice(1).toLowerCase()}`}
            onClick={(e) => e.stopPropagation()}
            className={clsx("font-semibold", claro ? "text-white underline decoration-white/40" : "text-destaque")}
          >
            {p}
          </Link>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </>
  );
}

type Sugestao = { id: string; nome: string; usuario: string; foto_url: string | null };
type Campo = HTMLTextAreaElement | HTMLInputElement;

/**
 * Menções em qualquer campo de texto: ao digitar @ aparece a lista de quem você segue (e quem te segue).
 * Tocar num nome completa "@usuario ". Use com <ListaMencoes>.
 */
export function useMencoes(valor: string, mudar: (v: string) => void, ativo = true) {
  const ref = useRef<Campo | null>(null);
  const [termo, setTermo] = useState<string | null>(null);
  const [lista, setLista] = useState<Sugestao[]>([]);

  const conferir = () => {
    const el = ref.current;
    if (!el || !ativo) return setTermo(null);
    const antes = el.value.slice(0, el.selectionStart ?? el.value.length);
    const m = antes.match(/(^|\s)@([a-z0-9._]{0,30})$/i);
    setTermo(m ? m[2].toLowerCase() : null);
  };

  useEffect(() => {
    if (termo === null) return setLista([]);
    const t = window.setTimeout(() => {
      supabase.rpc("sugerir_mencoes", { p_termo: termo }).then(({ data }) => setLista((data ?? []) as Sugestao[]));
    }, 150);
    return () => window.clearTimeout(t);
  }, [termo]);

  const escolher = (s: Sugestao) => {
    const el = ref.current;
    if (!el) return;
    const pos = el.selectionStart ?? valor.length;
    const antes = valor.slice(0, pos).replace(/@([a-z0-9._]{0,30})$/i, `@${s.usuario} `);
    mudar(antes + valor.slice(pos));
    setTermo(null);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(antes.length, antes.length);
    });
  };

  const props = {
    onKeyUp: conferir,
    onClick: conferir,
    onBlur: () => window.setTimeout(() => setTermo(null), 200),
  };
  const aoDigitar = (v: string) => {
    mudar(v);
    requestAnimationFrame(conferir);
  };
  return { ref, props, aoDigitar, sugestoes: termo !== null ? lista : [], escolher };
}

/** Lista "Mencionar" (abre para baixo do campo, ou para cima quando o campo fica no rodapé). */
export function ListaMencoes({ sugestoes, escolher, paraCima = false }: { sugestoes: Sugestao[]; escolher: (s: Sugestao) => void; paraCima?: boolean }) {
  if (!sugestoes.length) return null;
  return (
    <ul
      className={clsx("absolute inset-x-0 z-30 overflow-hidden rounded-2xl bg-superficie py-1 shadow-xl ring-1 ring-borda/60", paraCima ? "bottom-full mb-2" : "top-full mt-1")}
      role="listbox"
    >
      <li className="px-3.5 pb-1 pt-1.5 text-[12px] text-suave">Mencionar</li>
      {sugestoes.map((s) => (
        <li key={s.id}>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => escolher(s)}
            className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left hover:bg-elevado"
          >
            {s.foto_url ? (
              <img src={s.foto_url} alt="" className="h-9 w-9 rounded-[11px] object-cover" />
            ) : (
              <span className="flex h-9 w-9 items-center justify-center rounded-[11px] bg-destaque-suave font-bold text-destaque">{s.nome.slice(0, 1)}</span>
            )}
            <span className="min-w-0">
              <b className="block truncate text-[14px] text-texto">{s.nome}</b>
              <span className="block truncate text-[12.5px] text-suave">@{s.usuario}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Campo de legenda (várias linhas) com menções. */
export function CampoComMencoes({
  valor,
  mudar,
  className,
  rows,
  placeholder,
  ativo = true,
}: {
  valor: string;
  mudar: (v: string) => void;
  className?: string;
  rows?: number;
  placeholder?: string;
  ativo?: boolean;
}) {
  const m = useMencoes(valor, mudar, ativo);
  return (
    <div className="relative">
      <textarea
        ref={(el) => {
          m.ref.current = el;
        }}
        rows={rows}
        value={valor}
        onChange={(e) => m.aoDigitar(e.target.value)}
        {...m.props}
        placeholder={placeholder}
        aria-label={placeholder}
        className={className}
      />
      <ListaMencoes sugestoes={m.sugestoes} escolher={m.escolher} />
    </div>
  );
}
