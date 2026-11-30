-- 062: a taxa do RoVibes sai das telas e fica só nos termos aceitos pelo anfitrião.
-- {taxa} no texto dos termos é trocado pelo App pela taxa em vigor (ex.: 10%).
update public.regras_eventos_pessoa
   set termos = replace(termos,
         'O RoVibes desconta a taxa de serviço em vigor (mostrada na criação do evento) de cada venda.',
         'O RoVibes desconta de cada venda a taxa de serviço em vigor, de {taxa} sobre o valor do ingresso.'),
       termos_versao = termos_versao + 1
 where id = 1
   and termos like '%(mostrada na criação do evento)%';

select 'Atualização 062 aplicada: a taxa aparece só nos termos de venda (versão ' ||
       (select termos_versao from public.regras_eventos_pessoa where id = 1) || ').' as resultado;
