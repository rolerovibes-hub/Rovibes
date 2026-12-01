-- 067: promoções com regras livres.
-- Tipos (modalidade): cupom (como antes) · preco (preço promocional) · combo (preço fechado) · leve_pague (leve X, pague Y).
-- Todas com início/fim, dias da semana, horário, banner no cardápio, destaque e aviso a quem segue/salvou o lugar.
-- Pode rodar de novo sem problema.

alter table public.promocoes add column if not exists modalidade text not null default 'cupom';
do $$ begin
  alter table public.promocoes add constraint promocoes_modalidade_check check (modalidade in ('cupom', 'preco', 'combo', 'leve_pague'));
exception when duplicate_object then null; end $$;
alter table public.promocoes add column if not exists selo text;
alter table public.promocoes add column if not exists foto_url text;
alter table public.promocoes add column if not exists banner boolean not null default false;
alter table public.promocoes add column if not exists destaque boolean not null default false;
alter table public.promocoes add column if not exists avisar boolean not null default false;
alter table public.promocoes add column if not exists avisado_em timestamptz;
alter table public.promocoes add column if not exists preco_combo numeric(10,2) check (preco_combo is null or preco_combo >= 0);
alter table public.promocoes add column if not exists leve int check (leve is null or leve between 2 and 20);
alter table public.promocoes add column if not exists pague int check (pague is null or pague between 1 and 19);
alter table public.promocoes add column if not exists max_por_pedido int check (max_por_pedido is null or max_por_pedido between 1 and 50);
alter table public.promocoes add column if not exists vendidos int not null default 0;
alter table public.promocoes add column if not exists item_combo_id uuid references public.cardapio_itens(id) on delete set null;

-- A regra antiga (tipo/valor) só vale para cupom.
do $$ declare r record; begin
  for r in select conname from pg_constraint where conrelid = 'public.promocoes'::regclass and contype = 'c'
            and pg_get_constraintdef(oid) ilike '%item_gratis%' and conname <> 'promocoes_tipo_valor_cupom' loop
    execute format('alter table public.promocoes drop constraint %I', r.conname);
  end loop;
end $$;
do $$ begin
  alter table public.promocoes add constraint promocoes_tipo_valor_cupom check (
    modalidade <> 'cupom'
    or (tipo = 'percentual' and valor is not null and valor <= 100)
    or (tipo = 'valor' and valor is not null)
    or (tipo = 'item_gratis'));
exception when duplicate_object then null; end $$;

-- Itens da promoção: preço promocional por item, itens do combo (quantidade) ou itens que entram no leve/pague.
create table if not exists public.promocao_itens (
  promocao_id uuid not null references public.promocoes(id) on delete cascade,
  estabelecimento_id uuid not null references public.estabelecimentos(id) on delete cascade,
  item_id uuid not null references public.cardapio_itens(id) on delete cascade,
  quantidade int not null default 1 check (quantidade between 1 and 20),
  preco numeric(10,2) check (preco is null or preco >= 0),
  primary key (promocao_id, item_id)
);
alter table public.promocao_itens enable row level security;
drop policy if exists promocao_itens_ler on public.promocao_itens;
create policy promocao_itens_ler on public.promocao_itens for select
  using (public.estab_visivel(estabelecimento_id) or public.pode_usar(estabelecimento_id, 'G5003'));
drop policy if exists promocao_itens_gerir on public.promocao_itens;
create policy promocao_itens_gerir on public.promocao_itens for all to authenticated
  using (public.pode_usar(estabelecimento_id, 'G5003')) with check (public.pode_usar(estabelecimento_id, 'G5003'));
grant select on public.promocao_itens to anon, authenticated;
grant insert, update, delete on public.promocao_itens to authenticated;

-- Item de combo no cardápio aponta para a promoção.
alter table public.cardapio_itens add column if not exists promocao_id uuid references public.promocoes(id) on delete cascade;

