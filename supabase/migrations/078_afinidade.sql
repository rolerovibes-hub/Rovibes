-- 078: base do algoritmo (plano do algoritmo, passo 1).
-- Junta os sinais que o App já coleta numa nota por pessoa × lugar e classifica cada lugar
-- em um dos 3 pilares: conhecido, novo com afinidade ou possibilidade.
-- Não muda nenhuma tela: as próximas etapas usam estas funções.
-- Pode rodar de novo sem problema.

-- ============================================================
-- Perfil de saída (últimos 6 meses): faixa de preço habitual, bairros e horários em que a pessoa sai.
-- ============================================================
create or replace function public.perfil_de_saida(p_usuario uuid)
returns table (faixa_media numeric, bairros text[], horas int[], saidas int)
language sql stable security definer set search_path = public as $$
  with idas as (
    select c.estabelecimento_id, extract(hour from c.criado_em at time zone 'America/Sao_Paulo')::int hora
      from public.checkins c
     where c.usuario_id = p_usuario and c.criado_em > now() - interval '180 days'
    union all
    select v.estabelecimento_id, null::int from public.visitas_lugar v
     where v.usuario_id = p_usuario and v.dia > current_date - 180
  ), com_lugar as (
    select i.hora, e.faixa_preco, nullif(btrim(lower(e.bairro)), '') bairro
      from idas i join public.estabelecimentos e on e.id = i.estabelecimento_id
  )
  select (select round(avg(faixa_preco), 2) from com_lugar where faixa_preco is not null),
         (select array_agg(bairro) from (select bairro from com_lugar where bairro is not null group by bairro order by count(*) desc limit 3) b),
         (select array_agg(hora) from (select hora from com_lugar where hora is not null group by hora order by count(*) desc limit 3) h),
         (select count(*)::int from com_lugar);
$$;
revoke execute on function public.perfil_de_saida(uuid) from public, anon, authenticated;

-- ============================================================
-- Quanto a pessoa já conhece cada lugar (0 = nunca teve contato).
-- Segue 3 · salvou 2 · check-in 2 (até 6) · visita 1 (até 3) · pedido 2 (até 4) · avaliou 2 · rolê ou compartilhou 1
-- ============================================================
create or replace function public.conhecimento_de_lugares(p_usuario uuid)
returns table (estabelecimento_id uuid, pontos numeric, ultima timestamptz)
language sql stable security definer set search_path = public as $$
  select x.estabelecimento_id, sum(x.p)::numeric, max(x.quando)
    from (
      select s.estabelecimento_id, 3 p, s.criado_em quando from public.seguidores s where s.usuario_id = p_usuario
      union all select s.estabelecimento_id, 2, s.criado_em from public.salvos s where s.usuario_id = p_usuario
      union all select c.estabelecimento_id, least(6, 2 * count(*)), max(c.criado_em) from public.checkins c
                 where c.usuario_id = p_usuario and c.criado_em > now() - interval '180 days' group by 1
      union all select v.estabelecimento_id, least(3, count(*)), max(v.dia)::timestamptz from public.visitas_lugar v
                 where v.usuario_id = p_usuario and v.dia > current_date - 180 group by 1
      union all select p.estabelecimento_id, least(4, 2 * count(*)), max(p.criado_em) from public.pedidos p
                 where p.usuario_id = p_usuario and p.criado_em > now() - interval '180 days' group by 1
      union all select a.estabelecimento_id, 2, max(a.criado_em) from public.avaliacoes a where a.usuario_id = p_usuario group by 1
      union all select s.estabelecimento_id, 1, max(s.criado_em) from public.sinais_uso s
                 where s.usuario_id = p_usuario and s.tipo in ('role', 'compartilhou') and s.criado_em > now() - interval '180 days' group by 1
    ) x
   group by x.estabelecimento_id;
$$;
revoke execute on function public.conhecimento_de_lugares(uuid) from public, anon, authenticated;

