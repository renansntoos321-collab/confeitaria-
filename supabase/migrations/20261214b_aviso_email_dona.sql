-- E-mail para a dona quando entra pedido (site ou painel).
create extension if not exists pg_net with schema extensions;
alter table public.pedidos add column if not exists avisado_em timestamptz;

-- Marca o pedido como avisado (uma vez só, e só se for recente) e devolve os dados do e-mail.
create or replace function public.srv_reivindicar_aviso(p_numero text)
 returns table(numero text, status text, origem text, cliente_nome text, cliente_whatsapp text, itens text, total numeric,
   pagamento text, pag_status text, pag_vencimento date, para_quando text, observacao text,
   entrega_rua text, entrega_numero text, entrega_complemento text, entrega_bairro text, entrega_cep text)
 language sql security definer set search_path to ''
as $$
  update public.pedidos p set avisado_em = now()
   where p.numero = p_numero and p.avisado_em is null and p.criado_em > now() - interval '15 minutes'
  returning p.numero, p.status, p.origem, p.cliente_nome, p.cliente_whatsapp, p.itens, p.total,
    p.pagamento, p.pag_status, p.pag_vencimento, p.para_quando, p.observacao,
    p.entrega_rua, p.entrega_numero, p.entrega_complemento, p.entrega_bairro, p.entrega_cep;
$$;
create or replace function public.srv_liberar_aviso(p_numero text)
 returns void language sql security definer set search_path to ''
as $$ update public.pedidos set avisado_em = null where numero = p_numero and criado_em > now() - interval '15 minutes'; $$;
revoke all on function public.srv_reivindicar_aviso(text) from public, anon, authenticated;
revoke all on function public.srv_liberar_aviso(text) from public, anon, authenticated;
grant execute on function public.srv_reivindicar_aviso(text) to service_role;
grant execute on function public.srv_liberar_aviso(text) to service_role;

-- Gatilho: chama a função de e-mail sem atrasar nem travar o pedido (pg_net é assíncrono).
create or replace function private.avisar_pedido_novo()
 returns trigger language plpgsql security definer set search_path to ''
as $$
begin
  begin
    perform net.http_post(
      url := 'https://zppiskgkkjsrmsyopynq.supabase.co/functions/v1/avisar-pedido',
      body := pg_catalog.jsonb_build_object('numero', new.numero),
      headers := '{"Content-Type":"application/json"}'::jsonb,
      timeout_milliseconds := 5000);
  exception when others then null; -- o pedido nunca falha por causa do e-mail
  end;
  return new;
end;
$$;
revoke all on function private.avisar_pedido_novo() from public, anon, authenticated;
drop trigger if exists pedidos_avisar_email on public.pedidos;
create trigger pedidos_avisar_email after insert on public.pedidos
  for each row execute function private.avisar_pedido_novo();
