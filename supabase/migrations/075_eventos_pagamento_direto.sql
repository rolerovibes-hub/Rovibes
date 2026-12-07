-- 075: Eventos pagos criados por pessoas — pagamento DIRETO ao anfitrião (o RoVibes não processa o dinheiro).
-- • O anfitrião informa a chave Pix e o nome do titular. Quem compra paga pelo próprio banco e anexa o comprovante.
-- • O anfitrião confere na conta dele e confirma (ou recusa, com motivo). Só então o ingresso com QR é liberado.
-- • O RoVibes não recebe, não verifica e não devolve valores. Reembolsos são com o anfitrião.
-- • Taxa fixa de registro (R$ 29,90) paga ao RoVibes para publicar um evento pago. Eventos grátis não pagam.
-- • Eventos pagos que já existiam ficam isentos da taxa; para continuar vendendo, o anfitrião informa a chave Pix.
-- Pode rodar de novo sem problema.

-- ============================================================
-- Colunas novas
-- ============================================================
alter table public.regras_eventos_pessoa add column if not exists taxa_registro numeric(10,2) not null default 29.90;

alter table public.eventos_pessoa add column if not exists pix_chave text;
alter table public.eventos_pessoa add column if not exists pix_titular text;
alter table public.eventos_pessoa add column if not exists registro_situacao text not null default 'nao_exige';
alter table public.eventos_pessoa add column if not exists registro_valor numeric(10,2);
alter table public.eventos_pessoa add column if not exists registro_mp text;
alter table public.eventos_pessoa add column if not exists registro_pago_em timestamptz;
alter table public.eventos_pessoa drop constraint if exists eventos_pessoa_registro_situacao_check;
alter table public.eventos_pessoa add constraint eventos_pessoa_registro_situacao_check
  check (registro_situacao in ('nao_exige', 'pendente', 'pago', 'isento'));
alter table public.eventos_pessoa drop constraint if exists eventos_pessoa_pix_check;
alter table public.eventos_pessoa add constraint eventos_pessoa_pix_check
  check ((pix_chave is null or length(pix_chave) between 3 and 120) and (pix_titular is null or length(pix_titular) between 3 and 100));

-- Eventos que já existiam com ingresso pago: isentos da taxa de registro (rodar de novo não muda nada).
update public.eventos_pessoa e set registro_situacao = 'isento'
 where e.registro_situacao = 'nao_exige'
   and e.criado_em < now() - interval '1 minute'
   and exists (select 1 from public.cotas_evento_pessoa c where c.evento_id = e.id and c.preco > 0)
   and not exists (select 1 from public.eventos_pessoa x where x.registro_situacao in ('pendente', 'pago'));

alter table public.compras_anfitriao add column if not exists comprovante text;
alter table public.compras_anfitriao add column if not exists comprovante_em timestamptz;
alter table public.compras_anfitriao add column if not exists decidido_em timestamptz;
alter table public.compras_anfitriao add column if not exists motivo_recusa text;
alter table public.compras_anfitriao drop constraint if exists compras_anfitriao_situacao_check;
alter table public.compras_anfitriao add constraint compras_anfitriao_situacao_check
  check (situacao in ('pendente', 'aguardando', 'recusado', 'pago', 'cancelado', 'reembolsar', 'reembolsado'));

-- Tipos novos de notificação (pedido com comprovante, ingresso confirmado ou recusado).
alter table public.notificacoes drop constraint if exists notificacoes_tipo_check;
alter table public.notificacoes add constraint notificacoes_tipo_check check (tipo in ('brinde', 'brinde_comentario', 'comentario', 'resposta', 'seguidor', 'pedido_seguir',
  'convite_evento', 'convite_role', 'convite_promoter', 'mensagem', 'pedido_pronto', 'evento', 'promocao',
  'pedido_ingresso', 'ingresso_confirmado', 'ingresso_recusado'));

-- ============================================================
-- Comprovantes (arquivos privados: só quem comprou e o anfitrião veem)
-- Caminho: <id da compra>/<arquivo>
-- ============================================================
create or replace function public.pasta_comprovante(p_nome text, p_escrever boolean)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.compras_anfitriao c join public.eventos_pessoa e on e.id = c.evento_id
     where c.id::text = split_part(p_nome, '/', 1)
       and (c.comprador_id = auth.uid()
            or (not p_escrever and (e.anfitriao_id = auth.uid() or public.eh_admin()))));
