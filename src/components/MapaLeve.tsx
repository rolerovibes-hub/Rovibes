import { lazy, Suspense } from "react";

/**
 * Mapas e leitor de QR carregados só quando aparecem na tela.
 * A biblioteca de mapas é a parte mais pesada do app; antes ela vinha junto na abertura, mesmo para quem não abria mapa nenhum.
 */
const MapaPontoReal = lazy(() => import("./MapaPonto"));
const NavegacaoReal = lazy(() => import("@/app/Navegacao").then((m) => ({ default: m.Navegacao })));
const LeitorQrReal = lazy(() => import("./Qr").then((m) => ({ default: m.LeitorQr })));

export function MapaPonto(p: { centro: [number, number]; zoom?: number; titulo?: string; className?: string }) {
  return (
    <Suspense fallback={<div className={p.className} />}>
      <MapaPontoReal {...p} />
    </Suspense>
  );
}

export function Navegacao(p: { destino: { nome: string; lat: number; lng: number }; fechar: () => void }) {
  return (
    <Suspense fallback={null}>
      <NavegacaoReal {...p} />
    </Suspense>
  );
}

export function LeitorQr(p: { aoLer: (texto: string) => void }) {
  return (
    <Suspense fallback={<div className="aspect-[4/3] w-full rounded-xl bg-elevado" />}>
      <LeitorQrReal {...p} />
    </Suspense>
  );
}
