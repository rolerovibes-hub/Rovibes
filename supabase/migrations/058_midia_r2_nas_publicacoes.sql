-- 058 · Publicações e stories aceitam fotos e vídeos do serviço de mídia (midia.rovibes.com.br, Cloudflare R2).
-- Antes só aceitavam arquivos da pasta da pessoa no Supabase Storage; agora aceitam também a pasta dela no R2 (u/<id>/...).

create or replace function public.midia_da_pessoa(p_url text)
returns boolean language sql stable set search_path = public as $$
  select p_url like '%/avatares/' || auth.uid()::text || '/%'
      or p_url like 'https://midia.rovibes.com.br/m/u/' || auth.uid()::text || '/%';
$$;

drop policy if exists stories_pessoas_criar on public.stories_pessoas;
create policy stories_pessoas_criar on public.stories_pessoas for insert to authenticated
  with check (usuario_id = auth.uid() and not oculto
              and not exists (select 1 from public.perfis where id = auth.uid() and suspenso)
              and public.midia_da_pessoa(foto_url));

drop policy if exists publicacoes_pessoas_criar on public.publicacoes_pessoas;
create policy publicacoes_pessoas_criar on public.publicacoes_pessoas for insert to authenticated
  with check (usuario_id = auth.uid() and not oculto
              and not exists (select 1 from public.perfis where id = auth.uid() and suspenso)
              and public.midia_da_pessoa(foto_url));

notify pgrst, 'reload schema';

select 'Atualização 058 aplicada: publicações e stories aceitam o serviço de mídia.' as resultado;
