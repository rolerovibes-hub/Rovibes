// Move as fotos e arquivos antigos (Supabase Storage, baldes públicos) para o R2 do Cloudflare
// e troca os endereços no banco.
// Modo "apagar": faz o "aplicar", copia também os arquivos privados (chat, ao-vivo, comprovantes)
// para p/<balde>/<nome> no R2 e, se tudo conferiu e o banco não aponta mais para o Supabase,
// APAGA todos os arquivos do Supabase Storage (nenhuma mídia fica lá).
//
// Modo "testar": copia para o R2, confere cada arquivo e só CONTA onde os endereços aparecem no banco.
// Modo "aplicar": faz o mesmo e troca os endereços no banco.
// Fotos viram 5 tamanhos em WebP (160 a 1280), como as fotos novas do App.
//
// Segredos (GitHub): SUPABASE_ACCESS_TOKEN, SUPABASE_PROJECT_REF, VITE_SUPABASE_URL, CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID.
// Repositório público: o registro mostra só contagens, nunca chaves, nomes de pessoas ou endereços completos.

import sharp from "sharp";

const MODO = (process.argv[2] || "testar").trim();
const { SUPABASE_ACCESS_TOKEN, SUPABASE_PROJECT_REF, VITE_SUPABASE_URL, CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID } = process.env;
const SUPA = (VITE_SUPABASE_URL || `https://${SUPABASE_PROJECT_REF}.supabase.co`).replace(/\/$/, "");
const MIDIA = "https://midia.rovibes.com.br";
const BALDE_R2 = "rovibes-midia";
const TAMANHOS = [160, 320, 640, 960, 1280];
const ZERO = "00000000-0000-0000-0000-000000000000";
const FINALIDADE = { estabelecimentos: "estabelecimento", avatares: "avatar", biblioteca: "biblioteca", musicas: "musica", gostos: "gosto" };
const EXT_OK = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/avif": "avif", "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/ogg": "ogg", "video/mp4": "mp4", "video/webm": "webm", "application/pdf": "pdf" };
const FOTO = new Set(["image/jpeg", "image/png", "image/webp", "image/avif"]);

