import { pararPrevia } from "@/components/Musicas";
import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "./index.css";
import { TemaProvider } from "./lib/tema";
import { SessaoProvider } from "./lib/sessao";
import App from "./App";
import { ErroGeral } from "./components/ErroGeral";
import { instalarFotosLeves } from "./lib/fotosLeves";
import { instalarMedicao } from "./lib/medicao";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErroGeral>
      <TemaProvider>
        <SessaoProvider>
          <BrowserRouter>
            <App />
          </BrowserRouter>
        </SessaoProvider>
      </TemaProvider>
    </ErroGeral>
  </React.StrictMode>,
);

// Fotos do R2 no tamanho certo para cada espaço (menos memória e dados; evita travar o celular).
instalarFotosLeves();
instalarMedicao();

// App em segundo plano: pausa vídeos e músicas (evita baixar e repetir mídia sem ninguém vendo).
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "hidden") return;
  document.querySelectorAll("video, audio").forEach((m) => (m as HTMLMediaElement).pause());
  pararPrevia();
});

// App guardado no aparelho: abre rápido e funciona com internet ruim (também cuida das notificações).
if ("serviceWorker" in navigator && location.protocol === "https:") {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw-push.js").catch(() => undefined);
  });
}
