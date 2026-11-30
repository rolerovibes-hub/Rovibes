// Busca produtos reais (EAN, nome, foto) no Open Food Facts para montar a biblioteca de teste.
// Usa a busca por marca (API v2) com pausa entre pedidos (limite de buscas do Open Food Facts).
const termos = JSON.parse(process.argv[2]);
const saida = [];
for (const [categoria, marca, filtro] of termos) {
  const url = `https://world.openfoodfacts.org/api/v2/search?brands_tags=${encodeURIComponent(marca)}&countries_tags_en=brazil&fields=code,product_name,product_name_pt,brands,quantity,image_front_url&page_size=40`;
  let achou = null;
  for (let tentativa = 0; tentativa < 3 && !achou; tentativa++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": "DadosTesteBiblioteca/1.0", Accept: "application/json" } });
      const t = await r.text();
      if (!t.startsWith("{")) throw new Error(`resposta ${r.status}`);
      const j = JSON.parse(t);
      const re = filtro ? new RegExp(filtro, "i") : null;
      const ok = (j.products ?? []).filter((x) => /^\d{8,14}$/.test(x.code ?? "") && x.image_front_url && (x.product_name_pt || x.product_name));
      achou = ok.find((x) => !re || re.test(`${x.product_name_pt ?? ""} ${x.product_name ?? ""}`)) ?? ok[0] ?? false;
    } catch (e) {
      await new Promise((ok) => setTimeout(ok, 20000));
    }
  }
  saida.push(achou ? { categoria, marca, ean: achou.code, nome: achou.product_name_pt || achou.product_name, marcas: achou.brands, quantidade: achou.quantity, foto: achou.image_front_url } : { categoria, marca, nada: true });
  await new Promise((ok) => setTimeout(ok, 7000));
}
console.log("RESULTADO_JSON=" + JSON.stringify(saida));
