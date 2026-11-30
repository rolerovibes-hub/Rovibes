import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Check, Diamond } from "lucide-react";
import { mensagemDeErro, supabase } from "@/lib/supabase";

interface Situacao {
  conectado: boolean;
  vencida: boolean;
  email: string | null;
}

function LogoMp() {
  return <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#009EE3] text-[15px] font-extrabold text-white">MP</span>;
}

/**
 * Ligação da conta Mercado Pago com o RoVibes (anfitrião, ou estabelecimento quando `estab` vem preenchido).
 * A pessoa autoriza na página do próprio Mercado Pago; o RoVibes nunca vê a senha.
 */
export function ConectarMercadoPago({ estab, volta, taxa, compacto = false }: { estab?: string; volta: string; taxa?: number | null; compacto?: boolean }) {
  const [busca, setBusca] = useSearchParams();
  const [sit, setSit] = useState<Situacao | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");

  const carregar = useCallback(async () => {
    const { data, error } = estab ? await supabase.rpc("conta_mp_estab", { p_estab: estab }) : await supabase.rpc("minha_conta_mp");
    if (error) {
      setSit({ conectado: false, vencida: false, email: null });
      if (/function|schema cache/i.test(error.message)) setErro("Falta aplicar a atualização 061 do banco.");
      return;
    }
    setSit((data ?? { conectado: false, vencida: false, email: null }) as Situacao);
  }, [estab]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  // Volta do Mercado Pago (?mp=ok | cancelado | erro).
  useEffect(() => {
    const r = busca.get("mp");
    if (!r) return;
    if (r === "ok") setAviso("Mercado Pago conectado!");
    else if (r === "cancelado") setErro("A ligação foi cancelada no Mercado Pago.");
    else setErro("Não foi possível conectar agora. Tente de novo.");
    const nova = new URLSearchParams(busca);
    nova.delete("mp");
    setBusca(nova, { replace: true });
    void carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const chamar = async (acao: "iniciar" | "desconectar") => {
    setOcupado(true);
    setErro("");
    setAviso("");
    const { data, error } = await supabase.functions.invoke("mp-conectar", { body: { acao, estab: estab ?? null, volta } });
    let msg = (data as { erro?: string } | null)?.erro;
    if (!msg && error && "context" in error) {
      try {
        msg = ((await (error as { context: Response }).context.json()) as { erro?: string }).erro;
      } catch {
        msg = mensagemDeErro(error);
      }
    }
    if (msg || error) {
      setOcupado(false);
      return setErro(msg ?? "Não foi possível falar com o Mercado Pago agora.");
    }
    if (acao === "iniciar" && (data as { url?: string })?.url) {
      window.location.href = (data as { url: string }).url;
      return;
    }
    setOcupado(false);
    void carregar();
  };

  if (!sit) return <div className="cartao h-32 animate-pulse" />;

  if (sit.conectado)
    return (
      <section className="cartao p-4">
        <div className="flex items-center gap-3">
          <LogoMp />
          <span className="min-w-0 flex-1">
            <b className="block text-[15.5px]">Mercado Pago conectado</b>
            {sit.email && <span className="block truncate text-[13px] text-suave">{sit.email}</span>}
          </span>
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-ok/15 text-ok">
            <Check className="h-4 w-4" strokeWidth={2.8} />
          </span>
        </div>
        {!compacto && (
          <div className="mt-3 grid grid-cols-2 gap-2">
            {taxa != null && (
              <div className="rounded-xl bg-elevado px-3 py-2">
                <p className="text-[11.5px] text-suave">Taxa RoVibes</p>
                <p className="font-semibold">{String(taxa).replace(".", ",")}% por venda</p>
              </div>
            )}
            <div className="rounded-xl bg-elevado px-3 py-2">
              <p className="text-[11.5px] text-suave">Recebe por</p>
              <p className="font-semibold">Pix e cartão</p>
            </div>
          </div>
        )}
        {aviso && <p className="mt-3 rounded-lg bg-ok/10 px-3 py-2 text-sm text-ok">{aviso}</p>}
        {erro && <p className="mt-3 rounded-lg bg-perigo/10 px-3 py-2 text-sm text-perigo">{erro}</p>}
        {!compacto && (
          <button
            className="botao mt-3 h-11 w-full rounded-full text-suave"
            disabled={ocupado}
            onClick={() => window.confirm("Desconectar o Mercado Pago? As vendas pelo App param até você conectar de novo.") && void chamar("desconectar")}
          >
            Desconectar
          </button>
        )}
      </section>
    );

  return (
    <div className="space-y-2.5">
      <section className="cartao p-4">
        <div className="flex items-center gap-3">
          <LogoMp />
          <span className="min-w-0 flex-1">
            <b className="block text-[15.5px]">{sit.vencida ? "Reconecte o Mercado Pago" : "Receber pelo Mercado Pago"}</b>
            <span className="block text-[13px] text-suave">{estab ? "Os pagamentos pelo App caem direto na conta do lugar" : "O valor dos ingressos cai direto na sua conta"}</span>
          </span>
        </div>
        {!compacto && (
          <ol className="mt-3 space-y-1.5 text-[13px] text-suave">
            <li>① Toque em <b className="text-texto">Conectar</b> e entre na sua conta Mercado Pago</li>
            <li>② Autorize o RoVibes a <b className="text-texto">receber vendas em seu nome</b></li>
            <li>③ Pronto: você volta para cá já conectado</li>
          </ol>
        )}
        {erro && <p className="mt-3 rounded-lg bg-perigo/10 px-3 py-2 text-sm text-perigo">{erro}</p>}
        <button className="mt-3 flex h-12 w-full items-center justify-center rounded-full bg-[#009EE3] text-[15px] font-semibold text-white disabled:opacity-60" disabled={ocupado} onClick={() => void chamar("iniciar")}>
          {ocupado ? "Abrindo o Mercado Pago..." : "Conectar Mercado Pago"}
        </button>
        <p className="mt-2 text-center text-[12.5px] text-suave">Não tem conta? Dá para criar na hora, grátis.</p>
      </section>
      {!compacto && (
        <section className="cartao flex items-start gap-2.5 p-3.5 text-[13px] text-suave">
          <Diamond className="mt-0.5 h-4 w-4 shrink-0 text-alerta" />
          <span>
            Para receber por <b className="text-texto">Pix</b>, cadastre uma chave Pix no app do Mercado Pago.
          </span>
        </section>
      )}
    </div>
  );
}
