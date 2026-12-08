-- 079: "Não quero ver isso" e "Ver menos" (plano do algoritmo, passo 4).
-- tipo 'post' (publicação escondida), 'autor' (ver menos de uma pessoa ou lugar), 'pilar' (ver menos sugestões de um tipo).
-- Cada escolha vale até a data em "ate". Lugar escondido das sugestões usa o sinal 'ocultou' (já existente, 30 dias).
-- Aplicada direto no banco em 08/12/2026. Pode rodar de novo sem problema.

create table if not exists public.preferencias_feed (
  usuario_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  tipo text not null check (tipo in ('post', 'autor', 'pilar')),
  alvo text not null check (length(alvo) between 3 and 80),
  ate timestamptz not null,
  criado_em timestamptz not null default now(),
  primary key (usuario_id, tipo, alvo)
);
alter table public.preferencias_feed enable row level security;
drop policy if exists preferencias_feed_minhas on public.preferencias_feed;
create policy preferencias_feed_minhas on public.preferencias_feed for all to authenticated
  using (usuario_id = auth.uid()) with check (usuario_id = auth.uid());
grant select, insert, update, delete on public.preferencias_feed to authenticated;
create index if not exists preferencias_feed_ate_idx on public.preferencias_feed (usuario_id, ate);
