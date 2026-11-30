import { useEffect, useState } from "react";
import clsx from "clsx";
import { Briefcase, LogOut, Mail } from "lucide-react";
import { Simbolo } from "@/components/Marca";
import { useSessao } from "@/lib/sessao";
import { Carregando } from "@/components/Carregando";
import { mensagemDeErro, supabase } from "@/lib/supabase";
import { DISPONIBILIDADE, HABILIDADES, PerfilTrabalho } from "@/lib/trabalho";

const PAPEL: Record<string, string> = { proprietario: "Proprietário", gestor: "Gerente", equipe: "Equipe" };

/** Perfil profissional da conta de trabalho (aparece no Job enquanto a pessoa não tem vínculo ativo). */
export function PerfilProfissional() {
  const { sair } = useSessao();
  const [p, setP] = useState<PerfilTrabalho | null | undefined>(undefined);
  const [editando, setEditando] = useState(false);
  const [hab, setHab] = useState<string[]>([]);
  const [disp, setDisp] = useState<string[]>([]);
  const [erro, setErro] = useState("");

  const carregar = () =>
    supabase.rpc("meu_perfil_trabalho").then(({ data }) => {
      const d = (data ?? null) as PerfilTrabalho | null;
      setP(d);
      if (d) {
        setHab(d.habilidades);
        setDisp(d.disponibilidade);
      }
    });
  useEffect(() => {
    void carregar();
  }, []);

  if (p === undefined) return <Carregando />;
  if (p === null)
    return (
      <div className="cartao mx-auto mt-10 max-w-md p-6 text-center text-sm text-suave">
        <p className="font-semibold text-texto">Você ainda não faz parte de uma equipe</p>
        <p className="mt-1">Peça ao responsável pelo estabelecimento para adicionar você.</p>
      </div>
    );

  const salvar = async () => {
    setErro("");
    const { data: s } = await supabase.auth.getUser();
    const { error } = await supabase.from("contas_trabalho").update({ habilidades: hab, disponibilidade: disp }).eq("usuario_id", s.user?.id ?? "");
    if (error) return setErro(mensagemDeErro(error));
    setEditando(false);
    void carregar();
  };

  const Chips = ({ opcoes, valor, mudar }: { opcoes: string[]; valor: string[]; mudar: (v: string[]) => void }) => (
    <div className="flex flex-wrap gap-1.5">
      {opcoes.map((o) => {
        const on = valor.includes(o);
        return (
          <button
            key={o}
            type="button"
            disabled={!editando}
            aria-pressed={on}
            onClick={() => mudar(on ? valor.filter((x) => x !== o) : [...valor, o])}
            className={clsx("rounded-full border px-3 py-1.5 text-[13px]", on ? "border-marca bg-marca/15 font-semibold text-destaque" : "border-borda text-suave", !editando && !on && "hidden")}
          >
            {o}
          </button>
        );
      })}
      {!editando && valor.length === 0 && <span className="text-[13px] text-suave">Nada escolhido ainda</span>}
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-md space-y-3 px-4 py-5">
      <header className="mb-2 flex items-center gap-2">
        <Simbolo className="h-7" />
        <span className="flex-1 text-[15px] font-semibold">
          RoVibes <span className="font-normal text-suave">Job</span>
        </span>
        <button onClick={() => void sair()} className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] text-suave hover:bg-elevado">
          <LogOut className="h-4 w-4" />
          Sair
        </button>
      </header>
      <div className="flex items-center gap-4">
        {p.foto_url ? (
          <img src={p.foto_url} alt="" className="h-[72px] w-[72px] rounded-[22px] border-[3px] border-marca object-cover" />
        ) : (
          <span className="flex h-[72px] w-[72px] items-center justify-center rounded-[22px] border-[3px] border-marca bg-elevado text-2xl font-semibold text-destaque">
            {p.nome.slice(0, 1).toUpperCase()}
          </span>
        )}
        <span className="min-w-0">
          <b className="block truncate text-[17px]">{p.nome}</b>
          <span className="block truncate text-[13px] text-suave">{p.habilidades.join(" · ") || "Perfil profissional"}</span>
        </span>
      </div>

      <section className="cartao space-y-3 p-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">O que eu sei fazer</h2>
          {editando ? (
            <button className="text-[13px] font-semibold text-destaque" onClick={() => void salvar()}>
              Salvar
            </button>
          ) : (
            <button className="text-[13px] text-suave" onClick={() => setEditando(true)}>
              Editar
            </button>
          )}
        </div>
        <Chips opcoes={HABILIDADES} valor={hab} mudar={setHab} />
        <h2 className="pt-1 font-semibold">Disponibilidade</h2>
        <Chips opcoes={DISPONIBILIDADE} valor={disp} mudar={setDisp} />
        {erro && <p className="text-sm text-perigo">{erro}</p>}
      </section>

      <section className="cartao p-4">
        <h2 className="flex items-center gap-2 font-semibold">
          <Briefcase className="h-4 w-4 text-destaque" />
          Experiência no RoVibes
        </h2>
        {p.experiencias.length === 0 ? (
          <p className="mt-2 text-[13px] text-suave">Os lugares em que você trabalhar pelo RoVibes aparecem aqui.</p>
        ) : (
          <ul className="mt-2 divide-y divide-borda/60">
            {p.experiencias.map((e, i) => (
              <li key={i} className="flex items-center justify-between py-2 text-sm">
                <span>
                  <b>{e.estabelecimento}</b>
                  <span className="block text-[12.5px] text-suave">
                    {e.cargo || PAPEL[e.papel] || e.papel} · desde {new Date(e.desde).toLocaleDateString("pt-BR", { month: "short", year: "numeric" })}
                  </span>
                </span>
                {!e.ativo && <span className="text-[12px] text-suave">Encerrado</span>}
                {e.ativo && e.situacao === "pendente" && <span className="text-[12px] text-alerta">Em análise</span>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="cartao flex items-center gap-3 p-4">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-elevado text-destaque">
          <Mail className="h-5 w-5" />
        </span>
        <span className="text-sm">
          <b>Convites</b>
          <span className="block text-[13px] text-suave">Quando um estabelecimento te convidar, o convite aparece aqui.</span>
        </span>
      </section>
    </div>
  );
}