-- ============================================================
-- Afinidade e pilar de cada lugar para uma pessoa.
-- afinidade (0 a 1) = 0,35 vibes + 0,20 rede + 0,15 preço + 0,15 distância + 0,15 horário
-- pilar: 'conhecido' (já conhece, pontos ≥ 2) · 'afinidade' (afinidade ≥ 0,55) · 'possibilidade' (fora da bolha, mas com
-- qualidade: nota ≥ 4 nos últimos 30 dias, movimento agora ou evento hoje) · null (não sugerir).
-- Lugares ocultados nos últimos 30 dias ficam de fora.
-- ============================================================
create or replace function public.afinidade_de_lugares(p_usuario uuid, p_lat double precision default null, p_lng double precision default null)
returns table (estabelecimento_id uuid, pilar text, afinidade numeric, conhecimento numeric, qualidade numeric, motivo text, partes jsonb)
language sql stable security definer set search_path = public as $$
  with perfil as (
    select * from public.perfil_de_saida(p_usuario)
  ), cand as (
    select e.id, e.faixa_preco, nullif(btrim(lower(e.bairro)), '') bairro, e.latitude, e.longitude
      from public.estabelecimentos e
     where e.situacao = 'aprovado'
       and not exists (select 1 from public.sinais_uso s where s.usuario_id = p_usuario and s.estabelecimento_id = e.id
                         and s.tipo = 'ocultou' and s.criado_em > now() - interval '30 days')
  ), conh as (
    select * from public.conhecimento_de_lugares(p_usuario)
  ), gosto as (
    select eg.estabelecimento_id, sum(pg.peso) total,
           (array_agg(g.nome order by pg.peso desc, g.ordem))[1] principal
      from public.estabelecimento_gostos eg
      join public.perfil_gostos pg on pg.gosto_id = eg.gosto_id and pg.usuario_id = p_usuario and pg.peso > 0
      join public.gostos g on g.id = eg.gosto_id
     group by 1
  ), amigos as (
    select sp.seguido_id id from public.seguidores_pessoas sp
     where sp.seguidor_id = p_usuario and sp.situacao = 'ativo'
  ), rede as (
    select x.estabelecimento_id, count(distinct x.usuario_id) n from (
      select c.estabelecimento_id, c.usuario_id from public.checkins c join amigos a on a.id = c.usuario_id
       where c.criado_em > now() - interval '90 days' and c.visibilidade <> 'privado'
      union all
      select s.estabelecimento_id, s.usuario_id from public.seguidores s join amigos a on a.id = s.usuario_id
    ) x group by 1
  ), nota as (
    select a.estabelecimento_id, avg(a.nota) media, count(*) n from public.avaliacoes a
     where coalesce(a.atualizado_em, a.criado_em) > now() - interval '30 days' group by 1
  ), mov as (
    select c.estabelecimento_id, count(*) n from public.checkins c
     where c.criado_em > now() - interval '2 hours' and c.saiu_em is null group by 1
  ), ev as (
    select distinct x.estabelecimento_id from public.eventos x
     where x.situacao = 'publicado' and x.inicio < now() + interval '24 hours' and coalesce(x.fim, x.inicio + interval '6 hours') > now()
  ), horario as (
    select distinct h.estabelecimento_id from public.horarios h, perfil
     where perfil.horas is not null and exists (
       select 1 from unnest(perfil.horas) hr
        where (h.abre <= h.fecha and make_time(hr, 0, 0) between h.abre and h.fecha)
           or (h.abre > h.fecha and (make_time(hr, 0, 0) >= h.abre or make_time(hr, 0, 0) < h.fecha)))
  ), conta as (
    select c.id,
           coalesce(conh.pontos, 0) conhecimento,
           least(1, coalesce(gosto.total, 0) / 6.0) p_vibes,
           least(1, coalesce(rede.n, 0) / 3.0) p_rede,
           case when perfil.faixa_media is null or c.faixa_preco is null then 0.5
                else greatest(0, 1 - abs(c.faixa_preco - perfil.faixa_media) / 3.0) end p_preco,
           case when c.bairro is not null and c.bairro = any (coalesce(perfil.bairros, '{}')) then 1
                when p_lat is not null and c.latitude is not null then 1 / (1 + public.distancia_m(p_lat, p_lng, c.latitude, c.longitude) / 3000.0)
                else 0.5 end p_dist,
           case when perfil.horas is null then 0.5 when horario.estabelecimento_id is not null then 1 else 0.2 end p_hora,
           least(1, coalesce(case when nota.n >= 2 then (nota.media - 3) / 2 end, 0)
                    + least(0.5, coalesce(mov.n, 0) / 6.0)
                    + case when ev.estabelecimento_id is not null then 0.3 else 0 end) qualidade,
           gosto.principal, rede.n rede_n, nota.media nota_media, mov.n mov_n, ev.estabelecimento_id is not null tem_evento
      from cand c cross join perfil
      left join conh on conh.estabelecimento_id = c.id
      left join gosto on gosto.estabelecimento_id = c.id
      left join rede on rede.estabelecimento_id = c.id
      left join nota on nota.estabelecimento_id = c.id
      left join mov on mov.estabelecimento_id = c.id
      left join ev on ev.estabelecimento_id = c.id
      left join horario on horario.estabelecimento_id = c.id
  ), final as (
    select k.*, round((0.35 * k.p_vibes + 0.20 * k.p_rede + 0.15 * k.p_preco + 0.15 * k.p_dist + 0.15 * k.p_hora)::numeric, 3) af
      from conta k
  )
  select f.id,
         case when f.conhecimento >= 2 then 'conhecido'
              when f.af >= 0.55 then 'afinidade'
              when f.qualidade >= 0.4 then 'possibilidade' end,
         f.af,
         f.conhecimento,
         round(f.qualidade::numeric, 3),
         -- Motivo em uma linha, para o cartão da sugestão
         case when f.conhecimento >= 2 then 'Você já conhece'
              when coalesce(f.rede_n, 0) > 0 then f.rede_n || case when f.rede_n = 1 then ' amigo curte' else ' amigos curtem' end
              when f.principal is not null and f.p_vibes >= 0.5 then 'Combina com ' || f.principal
              when coalesce(f.mov_n, 0) >= 3 then 'Movimentado agora'
              when f.tem_evento then 'Tem evento hoje'
              when f.nota_media >= 4 then 'Bem avaliado'
              when f.p_dist >= 0.75 then 'Perto de você' end,
         jsonb_build_object('vibes', round(f.p_vibes::numeric, 2), 'rede', round(f.p_rede::numeric, 2), 'preco', round(f.p_preco::numeric, 2),
                            'distancia', round(f.p_dist::numeric, 2), 'horario', round(f.p_hora::numeric, 2))
    from final f;
$$;
revoke execute on function public.afinidade_de_lugares(uuid, double precision, double precision) from public, anon, authenticated;

-- Para o App: a afinidade de quem está logado.
create or replace function public.minha_afinidade_lugares(p_lat double precision default null, p_lng double precision default null)
returns table (estabelecimento_id uuid, pilar text, afinidade numeric, conhecimento numeric, qualidade numeric, motivo text)
language sql stable security definer set search_path = public as $$
  select a.estabelecimento_id, a.pilar, a.afinidade, a.conhecimento, a.qualidade, a.motivo
    from public.afinidade_de_lugares(auth.uid(), p_lat, p_lng) a
   where auth.uid() is not null;
$$;
revoke execute on function public.minha_afinidade_lugares(double precision, double precision) from public, anon;
grant execute on function public.minha_afinidade_lugares(double precision, double precision) to authenticated;

select 'Atualização 078 aplicada: base do algoritmo (afinidade e pilares por lugar).' as resultado;
