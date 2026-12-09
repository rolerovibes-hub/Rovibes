-- Lista de Mensagens (opção B1 aprovada): para cada grupo meu, diz se é comunidade e traz 2 rostos de membros
-- (para o ícone de rolê com dois rostos sobrepostos).
create or replace function public.extras_conversas()
returns table (conversa_id uuid, comunidade boolean, rostos jsonb)
language sql stable security definer set search_path = public as $$
  select c.id,
         exists (select 1 from public.comunidades k where k.conversa_id = c.id and k.situacao = 'ativa'),
         coalesce((select jsonb_agg(jsonb_build_object('nome', x.nome, 'foto_url', x.foto_url))
                     from (select p.nome, p.foto_url from public.conversa_membros mo join public.perfis p on p.id = mo.usuario_id
                            where mo.conversa_id = c.id and mo.situacao = 'ativo' and not p.suspenso
                            order by (mo.usuario_id = auth.uid()), (p.foto_url is null), mo.entrou_em desc limit 2) x), '[]'::jsonb)
    from public.conversa_membros m
    join public.conversas c on c.id = m.conversa_id and c.tipo = 'role'
   where m.usuario_id = auth.uid() and m.situacao in ('ativo', 'pedido');
$$;
revoke all on function public.extras_conversas() from public, anon;
grant execute on function public.extras_conversas() to authenticated;
