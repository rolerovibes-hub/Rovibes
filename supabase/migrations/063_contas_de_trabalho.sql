-- 063: conta de trabalho (RoVibes Job + Business), separada da conta social.
-- • Login por e-mail + senha. O e-mail de acesso interno é t-<código>@trabalho.rovibes.app
--   (assim a mesma pessoa pode usar o mesmo e-mail no app social sem conflito).
-- • Uma conta de trabalho vale para vários estabelecimentos (vínculos em "membros").
-- • Cadastro do estabelecimento em etapa separada, só pelo dono, com aceite dos termos do Business.
-- Pode rodar de novo sem problema.

create table if not exists public.contas_trabalho (
  usuario_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  nome text not null check (length(btrim(nome)) between 2 and 80),
  celular text,
  data_nascimento date not null,
  habilidades text[] not null default '{}',
  disponibilidade text[] not null default '{}',
  foto_url text,
  criado_em timestamptz not null default now()
);
create unique index if not exists contas_trabalho_email_unico on public.contas_trabalho (lower(email));
alter table public.contas_trabalho enable row level security;

drop policy if exists contas_trabalho_ver_propria on public.contas_trabalho;
create policy contas_trabalho_ver_propria on public.contas_trabalho for select to authenticated using (usuario_id = auth.uid());
drop policy if exists contas_trabalho_editar_propria on public.contas_trabalho;
create policy contas_trabalho_editar_propria on public.contas_trabalho for update to authenticated
  using (usuario_id = auth.uid()) with check (usuario_id = auth.uid());
revoke insert, delete on public.contas_trabalho from anon, authenticated;
-- e-mail e nascimento não mudam pelo app
revoke update on public.contas_trabalho from authenticated;
grant update (nome, celular, habilidades, disponibilidade, foto_url) on public.contas_trabalho to authenticated;

-- Quem é do mundo do trabalho entra no Business/Job.
create or replace function public.meu_acesso_sistema()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(
    (select jsonb_build_object('conta_sistema', true, 'tipo', 'trabalho', 'nome', t.nome, 'email', t.email)
       from public.contas_trabalho t where t.usuario_id = auth.uid()),
    (select jsonb_build_object('conta_sistema', true, 'tipo', 'antigo', 'login', c.login, 'codigo', e.codigo,
                               'estabelecimento_id', c.estabelecimento_id, 'estabelecimento', e.nome)
       from public.contas_sistema c join public.estabelecimentos e on e.id = c.estabelecimento_id
      where c.usuario_id = auth.uid()),
    jsonb_build_object('conta_sistema', false, 'admin', public.eh_admin()));
$$;
revoke execute on function public.meu_acesso_sistema() from public, anon;
grant execute on function public.meu_acesso_sistema() to authenticated;

-- Perfil profissional: dados + experiência nos estabelecimentos do RoVibes.
create or replace function public.meu_perfil_trabalho()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'nome', t.nome, 'email', t.email, 'celular', t.celular, 'foto_url', t.foto_url,
    'habilidades', t.habilidades, 'disponibilidade', t.disponibilidade, 'desde', t.criado_em,
    'experiencias', coalesce((
      select jsonb_agg(jsonb_build_object('estabelecimento', e.nome, 'situacao', e.situacao, 'papel', m.papel, 'cargo', m.cargo, 'ativo', m.ativo, 'desde', m.criado_em) order by m.criado_em desc)
        from public.membros m join public.estabelecimentos e on e.id = m.estabelecimento_id
       where m.usuario_id = t.usuario_id), '[]'::jsonb))
    from public.contas_trabalho t where t.usuario_id = auth.uid();
$$;
revoke execute on function public.meu_perfil_trabalho() from public, anon;
grant execute on function public.meu_perfil_trabalho() to authenticated;

-- ============================================================
-- Termos de uso do RoVibes Business (versão editável; {taxa} vira a taxa em vigor)
-- ============================================================
create table if not exists public.termos_business (
  id int primary key default 1 check (id = 1),
  texto text not null,
  versao int not null default 1,
  taxa_pct numeric(5,2) not null default 3,
  atualizado_em timestamptz not null default now()
);
alter table public.termos_business enable row level security;
revoke all on public.termos_business from anon, authenticated;

