import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import clsx from "clsx";
import { ArrowLeft, Check, Copy, CreditCard, Diamond, X } from "lucide-react";
import { QrCode } from "@/components/Qr";
import { supabase } from "@/lib/supabase";

export type MeioPagamento = "pix" | "cartao";

export interface PixGerado {
  mp_id: string;
  codigo: string;
  expira: string;
}

/** O que a função de pagamento devolve: link do cartão (Mercado Pago), Pix gerado ou já liberado (cupom). */
export interface InicioPagamento {
  url?: string;
  pix?: PixGerado;
  valor?: number;
  liberado?: boolean;
}

const reais = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const APROVADO = new Set(["aprovado", "ja_aprovado", "paga", "approved"]);
const RECUSADO = new Set(["recusado", "rejected", "cancelled", "estornado"]);

/**
 * Fluxo de pagamento do App: escolhe Pix ou cartão. Pix aparece aqui mesmo (QR + copia e cola) e confirma sozinho;
 * cartão segue para o Mercado Pago como antes.
 * `conferir` é o que o servidor usa para checar o pagamento (ex.: { pagamento: id }, { compra: id }).
 */
export function FluxoPagamento({
  valor,
  titulo,
  subtitulo,
  iniciar,
  conferir,
  aoAprovar,
  fechar,
  direto,
}: {
  /** Já veio escolhido (checkout do cardápio): pula a pergunta "Como você quer pagar?". */
  direto?: MeioPagamento;
  valor: number | null;
  titulo: string;
  subtitulo?: string;
  iniciar: (meio: MeioPagamento) => Promise<InicioPagamento>;
  conferir: (r: InicioPagamento) => Record<string, string>;
  aoAprovar: () => void;
  fechar: () => void;
}) {
  const [meio, setMeio] = useState<MeioPagamento>(direto ?? "pix");
  const [ocupado, setOcupado] = useState(!!direto);
  const [erro, setErro] = useState("");
  const [pix, setPix] = useState<{ r: InicioPagamento; pix: PixGerado } | null>(null);

  const jaFoi = useRef(false);
  useEffect(() => {
    if (direto && !jaFoi.current) {
      jaFoi.current = true;
      void continuar();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const continuar = async () => {
    setOcupado(true);
    setErro("");
    try {
      const r = await iniciar(meio);
      if (r.liberado) return aoAprovar();
      if (r.url) {
        window.location.href = r.url;
        return;
      }
      if (r.pix) setPix({ r, pix: r.pix });
      else setErro("Não foi possível iniciar o pagamento agora.");
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível iniciar o pagamento agora.");
    } finally {
      setOcupado(false);
    }
  };

  if (pix)
    return createPortal(
      <TelaPix
        valor={pix.r.valor ?? valor ?? 0}
        titulo={titulo}
        pix={pix.pix}
        conferir={{ ...conferir(pix.r), payment_id: pix.pix.mp_id, type: "payment" }}
        aoAprovar={aoAprovar}
        voltar={() => setPix(null)}
      />,
      document.body,
    );

  if (direto && ocupado && !erro)
    return createPortal(
      <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60" role="status">
        <span className="rounded-2xl bg-superficie px-5 py-4 text-[15px] font-semibold">{meio === "pix" ? "Gerando o Pix..." : "Abrindo o pagamento..."}</span>
      </div>,
      document.body,
    );

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/60 sm:items-center" role="dialog" aria-modal="true" aria-label="Como você quer pagar?" onClick={fechar}>
      <div className="folha w-full max-w-md rounded-t-3xl bg-superficie px-4 pb-[max(20px,env(safe-area-inset-bottom))] pt-3 sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-borda sm:hidden" />
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">Como você quer pagar?</h2>
            <p className="text-[13px] text-suave">{[valor != null ? reais(valor) : null, subtitulo].filter(Boolean).join(" · ")}</p>
          </div>
          <button onClick={fechar} className="-mr-2 rounded-full p-2 hover:bg-elevado" aria-label="Fechar">
            <X className="h-5 w-5" />
          </button>
        </div>
        <Opcao
          ativo={meio === "pix"}
          aoEscolher={() => setMeio("pix")}
          icone={<Diamond className="h-5 w-5" />}
          nome="Pix"
          selo="aprovação na hora"
          texto="QR Code ou copia e cola, aqui no app"
        />
        <Opcao ativo={meio === "cartao"} aoEscolher={() => setMeio("cartao")} icone={<CreditCard className="h-5 w-5" />} nome="Cartão" texto="Crédito ou débito pelo Mercado Pago" />
        {erro && <p className="mt-3 rounded-lg bg-perigo/10 px-3 py-2 text-sm text-perigo">{erro}</p>}
        <button className="botao-principal mt-4 h-12 w-full rounded-full text-[15px]" disabled={ocupado} onClick={() => void continuar()}>
          {ocupado ? "Abrindo..." : meio === "pix" ? `Gerar Pix${valor != null ? ` de ${reais(valor)}` : ""}` : "Pagar com cartão"}
        </button>
      </div>
    </div>,
    document.body,
  );
}

function Opcao({ ativo, aoEscolher, icone, nome, selo, texto }: { ativo: boolean; aoEscolher: () => void; icone: React.ReactNode; nome: string; selo?: string; texto: string }) {
  return (
    <button
      onClick={aoEscolher}
      aria-pressed={ativo}
      className={clsx("mt-2.5 flex w-full items-center gap-3 rounded-2xl border-[1.5px] p-3 text-left", ativo ? "border-marca bg-marca/10" : "border-borda")}
    >
      <span className={clsx("flex h-11 w-11 shrink-0 items-center justify-center rounded-xl", ativo ? "bg-marca text-marca-texto" : "bg-elevado text-destaque")}>{icone}</span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <b className="text-[15px]">{nome}</b>
          {selo && <span className="rounded-full bg-ok/15 px-2 py-0.5 text-[11px] font-bold text-ok">{selo}</span>}
        </span>
        <span className="block text-[13px] text-suave">{texto}</span>
      </span>
    </button>
  );
}

function TelaPix({
  valor,
  titulo,
  pix,
  conferir,
  aoAprovar,
  voltar,
}: {
  valor: number;
  titulo: string;
  pix: PixGerado;
  conferir: Record<string, string>;
  aoAprovar: () => void;
  voltar: () => void;
}) {
  const [agora, setAgora] = useState(Date.now());
  const [copiado, setCopiado] = useState(false);
  const [situacao, setSituacao] = useState<"esperando" | "aprovado" | "recusado">("esperando");
  const aprovar = useRef(aoAprovar);
  aprovar.current = aoAprovar;
  const fim = new Date(pix.expira).getTime();
  const resta = Math.max(0, Math.floor((fim - agora) / 1000));
  const expirou = resta === 0 && situacao === "esperando";

  useEffect(() => {
    const t = window.setInterval(() => setAgora(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  // Confere o pagamento a cada 4 s (o servidor consulta o Mercado Pago, nunca confia no celular).
  useEffect(() => {
    let parar = false;
    let espera = 0;
    const checar = async () => {
      if (parar) return;
      if (!document.hidden) {
        const { data } = await supabase.functions.invoke("mp-webhook", { body: conferir });
        const sit = (data as { situacao?: string } | null)?.situacao ?? "";
        if (parar) return;
        if (APROVADO.has(sit)) {
          setSituacao("aprovado");
          navigator.vibrate?.(60);
          window.setTimeout(() => aprovar.current(), 900);
          return;
        }
        if (RECUSADO.has(sit)) return setSituacao("recusado");
      }
      if (Date.now() < fim + 60000) espera = window.setTimeout(() => void checar(), 4000);
    };
    espera = window.setTimeout(() => void checar(), 3000);
    return () => {
      parar = true;
      window.clearTimeout(espera);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pix.mp_id]);

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(pix.codigo);
    } catch {
      const area = document.createElement("textarea");
      area.value = pix.codigo;
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
    setCopiado(true);
    window.setTimeout(() => setCopiado(false), 2500);
  };

  const mm = String(Math.floor(resta / 60)).padStart(2, "0");
  const ss = String(resta % 60).padStart(2, "0");

  return (
    <div className="fixed inset-0 z-[85] flex flex-col overflow-y-auto bg-fundo pb-[max(20px,env(safe-area-inset-bottom))]" role="dialog" aria-modal="true" aria-label="Pagar com Pix">
      <header className="mx-auto flex w-full max-w-md items-center gap-3 px-3 pb-1 pt-[max(12px,env(safe-area-inset-top))]">
        <button onClick={voltar} className="flex h-9 w-9 items-center justify-center rounded-full bg-elevado" aria-label="Voltar">
          <ArrowLeft className="h-4 w-4" />
        </button>
        <h2 className="text-[17px] font-semibold">Pagar com Pix</h2>
      </header>
      <div className="mx-auto w-full max-w-md px-5 text-center">
        {situacao === "aprovado" ? (
          <div className="py-24">
            <span className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-ok/15 text-ok">
              <Check className="h-10 w-10" strokeWidth={2.6} />
            </span>
            <p className="mt-4 text-xl font-bold">Pagamento aprovado!</p>
          </div>
        ) : (
          <>
            <p className="mt-2 text-[13px] text-suave">Valor</p>
            <p className="text-[34px] font-extrabold leading-tight">{reais(valor)}</p>
            <p className="text-[13px] text-suave">
              {titulo}
              {!expirou && situacao === "esperando" && (
                <>
                  {" · pague em "}
                  <b className="codigo text-texto">
                    {mm}:{ss}
                  </b>
                </>
              )}
            </p>
            <div className={clsx("mt-4 flex justify-center", (expirou || situacao === "recusado") && "opacity-30")}>
              <QrCode texto={pix.codigo} tamanho={220} />
            </div>
            {expirou || situacao === "recusado" ? (
              <>
                <p className="mt-4 font-semibold">{expirou ? "Este Pix expirou." : "O pagamento não foi aprovado."}</p>
                <button className="botao-principal mt-3 h-12 w-full rounded-full text-[15px]" onClick={voltar}>
                  Gerar outro pagamento
                </button>
              </>
            ) : (
              <>
                <p className="codigo mt-4 truncate rounded-xl bg-elevado px-3 py-2.5 text-left text-[11.5px] text-suave">{pix.codigo}</p>
                <button className="botao-principal mt-3 h-12 w-full rounded-full text-[15px]" onClick={() => void copiar()}>
                  {copiado ? <Check className="h-5 w-5" /> : <Copy className="h-5 w-5" />}
                  {copiado ? "Código copiado!" : "Copiar código Pix"}
                </button>
                <p className="mt-4 flex items-center justify-center gap-2 text-[13.5px] text-destaque">
                  <span className="h-4 w-4 animate-spin rounded-full border-[2.5px] border-marca/30 border-t-destaque" />
                  Aguardando o pagamento…
                </p>
                <p className="mt-2 text-[13px] text-suave">Abra o app do seu banco e pague com o código. Esta tela confirma sozinha.</p>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
