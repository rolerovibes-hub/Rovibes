-- Corrige as menções: o tipo de notificação "mencao" não estava na lista permitida (o comentário/publicação com @ dava erro).
alter table public.notificacoes drop constraint if exists notificacoes_tipo_check;
alter table public.notificacoes add constraint notificacoes_tipo_check check (tipo = any (array[
  'brinde', 'brinde_comentario', 'comentario', 'resposta', 'seguidor', 'pedido_seguir', 'convite_evento', 'convite_role',
  'convite_promoter', 'mensagem', 'pedido_pronto', 'evento', 'promocao', 'pedido_ingresso', 'ingresso_confirmado',
  'ingresso_recusado', 'mencao']));

-- Menção conta como "comentários" nas preferências de aviso.
create or replace function public.categoria_notificacao(p_tipo text)
returns text language sql immutable as $$
  select case
    when p_tipo in ('brinde', 'brinde_comentario') then 'brindes'
    when p_tipo in ('comentario', 'resposta', 'mencao') then 'comentarios'
    when p_tipo in ('seguidor', 'pedido_seguir') then 'seguidores'
    when p_tipo in ('convite_evento', 'convite_role', 'convite_promoter') then 'convites'
    when p_tipo = 'evento' then 'eventos'
    when p_tipo = 'promocao' then 'promocoes'
    when p_tipo = 'mensagem' then 'chat'
    else 'pedidos'
  end;
$$;
