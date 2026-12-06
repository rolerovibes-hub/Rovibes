import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { encerrarLive } from "@/lib/lives";
import { seVisivel } from "@/lib/visivel";

interface LiveGestao {
  id: string;
  nome: string;
  usuario: string | null;
  lugar: string;
  iniciada_em: string;
}

/** Gestão › Central: lives no ar agora, com o botão de encerrar (moderação). Some quando não há nenhuma. */
export function LivesGestao() {
  const [lista, setLista] = useState<LiveGestao[]>([]);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [erro, setErro] = useState("");

  const carregar = useCallback(async () => {
    const { data, error } = await supabase.rpc("lives_gestao");
    setLista(error ? [] : ((data ?? []) as LiveGestao[]));
  }, []);
  useEffect(() => {
    void carregar();
    const t = window.setInterval(seVisivel(carregar), 30000);
    return () => window.clearInterval(t);
  }, [carregar]);

  const encerrar = async (l: LiveGestao) => {
    if (!window.confirm(`Encerrar agora a live de ${l.usuario ? `@${l.usuario}` : l.nome} no ${l.lugar}?`)) return;
    setOcupado(l.id);
    setErro("");
    try {
      await encerrarLive(l.id);
      await carregar();
    } catch (e) {
      setErro((e as Error).message);
    }
    setOcupado(null);
  };

  if (!lista.length) return null;
  return (
    <section className="cartao overflow-hidden">
      <h2 className="flex items-center gap-2 border-b border-borda px-4 py-3 text-sm font-semibold">
        <span className="rounded-[5px] bg-[#e24b4a] px-1.5 text-[10px] font-bold leading-[16px] text-white">AO VIVO</span>
        {lista.length === 1 ? "1 live no ar" : `${lista.length} lives no ar`}
      </h2>
      <ul className="divide-y divide-borda">
        {lista.map((l) => (
          <li key={l.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{l.usuario ? `@${l.usuario}` : l.nome}</span>
              <span className="block truncate text-[12px] text-suave">
                {l.lugar} · desde {new Date(l.iniciada_em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
              </span>
            </span>
            <button className="botao h-8 border-perigo px-3 text-[13px] text-perigo" disabled={ocupado === l.id} onClick={() => void encerrar(l)}>
              {ocupado === l.id ? "..." : "Encerrar"}
            </button>
          </li>
        ))}
      </ul>
      {erro && <p className="px-4 pb-3 text-sm text-perigo">{erro}</p>}
    </section>
  );
}
