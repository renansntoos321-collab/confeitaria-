-- Ao apagar um doce, a receita some junto e as vendas sem custo congelado ficavam com custo 0.
-- Antes de apagar, guarda o custo dessas vendas.
create or replace function private.congelar_custo_produto_apagado()
 returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
  update public.pedidos p
     set custo = nullif(private.custo_itens(p.itens_json), 0)
   where p.custo is null
     and p.status in ('Aprovado', 'Em preparo', 'Saiu para entrega', 'Entregue')
     and p.itens_json @> pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('id', old.id));
  return old;
end;
$function$;
revoke all on function private.congelar_custo_produto_apagado() from public, anon, authenticated;
drop trigger if exists produtos_congelar_custo on public.produtos;
create trigger produtos_congelar_custo before delete on public.produtos
  for each row execute function private.congelar_custo_produto_apagado();
