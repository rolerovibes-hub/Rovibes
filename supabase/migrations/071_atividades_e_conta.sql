-- 071: Configurações › Atividades e Conta (pausar e excluir).
-- Pode rodar de novo sem problema.
--
-- Pausar: o perfil e as publicações somem para todo mundo; voltam sozinhos quando a pessoa entra de novo.
-- Excluir: igual à pausa por 30 dias; se a pessoa não voltar nesse prazo, a conta é apagada de vez.
-- A moderação (suspenso) continua separada e não é tocada aqui.

alter table public.perfis add column if not exists pausada_em timestamptz;
alter table public.perfis add column if not exists exclusao_em timestamptz;

-- Só a própria pessoa (pelas funções abaixo) ou a administração mudam a pausa/exclusão.
create or replace function public.proteger_perfil()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_admin() then
    new.suspenso := old.suspenso;
    new.advertencias := old.advertencias;
    if coalesce(current_setting('rovibes.conta_propria', true), '') <> '1' then
      new.pausada_em := old.pausada_em;
      new.exclusao_em := old.exclusao_em;
    end if;
  end if;
  return new;
end $$;

-- Conta pausada (ou com exclusão marcada) fica invisível como se tivesse bloqueado todo mundo.
-- Feed, busca, perfis, stories, comentários e chat já respeitam esta regra.
create or replace function public.bloqueado_entre(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.bloqueios where (bloqueador_id = a and bloqueado_id = b) or (bloqueador_id = b and bloqueado_id = a))
      or (a is distinct from b and exists (select 1 from public.perfis where id in (a, b) and pausada_em is not null));
$$;

-- Página de perfil: igual à 047, só que conta pausada não aparece.
create or replace function public.perfil_pessoa(p_usuario text)
returns table (id uuid, nome text, usuario text, foto_url text, bio text, privado boolean, seguidores int, seguindo int,
               eu_sigo text, me_segue boolean, eu_bloqueei boolean, pode_ver boolean)
language sql stable security definer set search_path = public as $$
  select p.id, p.nome, p.usuario, p.foto_url, p.bio, p.privado,
         (select count(*) from public.seguidores_pessoas s where s.seguido_id = p.id and s.situacao = 'ativo')::int,
         (select count(*) from public.seguidores_pessoas s where s.seguidor_id = p.id and s.situacao = 'ativo')::int,
         (select s.situacao from public.seguidores_pessoas s where s.seguidor_id = auth.uid() and s.seguido_id = p.id),
         public.segue(p.id, auth.uid()),
         exists (select 1 from public.bloqueios b where b.bloqueador_id = auth.uid() and b.bloqueado_id = p.id),
         p.id = auth.uid() or not p.privado or public.segue(auth.uid(), p.id)
    from public.perfis p
   where p.usuario = lower(btrim(p_usuario)) and not p.suspenso and not p.conta_sistema
     and (p.pausada_em is null or p.id = auth.uid())
     and not exists (select 1 from public.bloqueios b where b.bloqueador_id = p.id and b.bloqueado_id = auth.uid());
$$;

-- Pausar a própria conta.
create or replace function public.pausar_minha_conta()
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Entre na sua conta.'; end if;
  perform set_config('rovibes.conta_propria', '1', true);
  update public.perfis set pausada_em = now(), exclusao_em = null where id = auth.uid();
end $$;

-- Marcar a exclusão da própria conta para daqui a 30 dias (fica pausada até lá).
create or replace function public.excluir_minha_conta()
returns timestamptz language plpgsql security definer set search_path = public as $$
declare v_quando timestamptz := now() + interval '30 days';
begin
  if auth.uid() is null then raise exception 'Entre na sua conta.'; end if;
  perform set_config('rovibes.conta_propria', '1', true);
  update public.perfis set pausada_em = now(), exclusao_em = v_quando where id = auth.uid();
  return v_quando;
end $$;

