-- Recuperação: apaga o autenticador (código de 6 dígitos) das contas da Gestão RoVibes.
-- Depois disso, ao entrar com usuário e senha, a Gestão mostra um QR novo para cadastrar no app autenticador.
-- Só quem tem acesso ao Supabase consegue rodar isto.
with apagados as (
  delete from auth.mfa_factors f
   using auth.users u
   where f.user_id = u.id and u.email like '%@gestao.rovibes.app'
  returning u.email
)
select replace(email, '@gestao.rovibes.app', '') as usuario_da_gestao, count(*) as autenticadores_apagados
  from apagados group by email;
