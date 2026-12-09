-- Plano do algoritmo, passo 8: comunidades (versão inicial).
-- Uma comunidade reúne pessoas por um interesse (gosto) e, se quiser, um bairro. Cada comunidade tem uma conversa
-- em grupo (reaproveita o chat de grupo do App). Entrar na comunidade = entrar na conversa; sair do grupo pelo chat
-- também tira da comunidade.
-- No feed: 1 sugestão de comunidade a cada 20 posts, só para contas com 7 dias ou mais.

create table if not exists public.comunidades (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (char_length(btrim(nome)) between 3 and 50),
  descricao text check (char_length(descricao) <= 300),
  gosto_id uuid references public.gostos(id) on delete set null,
  bairro text check (char_length(bairro) <= 60),
  conversa_id uuid not null unique references public.conversas(id) on delete cascade,
  criada_por uuid not null references auth.users(id) on delete cascade,
  situacao text not null default 'ativa' check (situacao in ('ativa', 'removida')),
  criado_em timestamptz not null default now()
);
create table if not exists public.comunidade_membros (
  comunidade_id uuid not null references public.comunidades(id) on delete cascade,
  usuario_id uuid not null references auth.users(id) on delete cascade,
  papel text not null default 'membro' check (papel in ('dono', 'membro')),
  entrou_em timestamptz not null default now(),
  primary key (comunidade_id, usuario_id)
);
create index if not exists comunidade_membros_usuario_idx on public.comunidade_membros (usuario_id);
alter table public.comunidades enable row level security;
alter table public.comunidade_membros enable row level security;
drop policy if exists comunidades_ver on public.comunidades;
create policy comunidades_ver on public.comunidades for select to authenticated using (situacao = 'ativa');
drop policy if exists comunidade_membros_ver on public.comunidade_membros;
create policy comunidade_membros_ver on public.comunidade_membros for select to authenticated using (true);
-- Gravação só pelas funções abaixo.

-- O aviso "fulano chamou você para um rolê" não vale para quem entra numa comunidade.
create or replace function public.notif_convite_role()
returns trigger language plpgsql security definer set search_path = public as $$
declare c public.conversas;
begin
  select * into c from public.conversas where id = new.conversa_id;
  if c.tipo <> 'role' or new.usuario_id = c.criada_por or new.situacao not in ('ativo', 'pedido') then return new; end if;
  if exists (select 1 from public.comunidades m where m.conversa_id = c.id) then return new; end if;
  perform public.notificar(new.usuario_id, c.criada_por, 'convite_role', public.primeiro_nome(c.criada_por) || ' chamou você para um rolê',
                           coalesce(c.titulo, 'Rolê') || coalesce(' · ' || to_char(c.quando at time zone 'America/Sao_Paulo', 'DD/MM "às" HH24:MI'), ''),
                           '/chat/' || c.id, 'convite_role:' || c.id || ':' || new.usuario_id);
  return new;
end $$;

