import { useRef, useState } from "react";
import clsx from "clsx";
import { Plano, rpcPlano } from "@/lib/chat";
import { mensagemDeErro } from "@/lib/supabase";

/** Data de hoje no fuso de Brasília, no formato do campo de data (aaaa-mm-dd). */
function diaLocal(somar = 0) {
  const d = new Date(Date.now() + somar * 86400000);
  return d.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

/**
 * Confirmar ida num grupo de rolê (aprovado): a pessoa diz QUANDO vai — Hoje, Amanhã ou Outro dia.
 * A confirmação define o prazo do grupo (some 24 h depois do horário combinado).
 */
export function ConfirmarIda({ plano, aoMudar, compacto = false }: { plano: Plano; aoMudar?: () => void; compacto?: boolean }) {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const campo = useRef<HTMLInputElement>(null);
  if (plano.situacao === "cancelado") return null;

  const agir = async (f: () => Promise<unknown>) => {
    setOcupado(true);
    setErro("");
    try {
      await f();
      aoMudar?.();
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  };
  const confirmar = (dia: string) => agir(() => rpcPlano("confirmar_ida", { p_plano: plano.id, p_dia: dia }));
  const naoVou = () => agir(() => rpcPlano("responder_plano", { p_plano: plano.id, p_resposta: plano.minha === "nao_vou" ? null : "nao_vou" }));

  const botao = "h-10 flex-1 rounded-full border-[1.5px] text-[13.5px] font-semibold transition-colors disabled:opacity-60";
  return (
    <div className={clsx(compacto ? "px-3 pb-3" : "")} onClick={(e) => e.stopPropagation()}>
      {plano.minha === "vou" ? (
        <p className="flex items-center justify-between gap-2 rounded-xl bg-ok/10 px-3 py-2 text-[13.5px] font-semibold text-ok">
          Você vai ✓
          <button disabled={ocupado} onClick={() => void naoVou()} className="text-[12.5px] font-medium text-suave underline">
            Não vou mais
          </button>
        </p>
      ) : (
        <>
          <p className="mb-2 text-[14px] font-semibold">Você vai? Quando?</p>
          <div className="flex gap-1.5">
            <button disabled={ocupado} onClick={() => void confirmar(diaLocal(0))} className={clsx(botao, "border-marca bg-marca text-marca-texto")}>
              Hoje
            </button>
            <button disabled={ocupado} onClick={() => void confirmar(diaLocal(1))} className={clsx(botao, "border-destaque/40 text-destaque")}>
              Amanhã
            </button>
            <label className={clsx(botao, "relative flex cursor-pointer items-center justify-center border-destaque/40 text-destaque")}>
              Outro dia
              <input
                ref={campo}
                type="date"
                min={diaLocal(2)}
                max={diaLocal(90)}
                disabled={ocupado}
                onChange={(e) => e.target.value && void confirmar(e.target.value)}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                aria-label="Escolher outro dia"
              />
            </label>
          </div>
          <button disabled={ocupado} onClick={() => void naoVou()} className="mt-2 w-full text-center text-[12.5px] text-suave">
            {plano.minha === "nao_vou" ? "Você disse que não vai · desfazer" : "Não vou dessa vez"}
          </button>
        </>
      )}
      {erro && <p className="mt-1.5 text-[12px] text-perigo">{erro}</p>}
    </div>
  );
}
