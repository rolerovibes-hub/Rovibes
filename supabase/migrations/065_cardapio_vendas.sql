-- 065: cardápio como página de vendas.
-- • Opções do item (ex.: "Base: Vodka ou Gin + R$ 4,00"), com mínimo e máximo por grupo.
-- • "Peça junto": sugestões escolhidas pelo lugar ou, sem escolha, calculadas pelos pedidos.
-- • "Mais pedidos": ranking pelos pedidos de hoje (ou dos últimos 30 dias).
-- • fazer_pedido aceita as opções e soma o adicional no preço.
-- Pode rodar de novo sem problema.

create table if not exists public.cardapio_opcoes_grupos (
  id uuid primary key default gen_random_uuid(),
  estabelecimento_id uuid not null references public.estabelecimentos(id) on delete cascade,
  item_id uuid not null references public.cardapio_itens(id) on delete cascade,
  nome text not null check (length(btrim(nome)) between 1 and 60),
  minimo int not null default 0 check (minimo between 0 and 10),
  maximo int not null default 1 check (maximo between 1 and 20),
  ordem int not null default 0,
  check (maximo >= minimo)
);
create index if not exists cardapio_opcoes_grupos_item on public.cardapio_opcoes_grupos (item_id, ordem);

create table if not exists public.cardapio_opcoes (
  id uuid primary key default gen_random_uuid(),
  estabelecimento_id uuid not null references public.estabelecimentos(id) on delete cascade,
  grupo_id uuid not null references public.cardapio_opcoes_grupos(id) on delete cascade,
  nome text not null check (length(btrim(nome)) between 1 and 60),
  preco numeric(10,2) not null default 0 check (preco >= 0),
  disponivel boolean not null default true,
  ordem int not null default 0
);
create index if not exists cardapio_opcoes_grupo on public.cardapio_opcoes (grupo_id, ordem);

alter table public.cardapio_opcoes_grupos enable row level security;
alter table public.cardapio_opcoes enable row level security;
drop policy if exists cardopg_ler on public.cardapio_opcoes_grupos;
create policy cardopg_ler on public.cardapio_opcoes_grupos for select
  using (public.estab_visivel(estabelecimento_id) or public.eh_membro(estabelecimento_id) or public.eh_admin());
drop policy if exists cardopg_gerir on public.cardapio_opcoes_grupos;
create policy cardopg_gerir on public.cardapio_opcoes_grupos for all to authenticated
  using (public.pode_usar(estabelecimento_id, 'G4001')) with check (public.pode_usar(estabelecimento_id, 'G4001'));
drop policy if exists cardop_ler on public.cardapio_opcoes;
create policy cardop_ler on public.cardapio_opcoes for select
  using (public.estab_visivel(estabelecimento_id) or public.eh_membro(estabelecimento_id) or public.eh_admin());
drop policy if exists cardop_gerir on public.cardapio_opcoes;
create policy cardop_gerir on public.cardapio_opcoes for all to authenticated
  using (public.pode_usar(estabelecimento_id, 'G4001')) with check (public.pode_usar(estabelecimento_id, 'G4001'));
grant select on public.cardapio_opcoes_grupos, public.cardapio_opcoes to anon, authenticated;
grant insert, update, delete on public.cardapio_opcoes_grupos, public.cardapio_opcoes to authenticated;

-- "Peça junto" escolhido pelo lugar (até 6 itens).
alter table public.cardapio_itens add column if not exists sugestoes uuid[] not null default '{}';

