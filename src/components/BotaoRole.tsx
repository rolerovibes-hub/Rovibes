import { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { MapPinCheck, PartyPopper, UtensilsCrossed } from "lucide-react";
import { AcaoRole, LugarAcao, useAcaoRole } from "@/lib/acaoRole";

const ROTULO: Record<AcaoRole, string> = { marcar: "Marcar rolê", checkin: "Fazer check-in", cardapio: "Cardápio" };

/**
 * Botão principal dos cartões de lugar (no lugar do antigo "Marcar rolê"): muda sozinho conforme a pessoa está
 * longe (Marcar rolê), perto até 300 m (Fazer check-in) ou com check-in feito ali (Cardápio).
 * Mantém o visual de cada tela: recebe as mesmas classes que o botão tinha.
 */
export function BotaoRole({
  lugar,
  className,
  icone = "h-4 w-4",
  corIcone,
  antes,
  aoFazerCheckin,
  presente,
}: {
  lugar: LugarAcao;
  className: string;
  icone?: string;
  /** Cor do ícone (algumas telas pintam só o ícone). */
  corIcone?: string;
  /** Antes de agir (ex.: pedir login). Devolver false cancela. */
  antes?: () => boolean;
  /** Na própria página do lugar: abre a folha de check-in ali mesmo. */
  aoFazerCheckin?: () => void;
  /** Na própria página do lugar: já com check-in ali → Cardápio na hora; saiu → volta ao check-in. */
  presente?: boolean;
}) {
  const navegar = useNavigate();
  const acao = useAcaoRole(lugar, presente);
  const Icone = acao === "checkin" ? MapPinCheck : acao === "cardapio" ? UtensilsCrossed : PartyPopper;
  const agir = () => {
    if (antes && !antes()) return;
    if (acao === "cardapio") navegar(`/lugar/${lugar.id}/cardapio`);
    else if (acao === "checkin") (aoFazerCheckin ? aoFazerCheckin() : navegar(`/lugar/${lugar.id}?checkin=1`));
    else navegar(`/lugar/${lugar.id}/role`);
  };
  const conteudo: ReactNode = (
    <>
      <Icone className={[icone, corIcone].filter(Boolean).join(" ")} />
      {ROTULO[acao]}
    </>
  );
  return (
    <button type="button" onClick={agir} className={className}>
      {conteudo}
    </button>
  );
}
