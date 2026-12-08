-- 077 · Avaliações: várias por pessoa (uma por dia, só no dia em que fez check-in no lugar).
-- A nota do lugar passa a ser a média dos últimos 30 dias: a reputação se renova quando o lugar melhora.

-- 1. Uma por dia (horário de Brasília) em vez de uma para sempre
alter table public.avaliacoes add column if not exists dia date;
update public.avaliacoes set dia = (criado_em at time zone 'America/Sao_Paulo')::date where dia is null;
alter table public.avaliacoes alter column dia set default ((now() at time zone 'America/Sao_Paulo')::date);
alter table public.avaliacoes alter column dia set not null;
alter table public.avaliacoes drop constraint if exists avaliacoes_usuario_id_estabelecimento_id_key;
create unique index if not exists avaliacoes_uma_por_dia on public.avaliacoes (usuario_id, estabelecimento_id, dia);
create index if not exists avaliacoes_estab_criado_idx on public.avaliacoes (estabelecimento_id, criado_em desc);

-- 2. Pode avaliar hoje: fez check-in no lugar hoje e ainda não avaliou hoje
create or replace function public.pode_avaliar(p_estab uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
           select 1 from public.checkins
            where usuario_id = auth.uid() and estabelecimento_id = p_estab
              and (criado_em at time zone 'America/Sao_Paulo')::date = (now() at time zone 'America/Sao_Paulo')::date)
     and not exists (
           select 1 from public.avaliacoes
            where usuario_id = auth.uid() and estabelecimento_id = p_estab
              and dia = (now() at time zone 'America/Sao_Paulo')::date);
$$;

-- Avaliação nova (não edita as anteriores; elas continuam na lista)
drop policy if exists aval_editar on public.avaliacoes;
drop policy if exists aval_criar on public.avaliacoes;
create policy aval_criar on public.avaliacoes for insert to authenticated
  with check (usuario_id = auth.uid() and public.pode_avaliar(estabelecimento_id));

create or replace function public.avaliar_lugar(p_estab uuid, p_nota int, p_comentario text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if auth.uid() is null then raise exception 'Entre no RoVibes para avaliar.'; end if;
  if p_nota is null or p_nota < 1 or p_nota > 5 then raise exception 'Escolha de 1 a 5 estrelas.'; end if;
  if exists (select 1 from public.avaliacoes where usuario_id = auth.uid() and estabelecimento_id = p_estab and dia = v_hoje) then
    raise exception 'Você já avaliou este lugar hoje. Volte e avalie em outro dia.';
  end if;
  if not exists (select 1 from public.checkins where usuario_id = auth.uid() and estabelecimento_id = p_estab
                  and (criado_em at time zone 'America/Sao_Paulo')::date = v_hoje) then
    raise exception 'Para avaliar, faça check-in no lugar hoje.';
  end if;
  insert into public.avaliacoes (usuario_id, estabelecimento_id, nota, comentario, dia)
  values (auth.uid(), p_estab, p_nota, nullif(left(btrim(coalesce(p_comentario, '')), 500), ''), v_hoje)
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.avaliar_lugar(uuid, int, text) from public, anon;
grant execute on function public.avaliar_lugar(uuid, int, text) to authenticated;

-- 3. Lista: da mais nova para a mais antiga (todas as da pessoa aparecem)
drop function if exists public.avaliacoes_do_lugar(uuid, int);
create function public.avaliacoes_do_lugar(p_estab uuid, p_limite int default 20)
returns table (id uuid, nota smallint, comentario text, atualizado_em timestamptz, autor text, minha boolean)
language sql stable security definer set search_path = public as $$
  select a.id, a.nota, a.comentario, a.criado_em, split_part(p.nome, ' ', 1), a.usuario_id = auth.uid()
    from public.avaliacoes a
    join public.perfis p on p.id = a.usuario_id
   where a.estabelecimento_id = p_estab and public.estab_visivel(p_estab)
   order by a.criado_em desc
   limit least(greatest(p_limite, 1), 200);
$$;
grant execute on function public.avaliacoes_do_lugar(uuid, int) to anon, authenticated;

-- 4. Nota do lugar: média dos últimos 30 dias
create or replace function public.nota_lugar(p_estab uuid)
returns table (nota numeric, avaliacoes_30d int, total int)
language sql stable security definer set search_path = public as $$
  select round(avg(a.nota) filter (where a.criado_em > now() - interval '30 days')::numeric, 1),
         (count(*) filter (where a.criado_em > now() - interval '30 days'))::int,
         count(*)::int
    from public.avaliacoes a
   where a.estabelecimento_id = p_estab and public.estab_visivel(p_estab);
$$;
grant execute on function public.nota_lugar(uuid) to anon, authenticated;

create or replace function public.resumo_lugares(p_ids uuid[] default null)
returns table (estabelecimento_id uuid, nota numeric, avaliacoes int, movimento text, pessoas_2h int, seguidores int)
language sql stable security definer set search_path = public as $$
  with alvo as (
    select e.id from public.estabelecimentos e
     where e.situacao = 'aprovado' and (p_ids is null or e.id = any (p_ids))
  ), notas as (
    select a.estabelecimento_id, round(avg(a.nota)::numeric, 1) nota, count(*)::int total
      from public.avaliacoes a join alvo on alvo.id = a.estabelecimento_id
     where a.criado_em > now() - interval '30 days'
     group by 1
  ), recentes as (
    select c.estabelecimento_id, count(*)::int pessoas,
           mode() within group (order by c.movimento) filter (where c.movimento is not null) moda,
           count(c.movimento)::int respostas
      from public.checkins c join alvo on alvo.id = c.estabelecimento_id
     where c.criado_em > now() - interval '2 hours' group by 1
  ), seg as (
    select s.estabelecimento_id, count(*)::int total
      from public.seguidores s join alvo on alvo.id = s.estabelecimento_id group by 1
  )
  select alvo.id, n.nota, coalesce(n.total, 0),
         coalesce(
           (select mi.nivel from public.movimento_informado mi
             where mi.estabelecimento_id = alvo.id and mi.informado_em > now() - interval '3 hours'),
           case when r.respostas >= 2 then r.moda end),
         coalesce(r.pessoas, 0), coalesce(sg.total, 0)
    from alvo
    left join notas n on n.estabelecimento_id = alvo.id
    left join recentes r on r.estabelecimento_id = alvo.id
    left join seg sg on sg.estabelecimento_id = alvo.id;
$$;
grant execute on function public.resumo_lugares(uuid[]) to anon, authenticated;

select 'RoVibes 077 aplicado com sucesso' as resultado;