-- Ao entrar de novo: tira a pausa e cancela a exclusão. Devolve 'exclusao' se havia exclusão marcada.
create or replace function public.voltar_minha_conta()
returns text language plpgsql security definer set search_path = public as $$
declare v_era text;
begin
  if auth.uid() is null then return null; end if;
  select case when exclusao_em is not null then 'exclusao' when pausada_em is not null then 'pausa' end
    into v_era from public.perfis where id = auth.uid();
  if v_era is null then return null; end if;
  perform set_config('rovibes.conta_propria', '1', true);
  update public.perfis set pausada_em = null, exclusao_em = null where id = auth.uid();
  return v_era;
end $$;

revoke execute on function public.pausar_minha_conta() from public, anon;
revoke execute on function public.excluir_minha_conta() from public, anon;
revoke execute on function public.voltar_minha_conta() from public, anon;
grant execute on function public.pausar_minha_conta() to authenticated;
grant execute on function public.excluir_minha_conta() to authenticated;
grant execute on function public.voltar_minha_conta() to authenticated;

-- Apaga de vez as contas cujo prazo de 30 dias acabou (roda todo dia sozinho).
-- Se alguma não puder ser apagada (ex.: dona de estabelecimento), ela continua escondida e tenta de novo no outro dia.
create or replace function public.apagar_contas_vencidas()
returns int language plpgsql security definer set search_path = public, auth as $$
declare r record; v_total int := 0;
begin
  for r in select id from public.perfis where exclusao_em is not null and exclusao_em < now() loop
    begin
      delete from auth.users where id = r.id;
      v_total := v_total + 1;
    exception when others then
      raise notice 'Conta % não pôde ser apagada: %', r.id, sqlerrm;
    end;
  end loop;
  return v_total;
end $$;
revoke execute on function public.apagar_contas_vencidas() from public, anon, authenticated;

do $$ begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'rovibes_apagar_contas_vencidas';
  perform cron.schedule('rovibes_apagar_contas_vencidas', '30 6 * * *', 'select public.apagar_contas_vencidas()');
exception when others then
  raise notice 'Agendamento diário não criado (%). As contas vencidas podem ser apagadas rodando: select public.apagar_contas_vencidas();', sqlerrm;
end $$;

