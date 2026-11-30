import { Component, ErrorInfo, ReactNode } from "react";

/**
 * Rede de segurança do app: se alguma tela quebrar, mostra um aviso com "Tentar de novo"
 * em vez de deixar a tela vazia (preta no modo escuro). O texto do erro ajuda a corrigir.
 */
export class ErroGeral extends Component<{ children: ReactNode }, { erro: Error | null }> {
  state = { erro: null as Error | null };

  static getDerivedStateFromError(erro: Error) {
    return { erro };
  }

  componentDidCatch(erro: Error, info: ErrorInfo) {
    console.error("[RoVibes] tela quebrou", erro, info.componentStack);
  }

  render() {
    const { erro } = this.state;
    if (!erro) return this.props.children;
    const versaoNova = /dynamically imported module|Loading chunk|Failed to fetch/i.test(erro.message);
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 bg-fundo px-6 text-center text-texto">
        <img src="/marca/rovibes-pin.webp" alt="" className="h-16 w-auto" />
        <h1 className="text-lg font-semibold">{versaoNova ? "Tem versão nova do RoVibes" : "Algo deu errado nesta tela"}</h1>
        <button
          className="rounded-full bg-marca px-6 py-2.5 text-sm font-semibold text-marca-texto"
          onClick={() => {
            if (versaoNova) window.location.reload();
            else {
              this.setState({ erro: null });
              window.location.assign("/");
            }
          }}
        >
          Tentar de novo
        </button>
        {!versaoNova && <p className="max-w-sm select-all break-words font-mono text-[11px] text-suave">{erro.message}</p>}
      </div>
    );
  }
}
