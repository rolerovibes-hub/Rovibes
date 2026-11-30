-- 061: ligar a conta Mercado Pago (anfitrião ou estabelecimento) ao RoVibes pelo próprio Mercado Pago (OAuth).
-- Os tokens ficam só no servidor; o App vê apenas se está conectado e o e-mail da conta.

alter table public.mp_contas add column if not exists mp_email text;
alter table public.mp_contas_pessoas add column if not exists mp_email text;

-- Pedidos de ligação em andamento (o "state" que vai e volta do Mercado Pago). Só o servidor usa.
create table if not exists public.mp_conexoes (
  estado text primary key,
  usuario_id uuid not null references auth.users(id) on delete cascade,
  estabelecimento_id uuid references public.estabelecimentos(id) on delete cascade,
  volta text not null,
  criado_em timestamptz not null default now()
);
alter table public.mp_conexoes enable row level security;
revoke all on public.mp_conexoes from anon, authenticated;

-- Situação da minha conta (anfitrião).
create or replace function public.minha_conta_mp()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'conectado', c.usuario_id is not null and (c.expira_em is null or c.expira_em > now()),
    'vencida', c.expira_em is not null and c.expira_em <= now(),
    'email', c.mp_email,
    'conectado_em', c.conectado_em)
    from (select 1) x left join public.mp_contas_pessoas c on c.usuario_id = auth.uid();
$$;

-- Situação da conta do estabelecimento (quem administra o financeiro).
create or replace function public.conta_mp_estab(p_estab uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not (public.eh_proprietario(p_estab) or coalesce(public.papel_em(p_estab) = 'gestor', false) or public.eh_admin()) then
    raise exception 'Só o dono ou a gestão veem a conta de recebimento.';
  end if;
  select jsonb_build_object(
    'conectado', c.estabelecimento_id is not null and (c.expira_em is null or c.expira_em > now()),
    'vencida', c.expira_em is not null and c.expira_em <= now(),
    'email', c.mp_email,
    'conectado_em', c.conectado_em)
    into r
    from (select 1) x left join public.mp_contas c on c.estabelecimento_id = p_estab;
  return r;
end $$;

-- Quem pode ligar/desligar a conta do estabelecimento (usado pelo servidor com o login da pessoa).
create or replace function public.pode_conectar_mp(p_estab uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.eh_proprietario(p_estab) or coalesce(public.papel_em(p_estab) = 'gestor', false) or public.eh_admin();
$$;

revoke execute on function public.minha_conta_mp(), public.conta_mp_estab(uuid), public.pode_conectar_mp(uuid) from public, anon;
grant execute on function public.minha_conta_mp(), public.conta_mp_estab(uuid), public.pode_conectar_mp(uuid) to authenticated;

select 'Atualização 061 aplicada: conectar a conta Mercado Pago (anfitriões e estabelecimentos).' as resultado;