insert into public.termos_business (id, texto) values (1, $t$TERMOS DE USO DO ROVIBES BUSINESS

1. O que é o RoVibes Business
O RoVibes Business é a ferramenta para o estabelecimento divulgar o lugar, eventos e cardápio, receber pedidos e pagamentos pelo App RoVibes e organizar a equipe (pelo Business e pelo RoVibes Job).

2. Responsabilidades do estabelecimento
2.1. Manter os dados do estabelecimento corretos e atualizados.
2.2. Cumprir a lei: alvarás, venda de bebida alcoólica só para maiores de 18 anos, direitos do consumidor e normas trabalhistas da própria equipe.
2.3. Entregar o que foi vendido pelo App e responder pelos produtos, eventos e pela própria equipe.

3. Pagamentos pelo App
3.1. Os pagamentos (Pix e cartão) são processados pelo Mercado Pago e caem na conta Mercado Pago do estabelecimento.
3.2. O RoVibes cobra uma taxa de serviço de {taxa} sobre cada pagamento feito pelo App, descontada automaticamente no momento do pagamento.
3.3. Pagamentos feitos no caixa (fora do App) não têm taxa do RoVibes.
3.4. As tarifas do próprio Mercado Pago seguem as condições da conta do estabelecimento.

4. Cancelamentos e estornos
4.1. Pedidos não entregues ou cancelados pelo estabelecimento são estornados ao cliente.
4.2. Contestações de cartão seguem as regras do Mercado Pago.

5. Conteúdo e dados
5.1. O estabelecimento autoriza o RoVibes a exibir no App o conteúdo que publicar.
5.2. Os dados dos clientes e da equipe são tratados conforme a Política de Privacidade e a LGPD, apenas para atender os pedidos e a operação.

6. Equipe
6.1. O acesso da equipe ao sistema do estabelecimento é definido pelo proprietário ou gerentes (funções, acessos e horários) e pode ser retirado a qualquer momento.
6.2. As contas de trabalho pertencem a cada profissional; o vínculo com o estabelecimento é que libera o acesso.

7. Análise e suspensão
7.1. Novos estabelecimentos passam por análise da equipe RoVibes antes de aparecer no App.
7.2. O RoVibes pode suspender o perfil em caso de fraude, conteúdo ilegal ou descumprimento destes termos.

8. Mudanças nestes termos
Mudanças são avisadas no Business e passam a valer depois de um novo aceite do proprietário.

9. Foro
Fica eleito o foro da comarca de Uberlândia-MG.$t$)
on conflict (id) do nothing;

create or replace function public.termos_business_atual()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('versao', t.versao,
    'texto', replace(t.texto, '{taxa}', replace(trim(to_char(t.taxa_pct, 'FM990D##')), '.', ',') || '%'))
    from public.termos_business t where t.id = 1;
$$;
revoke execute on function public.termos_business_atual() from public;
grant execute on function public.termos_business_atual() to anon, authenticated;

alter table public.estabelecimentos add column if not exists documento text;
alter table public.estabelecimentos add column if not exists termos_versao int;
alter table public.estabelecimentos add column if not exists termos_aceitos_em timestamptz;
alter table public.estabelecimentos add column if not exists termos_aceitos_por uuid references auth.users(id) on delete set null;

-- ============================================================
-- Cadastro do estabelecimento pelo dono (conta de trabalho). Entra em análise.
-- ============================================================
create or replace function public.cadastrar_meu_estabelecimento(
  p_nome text, p_categoria bigint, p_documento text, p_telefone text,
  p_cep text, p_logradouro text, p_numero text, p_complemento text, p_bairro text, p_termos_versao int)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare v_id uuid; v_versao int; v_doc text := regexp_replace(coalesce(p_documento, ''), '\D', '', 'g');
begin
  if not exists (select 1 from public.contas_trabalho where usuario_id = auth.uid()) then
    raise exception 'Entre com a sua conta de trabalho para cadastrar o estabelecimento.';
  end if;
  if length(btrim(coalesce(p_nome, ''))) < 2 then raise exception 'Informe o nome do estabelecimento.'; end if;
  if length(v_doc) not in (11, 14) then raise exception 'Informe um CNPJ (14 números) ou CPF (11 números).'; end if;
  select versao into v_versao from public.termos_business where id = 1;
  if p_termos_versao is distinct from v_versao then raise exception 'Leia e aceite a versão atual dos termos de uso.'; end if;
  if (select count(*) from public.membros m join public.estabelecimentos e on e.id = m.estabelecimento_id
       where m.usuario_id = auth.uid() and m.papel = 'proprietario' and e.situacao = 'pendente') >= 3 then
    raise exception 'Você já tem estabelecimentos em análise. Aguarde a aprovação.';
  end if;
  insert into public.estabelecimentos (nome, codigo, categoria_id, documento, telefone, cep, logradouro, numero, complemento, bairro,
                                       endereco, criado_por, termos_versao, termos_aceitos_em, termos_aceitos_por)
  values (btrim(p_nome), public.gerar_codigo_estab(p_nome), p_categoria, v_doc, nullif(btrim(p_telefone), ''),
          nullif(regexp_replace(coalesce(p_cep, ''), '\D', '', 'g'), ''), nullif(btrim(p_logradouro), ''), nullif(btrim(p_numero), ''),
          nullif(btrim(p_complemento), ''), nullif(btrim(p_bairro), ''),
          nullif(concat_ws(', ', nullif(btrim(p_logradouro), ''), nullif(btrim(p_numero), ''), nullif(btrim(p_complemento), '')), ''),
          auth.uid(), v_versao, now(), auth.uid())
  returning id into v_id;
  insert into public.membros (estabelecimento_id, usuario_id, papel, cargo) values (v_id, auth.uid(), 'proprietario', 'Proprietário')
    on conflict (estabelecimento_id, usuario_id) do update set papel = 'proprietario', ativo = true;
  return v_id;
end $$;
revoke execute on function public.cadastrar_meu_estabelecimento(text, bigint, text, text, text, text, text, text, text, int) from public, anon;
grant execute on function public.cadastrar_meu_estabelecimento(text, bigint, text, text, text, text, text, text, text, int) to authenticated;

select 'Atualização 063 aplicada: contas de trabalho e cadastro do estabelecimento pelo dono.' as resultado;
