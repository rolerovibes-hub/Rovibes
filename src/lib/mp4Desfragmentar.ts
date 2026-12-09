/**
 * Vídeo gravado pelo iPhone (MediaRecorder) sai "em pedaços" (MP4 fragmentado: moof/mdat repetidos e índice vazio).
 * O Safari toca mal esse formato pela internet: o som anda e a imagem fica parada, e demora para começar.
 * Aqui o arquivo é reorganizado num MP4 comum, com o índice completo no começo (como o "faststart"),
 * sem regravar nada: os mesmos quadros e o mesmo som, só arrumados. Se algo não bater, devolve o original.
 */

type Caixa = { tipo: string; ini: number; fim: number; corpo: number };

function caixas(d: DataView, ini: number, fim: number): Caixa[] {
  const out: Caixa[] = [];
  let i = ini;
  while (i + 8 <= fim) {
    let tam = d.getUint32(i);
    const tipo = String.fromCharCode(d.getUint8(i + 4), d.getUint8(i + 5), d.getUint8(i + 6), d.getUint8(i + 7));
    let corpo = i + 8;
    if (tam === 1) {
      tam = Number(d.getBigUint64(i + 8));
      corpo = i + 16;
    } else if (tam === 0) tam = fim - i;
    if (tam < 8 || i + tam > fim) break;
    out.push({ tipo, ini: i, fim: i + tam, corpo });
    i += tam;
  }
  return out;
}
const achar = (d: DataView, c: Caixa, tipo: string) => caixas(d, c.corpo, c.fim).find((b) => b.tipo === tipo);

type Amostra = { pos: number; tam: number; dur: number; cto: number; chave: boolean };
type Faixa = {
  id: number;
  trak: Caixa;
  escala: number;
  video: boolean;
  padrao: { dur: number; tam: number; flags: number };
  amostras: Amostra[];
};

