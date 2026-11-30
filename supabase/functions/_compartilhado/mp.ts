// Utilidades do Mercado Pago usadas pelas funções do servidor do RoVibes.
import { createClient } from "jsr:@supabase/supabase-js@2";

export const URL_SUPABASE = Deno.env.get("SUPABASE_URL")!;
export const CHAVE_ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
export const CHAVE_SERVICO = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
export const SITE = Deno.env.get("ROVIBES_SITE") ?? "https://rovibes.vercel.app";

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

export const resposta = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...cors, "Content-Type": "application/json" } });

export const admin = () => createClient(URL_SUPABASE, CHAVE_SERVICO, { auth: { persistSession: false } });

/** Renova o token de uma conta conectada quando faltam menos de 15 dias para vencer. */
async function tokenValido(tabela: "mp_contas" | "mp_contas_pessoas", chave: string, valor: string, c: { access_token: string; refresh_token: string | null; expira_em: string | null }) {
  if (!c.expira_em || new Date(c.expira_em).getTime() - Date.now() > 15 * 86400000 || !c.refresh_token) {
    return c.expira_em && new Date(c.expira_em).getTime() < Date.now() ? null : c.access_token;
  }
  const id = Deno.env.get("MP_CLIENT_ID");
  const segredo = Deno.env.get("MP_CLIENT_SECRET");
  if (!id || !segredo) return c.access_token;
  const r = await fetch("https://api.mercadopago.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ client_id: id, client_secret: segredo, grant_type: "refresh_token", refresh_token: c.refresh_token }),
  });
  const t = await r.json().catch(() => ({}));
  if (!r.ok || !t.access_token) {
    console.error("Não renovou o token do Mercado Pago", r.status, JSON.stringify(t));
    return new Date(c.expira_em).getTime() > Date.now() ? c.access_token : null;
  }
  await admin()
    .from(tabela)
    .update({ access_token: t.access_token, refresh_token: t.refresh_token ?? c.refresh_token, expira_em: new Date(Date.now() + Number(t.expires_in ?? 15552000) * 1000).toISOString() })
    .eq(chave, valor);
  return t.access_token as string;
}

/** Token do Mercado Pago do estabelecimento (conectado) ou, em modo teste, o da aplicação RoVibes. */
export async function tokenDoEstab(estab: string): Promise<{ token: string; conectado: boolean } | null> {
  const { data } = await admin().from("mp_contas").select("access_token, refresh_token, expira_em").eq("estabelecimento_id", estab).maybeSingle();
  if (data?.access_token) {
    const token = await tokenValido("mp_contas", "estabelecimento_id", estab, data as never);
    if (token) return { token, conectado: true };
  }
  const teste = Deno.env.get("MP_ACCESS_TOKEN_TESTE");
  return teste ? { token: teste, conectado: false } : null;
}

/** Token do Mercado Pago do anfitrião (conta pessoal conectada) ou, em modo teste, o da aplicação RoVibes. */
export async function tokenDoAnfitriao(usuario: string): Promise<{ token: string; conectado: boolean } | null> {
  const { data } = await admin().from("mp_contas_pessoas").select("access_token, refresh_token, expira_em").eq("usuario_id", usuario).maybeSingle();
  if (data?.access_token) {
    const token = await tokenValido("mp_contas_pessoas", "usuario_id", usuario, data as never);
    if (token) return { token, conectado: true };
  }
  const teste = Deno.env.get("MP_ACCESS_TOKEN_TESTE");
  return teste ? { token: teste, conectado: false } : null;
}

/** Token da própria conta RoVibes (para cobrar o impulsionamento). Sem a de produção, usa a de teste. */
export function tokenRoVibes(): { token: string; teste: boolean } | null {
  const producao = Deno.env.get("MP_ACCESS_TOKEN_ROVIBES");
  if (producao) return { token: producao, teste: false };
  const teste = Deno.env.get("MP_ACCESS_TOKEN_TESTE");
  return teste ? { token: teste, teste: true } : null;
}

export function meioDoMp(tipo: string | undefined) {
  if (tipo === "bank_transfer" || tipo === "pix") return "pix";
  if (tipo === "credit_card") return "credito";
  if (tipo === "debit_card") return "debito";
  return "outro";
}

/** Comissão do RoVibes registrada no pagamento (checkout usa marketplace_fee; Pix direto usa application_fee). */
export function comissaoDoMp(mp: { marketplace_fee?: number; application_fee?: number; fee_details?: { type?: string; amount?: number }[] }) {
  if (mp.marketplace_fee != null) return Number(mp.marketplace_fee);
  if (mp.application_fee != null) return Number(mp.application_fee);
  const taxa = (mp.fee_details ?? []).find((f) => f.type === "application_fee");
  return Number(taxa?.amount ?? 0);
}

/** Data no formato que o Mercado Pago aceita (horário de Brasília). */
function dataMp(ms: number) {
  const d = new Date(ms - 3 * 3600000);
  return d.toISOString().replace("Z", "-03:00");
}

export interface PixGerado {
  mp_id: string;
  codigo: string;
  expira: string;
}

/**
 * Cria um pagamento Pix direto (sem página do Mercado Pago): devolve o código copia e cola.
 * O app desenha o QR com a marca do RoVibes no centro.
 */
export async function criarPix(
  token: string,
  o: { valor: number; descricao: string; referencia: string; notificacao: string; email: string; comissao: number; minutos: number; chave: string },
): Promise<PixGerado | { erro: string }> {
  const corpo: Record<string, unknown> = {
    transaction_amount: Math.round(o.valor * 100) / 100,
    description: o.descricao.slice(0, 120),
    payment_method_id: "pix",
    payer: { email: o.email },
    external_reference: o.referencia,
    notification_url: o.notificacao,
    date_of_expiration: dataMp(Date.now() + o.minutos * 60000),
  };
  if (o.comissao > 0) corpo.application_fee = o.comissao;
  const r = await fetch("https://api.mercadopago.com/v1/payments", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "X-Idempotency-Key": `pix-${o.chave}-${Math.floor(Date.now() / 60000)}` },
    body: JSON.stringify(corpo),
  });
  const pg = await r.json().catch(() => ({}));
  const codigo = pg?.point_of_interaction?.transaction_data?.qr_code as string | undefined;
  if (!r.ok || !codigo) {
    console.error("Mercado Pago recusou o Pix", r.status, JSON.stringify(pg));
    const msg = JSON.stringify(pg).toLowerCase();
    if (msg.includes("application_fee")) return { erro: "A conta Mercado Pago de quem recebe é a mesma da plataforma RoVibes. Conecte outra conta em Recebimentos ou pague com cartão." };
    if (msg.includes("key")) return { erro: "Quem recebe ainda não tem chave Pix no Mercado Pago. Pague com cartão." };
    // Mostra o motivo do Mercado Pago (curto) para sabermos o que ajustar.
    const motivo = String(pg?.message ?? pg?.cause?.[0]?.description ?? r.status).slice(0, 90);
    return { erro: `Não foi possível gerar o Pix agora. Pague com cartão. (MP: ${motivo})` };
  }
  return { mp_id: String(pg.id), codigo, expira: pg.date_of_expiration ?? new Date(Date.now() + o.minutos * 60000).toISOString() };
}