$$;

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public) values ('comprovantes', 'comprovantes', false) on conflict (id) do nothing;
    execute 'drop policy if exists "comprovantes ler" on storage.objects';
    execute $p$create policy "comprovantes ler" on storage.objects for select to authenticated
      using (bucket_id = 'comprovantes' and public.pasta_comprovante(name, false))$p$;
    execute 'drop policy if exists "comprovantes enviar" on storage.objects';
    execute $p$create policy "comprovantes enviar" on storage.objects for insert to authenticated
      with check (bucket_id = 'comprovantes' and public.pasta_comprovante(name, true))$p$;
  end if;
end $$;

-- ============================================================
-- Quem vê o evento: evento pago com taxa de registro pendente só aparece para o anfitrião (e a equipe).
-- ============================================================
create or replace function public.pode_ver_evento_pessoa(p_evento uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.eventos_pessoa e
     where e.id = p_evento
       and (e.anfitriao_id = auth.uid() or public.eh_admin()
            or exists (select 1 from public.ingressos_anfitriao i where i.evento_id = e.id and i.titular_id = auth.uid())
            or (not e.suspenso and e.registro_situacao <> 'pendente' and not public.bloqueado_entre(e.anfitriao_id, auth.uid()) and (
                  exists (select 1 from public.convites_evento_pessoa c where c.evento_id = e.id and c.usuario_id = auth.uid())
                  or (e.visibilidade = 'amigos' and public.segue(auth.uid(), e.anfitriao_id) and public.segue(e.anfitriao_id, auth.uid()))
                  or e.visibilidade = 'publico'
                  or exists (select 1 from public.impulsos m where m.evento_id = e.id and m.situacao = 'ativo' and m.fim > now())))));
$$;

-- Ocupam a cota: ingressos emitidos + reservas no prazo (esperando o comprovante ou a confirmação do anfitrião).
create or replace function public.ocupados_cota(p_cota uuid)
returns int language sql stable security definer set search_path = public as $$
  select (select count(*) from public.ingressos_anfitriao i where i.cota_id = p_cota and i.situacao <> 'cancelado')::int
       + coalesce((select sum((x->>'quantidade')::int) from public.compras_anfitriao c, jsonb_array_elements(c.itens) x
                    where c.situacao in ('pendente', 'aguardando') and c.expira_em > now() and (x->>'cota_id')::uuid = p_cota), 0)::int;
$$;

-- Regras para o App: + taxa de registro.
create or replace function public.regras_eventos_app()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('ativo', r.ativo, 'taxa_pct', r.taxa_pct, 'taxa_registro', r.taxa_registro, 'preco_min', r.preco_min, 'preco_max', r.preco_max,
           'max_ingressos', r.max_ingressos, 'max_por_compra', r.max_por_compra, 'corte_venda_horas', r.corte_venda_horas,
           'antecedencia_max_dias', r.antecedencia_max_dias, 'permitir_publico', r.permitir_publico,
           'termos', r.termos, 'termos_versao', r.termos_versao, 'mp_conectado', public.anfitriao_conectado(),
           'pacotes', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome, 'dias', p.dias, 'preco', p.preco, 'raio_km', p.raio_km, 'descricao', p.descricao) order by p.ordem, p.dias), '[]'::jsonb)
                         from public.pacotes_impulso p where p.ativo))
    from public.regras_eventos_pessoa r where r.id = 1;
$$;

-- ============================================================
-- Criar / editar: evento pago exige chave Pix e titular; evento pago novo fica esperando a taxa de registro.
-- ============================================================
create or replace function public.salvar_evento_pessoa(p_id uuid, p_dados jsonb, p_cotas jsonb, p_termos_versao int)
returns uuid language plpgsql security definer set search_path = public as $$
declare r public.regras_eventos_pessoa; e public.eventos_pessoa; v_id uuid; v_inicio timestamptz; v_fim timestamptz; v_vis text; v_pago boolean;
        v_chave text; v_titular text;
