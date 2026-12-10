-- Menções nos comentários: @usuario no comentário avisa a pessoa mencionada.
create or replace function public.mencoes_comentario()
returns trigger language plpgsql security definer set search_path = public as $$
declare v record; v_tipo text; v_pub uuid;
begin
  if new.usuario_id is null or new.apagado then return new; end if;
  v_tipo := case when new.publicacao_pessoa_id is not null then 'pessoa' else 'lugar' end;
  v_pub := coalesce(new.publicacao_pessoa_id, new.publicacao_lugar_id);
  for v in
    select distinct p.id
      from regexp_matches(lower(coalesce(new.texto, '')), '@([a-z0-9._]{2,30})', 'g') as m(u)
      join public.perfis p on p.usuario = m.u[1]
     where p.id <> new.usuario_id and not p.suspenso and not public.bloqueado_entre(p.id, new.usuario_id)
     limit 10
  loop
    perform public.notificar(v.id, new.usuario_id, 'mencao', public.primeiro_nome(new.usuario_id) || ' mencionou você num comentário',
                             left(coalesce(new.texto, ''), 120), '/publicacao/' || v_tipo || '/' || v_pub || '?comentario=' || new.id,
                             'mencao_coment:' || new.id || ':' || v.id, null);
  end loop;
  return new;
end $$;
drop trigger if exists mencoes_comentario on public.comentarios;
create trigger mencoes_comentario after insert on public.comentarios
  for each row execute function public.mencoes_comentario();
