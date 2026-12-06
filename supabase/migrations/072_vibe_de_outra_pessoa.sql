-- 072: perfil de outra pessoa mostra a vibe dela (os gostos que ela escolheu),
-- marcando quais batem com os de quem está vendo. Pode rodar de novo sem problema.
-- Só leitura: não muda nenhum dado. Respeita bloqueio, conta pausada e suspensa.

create or replace function public.vibe_da_pessoa(p_pessoa uuid)
returns table (id smallint, nome text, emoji text, tipo text, em_comum boolean)
language sql stable security definer set search_path = public as $$
  select g.id, g.nome, g.emoji, g.tipo,
         exists (select 1 from public.perfil_gostos m
                  where m.usuario_id = auth.uid() and m.gosto_id = g.id and m.origem = 'escolha')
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