begin
  perform public.exigir_conta_ativa();
  select * into r from public.regras_eventos_pessoa where id = 1;
  if not r.ativo then raise exception 'A criação de eventos está pausada no momento.'; end if;
  v_inicio := nullif(p_dados->>'inicio', '')::timestamptz;
  v_fim := nullif(p_dados->>'fim', '')::timestamptz;
  v_vis := coalesce(nullif(p_dados->>'visibilidade', ''), 'amigos');
  v_chave := nullif(btrim(coalesce(p_dados->>'pix_chave', '')), '');
  v_titular := nullif(btrim(coalesce(p_dados->>'pix_titular', '')), '');
  if v_inicio is null then raise exception 'Informe o dia e a hora do evento.'; end if;
  if v_inicio < now() then raise exception 'A data do evento já passou.'; end if;
  if v_inicio > now() + make_interval(days => r.antecedencia_max_dias) then raise exception 'O evento pode ser criado com até % dias de antecedência.', r.antecedencia_max_dias; end if;
  if v_vis = 'publico' and not r.permitir_publico then raise exception 'Eventos públicos estão desativados no momento.'; end if;
  v_pago := exists (select 1 from jsonb_array_elements(coalesce(p_cotas, '[]'::jsonb)) x where coalesce(nullif(x->>'preco', '')::numeric, 0) > 0);
  if v_pago and coalesce(p_termos_versao, 0) <> r.termos_versao then raise exception 'Leia e aceite os termos de venda de ingressos para continuar.'; end if;
  if v_pago and (v_chave is null or length(v_chave) < 3) then raise exception 'Informe a chave Pix onde você vai receber os pagamentos.'; end if;
  if v_pago and (v_titular is null or length(v_titular) < 3) then raise exception 'Informe o nome do titular da conta que recebe o Pix.'; end if;

  if p_id is null then
    insert into public.eventos_pessoa (titulo, tipo, descricao, capa_url, inicio, fim, local_nome, endereco, bairro, latitude, longitude, visibilidade,
                                       termos_versao, termos_aceitos_em, pix_chave, pix_titular, registro_situacao, registro_valor)
    values (btrim(p_dados->>'titulo'), coalesce(nullif(p_dados->>'tipo', ''), 'outro'), nullif(btrim(coalesce(p_dados->>'descricao', '')), ''),
            nullif(p_dados->>'capa_url', ''), v_inicio, v_fim, nullif(btrim(coalesce(p_dados->>'local_nome', '')), ''),
            nullif(btrim(coalesce(p_dados->>'endereco', '')), ''), nullif(btrim(coalesce(p_dados->>'bairro', '')), ''),
            nullif(p_dados->>'latitude', '')::double precision, nullif(p_dados->>'longitude', '')::double precision, v_vis,
            case when v_pago then r.termos_versao end, case when v_pago then now() end,
            case when v_pago then left(v_chave, 120) end, case when v_pago then left(v_titular, 100) end,
            case when v_pago and r.taxa_registro > 0 then 'pendente' else 'nao_exige' end,
            case when v_pago and r.taxa_registro > 0 then r.taxa_registro end)
    returning id into v_id;
  else
    select * into e from public.eventos_pessoa where id = p_id for update;
    if not found or e.anfitriao_id <> auth.uid() then raise exception 'Evento não encontrado.'; end if;
    if e.situacao = 'cancelado' then raise exception 'Este evento foi cancelado.'; end if;
    update public.eventos_pessoa set
      titulo = btrim(p_dados->>'titulo'), tipo = coalesce(nullif(p_dados->>'tipo', ''), 'outro'),
      descricao = nullif(btrim(coalesce(p_dados->>'descricao', '')), ''), capa_url = nullif(p_dados->>'capa_url', ''),
      inicio = v_inicio, fim = v_fim, local_nome = nullif(btrim(coalesce(p_dados->>'local_nome', '')), ''),
      endereco = nullif(btrim(coalesce(p_dados->>'endereco', '')), ''), bairro = nullif(btrim(coalesce(p_dados->>'bairro', '')), ''),
      latitude = nullif(p_dados->>'latitude', '')::double precision, longitude = nullif(p_dados->>'longitude', '')::double precision,
      visibilidade = v_vis,
      termos_versao = case when v_pago then coalesce(p_termos_versao, termos_versao) else termos_versao end,
      termos_aceitos_em = case when v_pago and p_termos_versao is not null then now() else termos_aceitos_em end,
      pix_chave = case when v_pago then left(v_chave, 120) else pix_chave end,
      pix_titular = case when v_pago then left(v_titular, 100) else pix_titular end,
      -- Virou pago agora (e nunca pagou nem é isento): passa a precisar da taxa de registro.
      registro_situacao = case when v_pago and registro_situacao = 'nao_exige' and r.taxa_registro > 0 then 'pendente' else registro_situacao end,
      registro_valor = case when v_pago and registro_situacao = 'nao_exige' and r.taxa_registro > 0 then r.taxa_registro else registro_valor end
     where id = p_id;
    v_id := p_id;
  end if;
  perform public.salvar_cotas_evento(v_id, p_cotas);
  return v_id;
end $$;

