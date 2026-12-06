-- 074: Lives ao vivo dos rolês (vídeo pelo Cloudflare Realtime, WebRTC; serviço "rovibes-lives").
-- • Só quem está com check-in válido entra ao vivo, e a live fica marcada no lugar do check-in.
-- • Máximo de 60 minutos; sem gravação (quando acaba, some).
-- • Quem pode assistir segue a privacidade do perfil (aberto: todos; privado: seguidores), bloqueios e pausa.
-- Pode rodar de novo sem problema (inclusive por cima da versão anterior desta atualização).

create table if not exists public.lives (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references auth.users(id) on delete cascade,
  estabelecimento_id uuid not null references public.estabelecimentos(id) on delete cascade,
  sfu_sessao text,
  iniciada_em timestamptz not null default now(),
  termina_em timestamptz not null default now() + interval '60 minutes',
  encerrada_em timestamptz,
  encerrada_por text check (encerrada_por in ('pessoa', 'tempo', 'moderacao'))
);
-- Versão anterior (Stream): troca as colunas antigas pela sessão do Realtime.
alter table public.lives add column if not exists sfu_sessao text;
alter table public.lives drop column if exists stream_uid;
alter table public.lives drop column if exists whep_url;
create index if not exists lives_abertas_lugar on public.lives (estabelecimento_id) where encerrada_em is null;
create index if not exists lives_abertas_pessoa on public.lives (usuario_id) where encerrada_em is null;
alter table public.lives enable row level security;
drop policy if exists lives_minhas on public.lives;
create policy lives_minhas on public.lives for select to authenticated using (usuario_id = auth.uid());
-- Criar e encerrar só pelas funções abaixo.
drop function if exists public.live_checkin_de(uuid);

-- Entrar ao vivo: confere conta e check-in, fecha alguma live anterior aberta e cria a nova.
create or replace function public.iniciar_live()
returns table (id uuid, termina_em timestamptz, lugar text, estabelecimento_id uuid)
language plpgsql security definer set search_path = public as $$
declare v_estab uuid; v_nome text; v_id uuid; v_fim timestamptz;
begin
  if auth.uid() is null then raise exception 'Entre na sua conta.'; end if;
  if exists (select 1 from public.perfis p where p.id = auth.uid() and p.suspenso) then
    raise exception 'Sua conta não pode entrar ao vivo agora.';
  end if;
  select c.estabelecimento_id, e.nome into v_estab, v_nome
    from public.checkins c join public.estabelecimentos e on e.id = c.estabelecimento_id
   where c.usuario_id = auth.uid() and public.presente(c)
   order by c.criado_em desc limit 1;
  if v_estab is null then raise exception 'Faça check-in para entrar ao vivo.'; end if;
  update public.lives l set encerrada_em = now(), encerrada_por = 'pessoa'
   where l.usuario_id = auth.uid() and l.encerrada_em is null;
  insert into public.lives (usuario_id, estabelecimento_id) values (auth.uid(), v_estab)
  returning lives.id, lives.termina_em into v_id, v_fim;
  return query select v_id, v_fim, v_nome, v_estab;
end $$;

-- Encerrar: quem transmite, ou a equipe RoVibes (moderação).
create or replace function public.encerrar_live(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_dono uuid;
begin
  select l.usuario_id into v_dono from public.lives l where l.id = p_id;
  if v_dono is null then raise exception 'Live não encontrada.'; end if;
  if v_dono = auth.uid() then
    update public.lives set encerrada_em = now(), encerrada_por = 'pessoa' where id = p_id and encerrada_em is null;
  elsif public.eh_admin() then
    update public.lives set encerrada_em = now(), encerrada_por = 'moderacao' where id = p_id and encerrada_em is null;
  else
    raise exception 'Só quem está transmitindo ou a equipe RoVibes encerra a live.';
  end if;
end $$;

-- O serviço de vídeo guarda a sessão de quem transmite (chamado com o login dessa pessoa).
create or replace function public.registrar_sessao_live(p_id uuid, p_sessao text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  update public.lives set sfu_sessao = left(p_sessao, 100)
   where id = p_id and usuario_id = auth.uid() and encerrada_em is null and termina_em > now();
  return found;
end $$;

-- O serviço de vídeo pergunta, com o login de quem quer assistir, de qual sessão puxar o vídeo.
-- Só responde se a pessoa pode ver essa live agora.
create or replace function public.sessao_da_live(p_id uuid)
returns text language sql stable security definer set search_path = public as $$
  select l.sfu_sessao
    from public.lives l join public.perfis p on p.id = l.usuario_id
   where l.id = p_id and l.encerrada_em is null and l.termina_em > now()
     and not p.suspenso and public.ve_publicacoes_de(l.usuario_id);
$$;

-- Lives no ar que quem está vendo pode assistir (todas, ou só de um lugar).
drop function if exists public.lives_agora(uuid);
create function public.lives_agora(p_estab uuid default null)
returns table (id uuid, usuario_id uuid, nome text, usuario text, foto_url text, estabelecimento_id uuid, lugar text,
               logo_url text, iniciada_em timestamptz, termina_em timestamptz)
language sql stable security definer set search_path = public as $$
  select l.id, l.usuario_id, p.nome, p.usuario, p.foto_url, l.estabelecimento_id, e.nome, e.logo_url, l.iniciada_em, l.termina_em
    from public.lives l
    join public.perfis p on p.id = l.usuario_id
    join public.estabelecimentos e on e.id = l.estabelecimento_id
   where l.encerrada_em is null and l.termina_em > now() and l.sfu_sessao is not null
     and (p_estab is null or l.estabelecimento_id = p_estab)
     and not p.suspenso
     and public.ve_publicacoes_de(l.usuario_id)
   order by l.iniciada_em desc
   limit 50;
$$;

-- Uma live para assistir (some quando acaba ou quando a pessoa não pode ver).
drop function if exists public.live_para_assistir(uuid);
create function public.live_para_assistir(p_id uuid)
returns table (id uuid, usuario_id uuid, nome text, usuario text, foto_url text, estabelecimento_id uuid, lugar text,
               logo_url text, iniciada_em timestamptz, termina_em timestamptz)
language sql stable security definer set search_path = public as $$
  select l.id, l.usuario_id, p.nome, p.usuario, p.foto_url, l.estabelecimento_id, e.nome, e.logo_url, l.iniciada_em, l.termina_em
    from public.lives l
    join public.perfis p on p.id = l.usuario_id
    join public.estabelecimentos e on e.id = l.estabelecimento_id
   where l.id = p_id and l.encerrada_em is null and l.termina_em > now()
     and not p.suspenso
     and public.ve_publicacoes_de(l.usuario_id);
$$;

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

revoke execute on function public.iniciar_live() from public, anon;
revoke execute on function public.encerrar_live(uuid) from public, anon;
revoke execute on function public.registrar_sessao_live(uuid, text) from public, anon;
revoke execute on function public.sessao_da_live(uuid) from public, anon;
revoke execute on function public.lives_agora(uuid) from public, anon;
revoke execute on function public.live_para_assistir(uuid) from public, anon;
revoke execute on function public.lives_gestao() from public, anon;
grant execute on function public.iniciar_live() to authenticated;
grant execute on function public.encerrar_live(uuid) to authenticated;
grant execute on function public.registrar_sessao_live(uuid, text) to authenticated;
grant execute on function public.sessao_da_live(uuid) to authenticated;
grant execute on function public.lives_agora(uuid) to authenticated;
grant execute on function public.live_para_assistir(uuid) to authenticated;
grant execute on function public.lives_gestao() to authenticated;
