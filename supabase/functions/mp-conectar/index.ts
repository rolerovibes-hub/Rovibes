// Liga a conta Mercado Pago de um anfitrião (pessoa) ou de um estabelecimento ao RoVibes (OAuth do Mercado Pago).
//  • POST { acao: "iniciar", estab? }      → devolve o link da página de autorização do Mercado Pago.
//  • GET  ?code=...&state=...              → volta do Mercado Pago: troca o código pelos tokens, guarda e devolve a pessoa ao App.
//  • POST { acao: "desconectar", estab? }  → remove a ligação.
// Precisa dos secrets MP_CLIENT_ID e MP_CLIENT_SECRET (aplicação Marketplace do RoVibes no Mercado Pago).
import { createClient } from "jsr:@supabase/supabase-js@2";
import { admin, CHAVE_ANON, cors, resposta, SITE, URL_SUPABASE } from "../_compartilhado/mp.ts";

const CLIENT_ID = Deno.env.get("MP_CLIENT_ID") ?? "";
const CLIENT_SECRET = Deno.env.get("MP_CLIENT_SECRET") ?? "";
const VOLTA_MP = `${URL_SUPABASE}/functions/v1/mp-conectar`;

const voltarPara = (url: string) => new Response(null, { status: 302, headers: { Location: url } });
const comParam = (url: string, k: string, v: string) => `${url}${url.includes("?") ? "&" : "?"}${k}=${encodeURIComponent(v)}`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const db = admin();

  // Volta do Mercado Pago.
  if (req.method === "GET") {
    const url = new URL(req.url);
    const estado = url.searchParams.get("state") ?? "";
    const codigo = url.searchParams.get("code");
    const { data: pend } = await db.from("mp_conexoes").select("*").eq("estado", estado).maybeSingle();
    if (!pend) return voltarPara(`${SITE}/recebimentos?mp=erro`);
    await db.from("mp_conexoes").delete().eq("estado", estado);
    const volta = pend.volta as string;
    if (!codigo || Date.now() - new Date(pend.criado_em as string).getTime() > 30 * 60000) return voltarPara(comParam(volta, "mp", "cancelado"));
    try {
      const r = await fetch("https://api.mercadopago.com/oauth/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, grant_type: "authorization_code", code: codigo, redirect_uri: VOLTA_MP }),
      });
      const t = await r.json();
      if (!r.ok || !t.access_token) {
        console.error("Mercado Pago recusou a ligação", r.status, JSON.stringify(t));
        return voltarPara(comParam(volta, "mp", "erro"));
      }
      let email: string | null = null;
      const eu = await fetch("https://api.mercadopago.com/users/me", { headers: { Authorization: `Bearer ${t.access_token}` } });
      if (eu.ok) email = ((await eu.json()) as { email?: string }).email ?? null;
      const linha = {
        mp_usuario: String(t.user_id ?? ""),
        access_token: t.access_token as string,
        refresh_token: (t.refresh_token as string | undefined) ?? null,
        expira_em: new Date(Date.now() + Number(t.expires_in ?? 15552000) * 1000).toISOString(),
        mp_email: email,
        conectado_em: new Date().toISOString(),
      };
      const { error } = pend.estabelecimento_id
        ? await db.from("mp_contas").upsert({ estabelecimento_id: pend.estabelecimento_id, modo: "producao", ...linha })
        : await db.from("mp_contas_pessoas").upsert({ usuario_id: pend.usuario_id, ...linha });
      if (error) {
        console.error(error);
        return voltarPara(comParam(volta, "mp", "erro"));
      }
      return voltarPara(comParam(volta, "mp", "ok"));
    } catch (e) {
      console.error(e);
      return voltarPara(comParam(volta, "mp", "erro"));
    }
  }

  try {
    const autorizacao = req.headers.get("Authorization");
    if (!autorizacao) return resposta({ erro: "Entre na sua conta." }, 401);
    const usuario = createClient(URL_SUPABASE, CHAVE_ANON, { global: { headers: { Authorization: autorizacao } }, auth: { persistSession: false } });
    const { data: quem } = await usuario.auth.getUser(autorizacao.replace(/^Bearer /i, ""));
    if (!quem.user) return resposta({ erro: "Entre na sua conta." }, 401);
    const { acao, estab, volta } = await req.json();
    if (estab) {
      const { data: pode } = await usuario.rpc("pode_conectar_mp", { p_estab: estab });
      if (!pode) return resposta({ erro: "Só o dono ou a gestão conectam o Mercado Pago." }, 403);
    }

    if (acao === "desconectar") {
      if (estab) await db.from("mp_contas").delete().eq("estabelecimento_id", estab);
      else await db.from("mp_contas_pessoas").delete().eq("usuario_id", quem.user.id);
      return resposta({ ok: true });
    }

    if (!CLIENT_ID || !CLIENT_SECRET) return resposta({ erro: "A ligação com o Mercado Pago ainda não foi ativada pelo RoVibes." }, 400);
    const origem = req.headers.get("origin") ?? SITE;
    const site = origem.startsWith("http") && !origem.includes("localhost") ? origem : SITE;
    const destino = typeof volta === "string" && volta.startsWith("/") ? `${site}${volta}` : `${site}/recebimentos`;
    const estado = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");
    await db.from("mp_conexoes").delete().lt("criado_em", new Date(Date.now() - 86400000).toISOString());
    const { error } = await db.from("mp_conexoes").insert({ estado, usuario_id: quem.user.id, estabelecimento_id: estab ?? null, volta: destino });
    if (error) return resposta({ erro: "Falta aplicar a atualização 061 do banco." }, 500);
    const link = `https://auth.mercadopago.com.br/authorization?client_id=${encodeURIComponent(CLIENT_ID)}&response_type=code&platform_id=mp&state=${estado}&redirect_uri=${encodeURIComponent(VOLTA_MP)}`;
    return resposta({ url: link });
  } catch (e) {
    console.error(e);
    return resposta({ erro: "Erro inesperado ao conectar o Mercado Pago." }, 500);
  }
});