-- ============================================================
-- Comprar: reserva por 30 min para pagar e anexar o comprovante. Grátis: já emite.
-- ============================================================
create or replace function public.reservar_anfitriao(p_evento uuid, p_itens jsonb)
returns table (compra_id uuid, total numeric, gratis boolean)
language plpgsql security definer set search_path = public as $$
declare e public.eventos_pessoa; r public.regras_eventos_pessoa; x jsonb; c public.cotas_evento_pessoa; v_total numeric := 0; v_qtd int := 0; v_id uuid; v_itens jsonb := '[]'::jsonb; i int;
begin
  perform public.exigir_conta_ativa();
  select * into r from public.regras_eventos_pessoa where id = 1;
  select * into e from public.eventos_pessoa where id = p_evento for update;
  if not found or not public.pode_ver_evento_pessoa(p_evento) then raise exception 'Evento não encontrado.'; end if;
  if e.situacao <> 'publicado' or e.suspenso or e.registro_situacao = 'pendente' then raise exception 'Este evento não está vendendo ingressos.'; end if;
  if e.inicio - make_interval(hours => r.corte_venda_horas) <= now() then raise exception 'As vendas deste evento já encerraram.'; end if;
  if e.anfitriao_id = auth.uid() then raise exception 'Você é o anfitrião deste evento.'; end if;
  for x in select * from jsonb_array_elements(coalesce(p_itens, '[]'::jsonb)) loop
    if coalesce((x->>'quantidade')::int, 0) <= 0 then continue; end if;
    select * into c from public.cotas_evento_pessoa where id = (x->>'cota_id')::uuid and evento_id = p_evento and ativo for update;
    if not found then raise exception 'Ingresso não encontrado.'; end if;
    if public.ocupados_cota(c.id) + (x->>'quantidade')::int > c.quantidade then raise exception '"%" esgotou ou não tem essa quantidade.', c.nome; end if;
    v_total := v_total + c.preco * (x->>'quantidade')::int;
    v_qtd := v_qtd + (x->>'quantidade')::int;
    v_itens := v_itens || jsonb_build_object('cota_id', c.id, 'quantidade', (x->>'quantidade')::int, 'preco', c.preco, 'nome', c.nome);
  end loop;
  if v_qtd = 0 then raise exception 'Escolha pelo menos um ingresso.'; end if;
  if v_qtd > r.max_por_compra then raise exception 'Até % ingressos por compra.', r.max_por_compra; end if;
  if v_total > 0 and e.pix_chave is null then raise exception 'O anfitrião ainda não informou onde receber. Tente mais tarde.'; end if;
  update public.compras_anfitriao set situacao = 'cancelado' where comprador_id = auth.uid() and evento_id = p_evento and situacao = 'pendente';
  insert into public.compras_anfitriao (evento_id, itens, total, taxa_pct, situacao, pago_em, expira_em)
  values (p_evento, v_itens, v_total, 0, case when v_total = 0 then 'pago' else 'pendente' end, case when v_total = 0 then now() end,
          now() + interval '30 minutes')
  returning id into v_id;
  if v_total = 0 then
    for x in select * from jsonb_array_elements(v_itens) loop
      for i in 1..(x->>'quantidade')::int loop
        insert into public.ingressos_anfitriao (evento_id, compra_id, cota_id, titular_id, preco) values (p_evento, v_id, (x->>'cota_id')::uuid, auth.uid(), 0);
      end loop;
    end loop;
    insert into public.convites_evento_pessoa (evento_id, usuario_id, situacao, respondido_em) values (p_evento, auth.uid(), 'vou', now())
    on conflict (evento_id, usuario_id) do update set situacao = 'vou', respondido_em = now();
  end if;
  return query select v_id, v_total, v_total = 0;
end $$;

-- Quem comprou anexa o comprovante (arquivo já enviado para comprovantes/<compra>/...). O anfitrião é avisado.
create or replace function public.enviar_comprovante(p_compra uuid, p_arquivo text)
returns void language plpgsql security definer set search_path = public as $$
declare c public.compras_anfitriao; e public.eventos_pessoa; x jsonb; v_cota public.cotas_evento_pessoa;
begin
  select * into c from public.compras_anfitriao where id = p_compra for update;
  if not found or c.comprador_id <> auth.uid() then raise exception 'Pedido não encontrado.'; end if;
  if split_part(coalesce(p_arquivo, ''), '/', 1) <> c.id::text then raise exception 'Comprovante inválido.'; end if;
  select * into e from public.eventos_pessoa where id = c.evento_id;
  if e.situacao <> 'publicado' or e.suspenso then raise exception 'Este evento não está mais vendendo ingressos.'; end if;
  if e.inicio <= now() then raise exception 'O evento já começou.'; end if;
  if c.situacao = 'pendente' then
    if c.expira_em < now() then raise exception 'O prazo de 30 minutos acabou. Escolha os ingressos de novo.'; end if;
  elsif c.situacao = 'recusado' then
    -- Reenviar depois de recusado: confere se ainda há lugar (a reserva tinha sido liberada).
    for x in select * from jsonb_array_elements(c.itens) loop
      select * into v_cota from public.cotas_evento_pessoa where id = (x->>'cota_id')::uuid for update;
      if public.ocupados_cota(v_cota.id) + (x->>'quantidade')::int > v_cota.quantidade then raise exception '"%" esgotou enquanto isso.', v_cota.nome; end if;
    end loop;
  else
    raise exception 'Este pedido não está esperando comprovante.';
  end if;
  update public.compras_anfitriao
     set situacao = 'aguardando', comprovante = left(p_arquivo, 300), comprovante_em = now(), motivo_recusa = null, expira_em = e.inicio
   where id = c.id;
  perform public.notificar(e.anfitriao_id, auth.uid(), 'pedido_ingresso', public.primeiro_nome(auth.uid()) || ' enviou um comprovante',
                           'Confira na sua conta e confirme o pedido de ' || e.titulo || '.', '/evento-pessoa/' || e.id || '?pedidos=1',
                           'comprovante:' || c.id || ':' || extract(epoch from now())::bigint);
