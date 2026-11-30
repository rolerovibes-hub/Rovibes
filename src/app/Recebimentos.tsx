import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { ConectarMercadoPago } from "@/components/ConectarMercadoPago";
import { buscarRegras } from "@/lib/eventosPessoa";

/** Perfil › Recebimentos: ligação da conta Mercado Pago do anfitrião. */
export function Recebimentos() {
  const navegar = useNavigate();
  const [taxa, setTaxa] = useState<number | null>(null);
  useEffect(() => {
    document.title = "Recebimentos · RoVibes";
    void buscarRegras().then((r) => setTaxa(r?.taxa_pct ?? null));
  }, []);
  return (
    <div className="mx-auto max-w-xl pb-10">
      <div className="flex items-center gap-3 px-3 pt-3">
        <button onClick={() => navegar(-1)} className="flex h-9 w-9 items-center justify-center rounded-full bg-elevado" aria-label="Voltar">
          <ArrowLeft className="h-4 w-4" />
        </button>
        <h1 className="text-[17px] font-semibold">Recebimentos</h1>
      </div>
      <div className="space-y-2.5 px-4 pt-4">
        <ConectarMercadoPago volta="/recebimentos" taxa={taxa} />
        <p className="px-2 pt-1 text-center text-[12.5px] text-suave">O RoVibes nunca vê sua senha. Você pode desconectar quando quiser.</p>
      </div>
    </div>
  );
}
