-- Grupos de rolê temporários (aprovado):
-- * Some em 24 h se ninguém confirmar presença.
-- * Com presença confirmada, some 24 h depois do horário combinado (horário do plano; ou o fim do dia escolhido).
-- * Para confirmar, a pessoa escolhe o dia (hoje, amanhã ou outro).
-- * "Permanecer no grupo": quando o prazo acaba, o grupo continua só para quem escolheu e some para os demais.
-- * Comunidades não entram nessa regra. Grupos que já existiam ganham 24 h a partir de agora (ninguém é pego de surpresa).
alter table public.plano_respostas add column if not exists dia date;
alter table public.conversas add column if not exists prazo_inicio timestamptz not null default now();
alter table public.conversas add column if not exists permanente boolean not null default false;
alter table public.conversa_membros add column if not exists permanecer boolean not null default false;

create or replace function public.prazo_do_role(p_conversa uuid)
returns timestamptz language sql stable security definer set search_path = public as $$
  with c as (
    select c.* from public.conversas c
     where c.id = p_conversa and c.tipo = 'role' and not c.permanente
       and not exists (select 1 from public.comunidades k where k.conversa_id = c.id)
  ),
  conf as (
    select max(r.dia) dia, max(r.atualizado_em) quando_resp, count(*) n
      from public.plano_respostas r where r.conversa_id = p_conversa and r.resposta = 'vou'
  ),
  pl as (
    select max(p.quando) quando from public.planos p
     where p.conversa_id = p_conversa and p.situacao <> 'cancelado' and p.quando is not null
  )
  select greatest(
           c.prazo_inicio + interval '24 hours',
           case when conf.n = 0 then c.prazo_inicio + interval '24 hours'
                else coalesce(pl.quando, ((conf.dia + 1)::timestamp at time zone 'America/Sao_Paulo'), conf.quando_resp) + interval '24 hours' end)
    from c, conf, pl;
$$;

-- Informações do prazo para o topo do grupo e para "Sobre este grupo".
create or replace function public.info_role(p_conversa uuid)
returns table (prazo timestamptz, confirmado boolean, permaneco boolean, permanecem int, permanente boolean)
language sql stable security definer set search_path = public as $$
  select public.prazo_do_role(p_conversa),
         exists (select 1 from public.plano_respostas r where r.conversa_id = p_conversa and r.resposta = 'vou'),
         coalesce((select m.permanecer from public.conversa_membros m where m.conversa_id = p_conversa and m.usuario_id = auth.uid()), false),
         (select count(*)::int from public.conversa_membros m where m.conversa_id = p_conversa and m.situacao = 'ativo' and m.permanecer),
         c.permanente
    from public.conversas c
   where c.id = p_conversa and public.pode_ver_conversa(p_conversa);
$$;

create or replace function public.definir_permanecer(p_conversa uuid, p_permanecer boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.conversa_membros set permanecer = coalesce(p_permanecer, false)
   where conversa_id = p_conversa and usuario_id = auth.uid() and situacao = 'ativo';
  if not found then raise exception 'Você não está neste grupo.'; end if;
end $$;

-- Confirmar ida escolhendo o dia (hoje, amanhã ou outro).
create or replace function public.confirmar_ida(p_plano uuid, p_dia date)
returns void language plpgsql security definer set search_path = public as $$
declare p public.planos; v_hoje date := (now() at time zone 'America/Sao_Paulo')::date; v_txt text;
begin
  perform public.exigir_conta_ativa();
  p := public.exigir_plano(p_plano);
  if p.situacao = 'cancelado' then raise exception 'Este plano foi cancelado.'; end if;
  if p_dia is null or p_dia < v_hoje then raise exception 'Escolha hoje ou um dia mais pra frente.'; end if;
  if p_dia > v_hoje + 90 then raise exception 'Escolha um dia nos próximos 3 meses.'; end if;
  insert into public.plano_respostas (plano_id, usuario_id, conversa_id, resposta, dia)
  values (p_plano, auth.uid(), p.conversa_id, 'vou', p_dia)
  on conflict (plano_id, usuario_id) do update set resposta = 'vou', dia = excluded.dia, atualizado_em = now();
  v_txt := case when p_dia = v_hoje then 'hoje' when p_dia = v_hoje + 1 then 'amanhã' else to_char(p_dia, 'DD/MM') end;
  perform public.mensagem_sistema(p.conversa_id, public.nome_curto(auth.uid()) || ' confirmou presença · ' || v_txt);
end $$;

-- Limpeza de hora em hora: grupo vencido some; quem escolheu permanecer continua (o grupo vira permanente só para essas pessoas).
create or replace function public.limpar_roles_vencidos()
returns int language plpgsql security definer set search_path = public as $$
declare c record; n int := 0;
begin
  for c in
    select x.id from public.conversas x
     where x.tipo = 'role' and not x.permanente
       and not exists (select 1 from public.comunidades k where k.conversa_id = x.id)
       and public.prazo_do_role(x.id) < now()
     limit 500
  loop
    if exists (select 1 from public.conversa_membros m where m.conversa_id = c.id and m.situacao = 'ativo' and m.permanecer) then
      update public.conversa_membros set situacao = 'saiu' where conversa_id = c.id and situacao <> 'saiu' and not permanecer;
      update public.conversas set permanente = true where id = c.id;
      perform public.mensagem_sistema(c.id, 'O prazo do rolê acabou. O grupo continua só para quem escolheu permanecer.');
    else
      delete from public.conversas where id = c.id;
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

revoke all on function public.prazo_do_role(uuid), public.info_role(uuid), public.definir_permanecer(uuid, boolean), public.confirmar_ida(uuid, date), public.limpar_roles_vencidos() from public, anon;
grant execute on function public.info_role(uuid), public.definir_permanecer(uuid, boolean), public.confirmar_ida(uuid, date) to authenticated;

select cron.schedule('limpar-roles-vencidos', '7 * * * *', 'select public.limpar_roles_vencidos()');
