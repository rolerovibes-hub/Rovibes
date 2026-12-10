-- Notificações no estilo do pin do mapa (aprovado): o App agrupa por publicação e por tipo.
-- 1) notificacoes_detalhadas: as mesmas notificações de sempre, com quem fez (rosto) e a publicação (capa).
-- 2) interacoes_da_publicacao: quem brindou, resenhou e compartilhou uma publicação (lista ao tocar nos quadrinhos).
create or replace function public.notificacoes_detalhadas(p_limite int default 80)
returns table (id uuid, tipo text, titulo text, texto text, link text, criado_em timestamptz,
               ator jsonb, alvo_tipo text, alvo_id uuid, capa text, video boolean)
language sql stable security definer set search_path = public as $$
  with n as (
    select n.*, regexp_match(n.link, '(pessoa|lugar)[:/]([0-9a-f-]{36})') m
      from public.notificacoes n
     where n.usuario_id = auth.uid() and n.tipo <> 'mensagem'
     order by n.criado_em desc
     limit least(coalesce(p_limite, 80), 150)
  )
  select n.id, n.tipo, n.titulo, n.texto, n.link, n.criado_em,
         case when p.id is not null then jsonb_build_object('id', p.id, 'nome', p.nome, 'usuario', p.usuario, 'foto_url', p.foto_url) end,
         n.m[1], n.m[2]::uuid,
         case n.m[1] when 'pessoa' then coalesce(pp.foto_url, pp.fotos[1]) when 'lugar' then pl.foto_url end,
         coalesce(pp.video_url is not null, false)
    from n
    left join public.perfis p on p.id = n.ator_id and not p.suspenso
    left join public.publicacoes_pessoas pp on n.m[1] = 'pessoa' and pp.id = n.m[2]::uuid
    left join public.publicacoes pl on n.m[1] = 'lugar' and pl.id = n.m[2]::uuid
   order by n.criado_em desc;
$$;

create or replace function public.interacoes_da_publicacao(p_tipo text, p_id uuid)
returns table (tipo text, id uuid, nome text, usuario text, foto_url text, quando timestamptz, sou_eu boolean, sigo boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if p_tipo = 'pessoa' then
    if not exists (select 1 from public.publicacoes_pessoas p
                    where p.id = p_id and (p.usuario_id = auth.uid() or (not p.oculto and public.ve_publicacoes_de(p.usuario_id)))) then
      return;
    end if;
  elsif p_tipo = 'lugar' then
    if not exists (select 1 from public.publicacoes p where p.id = p_id and (p.situacao = 'publicada' or public.eh_membro(p.estabelecimento_id))) then
      return;
    end if;
  else
    return;
  end if;
  return query
  with x as (
    select 'brinde'::text t, c.usuario_id u, c.criado_em q from public.curtidas_pessoas c where p_tipo = 'pessoa' and c.publicacao_id = p_id
    union all
    select 'brinde', c.usuario_id, c.criado_em from public.curtidas c where p_tipo = 'lugar' and c.publicacao_id = p_id
    union all
    select 'resenha', c.usuario_id, max(c.criado_em) from public.comentarios c
     where not c.apagado and c.usuario_id is not null and not c.como_estab
       and ((p_tipo = 'pessoa' and c.publicacao_pessoa_id = p_id) or (p_tipo = 'lugar' and c.publicacao_lugar_id = p_id))
     group by c.usuario_id
    union all
    select 'compartilhamento', s.usuario_id, s.criado_em from public.compartilhamentos s where s.tipo = p_tipo and s.publicacao_id = p_id
  )
  select x.t, pf.id, pf.nome, pf.usuario, pf.foto_url, x.q, pf.id = auth.uid(), public.segue(auth.uid(), pf.id)
    from x join public.perfis pf on pf.id = x.u
   where not coalesce(pf.suspenso, false) and not public.bloqueado_entre(pf.id, auth.uid())
   order by x.q desc
   limit 600;
end $$;

revoke all on function public.notificacoes_detalhadas(int), public.interacoes_da_publicacao(text, uuid) from public, anon;
grant execute on function public.notificacoes_detalhadas(int), public.interacoes_da_publicacao(text, uuid) to authenticated;
