import L from "leaflet";
import { Marker } from "react-leaflet";
import { MapaBase, PinMapa } from "@/components/MapaBase";
import type { LocalPessoa } from "./PlanoRole";

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const iconePessoa = (nome: string, foto: string | null) =>
  L.divIcon({
    className: "",
    html: foto
      ? `<img loading="lazy" src="${esc(foto)}" alt="" style="width:36px;height:36px;border-radius:9999px;border:3px solid white;object-fit:cover;box-shadow:0 2px 6px rgba(0,0,0,.35)" />`
      : `<span style="display:flex;width:36px;height:36px;border-radius:9999px;border:3px solid white;background:#6D28D9;color:white;font:600 14px sans-serif;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(0,0,0,.35)">${esc((nome[0] ?? "?").toUpperCase())}</span>`,
    iconSize: [36, 36],
    iconAnchor: [18, 18],
  });

/** Mapa do plano de rolê (local + quem compartilhou a localização). Carregado só quando abre. */
export default function MapaPlano({ centro, ponto, titulo, locais }: { centro: [number, number]; ponto: [number, number] | null; titulo?: string; locais: LocalPessoa[] }) {
  return (
    <MapaBase centro={centro} zoom={14} className="h-56 w-full">
      {ponto && <PinMapa posicao={ponto} tamanho="grande" titulo={titulo} />}
      {locais.map((l) => (
        <Marker key={l.usuario_id} position={[l.latitude, l.longitude]} icon={iconePessoa(l.nome, l.foto_url)} title={l.nome} />
      ))}
    </MapaBase>
  );
}
