-- 068: corrige "Algum produto escolhido não está no cardápio" ao criar promoção nova.

create or replace function public.salvar_promocao_cardapio(p_estab uuid, p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := nullif(p->>'id', '')::uuid; v_mod text := p->>'modalidade'; v_prom public.promocoes;
  v_cat uuid; v_item uuid; v_lugar text; u uuid; x jsonb;
begin
  if not public.pode_usar(p_estab, 'G5003') then raise exception 'Sem acesso para gerenciar promoções.'; end if;
  if v_mod not in ('preco', 'combo', 'leve_pague') then raise exception 'Tipo de promoção inválido.'; end if;
  if length(btrim(coalesce(p->>'titulo', ''))) < 2 then raise exception 'Dê um nome para a promoção.'; end if;
  if jsonb_array_length(coalesce(p->'itens', '[]'::jsonb)) = 0 then raise exception 'Escolha pelo menos um produto do cardápio.'; end if;
  if v_mod = 'combo' and coalesce((p->>'preco_combo')::numeric, -1) < 0 then raise exception 'Informe o preço do combo.'; end if;
  if v_mod = 'leve_pague' and not (coalesce((p->>'leve')::int, 0) > coalesce((p->>'pague')::int, 0) and coalesce((p->>'pague')::int, 0) >= 1) then
    raise exception 'Em "leve X, pague Y", X precisa ser maior que Y.';
  end if;
  if (p->>'hora_inicio') is not null and (p->>'hora_fim') is null or (p->>'hora_inicio') is null and (p->>'hora_fim') is not null then
    raise exception 'Informe as duas horas (das / até) ou deixe as duas em branco.';
  end if;
  -- os itens precisam ser do cardápio deste lugar (e não podem ser outro combo)
  for x in select * from jsonb_array_elements(p->'itens') loop
    if not exists (select 1 from public.cardapio_itens c where c.id = (x->>'item_id')::uuid and c.estabelecimento_id = p_estab and c.promocao_id is null) then
      raise exception 'Algum produto escolhido não está no cardápio.';
    end if;
    if v_mod = 'preco' and (x->>'preco') is null then raise exception 'Informe o preço promocional de cada produto.'; end if;
  end loop;

  if v_id is null then
    insert into public.promocoes (estabelecimento_id, titulo, tipo, valor, modalidade) values (p_estab, btrim(p->>'titulo'), 'valor', null, v_mod)
    returning id into v_id;
  elsif not exists (select 1 from public.promocoes where id = v_id and estabelecimento_id = p_estab) then
    raise exception 'Promoção não encontrada.';
  end if;

  update public.promocoes set
    modalidade = v_mod,
    titulo = left(btrim(p->>'titulo'), 80),
    descricao = nullif(btrim(left(p->>'descricao', 400)), ''),
    selo = nullif(btrim(left(p->>'selo', 24)), ''),
    foto_url = nullif(p->>'foto_url', ''),
    preco_combo = case when v_mod = 'combo' then (p->>'preco_combo')::numeric end,
    leve = case when v_mod = 'leve_pague' then (p->>'leve')::int end,
    pague = case when v_mod = 'leve_pague' then (p->>'pague')::int end,
    inicio = coalesce(nullif(p->>'inicio', '')::timestamptz, inicio),
    fim = nullif(p->>'fim', '')::timestamptz,
    dias = case when jsonb_array_length(coalesce(p->'dias', '[]'::jsonb)) between 1 and 6
                then (select array_agg(d::smallint order by d::smallint) from jsonb_array_elements_text(p->'dias') d) end,
    hora_inicio = nullif(p->>'hora_inicio', '')::time,
    hora_fim = nullif(p->>'hora_fim', '')::time,
    banner = coalesce((p->>'banner')::boolean, false),
    destaque = coalesce((p->>'destaque')::boolean, false),
    avisar = coalesce((p->>'avisar')::boolean, false),
    max_por_pedido = nullif(p->>'max_por_pedido', '')::int,
    limite_total = nullif(p->>'limite_total', '')::int,
    situacao = coalesce(nullif(p->>'situacao', ''), situacao)
  where id = v_id
  returning * into v_prom;

  delete from public.promocao_itens where promocao_id = v_id;
  insert into public.promocao_itens (promocao_id, estabelecimento_id, item_id, quantidade, preco)
  select v_id, p_estab, (e->>'item_id')::uuid, greatest(1, least(20, coalesce((e->>'quantidade')::int, 1))), nullif(e->>'preco', '')::numeric
    from jsonb_array_elements(p->'itens') as t(e);

  -- Combo vira um item do cardápio, na categoria "Combos".
  if v_mod = 'combo' then
    select id into v_cat from public.cardapio_categorias where estabelecimento_id = p_estab and lower(nome) = 'combos' limit 1;
    if v_cat is null then
      insert into public.cardapio_categorias (estabelecimento_id, nome, ordem)
      values (p_estab, 'Combos', -1) returning id into v_cat;
    end if;
    select id into v_item from public.cardapio_itens where promocao_id = v_id;
    if v_item is null then
      insert into public.cardapio_itens (estabelecimento_id, categoria_id, nome, descricao, preco, foto_url, disponivel, destaque, promocao_id, ordem)
      values (p_estab, v_cat, v_prom.titulo, v_prom.descricao, v_prom.preco_combo,
              coalesce(v_prom.foto_url, (select c.foto_url from public.cardapio_itens c join public.promocao_itens pi on pi.item_id = c.id where pi.promocao_id = v_id and c.foto_url is not null limit 1)),
              v_prom.situacao = 'ativa', v_prom.destaque, v_id, 0)
      returning id into v_item;
    else
      update public.cardapio_itens set nome = v_prom.titulo, descricao = v_prom.descricao, preco = v_prom.preco_combo,
             foto_url = coalesce(v_prom.foto_url, foto_url), disponivel = v_prom.situacao = 'ativa', destaque = v_prom.destaque
       where id = v_item;
    end if;
    update public.promocoes set item_combo_id = v_item where id = v_id;
  else
    delete from public.cardapio_itens where promocao_id = v_id;
  end if;

  -- Aviso (uma vez) para quem segue ou salvou o lugar.
  if v_prom.avisar and v_prom.avisado_em is null and v_prom.situacao = 'ativa' and (v_prom.fim is null or v_prom.fim > now()) then
    update public.promocoes set avisado_em = now() where id = v_id;
    select nome into v_lugar from public.estabelecimentos where id = p_estab;
    for u in select s.usuario_id from public.seguidores s where s.estabelecimento_id = p_estab
             union select sv.usuario_id from public.salvos sv where sv.estabelecimento_id = p_estab loop
      perform public.notificar(u, null, 'promocao', coalesce(v_lugar, 'Promoção'), v_prom.titulo, '/lugar/' || p_estab || '/cardapio', 'promo:' || v_id || ':' || u);
    end loop;
  end if;
  return v_id;
end $$;
revoke execute on function public.salvar_promocao_cardapio(uuid, jsonb) from public, anon;
grant execute on function public.salvar_promocao_cardapio(uuid, jsonb) to authenticated;

select 'Atualização 068 aplicada: salvar promoção corrigido.' as resultado;
