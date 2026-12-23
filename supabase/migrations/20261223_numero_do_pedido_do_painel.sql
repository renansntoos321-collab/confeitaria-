-- O número do pedido cadastrado pelo painel tirava 0, O, 1, I e L ANTES de passar para
-- maiúsculas, então "i" e "o" minúsculos viravam I e O. A busca do site só aceita
-- P + 10 caracteres de A-H, J-N, P-Z e 2-9, e recusava cerca de 30% desses números.
-- Agora i e o minúsculos também saem, e o número só é usado se passar na mesma regra do site.
-- Troca só essas duas linhas da função; o resto, as permissões e os pedidos existentes não mudam.
do $migra$
declare
  f regprocedure := 'public.admin_criar_pedido(text,text,jsonb,jsonb,date,text,boolean,date,text)'::regprocedure;
  d text := pg_catalog.pg_get_functiondef(f);
  a1 constant text := $q$'+/=0O1IL',''$q$;
  n1 constant text := $q$'+/=0O1ILio',''$q$;
  a2 constant text := $q$exit when char_length(v_numero) = 11 and not exists$q$;
  n2 constant text := $q$exit when v_numero ~ '^P[A-HJ-NP-Z2-9]{10}$' and not exists$q$;
begin
  if pg_catalog.strpos(d, a1) = 0 or pg_catalog.strpos(d, a2) = 0 then
    raise exception 'admin_criar_pedido não está como o esperado; nada foi alterado.';
  end if;
  execute pg_catalog.replace(pg_catalog.replace(d, a1, n1), a2, n2);
end
$migra$;
