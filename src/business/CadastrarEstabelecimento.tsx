import { FormEvent, ReactNode, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import clsx from "clsx";
import { Check, LogOut } from "lucide-react";
import { Simbolo } from "@/components/Marca";
import { Carregando } from "@/components/Carregando";
import { CriarContaTrabalho, EntrarTrabalhoSimples } from "@/components/EntrarSistema";
import { mensagemDeErro, supabase } from "@/lib/supabase";
import { useSessao } from "@/lib/sessao";

const campo = "h-11 w-full rounded-lg border border-borda bg-fundo px-3 text-[15px] placeholder:text-suave focus:border-marca focus:outline-none";

function Rotulo({ nome, children, className }: { nome: string; children: ReactNode; className?: string }) {
  return (
    <label className={clsx("block", className)}>
      <span className="rotulo mb-1 block">{nome}</span>
      {children}
    </label>
  );
}

const PASSOS = ["Sua conta", "O lugar", "Termos"];

/**
 * Cadastro do estabelecimento: etapa separada, feita só pelo dono, com a conta de trabalho.
 * O lugar entra em análise; depois de aprovado, o dono usa o Business e o Job.
 */
export function CadastrarEstabelecimento() {
  const { carregando, sessao, sair } = useSessao();
  const [tipo, setTipo] = useState<"verificando" | "trabalho" | "outra">("verificando");
  const [criando, setCriando] = useState(false);
  const [passo, setPasso] = useState(1);
  const [enviado, setEnviado] = useState(false);
  const [dados, setDados] = useState({ nome: "", categoria: "", documento: "", telefone: "", cep: "", logradouro: "", numero: "", complemento: "", bairro: "" });

  useEffect(() => {
    document.title = "Cadastrar estabelecimento · RoVibes Business";
  }, []);

  useEffect(() => {
    if (!sessao) return setTipo("verificando");
    void supabase.rpc("meu_acesso_sistema").then(({ data }) => setTipo((data as { tipo?: string } | null)?.tipo === "trabalho" ? "trabalho" : "outra"));
  }, [sessao]);

  useEffect(() => {
    if (tipo === "trabalho" && passo === 1) setPasso(2);
  }, [tipo, passo]);

  if (carregando) return <Carregando />;

  return (
    <div className="min-h-screen bg-fundo px-4 py-8">
      <div className="mx-auto max-w-2xl">
        <div className="mb-5 flex items-center gap-2.5">
          <Simbolo className="h-9" />
          <span className="text-[17px] font-semibold">
            RoVibes <span className="font-normal text-suave">Business · Cadastrar estabelecimento</span>
          </span>
        </div>
        {!enviado && (
          <div className="mb-5">
            <div className="flex gap-2">
              {PASSOS.map((p, i) => (
                <span key={p} className={clsx("h-1.5 flex-1 rounded-full", i < passo ? "bg-marca" : "bg-elevado")} />
              ))}
            </div>
            <p className="mt-2 text-[12.5px] text-suave">
              Passo {passo} de 3 · {PASSOS.map((p, i) => `${i + 1} ${p}${i + 1 < passo ? " ✓" : ""}`).join(" · ")}
            </p>
          </div>
        )}

        {enviado ? (
          <Enviado />
        ) : passo === 1 || !sessao ? (
          <div className="cartao mx-auto max-w-sm p-6">
            {sessao && tipo === "outra" ? (
              <div className="text-center">
                <p className="font-semibold">Use a sua conta de trabalho</p>
                <p className="mt-1 text-sm text-suave">O cadastro do estabelecimento é feito com a conta de trabalho (e-mail e senha) do dono.</p>
                <button className="botao-principal mt-5 h-11 w-full" onClick={() => void sair()}>
                  <LogOut className="h-4 w-4" />
                  Trocar de conta
                </button>
              </div>
            ) : sessao && tipo === "verificando" ? (
              <Carregando compacto />
            ) : criando ? (
              <CriarContaTrabalho semHabilidades voltar={() => setCriando(false)} />
            ) : (
              <>
                <p className="-mt-1 mb-4 text-sm text-suave">Primeiro, entre com a sua conta de trabalho ou crie uma.</p>
                <EntrarTrabalhoSimples aoEntrar={() => undefined} criar={() => setCriando(true)} />
              </>
            )}
          </div>
        ) : passo === 2 ? (
          <Lugar dados={dados} setDados={setDados} continuar={() => setPasso(3)} />
        ) : (
          <Termos dados={dados} voltar={() => setPasso(2)} pronto={() => setEnviado(true)} />
        )}
        {!enviado && (
          <p className="mt-6 text-center text-[13px] text-suave">
            Veio pelo nosso comercial? Use o convite de proprietário que você recebeu. ·{" "}
            <Link to="/business" className="font-semibold text-destaque">
              Já tenho estabelecimento
            </Link>
          </p>
        )}
      </div>
    </div>
  );
}

type Dados = { nome: string; categoria: string; documento: string; telefone: string; cep: string; logradouro: string; numero: string; complemento: string; bairro: string };

function Lugar({ dados, setDados, continuar }: { dados: Dados; setDados: (f: (d: Dados) => Dados) => void; continuar: () => void }) {
  const [categorias, setCategorias] = useState<{ id: number; nome: string }[]>([]);
  const [erro, setErro] = useState("");
  const mudar = (p: Partial<Dados>) => setDados((d) => ({ ...d, ...p }));
  useEffect(() => {
    void supabase
      .from("categorias")
      .select("id, nome")
      .eq("ativa", true)
      .order("nome")
      .then(({ data }) => setCategorias((data ?? []) as { id: number; nome: string }[]));
  }, []);
  const buscarCep = async (cep: string) => {
    const d = cep.replace(/\D/g, "");
    if (d.length !== 8) return;
    try {
      const r = await fetch(`https://viacep.com.br/ws/${d}/json/`);
      const j = (await r.json()) as { logradouro?: string; bairro?: string; erro?: boolean };
      if (!j.erro) mudar({ logradouro: dados.logradouro || j.logradouro || "", bairro: dados.bairro || j.bairro || "" });
    } catch {
      /* sem CEP automático */
    }
  };
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    const doc = dados.documento.replace(/\D/g, "");
    if (doc.length !== 11 && doc.length !== 14) return setErro("Informe um CNPJ (14 números) ou CPF (11 números).");
    setErro("");
    continuar();
  };
  return (
    <form onSubmit={enviar} className="cartao space-y-3.5 p-6">
      <h1 className="text-xl font-semibold">Sobre o estabelecimento</h1>
      <div className="grid gap-3 sm:grid-cols-2">
        <Rotulo nome="Nome do estabelecimento">
          <input required minLength={2} className={campo} value={dados.nome} onChange={(e) => mudar({ nome: e.target.value })} />
        </Rotulo>
        <Rotulo nome="Categoria">
          <select required className={campo} value={dados.categoria} onChange={(e) => mudar({ categoria: e.target.value })}>
            <option value="">Escolha</option>
            {categorias.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
              </option>
            ))}
          </select>
        </Rotulo>
        <Rotulo nome="CNPJ ou CPF">
          <input required inputMode="numeric" className={campo} value={dados.documento} onChange={(e) => mudar({ documento: e.target.value })} />
        </Rotulo>
        <Rotulo nome="Telefone">
          <input type="tel" className={campo} value={dados.telefone} onChange={(e) => mudar({ telefone: e.target.value })} />
        </Rotulo>
        <Rotulo nome="CEP">
          <input
            required
            inputMode="numeric"
            className={campo}
            value={dados.cep}
            onChange={(e) => mudar({ cep: e.target.value })}
            onBlur={(e) => void buscarCep(e.target.value)}
          />
        </Rotulo>
        <Rotulo nome="Bairro">
          <input required className={campo} value={dados.bairro} onChange={(e) => mudar({ bairro: e.target.value })} />
        </Rotulo>
        <Rotulo nome="Rua" className="sm:col-span-2">
          <input required className={campo} value={dados.logradouro} onChange={(e) => mudar({ logradouro: e.target.value })} />
        </Rotulo>
        <Rotulo nome="Número">
          <input required className={campo} value={dados.numero} onChange={(e) => mudar({ numero: e.target.value })} />
        </Rotulo>
        <Rotulo nome="Complemento">
          <input className={campo} value={dados.complemento} onChange={(e) => mudar({ complemento: e.target.value })} />
        </Rotulo>
      </div>
      <p className="text-[13px] text-suave">Fotos, horários, cardápio e o resto do perfil você completa depois, no Business.</p>
      {erro && <p className="text-sm text-perigo">{erro}</p>}
      <button type="submit" className="botao-principal h-11 w-full sm:w-48">
        Continuar
      </button>
    </form>
  );
}

