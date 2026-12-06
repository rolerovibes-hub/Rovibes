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