end $$;

-- O anfitrião confirma (emite os ingressos) ou recusa (com motivo) um pedido.
create or replace function public.decidir_pedido_anfitriao(p_compra uuid, p_aprovar boolean, p_motivo text)
returns text language plpgsql security definer set search_path = public as $$
declare c public.compras_anfitriao; e public.eventos_pessoa; x jsonb; i int; v_motivo text;
begin
  select * into c from public.compras_anfitriao where id = p_compra for update;
  if not found then raise exception 'Pedido não encontrado.'; end if;
  select * into e from public.eventos_pessoa where id = c.evento_id;
  if e.anfitriao_id <> auth.uid() then raise exception 'Só o anfitrião confirma os pedidos.'; end if;
  if c.situacao <> 'aguardando' then raise exception 'Este pedido já foi resolvido.'; end if;
  if p_aprovar then
    update public.compras_anfitriao set situacao = 'pago', pago_em = now(), decidido_em = now() where id = c.id;
    for x in select * from jsonb_array_elements(c.itens) loop
      for i in 1..(x->>'quantidade')::int loop
        insert into public.ingressos_anfitriao (evento_id, compra_id, cota_id, titular_id, preco)
        values (c.evento_id, c.id, (x->>'cota_id')::uuid, c.comprador_id, (x->>'preco')::numeric);
      end loop;
    end loop;
    insert into public.convites_evento_pessoa (evento_id, usuario_id, situacao, respondido_em) values (c.evento_id, c.comprador_id, 'vou', now())
    on conflict (evento_id, usuario_id) do update set situacao = 'vou', respondido_em = now();
    perform public.notificar(c.comprador_id, auth.uid(), 'ingresso_confirmado', 'Ingresso liberado 🎟️',
                             public.primeiro_nome(auth.uid()) || ' confirmou seu pagamento de ' || e.titulo || '. O QR Code já está no evento.',
                             '/evento-pessoa/' || e.id, 'confirmado:' || c.id);
    return 'confirmado';
  end if;
  v_motivo := nullif(left(btrim(coalesce(p_motivo, '')), 200), '');
  if v_motivo is null then raise exception 'Diga o motivo da recusa (ex.: o valor não caiu na conta).'; end if;
  update public.compras_anfitriao set situacao = 'recusado', motivo_recusa = v_motivo, decidido_em = now() where id = c.id;
  perform public.notificar(c.comprador_id, auth.uid(), 'ingresso_recusado', 'Comprovante não confirmado',
                           public.primeiro_nome(auth.uid()) || ': ' || v_motivo, '/evento-pessoa/' || e.id,
                           'recusado:' || c.id || ':' || extract(epoch from now())::bigint);
  return 'recusado';
end $$;

-- Pedidos do evento, para o anfitrião (os que esperam confirmação primeiro).
create or replace function public.pedidos_evento_pessoa(p_evento uuid)
returns table (id uuid, situacao text, total numeric, itens jsonb, comprovante text, comprovante_em timestamptz, motivo_recusa text, criado_em timestamptz,
               comprador jsonb)
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from public.eventos_pessoa e where e.id = p_evento and e.anfitriao_id = auth.uid()) then raise exception 'Evento não encontrado.'; end if;
  return query
  select c.id, c.situacao, c.total, c.itens, c.comprovante, c.comprovante_em, c.motivo_recusa, c.criado_em,
         (select jsonb_build_object('id', p.id, 'nome', p.nome, 'usuario', p.usuario, 'foto_url', p.foto_url) from public.perfis p where p.id = c.comprador_id)
    from public.compras_anfitriao c
   where c.evento_id = p_evento and c.total > 0 and c.situacao in ('aguardando', 'recusado', 'pago')
   order by (c.situacao = 'aguardando') desc, coalesce(c.comprovante_em, c.criado_em) desc
   limit 300;