-- Desconto de "leve X pague Y" entra como desconto do pedido (sem cupom).
alter table public.comanda_descontos alter column cupom_id drop not null;

-- ============================================================
-- A promoção vale agora? (datas, dias da semana e horário de Brasília; horário pode virar a noite)
-- ============================================================
create or replace function public.promocao_vale_agora(p public.promocoes)
returns boolean language sql stable set search_path = public as $$
  select p.situacao = 'ativa' and p.inicio <= now() and (p.fim is null or p.fim > now())
     and (p.dias is null or cardinality(p.dias) = 0 or extract(dow from (now() at time zone 'America/Sao_Paulo'))::smallint = any(p.dias)
          -- horário que vira a noite: depois da meia-noite conta como o dia anterior
          or (p.hora_inicio is not null and p.hora_fim is not null and p.hora_fim < p.hora_inicio
              and (now() at time zone 'America/Sao_Paulo')::time < p.hora_fim
              and extract(dow from (now() at time zone 'America/Sao_Paulo') - interval '1 day')::smallint = any(p.dias)))
     and (p.hora_inicio is null or p.hora_fim is null
          or (p.hora_inicio <= p.hora_fim and (now() at time zone 'America/Sao_Paulo')::time between p.hora_inicio and p.hora_fim)
          or (p.hora_inicio > p.hora_fim and ((now() at time zone 'America/Sao_Paulo')::time >= p.hora_inicio
                                             or (now() at time zone 'America/Sao_Paulo')::time < p.hora_fim)));
$$;

-- Preço que vale agora para um item (promoção "preco" ativa; senão o preço do cardápio).
create or replace function public.preco_agora(p_item uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce((select min(pi.preco) from public.promocao_itens pi join public.promocoes p on p.id = pi.promocao_id
                    where pi.item_id = p_item and p.modalidade = 'preco' and pi.preco is not null and public.promocao_vale_agora(p)),
                  (select preco from public.cardapio_itens where id = p_item));
$$;

-- O que o cardápio do App precisa: promoções ativas agora (com itens) e combos fora do horário (para esconder).
create or replace function public.promocoes_do_cardapio(p_estab uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'ativas', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'modalidade', p.modalidade, 'titulo', p.titulo, 'descricao', p.descricao, 'selo', p.selo,
        'foto_url', p.foto_url, 'banner', p.banner, 'destaque', p.destaque, 'tipo', p.tipo, 'valor', p.valor,
        'preco_combo', p.preco_combo, 'leve', p.leve, 'pague', p.pague, 'max_por_pedido', p.max_por_pedido,
        'item_combo_id', p.item_combo_id, 'hora_inicio', p.hora_inicio, 'hora_fim', p.hora_fim, 'fim', p.fim,
        'itens', coalesce((select jsonb_agg(jsonb_build_object('item_id', pi.item_id, 'quantidade', pi.quantidade, 'preco', pi.preco))
                             from public.promocao_itens pi where pi.promocao_id = p.id), '[]'::jsonb)) order by p.criado_em desc)
        from public.promocoes p where p.estabelecimento_id = p_estab and public.promocao_vale_agora(p)), '[]'::jsonb),
    'combos_fora', coalesce((
      select jsonb_agg(c.id) from public.cardapio_itens c join public.promocoes p on p.id = c.promocao_id
       where c.estabelecimento_id = p_estab and not public.promocao_vale_agora(p)), '[]'::jsonb))
   where public.estab_visivel(p_estab) or public.eh_membro(p_estab);
$$;
revoke execute on function public.promocoes_do_cardapio(uuid) from public;
grant execute on function public.promocoes_do_cardapio(uuid) to anon, authenticated;

-- ============================================================
-- Notificação "promoção" (categoria própria nas preferências)
-- ============================================================
alter table public.notificacoes drop constraint if exists notificacoes_tipo_check;
alter table public.notificacoes add constraint notificacoes_tipo_check check (tipo in ('brinde', 'brinde_comentario', 'comentario', 'resposta', 'seguidor', 'pedido_seguir',
  'convite_evento', 'convite_role', 'convite_promoter', 'mensagem', 'pedido_pronto', 'evento', 'promocao'));
