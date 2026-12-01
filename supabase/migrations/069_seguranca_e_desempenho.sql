-- 069: varredura de segurança e desempenho (madrugada de 01/12/2026).
-- 1) Esconde do público o CPF/CNPJ do dono e quem aceitou os termos (antes qualquer pessoa conseguia ler pela API).
-- 2) Fecha funções internas que davam para chamar de fora (nome de qualquer pessoa, saldo de pontos de qualquer pessoa, estoque).
-- 3) Índices que faltavam (exclusão de conta mais rápida, avisos de promoção, combos e descontos).
-- Pode rodar de novo sem problema.

-- ============================================================
-- 1) Estabelecimentos: leitura pública sem as colunas sensíveis
-- ============================================================
do $$
declare v_cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into v_cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'estabelecimentos'
     and column_name not in ('documento', 'termos_aceitos_por');
  execute 'revoke select on public.estabelecimentos from anon, authenticated';
  execute format('grant select (%s) on public.estabelecimentos to anon, authenticated', v_cols);
end $$;

-- O dono (e a gestão RoVibes) continuam vendo o documento por aqui.
create or replace function public.documento_do_estabelecimento(p_estab uuid)
returns text language sql stable security definer set search_path = public as $$
  select documento from public.estabelecimentos
   where id = p_estab and (public.papel_em(p_estab) = 'proprietario' or public.eh_admin());
$$;
revoke execute on function public.documento_do_estabelecimento(uuid) from public, anon;
grant execute on function public.documento_do_estabelecimento(uuid) to authenticated;

-- Colunas novas criadas daqui para frente precisam entrar na leitura pública.
-- Rode esta função no fim de qualquer atualização que crie coluna em estabelecimentos.
create or replace function public.liberar_colunas_estabelecimentos()
returns void language plpgsql security definer set search_path = public as $$
declare v_cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into v_cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'estabelecimentos'
     and column_name not in ('documento', 'termos_aceitos_por');
  execute format('grant select (%s) on public.estabelecimentos to anon, authenticated', v_cols);
end $$;
revoke execute on function public.liberar_colunas_estabelecimentos() from public, anon, authenticated;

-- ============================================================
-- 2) Funções internas: só o próprio banco usa
-- ============================================================
revoke execute on function public.primeiro_nome(uuid) from public, anon, authenticated;
revoke execute on function public.nome_gestao(uuid) from public, anon, authenticated;
revoke execute on function public.saldo_pontos(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.saldo_para_venda(uuid, text) from public, anon, authenticated;
do $$ begin
  revoke execute on function public.saldo_do_item(uuid, uuid) from public, anon, authenticated;
exception when undefined_function then null; end $$;

-- ============================================================
-- 3) Índices
-- ============================================================
create index if not exists salvos_estab_idx on public.salvos (estabelecimento_id);
create index if not exists curtidas_usuario_idx on public.curtidas (usuario_id);
create index if not exists curtidas_pessoas_usuario_idx on public.curtidas_pessoas (usuario_id);
create index if not exists comentarios_usuario_idx on public.comentarios (usuario_id);
create index if not exists visualizacoes_story_usuario_idx on public.visualizacoes_story (usuario_id);
create index if not exists visualizacoes_story_pessoa_usuario_idx on public.visualizacoes_story_pessoa (usuario_id);
create index if not exists stories_estab_expira_idx on public.stories (estabelecimento_id, expira_em desc);
create index if not exists stories_pessoas_expira_idx on public.stories_pessoas (expira_em desc);
create index if not exists promocao_itens_item_idx on public.promocao_itens (item_id);
create index if not exists cardapio_itens_promocao_idx on public.cardapio_itens (promocao_id) where promocao_id is not null;
create index if not exists comanda_descontos_envio_idx on public.comanda_descontos (envio_id);
create index if not exists promocoes_estab_modalidade_idx on public.promocoes (estabelecimento_id, modalidade, situacao);

select 'Atualização 069 aplicada: dados do dono protegidos, funções internas fechadas e índices novos.' as resultado;
