// Busca produtos reais (EAN, nome, foto) no Open Food Facts para montar a biblioteca de teste.
const termos = JSON.parse(process.argv[2]);
const saida = [];
for (const [categoria, termo] of termos) {
  const url = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(termo)}&search_simple=1&json=1&page_size=12&tagtype_0=countries&tag_contains_0=contains&tag_0=brazil&fields=code,product_name,product_name_pt,brands,quantity,image_front_url`;
  try {
    const r = await fetch(url, { headers: { "User-Agent": "DadosTesteBiblioteca/1.0" } });
    const j = await r.json();
    const p = (j.products ?? []).find((x) => /^\d{8,14}$/.test(x.code ?? "") && x.image_front_url && (x.product_name_pt || x.product_name));
    saida.push(p ? { categoria, termo, ean: p.code, nome: p.product_name_pt || p.product_name, marca: p.brands, quantidade: p.quantity, foto: p.image_front_url } : { categoria, termo, nada: true });
  } catch (e) {
    saida.push({ categoria, termo, erro: String(e) });
  }
  await new Promise((ok) => setTimeout(ok, 700));
}
console.log("RESULTADO_JSON=" + JSON.stringify(saida));
