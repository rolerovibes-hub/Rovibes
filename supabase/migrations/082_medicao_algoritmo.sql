-- Plano do algoritmo, passo 7: medição.
-- O App registra quando um lugar é mostrado ("viu") e aberto ("abriu") em cada tela (superfície), com o pilar da sugestão.
-- Uma "decisão de rolê" (marcar rolê, check-in, salvar, como chegar, pedido ou ingresso) conta para a última vez em que
-- aquele lugar foi mostrado à pessoa nas 24 h anteriores. O painel na Gestão mostra a taxa por superfície e por pilar.
-- Guarda só 6 meses (LGPD).

-- "Como chegar" passa a ser um sinal (vale para a afinidade e para a medição).
alter table public.sinais_uso drop constraint if exists sinais_uso_tipo_check;
alter table public.sinais_uso add constraint sinais_uso_tipo_check
  check (tipo = any (array['abriu', 'salvou', 'compartilhou', 'role', 'checkin', 'seguiu', 'ocultou', 'como_chegar']));

create or replace function public.registrar_sinal(p_estab uuid, p_tipo text)
returns void language plpgsql security definer set search_path = public as $$
declare v_delta numeric;
begin
  if auth.uid() is null or not public.estab_visivel(p_estab) then return; end if;
  v_delta := case p_tipo when 'abriu' then 0.1 when 'salvou' then 0.6 when 'compartilhou' then 0.5 when 'role' then 1
                         when 'checkin' then 1 when 'seguiu' then 0.5 when 'ocultou' then -1 when 'como_chegar' then 0.3 end;
  if v_delta is null then raise exception 'Sinal inválido.'; end if;
  -- "abriu" e "como chegar" contam no máximo uma vez a cada 6 h por lugar.
  if p_tipo in ('abriu', 'como_chegar') and exists (select 1 from public.sinais_uso where usuario_id = auth.uid() and estabelecimento_id = p_estab
                                    and tipo = p_tipo and criado_em > now() - interval '6 hours') then
    return;
  end if;
  insert into public.sinais_uso (estabelecimento_id, tipo) values (p_estab, p_tipo);
  insert into public.perfil_gostos (usuario_id, gosto_id, origem, peso)
  select auth.uid(), eg.gosto_id, 'uso', v_delta from public.estabelecimento_gostos eg where eg.estabelecimento_id = p_estab
  on conflict (usuario_id, gosto_id) do update
    set peso = least(6, greatest(-3, public.perfil_gostos.peso + v_delta)), atualizado_em = now();
end $$;

create table if not exists public.exposicoes (
  id bigint generated always as identity primary key,
  usuario_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  superficie text not null check (superficie in ('feed', 'feed_sugestao', 'descobrir', 'mapa', 'vibecut', 'notificacao')),
  pilar text check (pilar in ('conhecido', 'afinidade', 'possibilidade')),
  estabelecimento_id uuid not null references public.estabelecimentos(id) on delete cascade,
  acao text not null check (acao in ('viu', 'abriu')),
  criado_em timestamptz not null default now()
);
create index if not exists exposicoes_usuario_idx on public.exposicoes (usuario_id, estabelecimento_id, criado_em desc);
create index if not exists exposicoes_data_idx on public.exposicoes (criado_em);
alter table public.exposicoes enable row level security;
-- Sem políticas: só as funções abaixo leem e gravam.