-- Ranking de mais pedidos: hoje; sem pedidos hoje, os últimos 30 dias.
create or replace function public.cardapio_mais_pedidos(p_estab uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  with hoje as (
    select pi.item_id, sum(pi.quantidade)::int as qtd
      from public.pedido_itens pi join public.pedidos p on p.id = pi.pedido_id
     where pi.estabelecimento_id = p_estab and pi.item_id is not null and pi.situacao not in ('cancelado', 'aguardando')
       and (p.criado_em at time zone 'America/Sao_Paulo')::date = (now() at time zone 'America/Sao_Paulo')::date
     group by pi.item_id),
  mes as (
    select pi.item_id, sum(pi.quantidade)::int as qtd
      from public.pedido_itens pi join public.pedidos p on p.id = pi.pedido_id
     where pi.estabelecimento_id = p_estab and pi.item_id is not null and pi.situacao not in ('cancelado', 'aguardando')
       and p.criado_em > now() - interval '30 days'
     group by pi.item_id),
  escolha as (select case when (select count(*) from hoje) >= 3 then 'hoje' else 'mes' end as periodo)
  select jsonb_build_object('periodo', e.periodo, 'itens', coalesce((
    select jsonb_agg(jsonb_build_object('item_id', x.item_id, 'qtd', x.qtd) order by x.qtd desc)
      from (select * from (select * from hoje where e.periodo = 'hoje' union all select * from mes where e.periodo = 'mes') t
             order by qtd desc limit 5) x), '[]'::jsonb))
    from escolha e
   where public.estab_visivel(p_estab) or public.eh_membro(p_estab);
$$;
revoke execute on function public.cardapio_mais_pedidos(uuid) from public;
grant execute on function public.cardapio_mais_pedidos(uuid) to anon, authenticated;

-- "Peça junto": escolha do lugar; sem escolha, o que mais sai junto nos pedidos; senão, os mais pedidos de outras categorias.
create or replace function public.cardapio_peca_junto(p_item uuid)
returns uuid[] language plpgsql stable security definer set search_path = public as $$
declare i public.cardapio_itens; v uuid[];
begin
  select * into i from public.cardapio_itens where id = p_item;
  if not found or not (public.estab_visivel(i.estabelecimento_id) or public.eh_membro(i.estabelecimento_id)) then return '{}'; end if;
  select array_agg(s) into v from (
    select s from unnest(i.sugestoes) s join public.cardapio_itens c on c.id = s and c.disponivel and not coalesce(c.esgotado, false) and c.preco is not null limit 3) x;
  if coalesce(array_length(v, 1), 0) > 0 then return v; end if;
  select array_agg(item_id) into v from (
    select o.item_id from public.pedido_itens a
      join public.pedido_itens o on o.pedido_id = a.pedido_id and o.item_id <> a.item_id
      join public.cardapio_itens c on c.id = o.item_id and c.disponivel and not coalesce(c.esgotado, false) and c.preco is not null
     join public.pedidos pp on pp.id = a.pedido_id
     where a.item_id = p_item and pp.criado_em > now() - interval '60 days'
     group by o.item_id order by count(*) desc limit 3) x;
  if coalesce(array_length(v, 1), 0) > 0 then return v; end if;
  select array_agg(id) into v from (
    select c.id from public.cardapio_itens c
     where c.estabelecimento_id = i.estabelecimento_id and c.id <> i.id and c.disponivel and not coalesce(c.esgotado, false) and c.preco is not null
       and c.categoria_id is distinct from i.categoria_id
     order by c.destaque desc, c.ordem limit 3) x;
  return coalesce(v, '{}');
end $$;
revoke execute on function public.cardapio_peca_junto(uuid) from public;
grant execute on function public.cardapio_peca_junto(uuid) to anon, authenticated;

-- ============================================================
-- fazer_pedido com opções: cada item pode trazer "opcoes": [ids]. O adicional entra no preço
-- e as opções vão no nome do item (aparecem no preparo, na conta e no histórico).
-- ============================================================
create or replace function public.fazer_pedido(p_comanda uuid, p_itens jsonb, p_observacao text, p_cupom uuid, p_modalidade text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  c public.comandas;
  v_cliente boolean; v_pedido uuid; v_numero int; v_modalidade text; v_regra text;
  v_total numeric := 0; v_desconto numeric; v_prepago boolean; v_pag_mesa text;
  cp public.cupons;
  r record; x jsonb; v_ids uuid[]; g record; v_n int;
begin
  if auth.uid() is null then raise exception 'Entre na sua conta para fazer pedidos.'; end if;
  select * into c from public.comandas where id = p_comanda for update;
  if not found then raise exception 'Comanda não encontrada.'; end if;
  if c.situacao <> 'aberta' then raise exception 'Esta comanda já foi fechada.'; end if;
  v_cliente := public.na_comanda(c.id);
  if not v_cliente and not public.pode_usar(c.estabelecimento_id, 'T7001') then
    raise exception 'Leia o QR code da mesa para fazer pedidos.';
  end if;
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'Escolha pelo menos um item.';
  end if;
  select coalesce(entrega_pedidos, 'mesa'), coalesce(pagamento_mesa, 'comanda') into v_regra, v_pag_mesa
    from public.estabelecimentos where id = c.estabelecimento_id;
  v_prepago := v_cliente and (c.mesa_id is null or v_pag_mesa = 'prepago');
  perform public.limpar_nao_pagos(c.estabelecimento_id);
  if nullif(p_modalidade, '') is not null and p_modalidade not in ('mesa', 'retirada') then raise exception 'Modalidade inválida.'; end if;
  v_modalidade := case
    when c.mesa_id is null then 'retirada'
    when not v_cliente then coalesce(nullif(p_modalidade, ''), case when v_regra = 'cliente' then 'mesa' else v_regra end)
    when v_regra = 'cliente' then coalesce(nullif(p_modalidade, ''), 'mesa')
    else v_regra end;

  drop table if exists _pedido;
  create temporary table _pedido (item_id uuid, nome text, preco numeric, quantidade int, observacao text, destino text) on commit drop;
  for x in select * from jsonb_array_elements(p_itens) loop
    select ci.*, coalesce(cc.setor, 'cozinha') as setor into r
      from public.cardapio_itens ci left join public.cardapio_categorias cc on cc.id = ci.categoria_id
     where ci.id = (x->>'item_id')::uuid;
    if not found then raise exception 'Algum item não existe mais no cardápio.'; end if;
    if r.estabelecimento_id <> c.estabelecimento_id or not r.disponivel or r.preco is null then
      raise exception '"%" não está disponível agora.', r.nome;
    end if;
    v_ids := coalesce((select array_agg(distinct (o)::uuid) from jsonb_array_elements_text(coalesce(x->'opcoes', '[]'::jsonb)) o), '{}');
    -- confere os grupos de opções do item (mínimo e máximo)
    for g in select gr.id, gr.nome, gr.minimo, gr.maximo from public.cardapio_opcoes_grupos gr where gr.item_id = r.id loop
      select count(*) into v_n from public.cardapio_opcoes o where o.grupo_id = g.id and o.id = any(v_ids) and o.disponivel;
      if v_n < g.minimo then raise exception 'Escolha "%" em "%".', g.nome, r.nome; end if;
      if v_n > g.maximo then raise exception 'Escolha no máximo % em "%" (%).', g.maximo, g.nome, r.nome; end if;
    end loop;
    if exists (select 1 from unnest(v_ids) u where not exists (
        select 1 from public.cardapio_opcoes o join public.cardapio_opcoes_grupos gr on gr.id = o.grupo_id
         where o.id = u and gr.item_id = r.id and o.disponivel)) then
      raise exception 'Alguma opção de "%" não está mais disponível.', r.nome;
    end if;
    insert into _pedido
    select r.id,
           left(r.nome || coalesce(' (' || (select string_agg(o.nome, ', ' order by gr.ordem, o.ordem)
                                              from public.cardapio_opcoes o join public.cardapio_opcoes_grupos gr on gr.id = o.grupo_id
                                             where o.id = any(v_ids)) || ')', ''), 200),
           r.preco + coalesce((select sum(o.preco) from public.cardapio_opcoes o where o.id = any(v_ids)), 0),
           greatest(1, least(50, coalesce((x->>'quantidade')::int, 1))),
           nullif(btrim(left(x->>'observacao', 200)), ''),
           r.setor;
  end loop;
  select sum(preco * quantidade) into v_total from _pedido;

  perform pg_advisory_xact_lock(hashtext('pedido' || c.estabelecimento_id::text));
  select coalesce(max(numero), 0) + 1 into v_numero from public.pedidos
   where estabelecimento_id = c.estabelecimento_id
     and (criado_em at time zone 'America/Sao_Paulo')::date = (now() at time zone 'America/Sao_Paulo')::date;

  v_pedido := gen_random_uuid();
  insert into public.pedidos (id, estabelecimento_id, comanda_id, envio_id, numero, setor, usuario_id, lancado_por, observacao, modalidade)
  values (v_pedido, c.estabelecimento_id, c.id, v_pedido, v_numero, null,
          case when v_cliente then auth.uid() end, case when not v_cliente then auth.uid() end,
          nullif(btrim(left(p_observacao, 300)), ''), v_modalidade);
  insert into public.pedido_itens (pedido_id, estabelecimento_id, item_id, nome, preco, quantidade, observacao, destino, situacao, pronto_em)
  select v_pedido, c.estabelecimento_id, item_id, nome, preco, quantidade, observacao, destino,
         case when v_prepago then 'aguardando' when destino = 'sem_preparo' then 'pronto' else 'recebido' end,
         case when destino = 'sem_preparo' and not v_prepago then now() end
    from _pedido;
  insert into public.pedido_eventos (estabelecimento_id, pedido_id, acao, usuario_id, detalhe)
  values (c.estabelecimento_id, v_pedido, 'criado', auth.uid(),
          case when v_cliente then 'Pelo App' else 'Lançado pela equipe' end || ' · ' || case v_modalidade when 'mesa' then 'entrega na mesa' else 'retirada no balcão' end
          || case when v_prepago then ' · aguardando pagamento' else '' end);
  if v_prepago and coalesce(c.taxa_servico, 0) <> 0 then update public.comandas set taxa_servico = 0 where id = c.id; end if;

  if p_cupom is not null then
    if not v_cliente then raise exception 'Cupons só valem em pedidos feitos pelo cliente no App.'; end if;
    select * into cp from public.cupons where id = p_cupom and usuario_id = auth.uid() for update;
    if not found then raise exception 'Cupom não encontrado.'; end if;
    if cp.estabelecimento_id <> c.estabelecimento_id then raise exception 'Este cupom é de outro lugar.'; end if;
    if cp.tipo = 'item_gratis' and not exists (select 1 from _pedido where item_id = cp.item_id) then
      raise exception 'Adicione "%" ao pedido para usar este cupom.',
        coalesce((select nome from public.cardapio_itens where id = cp.item_id), 'o item grátis');
    end if;
    v_desconto := public.desconto_do_cupom(cp.id, v_total);
    update public.cupons set situacao = 'usado', usado_em = now() where id = cp.id;
    insert into public.comanda_descontos (comanda_id, envio_id, cupom_id, usuario_id, titulo, valor)
    values (c.id, v_pedido, cp.id, auth.uid(), cp.titulo, v_desconto);
    insert into public.pedido_eventos (estabelecimento_id, pedido_id, acao, usuario_id, detalhe)
    values (c.estabelecimento_id, v_pedido, 'cupom', auth.uid(), cp.titulo);
  end if;
  return v_pedido;
end $$;

select 'Atualização 065 aplicada: opções do item, peça junto e mais pedidos no cardápio.' as resultado;