-- ============================================================
-- Atividades: listas da própria pessoa, num formato só.
-- ============================================================
create or replace function public.minhas_atividades(p_tipo text, p_limite int default 60)
returns table (chave text, titulo text, detalhe text, imagem text, link text, quando timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare eu uuid := auth.uid(); lim int := least(greatest(coalesce(p_limite, 60), 1), 200);
begin
  if eu is null then return; end if;

  if p_tipo = 'brindes' then
    return query
    select * from (
      select 'l' || p.id::text, e.nome, nullif(left(btrim(coalesce(p.texto, '')), 90), ''), p.foto_url, '/publicacao/lugar/' || p.id::text, c.criado_em
        from public.curtidas c join public.publicacoes p on p.id = c.publicacao_id join public.estabelecimentos e on e.id = p.estabelecimento_id
       where c.usuario_id = eu and p.situacao = 'publicada'
      union all
      select 'p' || pp.id::text, pf.nome, nullif(left(btrim(coalesce(pp.texto, '')), 90), ''), pp.foto_url, '/publicacao/pessoa/' || pp.id::text, c.criado_em
        from public.curtidas_pessoas c join public.publicacoes_pessoas pp on pp.id = c.publicacao_id join public.perfis pf on pf.id = pp.usuario_id
       where c.usuario_id = eu and not pp.oculto and not pf.suspenso and public.ve_publicacoes_de(pp.usuario_id)
    ) x order by 6 desc limit lim;

  elsif p_tipo = 'salvos' then
    return query
    select e.id::text, e.nome, e.bairro, coalesce(e.capa_url, e.logo_url), '/lugar/' || e.id::text, s.criado_em
      from public.salvos s join public.estabelecimentos e on e.id = s.estabelecimento_id
     where s.usuario_id = eu order by s.criado_em desc limit lim;

  elsif p_tipo = 'vistos' then
    return query
    select * from (
      select 'l' || e.id::text, e.nome, coalesce(e.bairro, 'Lugar'), coalesce(e.capa_url, e.logo_url), '/lugar/' || e.id::text, max(v.dia)::timestamptz
        from public.visitas_lugar v join public.estabelecimentos e on e.id = v.estabelecimento_id
       where v.usuario_id = eu group by e.id
      union all
      select 'e' || ev.id::text, ev.nome, 'Evento · ' || to_char(ev.inicio at time zone 'America/Sao_Paulo', 'DD/MM'), ev.capa_url, '/evento/' || ev.id::text, max(v.dia)::timestamptz
        from public.eventos_vistos v join public.eventos ev on ev.id = v.evento_id
       where v.usuario_id = eu and ev.situacao <> 'rascunho' group by ev.id
    ) x order by 6 desc limit lim;

  elsif p_tipo = 'checkins' then
    return query
    select c.id::text, e.nome, e.bairro, coalesce(e.capa_url, e.logo_url), '/lugar/' || e.id::text, c.criado_em
      from public.checkins c join public.estabelecimentos e on e.id = c.estabelecimento_id
     where c.usuario_id = eu order by c.criado_em desc limit lim;

  elsif p_tipo = 'resenhas' then
    return query
    select c.id::text, c.texto,
           coalesce('Em ' || e.nome, 'Em ' || pf.nome),
           coalesce(p.foto_url, pp.foto_url),
           case when c.publicacao_lugar_id is not null then '/publicacao/lugar/' || c.publicacao_lugar_id::text
                else '/publicacao/pessoa/' || c.publicacao_pessoa_id::text end,
           c.criado_em
      from public.comentarios c
      left join public.publicacoes p on p.id = c.publicacao_lugar_id
      left join public.estabelecimentos e on e.id = p.estabelecimento_id
      left join public.publicacoes_pessoas pp on pp.id = c.publicacao_pessoa_id
      left join public.perfis pf on pf.id = pp.usuario_id
     where c.usuario_id = eu and not c.apagado and not c.como_estab
     order by c.criado_em desc limit lim;

  elsif p_tipo = 'interesses' then
    return query
    select ev.id::text, ev.nome, to_char(ev.inicio at time zone 'America/Sao_Paulo', 'DD/MM · HH24:MI'), ev.capa_url, '/evento/' || ev.id::text, i.criado_em
      from public.eventos_interesse i join public.eventos ev on ev.id = i.evento_id
     where i.usuario_id = eu and ev.situacao <> 'rascunho' order by ev.inicio desc limit lim;

  elsif p_tipo = 'compartilhados' then
    return query
    select * from (
      select 'l' || p.id::text, e.nome, nullif(left(btrim(coalesce(p.texto, '')), 90), ''), p.foto_url, '/publicacao/lugar/' || p.id::text, c.criado_em
        from public.compartilhamentos c join public.publicacoes p on p.id = c.publicacao_id join public.estabelecimentos e on e.id = p.estabelecimento_id
       where c.usuario_id = eu and c.tipo = 'lugar' and p.situacao = 'publicada'
      union all
      select 'p' || pp.id::text, pf.nome, nullif(left(btrim(coalesce(pp.texto, '')), 90), ''), pp.foto_url, '/publicacao/pessoa/' || pp.id::text, c.criado_em
        from public.compartilhamentos c join public.publicacoes_pessoas pp on pp.id = c.publicacao_id join public.perfis pf on pf.id = pp.usuario_id
       where c.usuario_id = eu and c.tipo = 'pessoa' and not pp.oculto and not pf.suspenso and public.ve_publicacoes_de(pp.usuario_id)
    ) x order by 6 desc limit lim;
  end if;
end $$;
revoke execute on function public.minhas_atividades(text, int) from public, anon;
grant execute on function public.minhas_atividades(text, int) to authenticated;