end $$;

-- ============================================================
-- Página do evento: + chave Pix (para quem tem pedido aberto e para o anfitrião), meus pedidos, taxa de registro, pedidos aguardando.
-- ============================================================
create or replace function public.evento_pessoa(p_evento uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare e public.eventos_pessoa; v_dono boolean; v_tem boolean; v_r public.regras_eventos_pessoa; v_pedido boolean;
begin
  if not public.pode_ver_evento_pessoa(p_evento) then return null; end if;
  select * into e from public.eventos_pessoa where id = p_evento;
  select * into v_r from public.regras_eventos_pessoa where id = 1;
  v_dono := e.anfitriao_id = auth.uid();
  v_tem := exists (select 1 from public.ingressos_anfitriao i where i.evento_id = e.id and i.titular_id = auth.uid() and i.situacao <> 'cancelado');
  v_pedido := exists (select 1 from public.compras_anfitriao c where c.evento_id = e.id and c.comprador_id = auth.uid() and c.total > 0
                        and c.situacao in ('pendente', 'aguardando', 'recusado'));
  return jsonb_build_object(
    'id', e.id, 'titulo', e.titulo, 'tipo', e.tipo, 'descricao', e.descricao, 'capa_url', e.capa_url,
    'inicio', e.inicio, 'fim', e.fim, 'visibilidade', e.visibilidade, 'situacao', e.situacao, 'suspenso', e.suspenso,
    'local_nome', e.local_nome, 'bairro', e.bairro,
    'endereco', case when v_dono or v_tem or public.eh_admin() then e.endereco end,
    'latitude', case when v_dono or v_tem or public.eh_admin() then e.latitude else round(e.latitude::numeric, 2)::double precision end,
    'longitude', case when v_dono or v_tem or public.eh_admin() then e.longitude else round(e.longitude::numeric, 2)::double precision end,
    'endereco_liberado', v_dono or v_tem,
    'sou_anfitriao', v_dono,
    'anfitriao', (select jsonb_build_object('id', p.id, 'nome', p.nome, 'usuario', p.usuario, 'foto_url', p.foto_url) from public.perfis p where p.id = e.anfitriao_id),
    'vendas_abertas', e.situacao = 'publicado' and not e.suspenso and e.registro_situacao <> 'pendente'
                      and e.inicio - make_interval(hours => v_r.corte_venda_horas) > now(),
    'max_por_compra', v_r.max_por_compra,
    'taxa_pct', v_r.taxa_pct,
    'pix', case when v_dono or v_pedido then jsonb_build_object('chave', e.pix_chave, 'titular', e.pix_titular) end,
    'cotas', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.nome, 'descricao', c.descricao, 'preco', c.preco, 'quantidade', c.quantidade,
                                                           'disponiveis', greatest(c.quantidade - public.ocupados_cota(c.id), 0)) order by c.ordem), '[]'::jsonb)
                from public.cotas_evento_pessoa c where c.evento_id = e.id and c.ativo),
    'meus_ingressos', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'codigo', i.codigo, 'situacao', i.situacao, 'cota', c.nome, 'preco', i.preco) order by i.criado_em), '[]'::jsonb)
                         from public.ingressos_anfitriao i left join public.cotas_evento_pessoa c on c.id = i.cota_id
                        where i.evento_id = e.id and i.titular_id = auth.uid()),
    'meus_pedidos', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'situacao', case when c.situacao = 'pendente' and c.expira_em < now() then 'expirado' else c.situacao end,
                                                                  'total', c.total, 'itens', c.itens, 'expira_em', c.expira_em, 'motivo_recusa', c.motivo_recusa)
                                              order by c.criado_em desc), '[]'::jsonb)
                       from public.compras_anfitriao c
                      where c.evento_id = e.id and c.comprador_id = auth.uid() and c.total > 0 and c.situacao in ('pendente', 'aguardando', 'recusado')
                        and (c.situacao <> 'pendente' or c.expira_em > now() - interval '1 day')),
    'meu_convite', (select c.situacao from public.convites_evento_pessoa c where c.evento_id = e.id and c.usuario_id = auth.uid()),
    'confirmados', (select count(distinct i.titular_id) from public.ingressos_anfitriao i where i.evento_id = e.id and i.situacao <> 'cancelado')::int
                 + (select count(*) from public.convites_evento_pessoa c where c.evento_id = e.id and c.situacao = 'vou'
                      and not exists (select 1 from public.ingressos_anfitriao i where i.evento_id = e.id and i.titular_id = c.usuario_id))::int,
    'impulso', (select jsonb_build_object('fim', m.fim, 'raio_km', m.raio_km) from public.impulsos m where m.evento_id = e.id and m.situacao = 'ativo' and m.fim > now() order by m.fim desc limit 1),
    'painel', case when v_dono then jsonb_build_object(
        'vendidos', (select count(*) from public.ingressos_anfitriao i where i.evento_id = e.id and i.situacao <> 'cancelado')::int,
        'usados', (select count(*) from public.ingressos_anfitriao i where i.evento_id = e.id and i.situacao = 'usado')::int,
        'arrecadado', (select coalesce(sum(total), 0) from public.compras_anfitriao c where c.evento_id = e.id and c.situacao = 'pago'),
        'taxas', (select coalesce(sum(comissao), 0) from public.compras_anfitriao c where c.evento_id = e.id and c.situacao = 'pago'),
        'aguardando', (select count(*) from public.compras_anfitriao c where c.evento_id = e.id and c.situacao = 'aguardando')::int,
        'registro', jsonb_build_object('situacao', e.registro_situacao, 'valor', e.registro_valor),
        'convidados', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome, 'usuario', p.usuario, 'foto_url', p.foto_url, 'situacao', c.situacao,
                                                                     'ingressos', (select count(*) from public.ingressos_anfitriao i where i.evento_id = e.id and i.titular_id = p.id and i.situacao <> 'cancelado'))
                                                   order by c.convidado_em), '[]'::jsonb)
                         from public.convites_evento_pessoa c join public.perfis p on p.id = c.usuario_id where c.evento_id = e.id),
        'compradores', (select coalesce(jsonb_agg(distinct jsonb_build_object('id', p.id, 'nome', p.nome, 'usuario', p.usuario, 'foto_url', p.foto_url)), '[]'::jsonb)
                          from public.ingressos_anfitriao i join public.perfis p on p.id = i.titular_id where i.evento_id = e.id and i.situacao <> 'cancelado'),
        'mp_conectado', public.anfitriao_conectado()) end);
