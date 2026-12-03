-- 070: conta os compartilhamentos das publicações (de pessoas e de lugares).
-- Cada pessoa conta uma vez por publicação, mesmo compartilhando várias vezes.
-- Pode rodar de novo sem problema.

create table if not exists public.compartilhamentos (
  tipo text not null check (tipo in ('pessoa', 'lugar')),
  publicacao_id uuid not null,
  usuario_id uuid not null references auth.users(id) on delete cascade,
  criado_em timestamptz not null default now(),
  primary key (tipo, publicacao_id, usuario_id)
);
create index if not exists compartilhamentos_usuario_idx on public.compartilhamentos (usuario_id);
alter table public.compartilhamentos enable row level security;
-- Sem leitura direta: o App só vê os totais pelas funções abaixo.

-- Registra o compartilhamento de quem está logado e devolve o total novo.
create or replace function public.registrar_compartilhamento(p_tipo text, p_id uuid)
returns int language plpgsql security definer set search_path = public as $$
declare v_total int;
begin
  if auth.uid() is null then raise exception 'Entre na sua conta.'; end if;
  if p_tipo not in ('pessoa', 'lugar') then raise exception 'Tipo inválido.'; end if;
  if p_tipo = 'pessoa' and not exists (select 1 from public.publicacoes_pessoas where id = p_id) then raise exception 'Publicação não encontrada.'; end if;
  if p_tipo = 'lugar' and not exists (select 1 from public.publicacoes where id = p_id) then raise exception 'Publicação não encontrada.'; end if;
  insert into public.compartilhamentos (tipo, publicacao_id, usuario_id) values (p_tipo, p_id, auth.uid())
  on conflict do nothing;
  select count(*)::int into v_total from public.compartilhamentos where tipo = p_tipo and publicacao_id = p_id;
  return v_total;
end $$;
revoke execute on function public.registrar_compartilhamento(text, uuid) from public, anon;
grant execute on function public.registrar_compartilhamento(text, uuid) to authenticated;

-- Totais de várias publicações de uma vez (para o Feed).
create or replace function public.contar_compartilhamentos(p_tipo text, p_ids uuid[])
returns table (publicacao_id uuid, total int) language sql stable security definer set search_path = public as $$
  select c.publicacao_id, count(*)::int from public.compartilhamentos c
   where c.tipo = p_tipo and c.publicacao_id = any(p_ids)
   group by c.publicacao_id;
$$;
revoke execute on function public.contar_compartilhamentos(text, uuid[]) from public;
grant execute on function public.contar_compartilhamentos(text, uuid[]) to anon, authenticated;

select 'Atualização 070 aplicada: compartilhamentos das publicações contados.' as resultado;
