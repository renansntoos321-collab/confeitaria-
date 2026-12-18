-- Aviso por e-mail: o banco manda uma chave secreta junto com o aviso,
-- e só com ela a função consegue "reivindicar" o pedido para enviar o e-mail.
create table if not exists private.config_interna (
  nome text primary key,
  valor text not null,
  criado_em timestamptz not null default now()
);
alter table private.config_interna enable row level security;
revoke all on private.config_interna from public, anon, authenticated, service_role;

insert into private.config_interna (nome, valor)
values ('aviso_chave', pg_catalog.encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (nome) do nothing;

create or replace function private.aviso_chave_ok(p_chave text)
 returns boolean language sql stable security definer set search_path to ''
as $$
  select p_chave is not null and p_chave ~ '^[0-9a-f]{64}$'
     and exists (select 1 from private.config_interna c
                 where c.nome = 'aviso_chave'
                   and extensions.digest(c.valor, 'sha256') = extensions.digest(p_chave, 'sha256'));
$$;
revoke all on function private.aviso_chave_ok(text) from public, anon, authenticated, service_role;

create or replace function public.srv_reivindicar_aviso(p_numero text, p_chave text)
 returns table(numero text, status text, origem text, cliente_nome text, cliente_whatsapp text, itens text, total numeric,
   pagamento text, pag_status text, pag_vencimento date, para_quando text, observacao text,
   entrega_rua text, entrega_numero text, entrega_complemento text, entrega_bairro text, entrega_cep text)
 language sql security definer set search_path to ''
as $$
  update public.pedidos p set avisado_em = now()
   where private.aviso_chave_ok(p_chave)
     and p.numero = p_numero and p.avisado_em is null and p.criado_em > now() - interval '15 minutes'
  returning p.numero, p.status, p.origem, p.cliente_nome, p.cliente_whatsapp, p.itens, p.total,
    p.pagamento, p.pag_status, p.pag_vencimento, p.para_quando, p.observacao,
    p.entrega_rua, p.entrega_numero, p.entrega_complemento, p.entrega_bairro, p.entrega_cep;
$$;
create or replace function public.srv_liberar_aviso(p_numero text, p_chave text)
 returns void language sql security definer set search_path to ''
as $$ update public.pedidos set avisado_em = null
       where private.aviso_chave_ok(p_chave) and numero = p_numero and criado_em > now() - interval '15 minutes'; $$;
revoke all on function public.srv_reivindicar_aviso(text, text) from public, anon, authenticated;
revoke all on function public.srv_liberar_aviso(text, text) from public, anon, authenticated;
grant execute on function public.srv_reivindicar_aviso(text, text) to service_role;
grant execute on function public.srv_liberar_aviso(text, text) to service_role;

create or replace function private.avisar_pedido_novo()
 returns trigger language plpgsql security definer set search_path to ''
as $$
declare v_chave text;
begin
  begin
    select c.valor into v_chave from private.config_interna c where c.nome = 'aviso_chave';
    if v_chave is not null then
      perform net.http_post(
        url := 'https://zppiskgkkjsrmsyopynq.supabase.co/functions/v1/avisar-pedido',
        body := pg_catalog.jsonb_build_object('numero', new.numero),
        headers := pg_catalog.jsonb_build_object('Content-Type', 'application/json', 'x-aviso-chave', v_chave),
        timeout_milliseconds := 5000);
    end if;
  exception when others then null; -- o pedido nunca falha por causa do e-mail
  end;
  return new;
end;
$$;
revoke all on function private.avisar_pedido_novo() from public, anon, authenticated;

-- Depois de publicar a função nova: remove as versões antigas sem chave.
drop function if exists public.srv_reivindicar_aviso(text);
drop function if exists public.srv_liberar_aviso(text);
