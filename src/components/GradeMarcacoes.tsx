import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AtSign, Play } from "lucide-react";
import { supabase } from "@/lib/supabase";

/** Aba "Marcações" do perfil: publicações em que a pessoa foi mencionada. Toque abre a publicação. */
export function GradeMarcacoes({ pessoa }: { pessoa: string }) {
  const [lista, setLista] = useState<{ id: string; foto_url: string | null; video: boolean }[] | null>(null);
  useEffect(() => {
    supabase.rpc("marcacoes_de", { p_pessoa: pessoa }).then(({ data }) => setLista((data ?? []) as { id: string; foto_url: string | null; video: boolean }[]));
  }, [pessoa]);
  if (lista === null) return <p className="px-4 py-8 text-center text-sm text-suave">Carregando...</p>;
  if (!lista.length)
    return (
      <div className="px-6 py-12 text-center">
        <AtSign className="mx-auto h-7 w-7 text-suave" />
        <p className="mt-3 font-medium">Nenhuma marcação ainda</p>
        <p className="mt-1 text-sm text-suave">Quando alguém mencionar você com @ numa publicação, ela aparece aqui.</p>
      </div>
    );
  return (
    <div className="grid grid-cols-3 gap-1 p-1">
      {lista.map((p) => (
        <Link key={p.id} to={`/publicacao/pessoa/${p.id}`} className="relative block aspect-[4/5] overflow-hidden rounded-[10px] bg-elevado">
          {p.foto_url && <img src={p.foto_url} alt="" loading="lazy" className="h-full w-full object-cover" />}
          {p.video && <Play className="absolute right-1.5 top-1.5 h-4 w-4 fill-white text-white drop-shadow" />}
        </Link>
      ))}
    </div>
  );
}
