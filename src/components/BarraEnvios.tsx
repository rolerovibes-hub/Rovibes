import { useRef } from "react";
import { Check, RotateCcw, X } from "lucide-react";
import { useEnvios } from "@/lib/envios";

/**
 * Envio de fotos e vídeos em segundo plano: nada aparece enquanto prepara e envia.
 * Só um "Publicado" discreto por 2 s ao terminar, e o aviso de rascunho se der errado (para não perder a publicação).
 */
export function BarraEnvios() {
  const { envios, tentarDeNovo, descartar } = useEnvios();
  const visiveis = envios.filter((e) => e.estado === "publicado" || e.estado === "erro" || e.estado === "rascunho");
  if (!visiveis.length) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[60px] z-[65] mx-auto flex max-w-xl flex-col items-center gap-1.5 px-3">
      {visiveis.map((e) =>
        e.estado === "publicado" ? (
          <div key={e.id} role="status" className="surgir flex items-center gap-1.5 rounded-full border border-borda bg-superficie/95 px-3 py-1.5 text-[13px] font-medium shadow-md backdrop-blur">
            <Check className="h-4 w-4 text-ok" />
            Publicado
          </div>
        ) : (
          <div key={e.id} role="status" className="pointer-events-auto folha flex w-full items-center gap-2.5 overflow-hidden rounded-xl border border-borda bg-superficie/95 p-2 pr-2.5 shadow-lg backdrop-blur">
            {e.previa ? (
              e.pedido.midia.tipo === "video" ? (
                <video src={e.previa} muted playsInline className="h-10 w-8 shrink-0 rounded-md bg-black object-cover" />
              ) : (
                <img loading="lazy" src={e.previa} alt="" className="h-10 w-8 shrink-0 rounded-md object-cover" />
              )
            ) : (
              <span className="h-10 w-8 shrink-0 rounded-md bg-elevado" />
            )}
            <div className="min-w-0 flex-1">
              <p className={e.estado === "erro" ? "truncate text-[13px] font-medium text-perigo" : "truncate text-[13px] font-medium"}>
                {e.estado === "erro"
                  ? e.erro ?? "Não foi possível publicar"
                  : e.erro
                    ? `Rascunho salvo · ${e.erro}`
                    : "Envio interrompido · salvo como rascunho"}
              </p>
              <span className="block truncate text-[12px] text-suave">{e.estado === "erro" ? "Ficou salvo no aparelho como rascunho" : "Toque em ↻ para publicar ou × para descartar"}</span>
            </div>
            <button onClick={() => tentarDeNovo(e.id)} className="rounded-full p-1.5 text-destaque hover:bg-elevado" aria-label="Publicar agora">
              <RotateCcw className="h-4 w-4" />
            </button>
            <button
              onClick={() => window.confirm("Descartar esta publicação? O rascunho será apagado do aparelho.") && descartar(e.id)}
              className="rounded-full p-1.5 text-suave hover:bg-elevado"
              aria-label="Descartar"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ),
      )}
    </div>
  );
}

/**
 * Andamento dos envios (opção C aprovada): quantos já foram e quanto falta do lote atual.
 * O lote começa quando o primeiro envio entra e termina quando não sobra nenhum preparando/enviando.
 */
function useAndamentoEnvios() {
  const { envios } = useEnvios();
  const lote = useRef<Set<string>>(new Set());
  const ativos = envios.filter((e) => e.estado === "preparando" || e.estado === "enviando");
  if (!ativos.length) {
    lote.current = new Set();
    return null;
  }
  for (const e of ativos) lote.current.add(e.id);
  const total = lote.current.size;
  const feitos = total - ativos.length;
  const atual = ativos[0];
  const fracao = Math.min(1, Math.max(0.03, (feitos + (atual?.progresso ?? 0)) / total));
  return { atual: Math.min(total, feitos + 1), total, fracao };
}

/** Linha fina de progresso no alto da tela enquanto envia. */
export function ProgressoEnvios() {
  const a = useAndamentoEnvios();
  if (!a) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 z-[70] h-[3px] bg-destaque-suave" style={{ top: "env(safe-area-inset-top)" }} role="progressbar" aria-valuenow={Math.round(a.fracao * 100)}>
      <div className="h-full rounded-r-full bg-gradient-to-r from-[#7c3aed] to-[#db2777] transition-[width] duration-500" style={{ width: `${a.fracao * 100}%` }} />
    </div>
  );
}

/** Selinho "Enviando 2/5" ao lado do + do topo. */
export function SeloEnvios() {
  const a = useAndamentoEnvios();
  if (!a) return null;
  return (
    <span className="mr-1 inline-flex items-center gap-1.5 rounded-full bg-destaque-suave px-2.5 py-1 text-[12.5px] font-semibold text-destaque" role="status">
      <span className="h-3 w-3 animate-spin rounded-full border-2 border-destaque/30 border-t-destaque" />
      Enviando {a.atual}/{a.total}
    </span>
  );
}
