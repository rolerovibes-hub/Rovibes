-- Base de produtos de TESTE: entra na Biblioteca RoVibes (aprovado) e nos produtos do "Bar do Primo".
-- EANs e fotos conferidos no Open Food Facts (fotos com licença livre, servidas pelo próprio Open Food Facts).
-- Pode rodar de novo: não duplica.

with novos(ean, nome, descricao, marca, grupo, categoria, foto_url) as (values
  ('78936683',      'Cerveja Heineken Long Neck 330ml',          'Cerveja puro malte lager, garrafa long neck de 330 ml.', 'Heineken', 'Bebidas', 'Cervejas', 'https://images.openfoodfacts.org/images/products/000/007/893/6683/front_pt.28.400.jpg'),
  ('7891149101900', 'Cerveja Stella Artois Long Neck 275ml',     'Cerveja puro malte premium lager, long neck de 275 ml.', 'Stella Artois', 'Bebidas', 'Cervejas', 'https://images.openfoodfacts.org/images/products/789/114/910/1900/front_en.3.400.jpg'),
  ('7501064191398', 'Cerveja Corona Extra Long Neck',            'Cerveja mexicana pilsen, long neck. Servir com limão.', 'Corona', 'Bebidas', 'Cervejas', 'https://images.openfoodfacts.org/images/products/750/106/419/1398/front_es.3.400.jpg'),
  ('7891149103102', 'Cerveja Skol Pilsen Lata 269ml',            'Cerveja pilsen, lata de 269 ml.', 'Skol', 'Bebidas', 'Cervejas', 'https://images.openfoodfacts.org/images/products/789/114/910/3102/front_fr.3.400.jpg'),
  ('7894900010015', 'Refrigerante Coca-Cola Lata 350ml',         'Refrigerante de cola, lata de 350 ml.', 'Coca-Cola', 'Bebidas', 'Refrigerantes', 'https://images.openfoodfacts.org/images/products/789/490/001/0015/front_pt.54.400.jpg'),
  ('7894900701517', 'Refrigerante Coca-Cola Zero Açúcar 2L',     'Refrigerante de cola sem açúcar, garrafa de 2 litros.', 'Coca-Cola', 'Bebidas', 'Refrigerantes', 'https://images.openfoodfacts.org/images/products/789/490/070/1517/front_pt.38.400.jpg'),
  ('7894900031515', 'Refrigerante Fanta Laranja 2L',             'Refrigerante sabor laranja, garrafa de 2 litros.', 'Fanta', 'Bebidas', 'Refrigerantes', 'https://images.openfoodfacts.org/images/products/789/490/003/1515/front_en.7.400.jpg'),
  ('7891991000833', 'Refrigerante Soda Limonada Antarctica Lata 350ml', 'Refrigerante sabor limão, lata de 350 ml.', 'Antarctica', 'Bebidas', 'Refrigerantes', 'https://images.openfoodfacts.org/images/products/789/199/100/0833/front_pt.20.400.jpg'),
  ('7892840812737', 'Bebida H2OH! Citrus 500ml',                 'Bebida levemente gaseificada sabor citrus, garrafa de 500 ml.', 'H2OH!', 'Bebidas', 'Sucos e águas saborizadas', 'https://images.openfoodfacts.org/images/products/789/284/081/2737/front_pt.5.400.jpg'),
  ('7894900593709', 'Refresco Del Valle Kapo Uva 200ml',         'Refresco sabor uva, caixinha de 200 ml.', 'Del Valle', 'Bebidas', 'Sucos e águas saborizadas', 'https://images.openfoodfacts.org/images/products/789/490/059/3709/front_pt.9.400.jpg'),
  ('7891141025631', 'Suco de Uva Tinto Integral Aurora',         'Suco de uva integral, sem adição de açúcar.', 'Aurora', 'Bebidas', 'Sucos e águas saborizadas', 'https://images.openfoodfacts.org/images/products/789/114/102/5631/front_en.3.400.jpg'),
  ('90162602',      'Energético Red Bull 250ml',                 'Bebida energética, lata de 250 ml.', 'Red Bull', 'Bebidas', 'Energéticos', 'https://images.openfoodfacts.org/images/products/000/009/016/2602/front_en.151.400.jpg'),
  ('90162800',      'Energético Red Bull Sugarfree 250ml',       'Bebida energética sem açúcar, lata de 250 ml.', 'Red Bull', 'Bebidas', 'Energéticos', 'https://images.openfoodfacts.org/images/products/000/009/016/2800/front_en.269.400.jpg'),
  ('4067700013002', 'Licor Jägermeister 1L',                     'Licor de ervas alemão, garrafa de 1 litro. Servido em dose gelada.', 'Jägermeister', 'Bebidas', 'Destilados', 'https://images.openfoodfacts.org/images/products/406/770/001/3002/front_fr.3.400.jpg'),
  ('7896383700698', 'Cachaça Ypióca Castanheira',                'Cachaça envelhecida em tonéis de castanheira.', 'Ypióca', 'Bebidas', 'Destilados', 'https://images.openfoodfacts.org/images/products/789/638/370/0698/front_en.9.400.jpg'),
  ('0818844021507', 'Drink Pronto Jose Cuervo Playa Mar Black Cherry 355ml', 'Bebida mista pronta à base de tequila, sabor black cherry, lata de 355 ml.', 'Jose Cuervo', 'Bebidas', 'Drinks prontos', 'https://images.openfoodfacts.org/images/products/081/884/402/1507/front_es.3.400.jpg'),
  ('7804320559001', 'Vinho Tinto Frontera Cabernet Sauvignon 750ml', 'Vinho tinto chileno Cabernet Sauvignon, garrafa de 750 ml.', 'Frontera', 'Bebidas', 'Vinhos', 'https://images.openfoodfacts.org/images/products/780/432/055/9001/front_en.3.400.jpg'),
  ('7622210575999', 'Chocolate Bis Branco 100,8g',               'Wafer coberto com chocolate branco, caixa de 100,8 g.', 'Lacta', 'Mercearia', 'Doces', 'https://images.openfoodfacts.org/images/products/762/221/057/5999/front_pt.14.400.jpg'),
  ('7895800304235', 'Chiclete Trident Canela',                   'Goma de mascar sem açúcar sabor canela.', 'Trident', 'Mercearia', 'Doces', 'https://images.openfoodfacts.org/images/products/789/580/030/4235/front_pt.13.400.jpg')
),
entrou as (
  insert into public.biblioteca_produtos (ean, nome, descricao, marca, grupo, categoria, foto_url, unidade, industrializado, situacao, aprovado_em)
  select n.ean, n.nome, n.descricao, n.marca, n.grupo, n.categoria, n.foto_url, 'un', true, 'aprovado', now()
    from novos n
   where not exists (select 1 from public.biblioteca_produtos b where b.ean = n.ean and b.situacao in ('aprovado', 'pendente'))
  returning id
)
select count(*) as produtos_novos_na_biblioteca from entrou;

-- Liga os produtos da biblioteca ao Bar do Primo (aparecem em Produtos e ao montar o cardápio).
with estab as (
  select id from public.estabelecimentos where nome ilike '%bar do primo%' order by criado_em limit 1
),
lig as (
  insert into public.estoque_produtos (estabelecimento_id, biblioteca_id, nome, ean, marca, grupo, categoria, foto_url, descricao, unidade)
  select e.id, b.id, b.nome, b.ean, b.marca, b.grupo, b.categoria, b.foto_url, b.descricao, b.unidade
    from estab e
    join public.biblioteca_produtos b on b.situacao = 'aprovado' and b.foto_url like 'https://images.openfoodfacts.org/%'
   where not exists (select 1 from public.estoque_produtos p where p.estabelecimento_id = e.id and (p.biblioteca_id = b.id or p.ean = b.ean or lower(p.nome) = lower(b.nome)))
  returning 1
)
select coalesce((select nome from public.estabelecimentos where id = (select id from estab)), 'NÃO ACHEI O BAR DO PRIMO') as estabelecimento,
       (select count(*) from lig) as produtos_ligados_ao_bar;
