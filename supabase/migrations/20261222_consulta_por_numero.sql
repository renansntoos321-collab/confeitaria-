-- Consulta de pedido só pelo número: devolve situação e itens do pedido,
-- SEM nome, WhatsApp ou endereço (nenhum dado pessoal). Serve para o cliente
-- acompanhar o pedido em outro aparelho sem precisar digitar a chave de 64 caracteres.
-- Cancelar continua exigindo a chave (cancelar_pedido_seguro), para que um estranho
-- com o número não cancele o pedido de outra pessoa.
create or replace function public.consultar_status_seguro(p_numero text)
returns table(numero text, itens text, total numeric, status text, para_quando text,
  criado_em timestamp with time zone, subtotal numeric, desconto numeric, cupom text, tipo_entrega text)
language sql security definer set search_path to '' as $function$
  select p.numero, p.itens, p.total, p.status, p.para_quando, p.criado_em,
         p.subtotal, p.desconto, p.cupom, p.tipo_entrega
  from public.pedidos p
  where p.numero = p_numero
  limit 1;
$function$;

-- Só o service_role (usado pela Edge Function store-api) pode executar.
revoke all on function public.consultar_status_seguro(text) from public;
revoke all on function public.consultar_status_seguro(text) from anon;
revoke all on function public.consultar_status_seguro(text) from authenticated;
grant execute on function public.consultar_status_seguro(text) to service_role;