const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
function caixa(tipo: string, ...partes: (number[] | Uint8Array)[]): Uint8Array {
  const tam = 8 + partes.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(tam);
  out.set(u32(tam), 0);
  for (let k = 0; k < 4; k++) out[4 + k] = tipo.charCodeAt(k);
  let o = 8;
  for (const p of partes) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
const cheia = (tipo: string, versao: number, flags: number, ...partes: (number[] | Uint8Array)[]) =>
  caixa(tipo, [versao, (flags >> 16) & 255, (flags >> 8) & 255, flags & 255], ...partes);

/** Reorganiza o MP4 fragmentado em bytes; devolve null se não for fragmentado ou se algo não bater. */
export function desfragmentarBytes(buf: ArrayBuffer): Uint8Array | null {
  const d = new DataView(buf);
  const bytes = new Uint8Array(buf);
  const topo = caixas(d, 0, buf.byteLength);
  const ftyp = topo.find((c) => c.tipo === "ftyp");
  const moov = topo.find((c) => c.tipo === "moov");
  if (!ftyp || !moov || !topo.some((c) => c.tipo === "moof")) return null;

  // Faixas (vídeo e som) e seus valores padrão.
  const faixas = new Map<number, Faixa>();
  for (const trak of caixas(d, moov.corpo, moov.fim).filter((c) => c.tipo === "trak")) {
    const tkhd = achar(d, trak, "tkhd");
    const mdia = achar(d, trak, "mdia");
    if (!tkhd || !mdia) return null;
    const id = d.getUint32(tkhd.corpo + (d.getUint8(tkhd.corpo) === 1 ? 20 : 12));
    const mdhd = achar(d, mdia, "mdhd");
    const hdlr = achar(d, mdia, "hdlr");
    if (!mdhd || !hdlr) return null;
    const escala = d.getUint32(mdhd.corpo + (d.getUint8(mdhd.corpo) === 1 ? 20 : 12));
    const tipoH = String.fromCharCode(...bytes.subarray(hdlr.corpo + 8, hdlr.corpo + 12));
    faixas.set(id, { id, trak, escala, video: tipoH === "vide", padrao: { dur: 0, tam: 0, flags: 0 }, amostras: [] });
  }
  const mvex = achar(d, moov, "mvex");
  if (mvex)
    for (const trex of caixas(d, mvex.corpo, mvex.fim).filter((c) => c.tipo === "trex")) {
      const f = faixas.get(d.getUint32(trex.corpo + 4));
      if (f) f.padrao = { dur: d.getUint32(trex.corpo + 12), tam: d.getUint32(trex.corpo + 16), flags: d.getUint32(trex.corpo + 20) };
    }

  // Amostras de cada pedaço (moof).
  for (const moof of topo.filter((c) => c.tipo === "moof")) {
    for (const traf of caixas(d, moof.corpo, moof.fim).filter((c) => c.tipo === "traf")) {
      const tfhd = achar(d, traf, "tfhd");
      if (!tfhd) return null;
      const fl = d.getUint32(tfhd.corpo) & 0xffffff;
      let o = tfhd.corpo + 4;
      const f = faixas.get(d.getUint32(o));
      if (!f) return null;
      o += 4;
      let base = moof.ini;
      if (fl & 0x1) {
        base = Number(d.getBigUint64(o));
        o += 8;
      }
      if (fl & 0x2) o += 4;
      let pDur = f.padrao.dur,
        pTam = f.padrao.tam,
        pFlags = f.padrao.flags;
      if (fl & 0x8) (pDur = d.getUint32(o)), (o += 4);
      if (fl & 0x10) (pTam = d.getUint32(o)), (o += 4);
      if (fl & 0x20) (pFlags = d.getUint32(o)), (o += 4);
      let pos = base;
      for (const trun of caixas(d, traf.corpo, traf.fim).filter((c) => c.tipo === "trun")) {
        const versao = d.getUint8(trun.corpo);
        const tf = d.getUint32(trun.corpo) & 0xffffff;
        let q = trun.corpo + 4;
        const n = d.getUint32(q);
        q += 4;
        if (tf & 0x1) (pos = base + d.getInt32(q)), (q += 4);
        let primeiras: number | null = null;
        if (tf & 0x4) (primeiras = d.getUint32(q)), (q += 4);
        for (let k = 0; k < n; k++) {
          let dur = pDur,
            tam = pTam,
            flags = k === 0 && primeiras != null ? primeiras : pFlags,
            cto = 0;
          if (tf & 0x100) (dur = d.getUint32(q)), (q += 4);
          if (tf & 0x200) (tam = d.getUint32(q)), (q += 4);
          if (tf & 0x400) (flags = d.getUint32(q)), (q += 4);
          if (tf & 0x800) (cto = versao === 0 ? d.getUint32(q) : d.getInt32(q)), (q += 4);
          if (pos + tam > buf.byteLength || tam <= 0) return null;
          f.amostras.push({ pos, tam, dur, cto, chave: !(flags & 0x10000) });
          pos += tam;
        }
      }
    }
  }
  const lista = [...faixas.values()].filter((f) => f.amostras.length);
  if (!lista.length) return null;

  // Ordem no arquivo novo: a mesma do original (som e imagem já vêm intercalados).
  const todas = lista.flatMap((f) => f.amostras.map((a) => ({ a, f }))).sort((x, y) => x.a.pos - y.a.pos);
  const totalDados = todas.reduce((s, x) => s + x.a.tam, 0);

  const mvhd = achar(d, moov, "mvhd");
  if (!mvhd) return null;
  const escalaFilme = d.getUint32(mvhd.corpo + (d.getUint8(mvhd.corpo) === 1 ? 20 : 12));
  const durFaixa = (f: Faixa) => f.amostras.reduce((s, a) => s + a.dur, 0);
  const durFilme = (f: Faixa) => Math.round((durFaixa(f) / f.escala) * escalaFilme);

  // Monta o índice (stbl) de uma faixa; as posições (stco) são preenchidas depois.
  const stbl = (f: Faixa, stsd: Uint8Array, posicoes: number[]) => {
    const stts: number[] = [];
    let ent = 0;
    for (let k = 0; k < f.amostras.length; ) {
      let j = k;
      while (j < f.amostras.length && f.amostras[j].dur === f.amostras[k].dur) j++;
      stts.push(...u32(j - k), ...u32(f.amostras[k].dur));
      ent++;
      k = j;
    }
    const partes = [stsd, cheia("stts", 0, 0, u32(ent), stts)];
    if (f.amostras.some((a) => a.cto !== 0)) {
      const ctts: number[] = [];
      let n = 0;
      for (let k = 0; k < f.amostras.length; ) {
        let j = k;
        while (j < f.amostras.length && f.amostras[j].cto === f.amostras[k].cto) j++;
        ctts.push(...u32(j - k), ...u32(f.amostras[k].cto));
        n++;
        k = j;
      }
      partes.push(cheia("ctts", f.amostras.some((a) => a.cto < 0) ? 1 : 0, 0, u32(n), ctts));
    }
    if (f.video && f.amostras.some((a) => !a.chave)) {
      const chaves = f.amostras.flatMap((a, k) => (a.chave ? [k + 1] : []));
      partes.push(cheia("stss", 0, 0, u32(chaves.length), chaves.flatMap(u32)));
    }
    partes.push(cheia("stsz", 0, 0, u32(0), u32(f.amostras.length), f.amostras.flatMap((a) => u32(a.tam))));
    partes.push(cheia("stsc", 0, 0, u32(1), u32(1), u32(1), u32(1)));
    partes.push(cheia("stco", 0, 0, u32(posicoes.length), posicoes.flatMap(u32)));
    return caixa("stbl", ...partes);
  };

  // Copia uma caixa trocando a duração (mvhd/tkhd/mdhd) num campo de versão 0 ou 1.
  const comDuracao = (c: Caixa, offV0: number, offV1: number, valor: number) => {
    const copia = bytes.slice(c.ini, c.fim);
    const dv = new DataView(copia.buffer);
    const v1 = d.getUint8(c.corpo) === 1;
    const off = c.corpo - c.ini + (v1 ? offV1 : offV0);
    if (v1) dv.setBigUint64(off, BigInt(valor));
    else dv.setUint32(off, Math.min(valor, 0xffffffff));
    return copia;
  };

  const montarMoov = (posicoes: Map<number, number[]>) => {
    const traks = lista.map((f) => {
      const mdia = achar(d, f.trak, "mdia")!;
      const minf = achar(d, mdia, "minf");
      const stblVelho = minf && achar(d, minf, "stbl");
      const stsd = stblVelho && achar(d, stblVelho, "stsd");
      if (!minf || !stblVelho || !stsd) throw new Error("sem stsd");
      const minfNovo = caixa(
        "minf",
        ...caixas(d, minf.corpo, minf.fim).map((c) => (c.tipo === "stbl" ? stbl(f, bytes.slice(stsd.ini, stsd.fim), posicoes.get(f.id) ?? []) : bytes.slice(c.ini, c.fim))),
      );
      const mdiaNovo = caixa(
        "mdia",
        ...caixas(d, mdia.corpo, mdia.fim).map((c) => (c.tipo === "minf" ? minfNovo : c.tipo === "mdhd" ? comDuracao(c, 16, 24, durFaixa(f)) : bytes.slice(c.ini, c.fim))),
      );
      return caixa(
        "trak",
        ...caixas(d, f.trak.corpo, f.trak.fim)
          .filter((c) => c.tipo !== "edts") // a lista de edição do gravador costuma vir vazia
          .map((c) => (c.tipo === "mdia" ? mdiaNovo : c.tipo === "tkhd" ? comDuracao(c, 20, 28, durFilme(f)) : bytes.slice(c.ini, c.fim))),
      );
    });
    const outras = caixas(d, moov.corpo, moov.fim)
      .filter((c) => c.tipo !== "trak" && c.tipo !== "mvex")
      .map((c) => (c.tipo === "mvhd" ? comDuracao(c, 16, 24, Math.max(...lista.map(durFilme))) : bytes.slice(c.ini, c.fim)));
    return caixa("moov", ...outras, ...traks);
  };

  // 1º: tamanho do moov (as posições não mudam o tamanho). 2º: posições reais.
  const vazio = new Map(lista.map((f) => [f.id, f.amostras.map(() => 0)]));
  const tamMoov = montarMoov(vazio).length;
  const ftypBytes = bytes.slice(ftyp.ini, ftyp.fim);
  const inicioDados = ftypBytes.length + tamMoov + 8;
  if (inicioDados + totalDados > 0xffffffff) return null;
  const posicoes = new Map(lista.map((f) => [f.id, [] as number[]]));
  let p = inicioDados;
  const nas = new Map<Amostra, number>();
  for (const { a } of todas) {
    nas.set(a, p);
    p += a.tam;
  }
  for (const f of lista) posicoes.set(f.id, f.amostras.map((a) => nas.get(a)!));
  const moovNovo = montarMoov(posicoes);
  if (moovNovo.length !== tamMoov) return null;

  const out = new Uint8Array(inicioDados + totalDados);
  out.set(ftypBytes, 0);
  out.set(moovNovo, ftypBytes.length);
  out.set(u32(8 + totalDados), ftypBytes.length + tamMoov);
  out.set([0x6d, 0x64, 0x61, 0x74], ftypBytes.length + tamMoov + 4);
  let o = inicioDados;
  for (const { a } of todas) {
    out.set(bytes.subarray(a.pos, a.pos + a.tam), o);
    o += a.tam;
  }
  return out;
}

/** Versão para arquivos (Blob): devolve o mesmo arquivo se não precisar ou se não der para arrumar. */
export async function desfragmentarMp4(arquivo: Blob): Promise<Blob> {
  try {
    const novo = desfragmentarBytes(await arquivo.arrayBuffer());
    return novo ? new Blob([novo as Uint8Array<ArrayBuffer>], { type: "video/mp4" }) : arquivo;
  } catch {
    return arquivo;
  }
}
