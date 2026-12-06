-- 073: os cards da vibe no perfil de outra pessoa mostram a imagem de cada vibe,
-- a mesma da "Primeira vibe": a foto da equipe RoVibes ou, sem ela, a capa de um lugar da cidade com aquela vibe.
-- Só leitura: não muda nenhum dado. Pode rodar de novo sem problema.

drop function if exists public.vibe_da_pessoa(uuid);
create function public.vibe_da_pessoa(p_pessoa uuid)
returns table (id smallint, nome text, emoji text, tipo text, em_comum boolean, imagem text)
language sql stable security definer set search_path = public as $$
  select g.id, g.nome, g.emoji, g.tipo,
         exists (select 1 from public.perfil_gostos m
                  where m.usuario_id = auth.uid() and m.gosto_id = g.id and m.origem = 'escolha'),
         coalesce(g.imagem_url,
                  (select e.capa_url
                     from public.estabelecimento_gostos eg
                     join public.estabelecimentos e on e.id = eg.estabelecimento_id
                    where eg.gosto_id = g.id and e.capa_url is not null and public.estab_visivel(e.id)
                    order by (select count(*) from public.checkins c where c.estabelecimento_id = e.id and c.criado_em > now() - interval '30 days') desc
                    limit 1))
    from public.perfil_gostos pg
    join public.gostos g on g.id = pg.gosto_id and g.ativo
    join public.perfis p on p.id = pg.usuario_id
   where pg.usuario_id = p_pessoa
     and pg.origem = 'escolha'
     and auth.uid() is not null
     and not p.suspenso
     and not public.bloqueado_entre(p_pessoa, auth.uid())
   order by g.ordem, g.nome
   limit 24;
$$;

revoke execute on function public.vibe_da_pessoa(uuid) from public, anon;
grant execute on function public.vibe_da_pessoa(uuid) to authenticated;
