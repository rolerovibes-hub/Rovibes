// Conta de trabalho (RoVibes Job + Business): e-mail + senha, separada da conta social do app.
// O e-mail de acesso interno é t-<código>@trabalho.rovibes.app (o mesmo e-mail pode existir no app social).
import { admin, cors, resposta } from "../_compartilhado/mp.ts";

const DOMINIO = "trabalho.rovibes.app";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export async function emailInterno(email: string) {
  const dados = new TextEncoder().encode(email.trim().toLowerCase());
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", dados)))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `t-${hash.slice(0, 32)}@${DOMINIO}`;
}

const texto = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const lista = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === "string").map((x) => x.trim().slice(0, 40)).filter(Boolean).slice(0, 20) : []);

function maiorDeIdade(nasc: string) {
  const d = new Date(`${nasc}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return false;
  const limite = new Date();
  limite.setFullYear(limite.getFullYear() - 18);
  return d <= limite && d.getFullYear() > 1900;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const c = (await req.json()) as Record<string, unknown>;
    if (c.acao !== "criar") return resposta({ erro: "Ação desconhecida." }, 400);
    const email = texto(c.email, 120).toLowerCase();
    const senha = typeof c.senha === "string" ? c.senha : "";
    const nome = texto(c.nome, 80);
    const nascimento = texto(c.nascimento, 10);
    if (!EMAIL.test(email)) return resposta({ erro: "Informe um e-mail válido." }, 400);
    if (nome.length < 2) return resposta({ erro: "Informe seu nome completo." }, 400);
    if (senha.length < 8) return resposta({ erro: "A senha precisa ter pelo menos 8 caracteres." }, 400);
    if (!maiorDeIdade(nascimento)) return resposta({ erro: "A conta de trabalho é só para maiores de 18 anos." }, 400);

    const db = admin();
    const { data: existe } = await db.from("contas_trabalho").select("usuario_id").ilike("email", email).maybeSingle();
    if (existe) return resposta({ erro: "Já existe uma conta de trabalho com esse e-mail. Entre com ele." }, 409);

    const { data: criado, error } = await db.auth.admin.createUser({
      email: await emailInterno(email),
      password: senha,
      email_confirm: true,
      user_metadata: { nome, conta_sistema: true, trabalho: true },
    });
    if (error || !criado.user) {
      const msg = error?.message ?? "";
      if (/already|registered|exists/i.test(msg)) return resposta({ erro: "Já existe uma conta de trabalho com esse e-mail. Entre com ele." }, 409);
      console.error(error);
      return resposta({ erro: "Não foi possível criar a conta agora." }, 500);
    }
    const { error: e2 } = await db.from("contas_trabalho").insert({
      usuario_id: criado.user.id,
      email,
      nome,
      celular: texto(c.celular, 20) || null,
      data_nascimento: nascimento,
      habilidades: lista(c.habilidades),
      disponibilidade: lista(c.disponibilidade),
    });
    if (e2) {
      await db.auth.admin.deleteUser(criado.user.id);
      console.error(e2);
      return resposta({ erro: /contas_trabalho/.test(e2.message) ? "Falta aplicar a atualização 063 do banco." : "Não foi possível criar a conta agora." }, 500);
    }
    return resposta({ ok: true });
  } catch (e) {
    console.error(e);
    return resposta({ erro: "Erro inesperado ao criar a conta." }, 500);
  }
});
