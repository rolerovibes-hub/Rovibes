import { supabase } from "./supabase";
import { MIDIA_URL } from "./midias";

/**
 * Arquivos privados (fotos do chat, fotos do chat ao vivo, comprovantes de Pix) no Cloudflare R2.
 * Só quem tem permissão (conferida pelo banco) envia e abre. Nenhuma mídia fica no Supabase.
 * O caminho guardado no banco continua o mesmo (ex.: "<conversa>/<arquivo>.jpg").
 */
export type AreaPrivada = "chat" | "ao-vivo" | "comprovantes";

const endereco = (area: AreaPrivada, caminho: string) => `${MIDIA_URL}/p/${area}/${caminho.split("/").map(encodeURIComponent).join("/")}`;

async function token() {
  const { data } = await supabase.auth.getSession();
  const t = data.session?.access_token;
  if (!t) throw new Error("Entre no RoVibes de novo.");
  return t;
}

async function erroDe(r: Response) {
  const j = (await r.json().catch(() => null)) as { erro?: string } | null;
  return new Error(j?.erro ?? "Não foi possível concluir. Tente de novo.");
}

export async function enviarPrivado(area: AreaPrivada, caminho: string, arquivo: Blob, tipo: string) {
  let r: Response;
  try {
    r = await fetch(endereco(area, caminho), { method: "PUT", headers: { authorization: `Bearer ${await token()}`, "content-type": tipo }, body: arquivo });
  } catch {
    throw new Error("Sem conexão. Verifique a internet e tente de novo.");
  }
  if (!r.ok && r.status !== 409) throw await erroDe(r);
}

export async function apagarPrivado(area: AreaPrivada, caminho: string) {
  await fetch(endereco(area, caminho), { method: "DELETE", headers: { authorization: `Bearer ${await token()}` } }).catch(() => undefined);
}

/** Baixa o arquivo (com o login) e devolve o conteúdo. */
export async function baixarPrivado(area: AreaPrivada, caminho: string): Promise<Blob | null> {
  try {
    const r = await fetch(endereco(area, caminho), { headers: { authorization: `Bearer ${await token()}` } });
    return r.ok ? await r.blob() : null;
  } catch {
    return null;
  }
}

// Endereços locais (blob:) já baixados nesta sessão do app.
const locais = new Map<string, Promise<string | null>>();

/** Endereço para mostrar o arquivo na tela (fica guardado enquanto o app está aberto). */
export function linkPrivado(area: AreaPrivada, caminho: string): Promise<string | null> {
  const chave = `${area}/${caminho}`;
  let p = locais.get(chave);
  if (!p) {
    p = baixarPrivado(area, caminho).then((b) => (b ? URL.createObjectURL(b) : null));
    locais.set(chave, p);
    void p.then((u) => {
      if (!u) locais.delete(chave);
    });
  }
  return p;
}
