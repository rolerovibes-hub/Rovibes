// Lives ao vivo (Cloudflare Stream por WebRTC): cria e encerra a transmissão.
// Segredos no Supabase: CF_CONTA (ID da conta Cloudflare) e CF_STREAM_TOKEN (token com permissão "Stream: Editar").
//   POST { acao: "iniciar" }            → só com check-in válido; devolve o endereço de envio (WHIP), que é secreto.
//   POST { acao: "encerrar", id }       → a própria pessoa ou a equipe RoVibes (moderação).
import { admin, cors, resposta } from "../_compartilhado/mp.ts";

const CONTA = Deno.env.get("CF_CONTA") ?? "";
const TOKEN = Deno.env.get("CF_STREAM_TOKEN") ?? "";
const API = `https://api.cloudflare.com/client/v4/accounts/${CONTA}/stream/live_inputs`;
const DURACAO_MIN = 60;

async function cloudflare(caminho: string, init: RequestInit = {}) {
  const r = await fetch(API + caminho, { ...init, headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json", ...(init.headers ?? {}) } });
  const corpo = await r.json().catch(() => ({}));
  if (!r.ok || corpo?.success === false) {
    console.error("Cloudflare Stream", r.status, JSON.stringify(corpo?.errors ?? corpo).slice(0, 400));
    throw new Error("O serviço de transmissão não respondeu. Tente de novo em instantes.");
  }
  return corpo?.result;
}

async function apagarEntrada(uid: string) {
  await fetch(`${API}/${uid}`, { method: "DELETE", headers: { Authorization: `Bearer ${TOKEN}` } }).catch(() => undefined);
}

/** Lives que passaram do tempo e ninguém encerrou: fecha e derruba a transmissão. */
async function fecharVencidas() {
  const { data } = await admin()
    .from("lives")
    .update({ encerrada_em: new Date().toISOString(), encerrada_por: "tempo" })
    .is("encerrada_em", null)
    .lt("termina_em", new Date().toISOString())
    .select("stream_uid");
  await Promise.all((data ?? []).map((l) => apagarEntrada(l.stream_uid as string)));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    if (!CONTA || !TOKEN) return resposta({ erro: "As lives ainda não foram ligadas (falta a chave da Cloudflare no servidor)." }, 503);
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: u } = await admin().auth.getUser(token);
    const eu = u.user?.id;
    if (!eu) return resposta({ erro: "Entre na sua conta." }, 401);
    const corpo = await req.json().catch(() => ({}));
    await fecharVencidas();

    if (corpo.acao === "iniciar") {
      const { data: p } = await admin().from("perfis").select("suspenso").eq("id", eu).maybeSingle();
      if (!p || p.suspenso) return resposta({ erro: "Sua conta não pode entrar ao vivo agora." }, 403);
      const { data: onde } = await admin().rpc("live_checkin_de", { p_usuario: eu });
      const lugar = (onde as { estabelecimento_id: string; nome: string }[] | null)?.[0];
      if (!lugar) return resposta({ erro: "Faça check-in para entrar ao vivo.", semCheckin: true }, 400);

      // Uma live por vez: encerra a anterior que tenha ficado aberta.
      const { data: abertas } = await admin()
        .from("lives")
        .update({ encerrada_em: new Date().toISOString(), encerrada_por: "pessoa" })
        .eq("usuario_id", eu)
        .is("encerrada_em", null)
        .select("stream_uid");
      await Promise.all((abertas ?? []).map((l) => apagarEntrada(l.stream_uid as string)));

      const entrada = await cloudflare("", {
        method: "POST",
        body: JSON.stringify({ meta: { name: `rovibes-${eu}`, lugar: lugar.estabelecimento_id }, recording: { mode: "off" } }),
      });
      const whip = entrada?.webRTC?.url as string | undefined;
      const whep = entrada?.webRTCPlayback?.url as string | undefined;
      if (!entrada?.uid || !whip || !whep) throw new Error("O serviço de transmissão não devolveu os endereços da live.");

      const termina = new Date(Date.now() + DURACAO_MIN * 60000).toISOString();
      const { data: live, error } = await admin()
        .from("lives")
        .insert({ usuario_id: eu, estabelecimento_id: lugar.estabelecimento_id, stream_uid: entrada.uid, whep_url: whep, termina_em: termina })
        .select("id, termina_em")
        .single();
      if (error) {
        await apagarEntrada(entrada.uid);
        throw new Error(/relation|does not exist/i.test(error.message) ? "Falta aplicar a atualização 074 do banco." : error.message);
      }
      return resposta({ id: live.id, whip, termina_em: live.termina_em, lugar: lugar.nome, estabelecimento_id: lugar.estabelecimento_id });
    }

    if (corpo.acao === "encerrar") {
      const id = String(corpo.id ?? "");
      const { data: live } = await admin().from("lives").select("id, usuario_id, stream_uid, encerrada_em").eq("id", id).maybeSingle();
      if (!live) return resposta({ erro: "Live não encontrada." }, 404);
      let por = "pessoa";
      if (live.usuario_id !== eu) {
        const { data: adm } = await admin().from("administradores").select("usuario_id").eq("usuario_id", eu).maybeSingle();
        if (!adm) return resposta({ erro: "Só quem está transmitindo ou a equipe RoVibes encerra a live." }, 403);
        por = "moderacao";
      }
      if (!live.encerrada_em) {
        await admin().from("lives").update({ encerrada_em: new Date().toISOString(), encerrada_por: por }).eq("id", id);
      }
      await apagarEntrada(live.stream_uid as string);
      return resposta({ ok: true });
    }

    return resposta({ erro: "Ação desconhecida." }, 400);
  } catch (e) {
    return resposta({ erro: e instanceof Error ? e.message : "Falha na live." }, 500);
  }
});