async function sql(query) {
  for (let t = 1; t <= 4; t++) {
    const r = await fetch(`https://api.supabase.com/v1/projects/${SUPABASE_PROJECT_REF}/database/query`, {
      method: "POST",
      headers: { authorization: `Bearer ${SUPABASE_ACCESS_TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify({ query }),
    });
    if (r.ok) return r.json();
    const txt = await r.text();
    if (r.status >= 500 || r.status === 429) {
      await new Promise((ok) => setTimeout(ok, 3000 * t));
      continue;
    }
    throw new Error(`Banco respondeu ${r.status}: ${txt.slice(0, 300)}`);
  }
  throw new Error("Banco não respondeu.");
}

async function existe(chave) {
  const r = await fetch(`${MIDIA}/m/${chave}`, { method: "HEAD" });
  return r.ok;
}

async function guardar(chave, corpo, tipo) {
  if (await existe(chave)) return;
  for (let t = 1; t <= 4; t++) {
    const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/r2/buckets/${BALDE_R2}/objects/${chave}`, {
      method: "PUT",
      headers: { authorization: `Bearer ${CLOUDFLARE_API_TOKEN}`, "content-type": tipo },
      body: corpo,
    });
    if (r.ok) return;
    if (t === 4) throw new Error(`R2 respondeu ${r.status}: ${(await r.text()).slice(0, 200)}`);
    await new Promise((ok) => setTimeout(ok, 2000 * t));
  }
}

const reEscapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const sqlTexto = (s) => `'${s.replace(/'/g, "''")}'`;

// ------------------------------------------------------------------
console.log(`Modo: ${MODO}`);
const arquivos = await sql(`
  select o.bucket_id as balde, o.name as nome, o.id::text as id, coalesce(o.owner::text, '') as dono,
         coalesce(o.metadata->>'mimetype', '') as tipo, coalesce((o.metadata->>'size')::bigint, 0) as tamanho
    from storage.objects o join storage.buckets b on b.id = o.bucket_id
   where b.public and o.name not like '%.emptyFolderPlaceholder'`);
console.log(`Arquivos nos baldes públicos: ${arquivos.length} (${(arquivos.reduce((s, a) => s + Number(a.tamanho), 0) / 1048576).toFixed(1)} MB)`);

const mapa = [];
const pulados = {};
let feitos = 0;
const fila = [...arquivos];
async function trabalhar() {
  for (;;) {
    const a = fila.shift();
    if (!a) return;
    const tipo = a.tipo.toLowerCase();
    const ext = EXT_OK[tipo];
    const fin = FINALIDADE[a.balde];
    if (!ext || !fin) {
      pulados[tipo || "sem tipo"] = (pulados[tipo || "sem tipo"] ?? 0) + 1;
      continue;
    }
    const dono = /^[0-9a-f-]{36}$/.test(a.dono) ? a.dono : ZERO;
    const base = `u/${dono}/${fin}/${a.id}`;
    const antigo = `${SUPA}/storage/v1/object/public/${a.balde}/${a.nome.split("/").map(encodeURIComponent).join("/")}`;
    const antigoCru = `${SUPA}/storage/v1/object/public/${a.balde}/${a.nome}`;
    try {
      let novo;
      if (FOTO.has(tipo)) {
        if (!(await existe(`${base}/1280.webp`))) {
          const r = await fetch(antigo);
          if (!r.ok) throw new Error(`download ${r.status}`);
          const bruto = Buffer.from(await r.arrayBuffer());
          // As menores primeiro: a 1280 só existe quando as outras já estão lá (serve de "pronto").
          for (const t of TAMANHOS) {
            const img = await sharp(bruto, { failOn: "none" }).rotate().resize({ width: t, height: t, fit: "inside", withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
            await guardar(`${base}/${t}.webp`, img, "image/webp");
          }
        }
        novo = `${MIDIA}/m/${base}/1280.webp`;
      } else {
        const chave = `${base}/original.${ext}`;
        if (!(await existe(chave))) {
          const r = await fetch(antigo);
          if (!r.ok) throw new Error(`download ${r.status}`);
          await guardar(chave, Buffer.from(await r.arrayBuffer()), tipo);
        }
        novo = `${MIDIA}/m/${chave}`;
      }
      if (!(await existe(novo.slice(MIDIA.length + 3)))) throw new Error("não conferiu no R2");
      mapa.push([antigo, novo]);
      if (antigoCru !== antigo) mapa.push([antigoCru, novo]);
      feitos++;
      if (feitos % 25 === 0) console.log(`  ${feitos} prontos`);
    } catch (e) {
      pulados[`erro: ${String(e.message).slice(0, 60)}`] = (pulados[`erro: ${String(e.message).slice(0, 60)}`] ?? 0) + 1;
    }
  }
}
await Promise.all(Array.from({ length: 6 }, trabalhar));
console.log(`Copiados e conferidos no R2: ${feitos}`);
if (Object.keys(pulados).length) console.log("Não copiados (ficam no Supabase):", JSON.stringify(pulados));

// ------------------------------------------------------------------
// Onde os endereços antigos aparecem no banco
const colunas = await sql(`
  select c.table_name as tabela, c.column_name as coluna, c.data_type as tipo, c.udt_name as udt
    from information_schema.columns c join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
   where c.table_schema = 'public' and t.table_type = 'BASE TABLE'
     and (c.data_type in ('text', 'character varying', 'jsonb', 'json') or c.udt_name in ('_text', '_varchar'))`);
const prefixo = `${SUPA}/storage/v1/object/public/`;
const contagens = [];
for (let i = 0; i < colunas.length; i += 40) {
  const parte = colunas.slice(i, i + 40);
  const q = parte
    .map((c) => `select ${sqlTexto(c.tabela)} as tabela, ${sqlTexto(c.coluna)} as coluna, count(*)::int as n from public."${c.tabela}" where "${c.coluna}"::text like ${sqlTexto(`%${prefixo}%`)}`)
    .join(" union all ");
  for (const r of await sql(q)) if (r.n > 0) contagens.push(r);
}
console.log("Colunas com endereços do Supabase Storage:");
for (const c of contagens) console.log(`  ${c.tabela}.${c.coluna}: ${c.n}`);

if (MODO !== "aplicar" && MODO !== "apagar") {
  console.log("Modo testar: nada foi trocado no banco.");
  process.exit(0);
}

// ------------------------------------------------------------------
// Troca no banco (uma tabela de apoio + uma função temporária; tudo removido no fim)
await sql(`create table if not exists public._troca_midia (antigo text primary key, novo text not null, padrao text not null);
           revoke all on public._troca_midia from anon, authenticated; truncate public._troca_midia;`);
for (let i = 0; i < mapa.length; i += 200) {
  const valores = mapa
    .slice(i, i + 200)
    .map(([a, n]) => `(${sqlTexto(a)}, ${sqlTexto(n)}, ${sqlTexto(reEscapar(a) + "(\\?[^\"\\s,}\\]]*)?")})`)
    .join(", ");
  await sql(`insert into public._troca_midia (antigo, novo, padrao) values ${valores} on conflict (antigo) do nothing`);
}
await sql(`create or replace function public._trocar_midia(t text) returns text language plpgsql as $f$
  declare m record; begin
    if t is null or position('/storage/v1/object/public/' in t) = 0 then return t; end if;
    for m in select * from public._troca_midia where position(antigo in t) > 0 order by length(antigo) desc loop
      t := regexp_replace(t, m.padrao, m.novo, 'g');
    end loop;
    return t;
  end $f$;
  revoke all on function public._trocar_midia(text) from public, anon, authenticated;`);
let trocadas = 0;
for (const c of contagens) {
  const col = colunas.find((x) => x.tabela === c.tabela && x.coluna === c.coluna);
  const tipo = col.udt === "_text" ? "text[]" : col.udt === "_varchar" ? "varchar[]" : col.tipo === "character varying" ? "varchar" : col.tipo;
  const atualizar = `with t as (update public."${c.tabela}" set "${c.coluna}" = public._trocar_midia("${c.coluna}"::text)::${tipo}
                where "${c.coluna}"::text like ${sqlTexto(`%${prefixo}%`)} returning 1)
    select count(*)::int as n from t;`;
  // Sem disparar gatilhos (notificações, histórico) quando o banco permite.
  const r = await sql(`set session_replication_role = replica; ${atualizar}`).catch(() => sql(atualizar));
  const n = r?.[0]?.n ?? 0;
  trocadas += n;
  console.log(`  ${c.tabela}.${c.coluna}: ${n} linhas atualizadas`);
}
await sql(`drop function if exists public._trocar_midia(text); drop table if exists public._troca_midia;`);
console.log(`Pronto: ${trocadas} linhas atualizadas. Os arquivos continuam no Supabase como reserva.`);

if (MODO !== "apagar") process.exit(0);

// ------------------------------------------------------------------
// Arquivos privados + limpeza total do Supabase Storage
const chaves = await fetch(`https://api.supabase.com/v1/projects/${SUPABASE_PROJECT_REF}/api-keys?reveal=true`, { headers: { authorization: `Bearer ${SUPABASE_ACCESS_TOKEN}` } }).then((r) => r.json());
const SERVICO = (Array.isArray(chaves) ? chaves : []).find((k) => k.name === "service_role")?.api_key;
if (!SERVICO) throw new Error("Não consegui a chave de serviço do projeto.");
const H = { apikey: SERVICO, authorization: `Bearer ${SERVICO}` };

async function existeR2(chave) {
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/r2/buckets/${BALDE_R2}/objects/${chave}`, { headers: { authorization: `Bearer ${CLOUDFLARE_API_TOKEN}` } });
  return r.ok;
}

const privados = await sql(`
  select o.bucket_id as balde, o.name as nome, coalesce(o.metadata->>'mimetype', '') as tipo
    from storage.objects o join storage.buckets b on b.id = o.bucket_id
   where not b.public and o.name not like '%.emptyFolderPlaceholder'`);
console.log(`Arquivos privados: ${privados.length}`);
let errosPrivados = 0;
for (const a of privados) {
  const chave = `p/${a.balde}/${a.nome}`;
  try {
    if (!(await existeR2(chave))) {
      const r = await fetch(`${SUPA}/storage/v1/object/authenticated/${a.balde}/${a.nome.split("/").map(encodeURIComponent).join("/")}`, { headers: H });
      if (!r.ok) throw new Error(`download ${r.status}`);
      await guardar(chave, Buffer.from(await r.arrayBuffer()), a.tipo || "application/octet-stream");
    }
    if (!(await existeR2(chave))) throw new Error("não conferiu");
  } catch (e) {
    errosPrivados++;
    console.log(`  privado não copiado (${a.balde}): ${String(e.message).slice(0, 60)}`);
  }
}
console.log(`Privados copiados e conferidos: ${privados.length - errosPrivados}`);

const errosPublicos = Object.keys(pulados).filter((k) => k.startsWith("erro:")).length;
let restantes = 0;
for (let i = 0; i < colunas.length; i += 40) {
  const parte = colunas.slice(i, i + 40);
  const q = parte.map((c) => `select count(*)::int as n from public."${c.tabela}" where "${c.coluna}"::text like ${sqlTexto(`%${prefixo}%`)}`).join(" union all ");
  for (const r of await sql(q)) restantes += r.n;
}
console.log(`Endereços do Supabase Storage que sobraram no banco: ${restantes}`);
if (errosPublicos || errosPrivados) {
  console.log("Houve falhas na cópia: nada foi apagado. Rode de novo.");
  process.exit(1);
}

const todos = await sql(`select bucket_id as balde, name as nome from storage.objects`);
const porBalde = {};
for (const o of todos) (porBalde[o.balde] ??= []).push(o.nome);
let apagados = 0;
for (const [balde, nomes] of Object.entries(porBalde)) {
  for (let i = 0; i < nomes.length; i += 100) {
    const r = await fetch(`${SUPA}/storage/v1/object/${balde}`, { method: "DELETE", headers: { ...H, "content-type": "application/json" }, body: JSON.stringify({ prefixes: nomes.slice(i, i + 100) }) });
    if (!r.ok) throw new Error(`Apagar em ${balde}: ${r.status}`);
    apagados += ((await r.json()) ?? []).length;
  }
}
const sobrou = await sql(`select count(*)::int as n from storage.objects`);
console.log(`Apagados do Supabase Storage: ${apagados}. Arquivos que sobraram lá: ${sobrou[0].n}`);
