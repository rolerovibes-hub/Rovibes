/**
 * RoVibes · serviço de vídeo das lives (Cloudflare Worker + Cloudflare Realtime SFU)
 *
 *   POST /transmitir/<live>            quem transmite manda a oferta WebRTC; recebe a resposta
 *   POST /assistir/<live>              quem assiste pede o vídeo; recebe a oferta do servidor
 *   PUT  /assistir/<live>/<sessao>     quem assiste devolve a resposta e o vídeo começa
 *   GET  /saude                        verificação simples
 *
 * Tudo exige o login do RoVibes. Quem pode transmitir ou assistir é decidido pelo banco (atualização 074),
 * chamado com o próprio login da pessoa: registrar_sessao_live e sessao_da_live.
 * Segredos: REALTIME_TOKEN. Variáveis: REALTIME_APP_ID, SUPABASE_URL, SUPABASE_ANON_KEY, ORIGENS.
 */

const ID = /^[0-9a-f-]{36}$/;
const SESSAO = /^[0-9a-zA-Z_-]{8,100}$/;

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const cors = cabecalhosCors(req, env);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    try {
      if (url.pathname === "/saude") return json({ ok: true, servico: "rovibes-lives", configurado: !!(env.REALTIME_APP_ID && env.REALTIME_TOKEN) }, 200, cors);
      if (!env.REALTIME_APP_ID || !env.REALTIME_TOKEN) return json({ erro: "As lives ainda não foram ligadas (falta a chave do Cloudflare Realtime)." }, 503, cors);

      const [, acao, live, sessao] = url.pathname.split("/");
      if (!ID.test(live || "")) return json({ erro: "Live inválida." }, 400, cors);
      const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      if (!token || token.split(".").length !== 3) return json({ erro: "Entre no RoVibes." }, 401, cors);
      const sfu = clienteSfu(env);

      // Quem transmite: publica áudio e vídeo numa sessão nova e registra a sessão na live (só o dono consegue).
      if (acao === "transmitir" && req.method === "POST") {
        const corpo = await req.json();
        const faixas = Array.isArray(corpo?.faixas) ? corpo.faixas.filter((f) => f && typeof f.mid === "string" && (f.tipo === "video" || f.tipo === "audio")).slice(0, 2) : [];
        if (typeof corpo?.sdp !== "string" || !faixas.length) return json({ erro: "Pedido de transmissão incompleto." }, 400, cors);
        const id = await sfu.novaSessao();
        const r = await sfu.novasFaixas(id, {
          sessionDescription: { type: "offer", sdp: corpo.sdp },
          tracks: faixas.map((f) => ({ location: "local", mid: f.mid, trackName: f.tipo })),
        });
        if (r.sessionDescription?.type !== "answer") return json({ erro: "O serviço de vídeo não aceitou a transmissão." }, 502, cors);
        const ok = await banco(env, token, "registrar_sessao_live", { p_id: live, p_sessao: id });
        if (ok !== true) return json({ erro: "Esta live não é sua ou já terminou." }, 403, cors);
        return json({ sdp: r.sessionDescription.sdp }, 200, cors);
      }

      // Quem assiste: o banco diz de qual sessão puxar (e se a pessoa pode ver). O servidor manda a oferta.
      if (acao === "assistir" && req.method === "POST" && !sessao) {
        const origem = await banco(env, token, "sessao_da_live", { p_id: live });
        if (typeof origem !== "string" || !origem) return json({ erro: "Esta live não está disponível." }, 404, cors);
        const id = await sfu.novaSessao();
        const r = await sfu.novasFaixas(id, {
          tracks: [
            { location: "remote", sessionId: origem, trackName: "video" },
            { location: "remote", sessionId: origem, trackName: "audio" },
          ],
        });
        if (!r.sessionDescription?.sdp) return json({ erro: "A live ainda está começando. Tente de novo em instantes." }, 409, cors);
        return json({ sessao: id, sdp: r.sessionDescription.sdp, tipo: r.sessionDescription.type }, 200, cors);
      }

      // Quem assiste devolve a resposta.
      if (acao === "assistir" && req.method === "PUT" && sessao) {
        if (!SESSAO.test(sessao)) return json({ erro: "Sessão inválida." }, 400, cors);
        const corpo = await req.json();
        if (typeof corpo?.sdp !== "string") return json({ erro: "Resposta incompleta." }, 400, cors);
        await sfu.renegociar(sessao, { type: "answer", sdp: corpo.sdp });
        return json({ ok: true }, 200, cors);
      }

      return json({ erro: "Endereço desconhecido." }, 404, cors);
    } catch (e) {
      return json({ erro: "Falha no serviço de vídeo.", detalhe: String(e?.message || e).slice(0, 200) }, 500, cors);
    }
  },
};

function clienteSfu(env) {
  const base = `https://rtc.live.cloudflare.com/v1/apps/${encodeURIComponent(env.REALTIME_APP_ID)}`;
  const chamar = async (caminho, metodo, corpo) => {
    const r = await fetch(base + caminho, {
      method: metodo,
      headers: { authorization: `Bearer ${env.REALTIME_TOKEN}`, "content-type": "application/json" },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
    const dados = await r.json().catch(() => ({}));
    if (!r.ok || dados?.errorCode) throw new Error(`Realtime ${r.status} ${dados?.errorCode || ""} ${dados?.errorDescription || ""}`.trim());
    return dados;
  };
  return {
    novaSessao: async () => (await chamar("/sessions/new", "POST")).sessionId,
    novasFaixas: (sessao, corpo) => chamar(`/sessions/${encodeURIComponent(sessao)}/tracks/new`, "POST", corpo),
    renegociar: (sessao, descricao) => chamar(`/sessions/${encodeURIComponent(sessao)}/renegotiate`, "PUT", { sessionDescription: descricao }),
  };
}

/** Chama uma função do banco com o login da própria pessoa (as regras de quem pode ficam no banco). */
async function banco(env, token, funcao, args) {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${funcao}`, {
    method: "POST",
    headers: { apikey: env.SUPABASE_ANON_KEY, authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(args),
  });
  if (!r.ok) return null;
  return r.json().catch(() => null);
}

function cabecalhosCors(req, env) {
  const origem = req.headers.get("origin") || "";
  const permitidas = (env.ORIGENS || "").split(",").map((s) => s.trim());
  const ok = permitidas.includes(origem) || /^https:\/\/rovibes[a-z0-9-]*\.vercel\.app$/.test(origem);
  return {
    "access-control-allow-origin": ok ? origem : permitidas[0] || "*",
    "access-control-allow-methods": "GET, POST, PUT, OPTIONS",
    "access-control-allow-headers": "authorization, content-type",
    "access-control-max-age": "86400",
    vary: "origin",
  };
}

function json(dados, status, cors) {
  return new Response(JSON.stringify(dados), { status, headers: { ...cors, "content-type": "application/json; charset=utf-8" } });
}
