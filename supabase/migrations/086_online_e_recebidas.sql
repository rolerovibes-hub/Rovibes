-- Quem está online + "recebida" no chat individual (aprovado).
-- O App avisa "estou aqui" a cada minuto enquanto está aberto (perfis.visto_em). Online = visto nos últimos 2 min.
-- Privacidade: "Mostrar quando estou online" (perfis.mostrar_online); quem desliga não aparece e também não vê os outros.
-- Recebida: conversa_membros.recebida_em avança quando o App da pessoa está aberto e há mensagem nova para ela.
alter table public.perfis add column if not exists visto_em timestamptz;
alter table public.perfis add column if not exists mostrar_online boolean not null default true;
alter table public.conversa_membros add column if not exists recebida_em timestamptz;

create or replace function public.estou_online()
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  update public.perfis set visto_em = now() where id = auth.uid() and (visto_em is null or visto_em < now() - interval '30 seconds');
  -- Só mexe nas conversas com mensagem nova de outra pessoa (evita avisos à toa no tempo real).
  update public.conversa_membros m set recebida_em = now()
   where m.usuario_id = auth.uid() and m.situacao = 'ativo'
     and exists (select 1 from public.mensagens x where x.conversa_id = m.conversa_id and x.autor_id is distinct from auth.uid()
                   and x.criado_em > coalesce(m.recebida_em, '-infinity'::timestamptz) and x.criado_em > now() - interval '30 days');
end $$;

create or replace function public.definir_mostrar_online(p_mostrar boolean)
returns void language sql security definer set search_path = public as $$
  update public.perfis set mostrar_online = coalesce(p_mostrar, true) where id = auth.uid();
$$;

-- Presença de pessoas que eu sigo ou com quem converso. Sem resultado se eu escondi a minha (reciprocidade).
create or replace function public.presenca(p_ids uuid[])
returns table (id uuid, online boolean, visto_em timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, p.visto_em > now() - interval '2 minutes', p.visto_em
    from public.perfis p
   where p.id = any (p_ids[1:200]) and p.id <> auth.uid() and p.mostrar_online and not p.suspenso
     and exists (select 1 from public.perfis eu where eu.id = auth.uid() and eu.mostrar_online)
     and not public.bloqueado_entre(p.id, auth.uid())
     and (public.segue(auth.uid(), p.id) or exists (
           select 1 from public.conversa_membros a join public.conversa_membros b on b.conversa_id = a.conversa_id
            where a.usuario_id = auth.uid() and b.usuario_id = p.id and a.situacao = 'ativo' and b.situacao in ('ativo', 'pedido')));
$$;

-- Fila "Online agora" das Mensagens: quem eu sigo e está online (com a conversa direta, se já existir).
create or replace function public.amigos_online()
returns table (id uuid, nome text, usuario text, foto_url text, conversa_id uuid)
language sql stable security definer set search_path = public as $$
  select p.id, p.nome, p.usuario, p.foto_url,
         (select c.id from public.conversas c join public.conversa_membros a on a.conversa_id = c.id and a.usuario_id = auth.uid()
            join public.conversa_membros b on b.conversa_id = c.id and b.usuario_id = p.id
           where c.tipo = 'direta' limit 1)
    from public.seguidores_pessoas s join public.perfis p on p.id = s.seguido_id
   where s.seguidor_id = auth.uid() and s.situacao = 'ativo'
     and p.mostrar_online and not p.suspenso and p.visto_em > now() - interval '2 minutes'
     and exists (select 1 from public.perfis eu where eu.id = auth.uid() and eu.mostrar_online)
     and not public.bloqueado_entre(p.id, auth.uid())
   order by p.visto_em desc
   limit 30;
$$;

-- Recebida/lida de cada membro (para os ✓ do chat individual).
create or replace function public.recibos_conversa(p_conversa uuid)
returns table (usuario_id uuid, recebida_em timestamptz, lida_em timestamptz)
language sql stable security definer set search_path = public as $$
  select m.usuario_id, greatest(m.recebida_em, m.lida_em), m.lida_em
    from public.conversa_membros m
   where m.conversa_id = p_conversa and m.usuario_id <> auth.uid() and public.pode_ver_conversa(p_conversa);
$$;

revoke all on function public.estou_online(), public.definir_mostrar_online(boolean), public.presenca(uuid[]), public.amigos_online(), public.recibos_conversa(uuid) from public, anon;
grant execute on function public.estou_online(), public.definir_mostrar_online(boolean), public.presenca(uuid[]), public.amigos_online(), public.recibos_conversa(uuid) to authenticated;

-- Bolinha verde na lista de Mensagens: presença do outro lado de cada conversa direta.
create or replace function public.presenca_conversas()
returns table (conversa_id uuid, online boolean, visto_em timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, p.visto_em > now() - interval '2 minutes', p.visto_em
    from public.conversa_membros a
    join public.conversas c on c.id = a.conversa_id and c.tipo = 'direta'
    join public.conversa_membros b on b.conversa_id = c.id and b.usuario_id <> a.usuario_id
    join public.perfis p on p.id = b.usuario_id and p.mostrar_online and not p.suspenso
   where a.usuario_id = auth.uid() and a.situacao = 'ativo'
     and exists (select 1 from public.perfis eu where eu.id = auth.uid() and eu.mostrar_online)
     and not public.bloqueado_entre(p.id, auth.uid());
$$;
revoke all on function public.presenca_conversas() from public, anon;
grant execute on function public.presenca_conversas() to authenticated;

-- Lista de Mensagens: para cada conversa direta, presença do outro lado (se permitido) e até onde ele recebeu/leu.
create or replace function public.estado_diretas()
returns table (conversa_id uuid, online boolean, visto_em timestamptz, recebida_em timestamptz, lida_em timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id,
         case when p.mostrar_online and eu.mostrar_online then p.visto_em > now() - interval '2 minutes' else false end,
         case when p.mostrar_online and eu.mostrar_online then p.visto_em end,
         greatest(b.recebida_em, b.lida_em), b.lida_em
    from public.conversa_membros a
    join public.perfis eu on eu.id = a.usuario_id
    join public.conversas c on c.id = a.conversa_id and c.tipo = 'direta'
    join public.conversa_membros b on b.conversa_id = c.id and b.usuario_id <> a.usuario_id
    join public.perfis p on p.id = b.usuario_id and not p.suspenso
   where a.usuario_id = auth.uid() and a.situacao = 'ativo'
     and not public.bloqueado_entre(p.id, auth.uid());
$$;
revoke all on function public.estado_diretas() from public, anon;
grant execute on function public.estado_diretas() to authenticated;