create or replace function public.categoria_notificacao(p_tipo text)
returns text language sql immutable as $$
  select case
    when p_tipo in ('brinde', 'brinde_comentario') then 'brindes'
    when p_tipo in ('comentario', 'resposta') then 'comentarios'
    when p_tipo in ('seguidor', 'pedido_seguir') then 'seguidores'
    when p_tipo in ('convite_evento', 'convite_role', 'convite_promoter') then 'convites'
    when p_tipo = 'evento' then 'eventos'
    when p_tipo = 'promocao' then 'promocoes'
    when p_tipo = 'mensagem' then 'chat'
    else 'pedidos'
  end;
$$;

-- ============================================================
-- Salvar promoção do cardápio (preco, combo, leve_pague) numa tacada só.
-- p: {id?, modalidade, titulo, descricao, selo, foto_url, preco_combo, leve, pague, inicio, fim, dias, hora_inicio, hora_fim,
--     banner, destaque, avisar, max_por_pedido, limite_total, situacao, itens:[{item_id, quantidade, preco}]}
-- ============================================================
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
    if not exists (select 1 from public.cardapio_itens c where c.id = (x->>'item_id')::uuid and c.estabelecimento_id = p_estab and c.promocao_id is distinct from v_id and (c.promocao_id is null)) then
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
  select v_id, p_estab, (x->>'item_id')::uuid, greatest(1, least(20, coalesce((x->>'quantidade')::int, 1))), nullif(x->>'preco', '')::numeric
    from jsonb_array_elements(p->'itens') x;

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

-- Pausar/encerrar/apagar mantém o item do combo em dia.
create or replace function public.promocao_sincroniza_combo()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.item_combo_id is not null then
    update public.cardapio_itens set disponivel = (new.situacao = 'ativa') where id = new.item_combo_id;
  end if;
  return new;
end $$;
drop trigger if exists promocao_sincroniza_combo on public.promocoes;
create trigger promocao_sincroniza_combo after update of situacao on public.promocoes for each row execute function public.promocao_sincroniza_combo();

