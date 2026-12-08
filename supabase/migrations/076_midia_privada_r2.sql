-- 076 · Mídias privadas no Cloudflare R2 (fotos do chat, do chat ao vivo e comprovantes de Pix).
-- O serviço de mídia pergunta aqui, com o login da pessoa, se ela pode abrir ou enviar o arquivo.
-- As regras são as mesmas que já valiam no armazenamento do Supabase.

create or replace function public.pode_midia_privada(p_area text, p_nome text, p_escrever boolean default false)
returns boolean
language sql
stable
security invoker
set search_path = public
as $$
  select case p_area
    when 'chat' then coalesce(public.pasta_de_conversa(p_nome), false)
    when 'ao-vivo' then coalesce(public.pasta_ao_vivo(p_nome, p_escrever), false)
    when 'comprovantes' then coalesce(public.pasta_comprovante(p_nome, p_escrever), false)
    else false
  end
$$;

revoke execute on function public.pode_midia_privada(text, text, boolean) from public, anon;
grant execute on function public.pode_midia_privada(text, text, boolean) to authenticated;