function Termos({ dados, voltar, pronto }: { dados: Dados; voltar: () => void; pronto: () => void }) {
  const [termos, setTermos] = useState<{ versao: number; texto: string } | null>(null);
  const [aceito, setAceito] = useState(false);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    void supabase.rpc("termos_business_atual").then(({ data, error }) => {
      if (error) setErro(/function|schema cache/i.test(error.message) ? "Falta aplicar a atualização 063 do banco." : mensagemDeErro(error));
      else setTermos(data as { versao: number; texto: string });
    });
  }, []);
  const cadastrar = async () => {
    if (!termos || !aceito) return;
    setOcupado(true);
    setErro("");
    const { error } = await supabase.rpc("cadastrar_meu_estabelecimento", {
      p_nome: dados.nome,
      p_categoria: dados.categoria ? Number(dados.categoria) : null,
      p_documento: dados.documento,
      p_telefone: dados.telefone,
      p_cep: dados.cep,
      p_logradouro: dados.logradouro,
      p_numero: dados.numero,
      p_complemento: dados.complemento,
      p_bairro: dados.bairro,
      p_termos_versao: termos.versao,
    });
    setOcupado(false);
    if (error) return setErro(mensagemDeErro(error));
    pronto();
  };
  return (
    <div className="cartao p-6">
      <h1 className="text-xl font-semibold">Termos de uso do RoVibes Business</h1>
      {termos ? (
        <div className="mt-3 max-h-[50vh] overflow-y-auto whitespace-pre-line rounded-lg bg-fundo p-4 text-[13.5px] leading-relaxed text-suave">{termos.texto}</div>
      ) : (
        !erro && <Carregando compacto />
      )}
      <label className="mt-4 flex items-start gap-2.5 text-sm">
        <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[rgb(var(--marca))]" checked={aceito} onChange={(e) => setAceito(e.target.checked)} />
        Li e aceito os termos de uso do RoVibes Business{termos ? ` (versão ${termos.versao})` : ""}.
      </label>
      {erro && <p className="mt-3 text-sm text-perigo">{erro}</p>}
      <div className="mt-5 flex gap-3">
        <button className="botao h-11 flex-1" onClick={voltar}>
          Voltar
        </button>
        <button className="botao-principal h-11 flex-1" disabled={!aceito || !termos || ocupado} onClick={() => void cadastrar()}>
          {ocupado ? "Enviando..." : "Cadastrar"}
        </button>
      </div>
    </div>
  );
}

function Enviado() {
  return (
    <div className="cartao mx-auto max-w-md p-8 text-center">
      <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-ok/15 text-ok">
        <Check className="h-8 w-8" strokeWidth={2.6} />
      </span>
      <p className="mt-4 text-xl font-bold">Cadastro enviado!</p>
      <p className="mt-2 text-sm text-suave">A equipe RoVibes vai conferir os dados. Enquanto isso, você já pode entrar no Business e completar o perfil do lugar.</p>
      <Link to="/business" className="botao-principal mt-6 inline-flex h-11 w-full items-center justify-center">
        Ir para o Business
      </Link>
    </div>
  );
}
