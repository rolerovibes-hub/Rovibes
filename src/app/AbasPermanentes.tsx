import { lazy, ReactNode, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Location, Outlet, Route, Routes, useLocation, useNavigationType } from "react-router-dom";
import { Carregando } from "@/components/Carregando";
import { caixaDeRolagem, rolagemAtual, rolarAte } from "@/lib/rolagem";
import { pararPrevia } from "@/components/Musicas";
import { AbaAtiva } from "@/lib/abaAtiva";
import { Feed } from "./Feed";
import { Descobrir } from "./Descobrir";
import { Perfil } from "./Perfil";

const Mapa = lazy(() => import("./Mapa").then((m) => ({ default: m.Mapa })));

/** Abas principais ficam abertas ao trocar de tela: voltar a elas continua exatamente de onde parou. */
const ABAS: { caminho: string; tela: ReactNode }[] = [
  { caminho: "/", tela: <Feed /> },
  { caminho: "/pesquisar", tela: <Descobrir /> },
  {
    caminho: "/mapa",
    tela: (
      <Suspense fallback={<Carregando />}>
        <Mapa />
      </Suspense>
    ),
  },
  { caminho: "/perfil", tela: <Perfil /> },
];
const abaDe = (caminho: string) => ABAS.find((a) => a.caminho === caminho);

// Posição da rolagem de cada aba e de cada tela visitada (para o "voltar").
const rolagens = new Map<string, number>();

/** Restaura a rolagem quando a tela tiver altura suficiente (o conteúdo pode chegar um pouco depois). */
function rolarPara(y: number) {
  let tentativas = 0;
  const tentar = () => {
    rolarAte(y);
    if (Math.abs(rolagemAtual() - y) > 2 && tentativas++ < 20) requestAnimationFrame(tentar);
  };
  tentar();
}

export function AbasPermanentes() {
  const local = useLocation();
  const tipo = useNavigationType();
  const atual = abaDe(local.pathname);
  // Última localização de cada aba (as abas escondidas não veem os endereços das outras telas).
  const [ultimas, setUltimas] = useState<Record<string, Location>>(() => (atual ? { [atual.caminho]: local } : {}));
  const anterior = useRef<{ chave: string; aba?: string }>({ chave: atual ? `aba:${atual.caminho}` : local.key });
  const caixas = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    if (atual) setUltimas((u) => (u[atual.caminho] === local ? u : { ...u, [atual.caminho]: local }));
  }, [atual, local]);

  // Ao trocar de tela: guarda a rolagem da que saiu e devolve a da que entrou.
  useLayoutEffect(() => {
    const chave = atual ? `aba:${atual.caminho}` : local.key;
    const saiu = anterior.current;
    if (saiu.chave === chave) return;
    // (a rolagem da tela que saiu já foi guardada no evento de rolagem)
    if (saiu.aba && saiu.aba !== atual?.caminho) {
      const caixa = caixas.current[saiu.aba];
      caixa?.querySelectorAll("video, audio").forEach((m) => (m as HTMLMediaElement).pause());
      pararPrevia();
    }
    anterior.current = { chave, aba: atual?.caminho };
    const guardada = rolagens.get(chave);
    if (guardada !== undefined && (atual || tipo === "POP")) rolarPara(guardada);
    else rolarAte(0);
  }, [atual, local.key, tipo]);

  useEffect(() => {
    const guardar = () => rolagens.set(anterior.current.chave, rolagemAtual());
    const alvo: HTMLElement | Window = caixaDeRolagem() ?? window;
    alvo.addEventListener("scroll", guardar, { passive: true });
    return () => alvo.removeEventListener("scroll", guardar);
  }, []);

  return (
    <>
      {ABAS.filter((a) => ultimas[a.caminho] || a === atual).map((a) => (
        <div key={a.caminho} ref={(el) => (caixas.current[a.caminho] = el)} hidden={a !== atual}>
          <AbaAtiva.Provider value={a === atual}>
            <Routes location={a === atual ? local : ultimas[a.caminho]}>
              <Route path={a.caminho} element={a.tela} />
            </Routes>
          </AbaAtiva.Provider>
        </div>
      ))}
      {!atual && <Outlet />}
    </>
  );
}
