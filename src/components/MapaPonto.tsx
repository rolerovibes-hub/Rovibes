import { MapaBase, PinMapa } from "./MapaBase";

/** Mapa com um pin só (perfil do lugar). Carregado sob demanda por MapaLeve. */
export default function MapaPonto({ centro, zoom = 16, titulo, className }: { centro: [number, number]; zoom?: number; titulo?: string; className?: string }) {
  return (
    <MapaBase centro={centro} zoom={zoom} className={className}>
      <PinMapa posicao={centro} tamanho="grande" titulo={titulo} />
    </MapaBase>
  );
}
