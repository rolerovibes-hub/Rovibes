-- Diagnóstico: contas Mercado Pago ligadas (não mostra nenhuma chave, só a situação).
select 'anfitrião' as tipo, pf.nome as quem, c.mp_usuario as conta_mp, c.mp_email, c.conectado_em,
       c.expira_em, (c.refresh_token is not null) as veio_pelo_conectar
  from public.mp_contas_pessoas c left join public.perfis pf on pf.id = c.usuario_id
union all
select 'estabelecimento', e.nome, c.mp_usuario, c.mp_email, c.conectado_em, c.expira_em, (c.refresh_token is not null)
  from public.mp_contas c left join public.estabelecimentos e on e.id = c.estabelecimento_id
order by conectado_em desc;
