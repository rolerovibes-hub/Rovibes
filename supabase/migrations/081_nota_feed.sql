-- Plano do algoritmo, passo 6: nota por post no feed.
--   nota = relevância × frescor × qualidade × contexto − penalidades
-- relevância: amigo (segue de volta) 1; quem você segue 0,8; seu próprio post 0,6; lugar que segue 0,7 + afinidade;
--             lugar sugerido = afinidade/qualidade do lugar.
-- frescor: vídeo perde metade do peso a cada 24 h; foto a cada 3 dias; post com evento futuro (até 7 dias) mantém pelo menos 0,6,
--          evento que já passou cai para 0,1.
-- qualidade: 0,5 a 1 conforme interação real (brinde 1, comentário de outra pessoa 2, compartilhamento 3), +0,1 se marcou lugar
--            e +0,15 se o autor fez check-in naquele lugar perto da hora do post.
-- contexto: quinta a sábado, 20h às 2h, vídeos ×1,15; evento hoje ×1,2.
-- penalidade: lugar que a pessoa ocultou nos últimos 30 dias ×0,2.
create or replace function public.feed_notas(p_itens jsonb)
returns table(tipo text, id uuid, nota numeric, partes jsonb)
language sql stable security definer set search_path = public as $$
  with eu as (select auth.uid() u),
  itens as (
    select x->>'tipo' tipo, (x->>'id')::uuid id
      from jsonb_array_elements(coalesce(p_itens, '[]'::jsonb)) x
     where x->>'tipo' in ('pessoa', 'lugar') and (x->>'id') ~ '^[0-9a-f-]{36}$'
     limit 120
  ),
  base as (
    select i.tipo, i.id, p.usuario_id autor, null::uuid estab_autor, p.estabelecimento_id local, p.criado_em,
           p.video_url is not null video, null::uuid evento_id
      from itens i join public.publicacoes_pessoas p on p.id = i.id where i.tipo = 'pessoa'
    union all
    select i.tipo, i.id, null, p.estabelecimento_id, p.estabelecimento_id, p.criado_em, false, p.evento_id
      from itens i join public.publicacoes p on p.id = i.id where i.tipo = 'lugar'
  ),
  afin as (
    select a.estabelecimento_id, a.afinidade, a.qualidade, a.conhecimento
      from eu, public.afinidade_de_lugares(eu.u) a
     where eu.u is not null and a.estabelecimento_id in (select estab_autor from base where estab_autor is not null)
  ),
  inter as (
    select b.id,
           case when b.tipo = 'pessoa' then (select count(*) from public.curtidas_pessoas c where c.publicacao_id = b.id)
                else (select count(*) from public.curtidas c where c.publicacao_id = b.id) end brindes,
           (select count(*) from public.comentarios c
             where not c.apagado and (c.publicacao_pessoa_id = b.id or c.publicacao_lugar_id = b.id)
               and c.usuario_id is distinct from b.autor) comentarios,
           (select count(*) from public.compartilhamentos s where s.publicacao_id = b.id and s.tipo = b.tipo) compart
      from base b
  ),
  conta as (
    select b.*,
      case
        when b.tipo = 'pessoa' then
          case when b.autor = (select u from eu) then 0.6
               when public.segue((select u from eu), b.autor) and public.segue(b.autor, (select u from eu)) then 1
               when public.segue((select u from eu), b.autor) then 0.8
               else 0.5 end
        else
          case when exists (select 1 from public.seguidores s where s.usuario_id = (select u from eu) and s.estabelecimento_id = b.estab_autor)
               then least(1, 0.7 + 0.3 * coalesce(a.afinidade, 0))
               else greatest(0.3, least(0.9, 0.5 * coalesce(a.afinidade, 0) + 0.5 * coalesce(a.qualidade, 0))) end
      end rel,
      case
        when ev.inicio is not null and coalesce(ev.fim, ev.inicio + interval '6 hours') < now() then 0.1
        when ev.inicio is not null and ev.inicio < now() + interval '7 days'
          then greatest(0.6, power(0.5, extract(epoch from now() - b.criado_em) / 3600 / 72))
        else power(0.5, extract(epoch from now() - b.criado_em) / 3600 / case when b.video then 24 else 72 end)
      end fres,
      least(1, 0.5 + 0.5 * tanh((i.brindes + 2 * i.comentarios + 3 * i.compart) / 12.0)
               + case when b.tipo = 'pessoa' and b.local is not null then 0.1 else 0 end
               + case when b.tipo = 'pessoa' and b.local is not null and exists (
                   select 1 from public.checkins c where c.usuario_id = b.autor and c.estabelecimento_id = b.local
                      and c.criado_em between b.criado_em - interval '6 hours' and b.criado_em + interval '1 hour') then 0.15 else 0 end) qual,
      (case when b.video and extract(isodow from now() at time zone 'America/Sao_Paulo') in (4, 5, 6)
                 and (extract(hour from now() at time zone 'America/Sao_Paulo') >= 20 or extract(hour from now() at time zone 'America/Sao_Paulo') < 2)
            then 1.15 else 1 end)
      * (case when ev.inicio is not null and (ev.inicio at time zone 'America/Sao_Paulo')::date = (now() at time zone 'America/Sao_Paulo')::date
              and coalesce(ev.fim, ev.inicio + interval '6 hours') > now() then 1.2 else 1 end) ctx,
      case when exists (select 1 from public.sinais_uso s where s.usuario_id = (select u from eu) and s.tipo = 'ocultou'
                          and s.estabelecimento_id = coalesce(b.estab_autor, b.local) and s.criado_em > now() - interval '30 days')
           then 0.2 else 1 end pen
      from base b
      join inter i on i.id = b.id
      left join afin a on a.estabelecimento_id = b.estab_autor
      left join public.eventos ev on ev.id = b.evento_id and ev.situacao = 'publicado'
  )
  select c.tipo, c.id,
         round((c.rel * c.fres * c.qual * c.ctx * c.pen)::numeric, 4),
         jsonb_build_object('relevancia', round(c.rel::numeric, 2), 'frescor', round(c.fres::numeric, 2),
                            'qualidade', round(c.qual::numeric, 2), 'contexto', round(c.ctx::numeric, 2), 'penalidade', c.pen)
    from conta c
   where (select u from eu) is not null;
$$;
revoke all on function public.feed_notas(jsonb) from public, anon;
grant execute on function public.feed_notas(jsonb) to authenticated;
