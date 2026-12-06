-- 074: Lives ao vivo dos rolês (vídeo pelo Cloudflare Stream, WebRTC).
-- • Só quem está com check-in válido entra ao vivo, e a live fica marcada no lugar do check-in.
-- • Máximo de 60 minutos; sem gravação (quando acaba, some).
-- • Quem pode assistir segue a privacidade do perfil (aberto: todos; privado: seguidores), bloqueios e pausa.
-- • A live é criada e encerrada pela função do servidor "lives" (precisa da chave da Cloudflare).
-- Pode rodar de novo sem problema.

create table if not exists public.lives (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references auth.users(id) on delete cascade,
  estabelecimento_id uuid not null references public.estabelecimentos(id) on delete cascade,
  stream_uid text not null,
  whep_url text not null,
  iniciada_em timestamptz not null default now(),
  termina_em timestamptz not null default now() + interval '60 minutes',
  encerrada_em timestamptz,
  encerrada_por text check (encerrada_por in ('pessoa', 'tempo', 'moderacao'))
);
create index if not exists lives_abertas_lugar on public.lives (estabelecimento_id) where encerrada_em is null;
create index if not exists lives_abertas_pessoa on public.lives (usuario_id) where encerrada_em is null;
alter table public.lives enable row level security;
drop policy if exists lives_minhas on public.lives;
create policy lives_minhas on public.lives for select to authenticated using (usuario_id = auth.uid());
-- Criar e encerrar: só pela função do servidor (chave de serviço).

-- Check-in válido de uma pessoa agora (usado pela função do servidor).
create or replace function public.live_checkin_de(p_usuario uuid)
returns table (estabelecimento_id uuid, nome text)
language sql stable security definer set search_path = public as $$
  select c.estabelecimento_id, e.nome
    from public.checkins c join public.estabelecimentos e on e.id = c.estabelecimento_id
   where c.usuario_id = p_usuario and public.presente(c)
   order by c.criado_em desc limit 1;
$$;
revoke execute on function public.live_checkin_de(uuid) from public, anon, authenticated;

-- Lives no ar que quem está vendo pode assistir (todas, ou só de um lugar).
create or replace function public.lives_agora(p_estab uuid default null)
returns table (id uuid, usuario_id uuid, nome text, usuario text, foto_url text, estabelecimento_id uuid, lugar text,
               logo_url text, whep_url text, iniciada_em timestamptz, termina_em timestamptz)
language sql stable security definer set search_path = public as $$
  select l.id, l.usuario_id, p.nome, p.usuario, p.foto_url, l.estabelecimento_id, e.nome, e.logo_url, l.whep_url, l.iniciada_em, l.termina_em
    from public.lives l
    join public.perfis p on p.id = l.usuario_id
    join public.estabelecimentos e on e.id = l.estabelecimento_id
   where l.encerrada_em is null and l.termina_em > now()
     and (p_estab is null or l.estabelecimento_id = p_estab)
     and not p.suspenso
     and public.ve_publicacoes_de(l.usuario_id)
   order by l.iniciada_em desc
   limit 50;
$$;
revoke execute on function public.lives_agora(uuid) from public, anon;
grant execute on function public.lives_agora(uuid) to authenticated;

-- Uma live para assistir (some quando acaba ou quando a pessoa não pode ver).
create or replace function public.live_para_assistir(p_id uuid)
returns table (id uuid, usuario_id uuid, nome text, usuario text, foto_url text, estabelecimento_id uuid, lugar text,
               logo_url text, whep_url text, iniciada_em timestamptz, termina_em timestamptz)
language sql stable security definer set search_path = public as $$
  select l.id, l.usuario_id, p.nome, p.usuario, p.foto_url, l.estabelecimento_id, e.nome, e.logo_url, l.whep_url, l.iniciada_em, l.termina_em
    from public.lives l
    join public.perfis p on p.id = l.usuario_id
    join public.estabelecimentos e on e.id = l.estabelecimento_id
   where l.id = p_id and l.encerrada_em is null and l.termina_em > now()
     and not p.suspenso
     and public.ve_publicacoes_de(l.usuario_id);
$$;
revoke execute on function public.live_para_assistir(uuid) from public, anon;
grant execute on function public.live_para_assistir(uuid) to authenticated;

-- Gestão RoVibes: todas as lives no ar (inclusive de perfis privados), para poder encerrar.
create or replace function public.lives_gestao()
returns table (id uuid, nome text, usuario text, lugar text, iniciada_em timestamptz, termina_em timestamptz)
language sql stable security definer set search_path = public as $$
  select l.id, p.nome, p.usuario, e.nome, l.iniciada_em, l.termina_em
    from public.lives l
    join public.perfis p on p.id = l.usuario_id
    join public.estabelecimentos e on e.id = l.estabelecimento_id
   where public.eh_admin() and l.encerrada_em is null and l.termina_em > now()
   order by l.iniciada_em desc;
$$;
revoke execute on function public.lives_gestao() from public, anon;
grant execute on function public.lives_gestao() to authenticated;