create or replace function public.criar_comunidade(p_nome text, p_descricao text, p_gosto uuid, p_bairro text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_conversa uuid; v_id uuid;
begin
  perform public.exigir_conta_ativa();
  if char_length(coalesce(btrim(p_nome), '')) < 3 then raise exception 'Dê um nome com pelo menos 3 letras.'; end if;
  if (select count(*) from public.comunidades where criada_por = auth.uid() and situacao = 'ativa') >= 5 then
    raise exception 'Você já criou 5 comunidades.';
  end if;
  insert into public.conversas (tipo, titulo, criada_por) values ('role', left(btrim(p_nome), 50), auth.uid()) returning id into v_conversa;
  insert into public.conversa_membros (conversa_id, usuario_id, situacao, papel) values (v_conversa, auth.uid(), 'ativo', 'admin');
  insert into public.comunidades (nome, descricao, gosto_id, bairro, conversa_id, criada_por)
  values (left(btrim(p_nome), 50), nullif(left(btrim(coalesce(p_descricao, '')), 300), ''), p_gosto, nullif(left(btrim(coalesce(p_bairro, '')), 60), ''), v_conversa, auth.uid())
  returning id into v_id;
  insert into public.comunidade_membros (comunidade_id, usuario_id, papel) values (v_id, auth.uid(), 'dono');
  perform public.mensagem_sistema(v_conversa, public.nome_curto(auth.uid()) || ' criou a comunidade');
  return v_id;
end $$;

create or replace function public.entrar_comunidade(p_comunidade uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare c public.comunidades;
begin
  perform public.exigir_conta_ativa();
  select * into c from public.comunidades where id = p_comunidade and situacao = 'ativa';
  if c.id is null then raise exception 'Comunidade não encontrada.'; end if;
  if public.bloqueado_entre(c.criada_por, auth.uid()) then raise exception 'Comunidade não encontrada.'; end if;
  if exists (select 1 from public.comunidade_membros where comunidade_id = c.id and usuario_id = auth.uid()) then return c.conversa_id; end if;
  insert into public.comunidade_membros (comunidade_id, usuario_id) values (c.id, auth.uid());
  insert into public.conversa_membros (conversa_id, usuario_id, situacao, papel) values (c.conversa_id, auth.uid(), 'ativo', 'membro')
  on conflict (conversa_id, usuario_id) do update set situacao = 'ativo';
  perform public.mensagem_sistema(c.conversa_id, public.nome_curto(auth.uid()) || ' entrou na comunidade');
  return c.conversa_id;
end $$;

create or replace function public.sair_comunidade(p_comunidade uuid)
returns void language plpgsql security definer set search_path = public as $$
declare c public.comunidades; v_novo uuid;
begin
  select * into c from public.comunidades where id = p_comunidade;
  if c.id is null then return; end if;
  delete from public.comunidade_membros where comunidade_id = c.id and usuario_id = auth.uid();
  update public.conversa_membros set situacao = 'saiu' where conversa_id = c.conversa_id and usuario_id = auth.uid() and situacao <> 'saiu';
  if not found then null; end if;
  -- Dono saiu: passa para quem entrou primeiro; se ninguém ficou, a comunidade some.
  if not exists (select 1 from public.comunidade_membros where comunidade_id = c.id and papel = 'dono') then
    select usuario_id into v_novo from public.comunidade_membros where comunidade_id = c.id order by entrou_em limit 1;
    if v_novo is null then
      update public.comunidades set situacao = 'removida' where id = c.id;
    else
      update public.comunidade_membros set papel = 'dono' where comunidade_id = c.id and usuario_id = v_novo;
      update public.conversa_membros set papel = 'admin' where conversa_id = c.conversa_id and usuario_id = v_novo;
    end if;
  end if;
  perform public.mensagem_sistema(c.conversa_id, public.nome_curto(auth.uid()) || ' saiu da comunidade');
end $$;

-- Saiu do grupo pelo chat → sai da comunidade também.
create or replace function public.comunidade_saiu_pelo_chat()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.situacao = 'saiu' and old.situacao <> 'saiu' then
    delete from public.comunidade_membros m using public.comunidades c
     where c.conversa_id = new.conversa_id and m.comunidade_id = c.id and m.usuario_id = new.usuario_id;
  end if;
  return new;
end $$;
drop trigger if exists comunidade_saiu_pelo_chat on public.conversa_membros;
create trigger comunidade_saiu_pelo_chat after update of situacao on public.conversa_membros
  for each row execute function public.comunidade_saiu_pelo_chat();

create or replace function public.texto_busca(t text) returns text language sql immutable as $$
  select translate(lower(coalesce(t, '')), 'áàâãäéèêëíìîïóòôõöúùûüç', 'aaaaaeeeeiiiiooooouuuuc');
$$;

-- Lista para a tela de comunidades: minhas primeiro, depois as que combinam (gosto, amigos, bairro, tamanho).
create or replace function public.listar_comunidades(p_termo text default null, p_limite int default 40)
returns table (id uuid, nome text, descricao text, gosto text, emoji text, bairro text, membros int, amigos int,
               sou_membro boolean, papel text, conversa_id uuid, motivo text, nota numeric)
language sql stable security definer set search_path = public as $$
  with eu as (select auth.uid() u),
  perfil as (select * from public.perfil_de_saida((select u from eu))),
  amigos as (select sp.seguido_id id from public.seguidores_pessoas sp where sp.seguidor_id = (select u from eu) and sp.situacao = 'ativo'),
  base as (
    select c.*, g.nome gosto_nome, g.emoji gosto_emoji,
           (select count(*) from public.comunidade_membros m where m.comunidade_id = c.id)::int n_membros,
           (select count(*) from public.comunidade_membros m join amigos a on a.id = m.usuario_id where m.comunidade_id = c.id)::int n_amigos,
           (select m.papel from public.comunidade_membros m where m.comunidade_id = c.id and m.usuario_id = (select u from eu)) meu_papel,
           coalesce((select pg.peso from public.perfil_gostos pg where pg.usuario_id = (select u from eu) and pg.gosto_id = c.gosto_id), 0) peso_gosto
      from public.comunidades c
      left join public.gostos g on g.id = c.gosto_id
     where c.situacao = 'ativa' and (select u from eu) is not null
       and not public.bloqueado_entre(c.criada_por, (select u from eu))
       and (coalesce(btrim(p_termo), '') = '' or public.texto_busca(c.nome || ' ' || coalesce(c.descricao, '') || ' ' || coalesce(g.nome, '') || ' ' || coalesce(c.bairro, ''))
                                                  ilike '%' || public.texto_busca(btrim(p_termo)) || '%')
  )
  select b.id, b.nome, b.descricao, b.gosto_nome, b.gosto_emoji, b.bairro, b.n_membros, b.n_amigos,
         b.meu_papel is not null, b.meu_papel, case when b.meu_papel is not null then b.conversa_id end,
         case when b.n_amigos > 0 then b.n_amigos || case when b.n_amigos = 1 then ' amigo participa' else ' amigos participam' end
              when b.peso_gosto > 0 and b.gosto_nome is not null then 'Combina com ' || b.gosto_nome
              when b.bairro is not null and lower(b.bairro) = any (coalesce((select bairros from perfil), '{}')) then 'No seu bairro'
              when b.n_membros >= 10 then 'Em alta' end,
         round((case when b.meu_papel is not null then 100 else 0 end
                + least(1, b.peso_gosto / 3.0) * 0.4 + least(1, b.n_amigos / 3.0) * 0.35
                + case when b.bairro is not null and lower(b.bairro) = any (coalesce((select bairros from perfil), '{}')) then 0.15 else 0 end
                + least(1, ln(1 + b.n_membros) / 4) * 0.1)::numeric, 3)
    from base b
   order by 13 desc, b.n_membros desc, b.criado_em desc
   limit greatest(1, least(coalesce(p_limite, 40), 100));
$$;

create or replace function public.dados_comunidade(p_comunidade uuid)
returns table (id uuid, nome text, descricao text, gosto text, emoji text, bairro text, membros int, sou_membro boolean, papel text,
               conversa_id uuid, criado_em timestamptz, rostos jsonb)
language sql stable security definer set search_path = public as $$
  select c.id, c.nome, c.descricao, g.nome, g.emoji, c.bairro,
         (select count(*) from public.comunidade_membros m where m.comunidade_id = c.id)::int,
         m.usuario_id is not null, m.papel, case when m.usuario_id is not null then c.conversa_id end, c.criado_em,
         coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome, 'usuario', p.usuario, 'foto_url', p.foto_url) order by x.entrou_em)
                     from (select mm.usuario_id, mm.entrou_em from public.comunidade_membros mm where mm.comunidade_id = c.id order by mm.entrou_em limit 12) x
                     join public.perfis p on p.id = x.usuario_id and not p.suspenso), '[]'::jsonb)
    from public.comunidades c
    left join public.gostos g on g.id = c.gosto_id
    left join public.comunidade_membros m on m.comunidade_id = c.id and m.usuario_id = auth.uid()
   where c.id = p_comunidade and c.situacao = 'ativa' and auth.uid() is not null
     and not public.bloqueado_entre(c.criada_por, auth.uid());
$$;

-- Sugestão para o feed: só contas com 7 dias ou mais, e só comunidades de que a pessoa não participa.
create or replace function public.comunidade_sugerida()
returns table (id uuid, nome text, descricao text, gosto text, emoji text, bairro text, membros int, amigos int, motivo text)
language sql stable security definer set search_path = public as $$
  select l.id, l.nome, l.descricao, l.gosto, l.emoji, l.bairro, l.membros, l.amigos, l.motivo
    from public.listar_comunidades(null, 30) l
   where not l.sou_membro
     and exists (select 1 from public.perfis p where p.id = auth.uid() and p.criado_em < now() - interval '7 days')
     and l.nota > 0
   order by l.nota desc
   limit 3;
$$;

revoke all on function public.criar_comunidade(text, text, uuid, text), public.entrar_comunidade(uuid), public.sair_comunidade(uuid),
  public.listar_comunidades(text, int), public.dados_comunidade(uuid), public.comunidade_sugerida() from public, anon;
grant execute on function public.criar_comunidade(text, text, uuid, text), public.entrar_comunidade(uuid), public.sair_comunidade(uuid),
  public.listar_comunidades(text, int), public.dados_comunidade(uuid), public.comunidade_sugerida() to authenticated;
