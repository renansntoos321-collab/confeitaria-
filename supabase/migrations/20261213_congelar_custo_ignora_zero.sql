-- Pedido aprovado antes de o doce ter receita ficava com custo congelado em 0.
-- Agora só congela quando o custo é > 0; senão o Resumo calcula pela receita atual.
create or replace function private.congelar_custo()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  if new.status = 'Aprovado' and old.status is distinct from 'Aprovado' and new.custo is null then
    new.custo := nullif(private.custo_itens(new.itens_json), 0);
  end if;
  return new;
end;
$function$;

update public.pedidos set custo = null where custo = 0;