-- ============================================================
-- fazer_pedido: preço promocional, combo (vira os itens que o compõem, com o preço rateado) e leve/pague.
-- ============================================================
create or replace function public.fazer_pedido(p_comanda uuid, p_itens jsonb, p_observacao text, p_cupom uuid, p_modalidade text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  c public.comandas;
  v_cliente boolean; v_pedido uuid; v_numero int; v_modalidade text; v_regra text;
  v_total numeric := 0; v_desconto numeric; v_prepago boolean; v_pag_mesa text;
  cp public.cupons; pr public.promocoes;
  r record; x jsonb; v_ids uuid[]; g record; v_n int; v_qtd int; v_preco numeric; v_soma numeric; v_resto numeric; v_comp record; v_i int; v_tot int;
  v_lp_qtd int; v_lp_min numeric; v_lp_desc numeric;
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
    v_qtd := greatest(1, least(50, coalesce((x->>'quantidade')::int, 1)));

    -- Combo: precisa estar valendo agora; vira os itens que o compõem, com o preço rateado.
    if r.promocao_id is not null then
      select * into pr from public.promocoes where id = r.promocao_id;
      if not found or not public.promocao_vale_agora(pr) then raise exception '"%" não está valendo agora.', r.nome; end if;
      if pr.max_por_pedido is not null and v_qtd > pr.max_por_pedido then
        raise exception 'Máximo de % "%" por pedido.', pr.max_por_pedido, r.nome;
      end if;
      if pr.limite_total is not null and pr.vendidos + v_qtd > pr.limite_total then
        raise exception 'Restam só % "%".', greatest(pr.limite_total - pr.vendidos, 0), r.nome;
      end if;
      update public.promocoes set vendidos = vendidos + v_qtd where id = pr.id;
      select coalesce(sum(ci2.preco * pi.quantidade), 0), sum(pi.quantidade)::int into v_soma, v_tot
        from public.promocao_itens pi join public.cardapio_itens ci2 on ci2.id = pi.item_id where pi.promocao_id = pr.id;
      if coalesce(v_tot, 0) = 0 then raise exception '"%" está sem itens.', r.nome; end if;
      v_resto := pr.preco_combo; v_i := 0;
      for v_comp in select pi.item_id, pi.quantidade, ci2.nome, ci2.preco, coalesce(cc2.setor, 'cozinha') as setor
                      from public.promocao_itens pi join public.cardapio_itens ci2 on ci2.id = pi.item_id
                      left join public.cardapio_categorias cc2 on cc2.id = ci2.categoria_id
                     where pi.promocao_id = pr.id order by ci2.preco desc loop
        v_i := v_i + v_comp.quantidade;
        -- preço por unidade do componente, proporcional ao preço avulso; o último fecha a conta
        v_preco := case when v_i >= v_tot then round(v_resto / v_comp.quantidade, 2)
                        when v_soma > 0 then round(pr.preco_combo * v_comp.preco / v_soma, 2)
                        else round(pr.preco_combo / v_tot, 2) end;
        v_resto := v_resto - v_preco * v_comp.quantidade;
        insert into _pedido values (v_comp.item_id, left(v_comp.nome || ' (' || r.nome || ')', 200), v_preco, v_comp.quantidade * v_qtd,
                                    nullif(btrim(left(x->>'observacao', 200)), ''), v_comp.setor);
      end loop;
      continue;
    end if;

    v_ids := coalesce((select array_agg(distinct (o)::uuid) from jsonb_array_elements_text(coalesce(x->'opcoes', '[]'::jsonb)) o), '{}');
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
           public.preco_agora(r.id) + coalesce((select sum(o.preco) from public.cardapio_opcoes o where o.id = any(v_ids)), 0),
           v_qtd,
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

  -- Leve X, pague Y: a cada X unidades dos itens da promoção, as mais baratas saem de graça.
  for pr in select * from public.promocoes p where p.estabelecimento_id = c.estabelecimento_id and p.modalidade = 'leve_pague' and public.promocao_vale_agora(p) loop
    select coalesce(sum(t.quantidade), 0), min(t.preco) into v_lp_qtd, v_lp_min
      from _pedido t where t.item_id in (select item_id from public.promocao_itens where promocao_id = pr.id);
    if v_lp_qtd >= pr.leve then
      v_lp_desc := round(floor(v_lp_qtd::numeric / pr.leve) * (pr.leve - pr.pague) * v_lp_min, 2);
      if v_lp_desc > 0 then
        insert into public.comanda_descontos (comanda_id, envio_id, cupom_id, usuario_id, titulo, valor)
        values (c.id, v_pedido, null, auth.uid(), pr.titulo, v_lp_desc);
        insert into public.pedido_eventos (estabelecimento_id, pedido_id, acao, usuario_id, detalhe)
        values (c.estabelecimento_id, v_pedido, 'cupom', auth.uid(), pr.titulo || ' · −' || to_char(v_lp_desc, 'FM999990D00'));
        v_total := v_total - v_lp_desc;
      end if;
    end if;
  end loop;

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

-- Só promoção do tipo cupom vira cupom na carteira.
create or replace function public.cupom_so_de_cupom()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.promocao_id is not null and exists (select 1 from public.promocoes where id = new.promocao_id and modalidade <> 'cupom') then
    raise exception 'Esta promoção vale direto no cardápio, sem cupom.';
  end if;
  return new;
end $$;
drop trigger if exists cupom_so_de_cupom on public.cupons;
create trigger cupom_so_de_cupom before insert on public.cupons for each row execute function public.cupom_so_de_cupom();

select 'Atualização 067 aplicada: promoções com preço promocional, combos, leve X pague Y, horário e banner.' as resultado;
