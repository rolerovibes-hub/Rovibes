// Vídeos gravados pelo iPhone saíram "em pedaços" (MP4 fragmentado) e travam no Safari (som sem imagem, demora a começar).
// Este script reorganiza cada vídeo num MP4 comum (mesmos quadros e som, índice no começo), guarda com outro nome
// no R2 (o antigo fica intacto) e troca o endereço no banco.
// Modo "testar": só baixa, arruma e confere (nada é gravado). Modo "aplicar": grava e troca.
// Repositório público: o registro mostra só contagens.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { desfragmentarBytes } from "../src/lib/mp4Desfragmentar.ts";

const MODO = (process.argv[2] || "testar").trim();
const { SUPABASE_ACCESS_TOKEN, SUPABASE_PROJECT_REF, CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID } = process.env;
const MIDIA = "https://midia.rovibes.com.br/m/";
const BALDE_R2 = "rovibes-midia";

async function sql(query) {
  for (let t = 1; t <= 4; t++) {
    const r = await fetch(`https://api.supabase.com/v1/projects/${SUPABASE_PROJECT_REF}/database/query`, {
      method: "POST",
      headers: { authorization: `Bearer ${SUPABASE_ACCESS_TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({ query }),
    });
    if (r.ok) return r.json();
    if (r.status >= 500 || r.status === 429) {
      await new Promise((ok) => setTimeout(ok, 3000 * t));
      continue;
    }
    throw new Error(`Banco respondeu ${r.status}`);
  }
  throw new Error("Banco não respondeu.");
}

async function guardar(chave, corpo) {
  for (let t = 1; t <= 4; t++) {
    const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/r2/buckets/${BALDE_R2}/objects/${chave}`, {
      method: "PUT",
      headers: { authorization: `Bearer ${CLOUDFLARE_API_TOKEN}`, "content-type": "video/mp4" },
      body: corpo,
    });
    if (r.ok) return;
    if (t === 4) throw new Error(`R2 respondeu ${r.status}`);
    await new Promise((ok) => setTimeout(ok, 2000 * t));
  }
}

const temMoof = (b) => {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let i = 0; i + 8 <= b.length; ) {
    const n = d.getUint32(i);
    if (String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]) === "moof") return true;
    if (n < 8) return false;
    i += n;
  }
  return false;
};
const duracao = (f) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString().trim());

const linhas = [];
for (const tabela of ["publicacoes_pessoas", "stories_pessoas"]) {
  const r = await sql(`select '${tabela}' as tabela, id::text, video_url from public.${tabela} where video_url like '${MIDIA}%.mp4'`);
  linhas.push(...r);
}
const n = { total: linhas.length, fragmentados: 0, conferidos: 0, trocados: 0, falhas: 0 };
for (const l of linhas) {
  try {
    const r = await fetch(l.video_url);
    if (!r.ok) throw new Error(`baixar ${r.status}`);
    const b = new Uint8Array(await r.arrayBuffer());
    if (!temMoof(b)) continue;
    n.fragmentados++;
    const novo = desfragmentarBytes(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    if (!novo) throw new Error("não arrumou");
    writeFileSync("/tmp/a.mp4", b);
    writeFileSync("/tmp/b.mp4", novo);
    const erros = execFileSync("ffmpeg", ["-v", "error", "-i", "/tmp/b.mp4", "-f", "null", "-"], { stdio: ["ignore", "pipe", "pipe"] }).toString();
    if (erros.trim()) throw new Error("erro ao tocar");
    if (Math.abs(duracao("/tmp/a.mp4") - duracao("/tmp/b.mp4")) > 0.3) throw new Error("duração diferente");
    n.conferidos++;
    if (MODO !== "aplicar") continue;
    const chave = l.video_url.slice(MIDIA.length).replace(/\.mp4$/, "-r.mp4");
    await guardar(chave, novo);
    const conf = await fetch(MIDIA + chave, { method: "HEAD" });
    if (!conf.ok || Number(conf.headers.get("content-length")) !== novo.length) throw new Error("conferência no R2");
    await sql(`update public.${l.tabela} set video_url = '${MIDIA}${chave}' where id = '${l.id}' and video_url = '${l.video_url}'`);
    n.trocados++;
  } catch (e) {
    n.falhas++;
    console.log("falha:", String(e?.message || e).slice(0, 80));
  }
}
console.log(JSON.stringify(n));
if (n.falhas) process.exitCode = 1;
