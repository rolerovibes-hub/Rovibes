import { FormEvent, ReactNode, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, KeyRound, Mail, Pencil } from "lucide-react";
import { useSessao } from "@/lib/sessao";
import { mensagemDeErro, supabase } from "@/lib/supabase";
import { EditarPerfil } from "./EditarPerfil";

type Formulario = "email" | "senha" | null;

/** Perfil › Configurações › Conta › Dados da conta. */
export function DadosConta() {
  const navegar = useNavigate();
  // Volta para a última tela; se abriu direto aqui (link), volta para as Configurações.
  const voltar = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navegar(-1);
    else navegar("/perfil?config=conta", { replace: true });
  };
  const { perfil, email } = useSessao();
  const [editando, setEditando] = useState(false);
  const [aberto, setAberto] = useState<Formulario>(null);
  const [novoEmail, setNovoEmail] = useState("");
  const [senha, setSenha] = useState({ nova: "", confirma: "" });
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);

  useEffect(() => {
    document.title = "Dados da conta · RoVibes";
  }, []);

  const abrir = (f: Formulario) => {
    setAviso(null);
    setAberto((a) => (a === f ? null : f));
  };

  const salvarEmail = async (e: FormEvent) => {
    e.preventDefault();
    const valor = novoEmail.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(valor)) return setAviso({ ok: false, texto: "Digite um e-mail válido." });
    setOcupado(true);
    const { error } = await supabase.auth.updateUser({ email: valor });
    setOcupado(false);
    if (error) return setAviso({ ok: false, texto: mensagemDeErro(error) });
    setAberto(null);
    setNovoEmail("");
    setAviso({ ok: true, texto: `Enviamos um link de confirmação para ${valor}. A troca vale depois que você confirmar.` });
  };

  const salvarSenha = async (e: FormEvent) => {
    e.preventDefault();
    if (senha.nova.length < 6) return setAviso({ ok: false, texto: "A senha precisa ter pelo menos 6 caracteres." });
    if (senha.nova !== senha.confirma) return setAviso({ ok: false, texto: "As duas senhas não são iguais." });
    setOcupado(true);
    const { error } = await supabase.auth.updateUser({ password: senha.nova });
    setOcupado(false);
    if (error) return setAviso({ ok: false, texto: mensagemDeErro(error) });
    setAberto(null);
    setSenha({ nova: "", confirma: "" });
    setAviso({ ok: true, texto: "Senha alterada." });
  };

  const nascimento = perfil?.data_nascimento ? new Date(`${perfil.data_nascimento}T12:00:00`).toLocaleDateString("pt-BR") : "";

  return (
    <div className="mx-auto max-w-xl pb-10">
      <div className="flex items-center gap-3 px-3 pt-3">
        <button onClick={voltar} className="flex h-9 w-9 items-center justify-center rounded-full bg-elevado" aria-label="Voltar">
          <ArrowLeft className="h-4 w-4" />
        </button>
        <h1 className="text-[17px] font-semibold">Dados da conta</h1>
      </div>

      <div className="space-y-3 px-4 pt-4">
        <dl className="cartao divide-y divide-borda">
          <Dado nome="Nome">{perfil?.nome}</Dado>
          <Dado nome="Usuário">{perfil?.usuario ? `@${perfil.usuario}` : ""}</Dado>
          <Dado nome="E-mail">{email}</Dado>
          <Dado nome="Nascimento">{nascimento}</Dado>
          {perfil?.telefone && <Dado nome="Telefone">{perfil.telefone}</Dado>}
        </dl>

        {aviso && <p className={aviso.ok ? "cartao px-4 py-3 text-sm text-ok" : "cartao px-4 py-3 text-sm text-perigo"}>{aviso.texto}</p>}

        <div className="cartao divide-y divide-borda">
          <button className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm font-medium hover:bg-elevado" onClick={() => setEditando(true)}>
            <Pencil className="h-4 w-4 text-suave" />
            Editar nome e @usuário
          </button>
          <button className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm font-medium hover:bg-elevado" onClick={() => abrir("email")} aria-expanded={aberto === "email"}>
            <Mail className="h-4 w-4 text-suave" />
            Alterar e-mail
          </button>
          {aberto === "email" && (
            <form onSubmit={(e) => void salvarEmail(e)} className="space-y-2 px-4 py-3">
              <input className="entrada" type="email" inputMode="email" autoComplete="email" placeholder="novo@email.com" value={novoEmail} onChange={(e) => setNovoEmail(e.target.value)} />
              <button className="botao-principal w-full" disabled={ocupado}>
                {ocupado ? "..." : "Enviar confirmação"}
              </button>
            </form>
          )}
          <button className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm font-medium hover:bg-elevado" onClick={() => abrir("senha")} aria-expanded={aberto === "senha"}>
            <KeyRound className="h-4 w-4 text-suave" />
            Alterar senha
          </button>
          {aberto === "senha" && (
            <form onSubmit={(e) => void salvarSenha(e)} className="space-y-2 px-4 py-3">
              <input className="entrada" type="password" autoComplete="new-password" placeholder="Nova senha" value={senha.nova} onChange={(e) => setSenha({ ...senha, nova: e.target.value })} />
              <input className="entrada" type="password" autoComplete="new-password" placeholder="Repita a nova senha" value={senha.confirma} onChange={(e) => setSenha({ ...senha, confirma: e.target.value })} />
              <button className="botao-principal w-full" disabled={ocupado}>
                {ocupado ? "..." : "Salvar senha"}
              </button>
            </form>
          )}
        </div>
      </div>

      {editando && <EditarPerfil fechar={() => setEditando(false)} />}
    </div>
  );
}

function Dado({ nome, children }: { nome: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
      <dt className="text-suave">{nome}</dt>
      <dd className="min-w-0 truncate text-right font-medium">{children}</dd>
    </div>
  );
}
