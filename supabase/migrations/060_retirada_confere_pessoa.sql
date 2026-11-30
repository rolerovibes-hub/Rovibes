-- 060: ao ler o QR de retirada, a equipe vê a foto e o nome de quem pagou e como foi pago.
create or replace function public.cliente_do_codigo_entrega(p_estab uuid, p_codigo text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare k public.codigos_entrega; c public.comandas;
begin
  perform public.exigir_entregas(p_estab);
  select * into k from public.codigos_entrega where codigo = upper(btrim(p_codigo));
  if not found then return null; end if;
  select * into c from public.comandas where id = k.comanda_id;
  if c.estabelecimento_id <> p_estab then return null; end if;
  return jsonb_build_object(
    'nome', coalesce((select pf.nome from public.perfis pf where pf.id = k.usuario_id), 'Cliente'),
    'foto_url', (select pf.foto_url from public.perfis pf where pf.id = k.usuario_id),
    'pago', (select g.meio from public.pagamentos g
              where g.comanda_id = c.id and g.situacao = 'aprovado' and g.usuario_id = k.usuario_id
              order by g.aprovado_em desc nulls last limit 1),
    'tem_pedido_pago', exists (select 1 from public.pagamentos g where g.comanda_id = c.id and g.situacao = 'aprovado' and g.usuario_id = k.usuario_id));
end $$;

revoke execute on function public.cliente_do_codigo_entrega(uuid, text) from public, anon;
grant execute on function public.cliente_do_codigo_entrega(uuid, text) to authenticated;

select 'Atualização 060 aplicada: a equipe vê foto e nome de quem retira o pedido.' as resultado;
