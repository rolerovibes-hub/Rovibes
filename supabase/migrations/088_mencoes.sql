-- Menções nas publicações (aprovado): @usuario na legenda vira link para o perfil, avisa a pessoa
-- e a publicação aparece no perfil dela em "Marcações".
create table if not exists public.mencoes (
  publicacao_id uuid not null references public.publicacoes_pessoas(id) on delete cascade,
  usuario_id uuid not null references auth.users(id) on delete cascade,
  autor_id uuid not null references auth.users(id) on delete cascade,
  criado_em timestamptz not null default now(),
  primary key (publicacao_id, usuario_id)
);
create index if not exists mencoes_usuario_idx on public.mencoes (usuario_id, criado_em desc);
alter table public.mencoes enable row level security;

create or replace function public.registrar_mencoes()
returns trigger language plpgsql security definer set search_path = public as $$
declare v record;
begin
  if tg_op = 'UPDATE' and new.texto is not distinct from old.texto then return new; end if;
  delete from public.mencoes m where m.publicacao_id = new.id
     and not exists (select 1 from public.perfis p where p.id = m.usuario_id
                       and lower(coalesce(new.texto, '')) ~ ('@' || replace(p.usuario, '.', '\.') || '([^a-z0-9._]|$)'));
  for v in
    select distinct p.id
      from regexp_matches(lower(coalesce(new.texto, '')), '@([a-z0-9._]{2,30})', 'g') as m(u)
      join public.perfis p on p.usuario = m.u[1]
     where p.id <> new.usuario_id and not p.suspenso and not public.bloqueado_entre(p.id, new.usuario_id)
     limit 10
  loop
    insert into public.mencoes (publicacao_id, usuario_id, autor_id) values (new.id, v.id, new.usuario_id)
    on conflict do nothing;
    if found then
      perform public.notificar(v.id, new.usuario_id, 'mencao', public.primeiro_nome(new.usuario_id) || ' mencionou você numa publicação',
                               left(coalesce(new.texto, ''), 120), '/publicacao/pessoa/' || new.id, 'mencao:' || new.id || ':' || v.id, null);
    end if;
  end loop;
  return new;
end $$;
drop trigger if exists mencoes_publicacao on public.publicacoes_pessoas;
create trigger mencoes_publicacao after insert or update of texto on public.publicacoes_pessoas
  for each row execute function public.registrar_mencoes();

create or replace function public.sugerir_mencoes(p_termo text)
returns table (id uuid, nome text, usuario text, foto_url text)
language sql stable security definer set search_path = public as $$
  select p.id, p.nome, p.usuario, p.foto_url
    from public.perfis p
   where p.id <> auth.uid() and not p.suspenso and p.usuario is not null
     and (p.usuario like lower(coalesce(p_termo, '')) || '%' or public.texto_busca(p.nome) like public.texto_busca(coalesce(p_termo, '')) || '%')
     and (public.segue(auth.uid(), p.id) or public.segue(p.id, auth.uid()))
     and not public.bloqueado_entre(p.id, auth.uid())
   order by public.segue(auth.uid(), p.id) desc, p.nome
   limit 8;
$$;

create or replace function public.marcacoes_de(p_pessoa uuid)
returns table (id uuid, foto_url text, video boolean, criado_em timestamptz)
language sql stable security definer set search_path = public as $$
  select pp.id, coalesce(pp.foto_url, pp.fotos[1]), pp.video_url is not null, pp.criado_em
    from public.mencoes m join public.publicacoes_pessoas pp on pp.id = m.publicacao_id
   where m.usuario_id = p_pessoa and not pp.oculto and public.ve_publicacoes_de(pp.usuario_id) and public.ve_publicacoes_de(p_pessoa)
   order by pp.criado_em desc
   limit 90;
$$;

revoke all on function public.sugerir_mencoes(text), public.marcacoes_de(uuid) from public, anon;
grant execute on function public.sugerir_mencoes(text), public.marcacoes_de(uuid) to authenticated;
