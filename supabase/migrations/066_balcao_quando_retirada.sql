-- 066: lugar que entrega os pedidos no balcão ("retirada") aceita pedido pelo App sem ler o QR da mesa.
-- Mesmo tendo mesas cadastradas: o cliente pede, paga na hora e retira no balcão.

create or replace function public.pede_no_balcao(p_estab uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select not public.usa_mesas(p_estab)
      or coalesce((select entrega_pedidos = 'retirada' from public.estabelecimentos where id = p_estab), false);
$$;
revoke execute on function public.pede_no_balcao(uuid) from public, anon;
grant execute on function public.pede_no_balcao(uuid) to authenticated;

create or replace function public.modelo_atendimento(p_estab uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'tem_mesas', u.mesas,
    'balcao', u.balcao,
    'exige_qr', e.exige_qr_mesa,
    'pagamento', case when u.mesas and not u.balcao then e.pagamento_mesa else 'prepago' end,
    'entrega', case when u.mesas then e.entrega_pedidos else 'retirada' end,
    'mesas', case when u.mesas and not e.exige_qr_mesa then
      (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'numero', m.numero, 'area', m.area) order by m.area nulls first, m.numero), '[]'::jsonb)
         from public.mesas m where m.estabelecimento_id = e.id and m.ativa) end,
    'minha_comanda', (select c.id from public.comandas c join public.comanda_pessoas cp on cp.comanda_id = c.id
                       where c.estabelecimento_id = e.id and c.situacao = 'aberta' and cp.usuario_id = auth.uid()
                       order by c.aberta_em desc limit 1))
    from public.estabelecimentos e
    cross join lateral (select public.usa_mesas(e.id) as mesas, public.pede_no_balcao(e.id) as balcao) u
   where e.id = p_estab and e.situacao = 'aprovado';
$$;

create or replace function public.abrir_pedido_balcao(p_estab uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare e public.estabelecimentos; v_id uuid;
begin
  perform public.exigir_conta_ativa();
  select * into e from public.estabelecimentos where id = p_estab and situacao = 'aprovado';
  if not found then raise exception 'Lugar não encontrado.'; end if;
  if not public.pede_no_balcao(p_estab) then raise exception 'Neste lugar o pedido é feito pela mesa.'; end if;
  perform pg_advisory_xact_lock(hashtext('balcao' || p_estab::text || auth.uid()::text));
  select c.id into v_id from public.comandas c
   where c.estabelecimento_id = p_estab and c.mesa_id is null and c.aberta_por = auth.uid() and c.situacao = 'aberta'
     and c.aberta_em > now() - interval '12 hours'
   order by c.aberta_em desc limit 1;
  if v_id is null then
    insert into public.comandas (estabelecimento_id, mesa_id, nome, aberta_por, taxa_servico)
    values (p_estab, null, left(coalesce(public.nome_curto(auth.uid()), 'Cliente') || ' · App', 60), auth.uid(), 0)
    returning id into v_id;
  end if;
  insert into public.comanda_pessoas (comanda_id, usuario_id) values (v_id, auth.uid()) on conflict do nothing;
  return v_id;
end $$;

select 'Atualização 066 aplicada: lugar com retirada no balcão não pede o QR da mesa.' as resultado;
