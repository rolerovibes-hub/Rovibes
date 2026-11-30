-- 064: a equipe do estabelecimento também aceita contas de trabalho (e-mail + senha).
-- Antes, só os usuários antigos do sistema (código + usuário) podiam ser membros.

create or replace function public.eh_conta_sistema(p_usuario uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.contas_sistema where usuario_id = p_usuario)
      or exists (select 1 from public.contas_trabalho where usuario_id = p_usuario);
$$;

create or replace function public.membros_so_sistema()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.contas_trabalho t where t.usuario_id = new.usuario_id) then
    return new;
  end if;
  if not exists (select 1 from public.contas_sistema c where c.usuario_id = new.usuario_id and c.estabelecimento_id = new.estabelecimento_id) then
    raise exception 'A equipe é formada por contas de trabalho do RoVibes. Convide a pessoa pela tela Equipe.';
  end if;
  return new;
end $$;

select 'Atualização 064 aplicada: a equipe aceita contas de trabalho.' as resultado;