create or replace function public.registrar_exposicoes(p_itens jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare x jsonb; v_estab uuid; v_sup text; v_pilar text; v_acao text;
begin
  if auth.uid() is null or jsonb_typeof(p_itens) <> 'array' then return; end if;
  for x in select * from jsonb_array_elements(p_itens) limit 60 loop
    begin
      v_estab := (x->>'estab')::uuid;
      v_sup := x->>'superficie';
      v_pilar := nullif(x->>'pilar', '');
      v_acao := x->>'acao';
      if v_pilar is not null and v_pilar not in ('conhecido', 'afinidade', 'possibilidade') then v_pilar := null; end if;
      -- Mesmo lugar na mesma tela: "viu" conta 1 vez a cada 6 h, "abriu" 1 vez a cada 10 min.
      if exists (select 1 from public.exposicoes e where e.usuario_id = auth.uid() and e.estabelecimento_id = v_estab
                   and e.superficie = v_sup and e.acao = v_acao
                   and e.criado_em > now() - case when v_acao = 'viu' then interval '6 hours' else interval '10 minutes' end) then
        continue;
      end if;
      insert into public.exposicoes (superficie, pilar, estabelecimento_id, acao) values (v_sup, v_pilar, v_estab, v_acao);
    exception when others then
      null; -- item inválido não atrapalha os outros
    end;
  end loop;
  -- Retenção de 6 meses (de vez em quando, para não pesar).
  if random() < 0.01 then
    delete from public.exposicoes where criado_em < now() - interval '180 days';
  end if;
end $$;

create or replace function public.painel_algoritmo(p_dias int default 30)
returns table (superficie text, pilar text, pessoas int, vistos int, abertos int, decisoes int, taxa_abertura numeric, taxa_decisao numeric)
language plpgsql stable security definer set search_path = public as $$
declare v_desde timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_dias, 30), 180)));
begin
  if public.nivel_gestao('produto') < 1 then raise exception 'Sem acesso a Produto.'; end if;
  return query
  with exp as (
    select e.* from public.exposicoes e where e.criado_em > v_desde - interval '24 hours'
  ),
  dec as (
    select s.usuario_id, s.estabelecimento_id, s.criado_em quando from public.sinais_uso s
     where s.tipo in ('role', 'checkin', 'salvou', 'como_chegar') and s.criado_em > v_desde
    union all
    select p.usuario_id, p.estabelecimento_id, p.criado_em from public.pedidos p
     where p.usuario_id is not null and p.criado_em > v_desde and p.situacao <> 'cancelado'
    union all
    select i.usuario_id, ev.estabelecimento_id, i.criado_em from public.ingressos i join public.eventos ev on ev.id = i.evento_id
     where i.criado_em > v_desde
  ),
  credito as (
    select distinct on (d.usuario_id, d.estabelecimento_id, date_trunc('hour', d.quando)) x.superficie, x.pilar
      from dec d
      join exp x on x.usuario_id = d.usuario_id and x.estabelecimento_id = d.estabelecimento_id
                and x.criado_em between d.quando - interval '24 hours' and d.quando
     order by d.usuario_id, d.estabelecimento_id, date_trunc('hour', d.quando), x.criado_em desc
  ),
  vis as (
    select e.superficie, coalesce(e.pilar, '—') pilar,
           count(distinct e.usuario_id)::int pessoas,
           count(distinct (e.usuario_id, e.estabelecimento_id, e.criado_em::date)) filter (where e.acao = 'viu')::int vistos,
           count(distinct (e.usuario_id, e.estabelecimento_id, e.criado_em::date)) filter (where e.acao = 'abriu')::int abertos
      from exp e where e.criado_em > v_desde
     group by 1, 2
  ),
  cre as (select c.superficie, coalesce(c.pilar, '—') pilar, count(*)::int n from credito c group by 1, 2)
  select coalesce(v.superficie, c.superficie), coalesce(v.pilar, c.pilar), coalesce(v.pessoas, 0), coalesce(v.vistos, 0),
         coalesce(v.abertos, 0), coalesce(c.n, 0),
         case when coalesce(v.vistos, 0) > 0 then round(100.0 * v.abertos / v.vistos, 1) end,
         case when greatest(coalesce(v.vistos, 0), coalesce(v.abertos, 0)) > 0
              then round(100.0 * coalesce(c.n, 0) / greatest(v.vistos, v.abertos), 1) end
    from vis v full join cre c on c.superficie = v.superficie and c.pilar = v.pilar
   order by 1, 2;
end $$;

revoke all on function public.registrar_exposicoes(jsonb), public.painel_algoritmo(int) from public, anon;
grant execute on function public.registrar_exposicoes(jsonb), public.painel_algoritmo(int) to authenticated;
