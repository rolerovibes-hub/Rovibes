-- 080: selos dos pins do mapa (plano do algoritmo, passo 5).
-- Um selo por lugar, nesta ordem: promoção valendo agora › evento hoje (do meio-dia ao fim) › lotado agora.
-- Aplicada direto no banco em 08/12/2026. Pode rodar de novo sem problema.

create or replace function public.selos_do_mapa()
returns table (estabelecimento_id uuid, tipo text, texto text)
language sql stable security definer set search_path = public as $$
  with agora as (select now() at time zone 'America/Sao_Paulo' t),
  promo as (
    select distinct on (p.estabelecimento_id) p.estabelecimento_id, 1 ordem, 'promocao' tipo,
           'Promoção' || coalesce(' até ' || replace(to_char(p.hora_fim, 'FMHH24"h"MI'), 'h00', 'h'), '') texto
      from public.promocoes p
     where public.promocao_vale_agora(p)
     order by p.estabelecimento_id, p.hora_fim nulls last
  ), ev as (
    select distinct on (e.estabelecimento_id) e.estabelecimento_id, 2 ordem, 'evento' tipo,
           'Evento hoje ' || replace(to_char(e.inicio at time zone 'America/Sao_Paulo', 'FMHH24"h"MI'), 'h00', 'h') texto
      from public.eventos e, agora
     where e.situacao = 'publicado' and e.estabelecimento_id is not null
       and (e.inicio at time zone 'America/Sao_Paulo')::date = agora.t::date
       and agora.t::time >= time '12:00'
       and coalesce(e.fim, e.inicio + interval '6 hours') > now()
     order by e.estabelecimento_id, e.inicio
  ), lotado as (
    select r.estabelecimento_id, 3 ordem, 'lotado' tipo, 'Lotado agora' texto
      from public.resumo_lugares(null) r where r.movimento = 'cheio'
  )
  select distinct on (x.estabelecimento_id) x.estabelecimento_id, x.tipo, x.texto
    from (select * from promo union all select * from ev union all select * from lotado) x
    join public.estabelecimentos e on e.id = x.estabelecimento_id and e.situacao = 'aprovado'
   order by x.estabelecimento_id, x.ordem;
$$;
grant execute on function public.selos_do_mapa() to anon, authenticated;