end $$;

-- ============================================================
-- Cancelar / suspender: pagamentos diretos não passam pelo RoVibes, então não entram em reembolso do RoVibes
-- (só a compra antiga pelo Mercado Pago, que tem número de pagamento).
-- ============================================================
create or replace function public.cancelar_evento_pessoa(p_evento uuid)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.eventos_pessoa set situacao = 'cancelado' where id = p_evento and anfitriao_id = auth.uid() and situacao = 'publicado';
  if not found then raise exception 'Evento não encontrado.'; end if;
  update public.compras_anfitriao set situacao = 'reembolsar' where evento_id = p_evento and situacao = 'pago' and total > 0 and mp_pagamento is not null;
  get diagnostics n = row_count;
  update public.compras_anfitriao set situacao = 'cancelado' where evento_id = p_evento and situacao in ('pendente', 'aguardando', 'recusado');
  update public.ingressos_anfitriao set situacao = 'cancelado' where evento_id = p_evento and situacao = 'valido';
  return n;
end $$;

create or replace function public.suspender_evento_pessoa(p_evento uuid, p_suspender boolean, p_motivo text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_admin() then raise exception 'Só a equipe RoVibes.'; end if;
  update public.eventos_pessoa set suspenso = p_suspender, motivo_suspensao = case when p_suspender then nullif(btrim(coalesce(p_motivo, '')), '') end where id = p_evento;
  if p_suspender then
    update public.compras_anfitriao set situacao = 'reembolsar' where evento_id = p_evento and situacao = 'pago' and total > 0 and mp_pagamento is not null;
    update public.compras_anfitriao set situacao = 'cancelado' where evento_id = p_evento and situacao in ('pendente', 'aguardando', 'recusado');
    update public.ingressos_anfitriao set situacao = 'cancelado' where evento_id = p_evento and situacao = 'valido';
  end if;
end $$;

-- ============================================================
-- Taxa de registro (paga ao RoVibes pelo Mercado Pago)
-- ============================================================
create or replace function public.preparar_registro_evento(p_evento uuid)
returns table (evento_id uuid, valor numeric, descricao text)
language plpgsql security definer set search_path = public as $$
declare e public.eventos_pessoa;
begin
  perform public.exigir_conta_ativa();
  select * into e from public.eventos_pessoa where id = p_evento;
  if not found or e.anfitriao_id <> auth.uid() then raise exception 'Evento não encontrado.'; end if;
  if e.situacao <> 'publicado' or e.suspenso then raise exception 'Este evento não pode ser publicado.'; end if;
  if e.registro_situacao <> 'pendente' then raise exception 'A taxa de registro deste evento já está resolvida.'; end if;
  if e.inicio < now() then raise exception 'O evento já começou.'; end if;
  return query select e.id, e.registro_valor, left('Registro do evento ' || e.titulo || ' · RoVibes', 120);
end $$;

create or replace function public.confirmar_registro_evento(p_evento uuid, p_mp_id text, p_status text, p_valor numeric)
returns text language plpgsql security definer set search_path = public as $$
declare e public.eventos_pessoa;
begin
  select * into e from public.eventos_pessoa where id = p_evento for update;
  if not found then return 'nao_encontrado'; end if;
  if p_status = 'approved' then
    if e.registro_situacao = 'pago' then return 'ja_aprovado'; end if;
    if abs(coalesce(p_valor, 0) - coalesce(e.registro_valor, 0)) > 0.01 then return 'valor_divergente'; end if;
    update public.eventos_pessoa set registro_situacao = 'pago', registro_mp = p_mp_id, registro_pago_em = now() where id = e.id;
    return 'aprovado';
  elsif p_status in ('rejected', 'cancelled') then
    return 'recusado';
  end if;
  return 'pendente';
end $$;

-- ============================================================
-- Termos (nova versão: pagamento direto ao anfitrião). RASCUNHO para revisão jurídica; a equipe edita pela Gestão.
-- ============================================================
update public.regras_eventos_pessoa set termos = $t$TERMOS DE EVENTOS PAGOS DE ANFITRIÕES NO ROVIBES

1. O papel de cada um
1.1. O anfitrião é o organizador e o único responsável pelo evento: local, segurança, alvarás quando exigidos, comidas, bebidas, atrações e tudo o que foi anunciado aos participantes.
1.2. O RoVibes é apenas uma ferramenta de organização e divulgação: mostra o evento, registra os pedidos e gera os ingressos depois da confirmação do anfitrião. O RoVibes não organiza, não fiscaliza e não garante a realização do evento.

2. Pagamento direto ao anfitrião
2.1. O valor de cada ingresso é definido pelo anfitrião, dentro dos limites do RoVibes.
2.2. Quem compra paga diretamente ao anfitrião, pelo próprio banco, na chave Pix informada pelo anfitrião. O dinheiro não passa pelo RoVibes.
2.3. O RoVibes não recebe, não verifica e não devolve valores pagos entre participantes e anfitrião.
2.4. O anfitrião é responsável por conferir se o valor caiu na conta dele antes de confirmar o pedido, e por informar uma chave Pix e um titular corretos.
2.5. O ingresso só é liberado depois que o anfitrião confirma o recebimento.

3. Cancelamento e reembolso
3.1. Cancelamentos, desistências e devoluções de valores são tratados diretamente entre quem comprou e o anfitrião, que é o responsável por eles.
3.2. Se o evento for cancelado ou mudar de forma relevante, o anfitrião deve devolver os valores a quem pagou.

4. Taxa de registro
4.1. Para publicar um evento com ingresso pago, o anfitrião paga ao RoVibes uma taxa fixa de registro, de {registro}, pelo Mercado Pago.
4.2. A taxa não é devolvida se o evento for cancelado pelo anfitrião.

5. Regras do evento
5.1. É proibido: evento ilegal; venda ou oferta de bebida alcoólica a menores de 18 anos; discriminação; conteúdo enganoso; cobrar por algo que não será entregue.
5.2. O endereço completo só aparece para quem tem ingresso. O anfitrião não deve publicar dados pessoais de terceiros.
5.3. O RoVibes pode suspender eventos que descumpram estes termos ou recebam denúncias graves.

6. Impulsionamento
6.1. O impulsionamento é um serviço pago ao RoVibes, por dias, para mostrar o evento a mais pessoas perto do local. Não garante número de vendas. Não é reembolsado depois de iniciado, exceto se o evento for suspenso pelo RoVibes.

7. Aceite
Ao criar um evento com ingresso pago, o anfitrião declara que leu e aceita estes termos e que tem 18 anos ou mais.$t$,
       termos_versao = termos_versao + 1
 where id = 1 and termos not like '%Pagamento direto ao anfitrião%';

revoke execute on function public.confirmar_registro_evento(uuid, text, text, numeric) from public, anon, authenticated;
grant execute on function public.confirmar_registro_evento(uuid, text, text, numeric) to service_role;
revoke execute on function public.pasta_comprovante(text, boolean) from public, anon;
grant execute on function public.pasta_comprovante(text, boolean), public.enviar_comprovante(uuid, text), public.decidir_pedido_anfitriao(uuid, boolean, text),
  public.pedidos_evento_pessoa(uuid), public.preparar_registro_evento(uuid) to authenticated;

select 'Atualização 075 aplicada: eventos pagos com pagamento direto ao anfitrião e taxa de registro.' as resultado;
