import { supabase } from "./supabase";

/** Conta de trabalho (RoVibes Job + Business): o e-mail digitado vira um e-mail interno, separado do app social. */
export async function emailTrabalho(email: string) {
  const dados = new TextEncoder().encode(email.trim().toLowerCase());
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", dados)))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `t-${hash.slice(0, 32)}@trabalho.rovibes.app`;
}

export async function entrarNoTrabalho(email: string, senha: string) {
  const { error } = await supabase.auth.signInWithPassword({ email: await emailTrabalho(email), password: senha });
  if (error) throw new Error(/Invalid login/i.test(error.message) ? "E-mail ou senha incorretos." : error.message);
}

export interface NovaContaTrabalho {
  nome: string;
  email: string;
  celular: string;
  nascimento: string;
  senha: string;
  habilidades: string[];
  disponibilidade: string[];
}

export async function criarContaTrabalho(d: NovaContaTrabalho) {
  const { data, error } = await supabase.functions.invoke("contas-trabalho", { body: { acao: "criar", ...d } });
  let msg = (data as { erro?: string } | null)?.erro;
  if (!msg && error && "context" in error) {
    try {
      msg = ((await (error as { context: Response }).context.json()) as { erro?: string }).erro;
    } catch {
      msg = "Não foi possível criar a conta agora.";
    }
  }
  if (msg || error) throw new Error(msg ?? "Não foi possível criar a conta agora.");
  await entrarNoTrabalho(d.email, d.senha);
}

export const HABILIDADES = ["Garçom", "Caixa", "Barman", "Cozinha", "Cumim", "Portaria", "Estoque", "Recepção", "Gerência", "Marketing"];
export const DISPONIBILIDADE = ["Manhãs", "Tardes", "Noites", "Madrugadas", "Fins de semana", "Freelancer"];

export interface PerfilTrabalho {
  nome: string;
  email: string;
  celular: string | null;
  foto_url: string | null;
  habilidades: string[];
  disponibilidade: string[];
  desde: string;
  experiencias: { estabelecimento: string; situacao: string; papel: string; cargo: string | null; ativo: boolean; desde: string }[];
}
