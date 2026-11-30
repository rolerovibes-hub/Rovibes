// Confere EANs no Open Food Facts (produto existe, nome e foto) para a biblioteca de teste.
// 1) Consulta direta por EAN (rápida). 2) Busca por marca, com pausa, para quem ficou sem resultado.
const { eans, marcas } = JSON.parse(process.argv[2]);
const pausa = (ms) => new Promise((ok) => setTimeout(ok, ms));
const UA = { "User-Agent": "DadosTesteBiblioteca/1.0", Accept: "application/json" };
const saida = [];

for (const [categoria, ean] of eans) {
  try {
    const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${ean}?fields=code,product_name,product_name_pt,brands,quantity,image_front_url`, { headers: UA });
    const t = await r.text();
    const j = t.startsWith("{") ? JSON.parse(t) : null;
    const p = j?.product;
    if (p && p.image_front_url && (p.product_name_pt || p.product_name)) {
      saida.push({ categoria, ean, nome: p.product_name_pt || p.product_name, marcas: p.brands, quantidade: p.quantity, foto: p.image_front_url });
    } else saida.push({ categoria, ean, nada: true, status: r.status });
  } catch (e) {
    saida.push({ categoria, ean, erro: String(e) });
  }
  await pausa(800);
}

for (const [categoria, marca] of marcas) {
  let achou = null;
  for (let tentativa = 0; tentativa < 2 && !achou; tentativa++) {
    try {
      const r = await fetch(`https://world.openfoodfacts.org/api/v2/search?brands_tags=${encodeURIComponent(marca)}&countries_tags_en=brazil&fields=code,product_name,product_name_pt,brands,quantity,image_front_url&page_size=40`, { headers: UA });
      const t = await r.text();
      if (!t.startsWith("{")) throw new Error(String(r.status));
      const ok = (JSON.parse(t).products ?? []).filter((x) => /^\d{8,14}$/.test(x.code ?? "") && x.image_front_url && (x.product_name_pt || x.product_name));
      achou = ok.slice(0, 2);
      if (!achou.length) achou = [];
    } catch {
      await pausa(30000);
    }
  }
  for (const x of achou ?? []) saida.push({ categoria, marca, ean: x.code, nome: x.product_name_pt || x.product_name, marcas: x.brands, quantidade: x.quantity, foto: x.image_front_url });
  if (!achou?.length) saida.push({ categoria, marca, nada: true });
  await pausa(12000);
}
console.log("RESULTADO_JSON=" + JSON.stringify(saida));
