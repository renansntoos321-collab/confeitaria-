-- Registro de alterações dos pedidos: quem (adm / cliente pelo site / sistema), quando e o que mudou
-- (status, pagamento, dia combinado). Fica no schema private; o painel lê via admin_historico (só admin).
create table if not exists private.pedidos_historico (
  id bigint generated always as identity primary key,
  numero text not null,
  quando timestamptz not null default now(),
  autor text not null,
  acao text not null,
  de text,
  para text
);
create index if not exists pedidos_historico_numero_idx on private.pedidos_historico (numero, quando);
alter table private.pedidos_historico enable row level security;

create or replace function private.registrar_historico_pedido()
 returns trigger language plpgsql security definer set search_path to ''
as $$
declare v_autor text;
begin
  v_autor := case
    when auth.uid() is not null and exists (select 1 from private.admins a where a.user_id = auth.uid()) then 'adm'
    when coalesce(auth.role(), '') = 'service_role' then 'cliente'
    else 'sistema' end;
  if tg_op = 'INSERT' then
    insert into private.pedidos_historico (numero, autor, acao, de, para)
    values (new.numero, case when new.origem = 'painel' then 'adm' else v_autor end,
            case when new.origem = 'painel' then 'Pedido cadastrado no painel' else 'Pedido feito no site' end, null, new.status);
    if new.pag_status is not null then
      insert into private.pedidos_historico (numero, autor, acao, de, para)
      values (new.numero, 'adm', 'Pagamento', null,
              case when new.pag_status = 'pago' then 'pago' else 'pendente (combinado ' || pg_catalog.to_char(new.pag_vencimento, 'DD/MM/YYYY') || ')' end);
    end if;
    return new;
  end if;
  if new.status is distinct from old.status then
    insert into private.pedidos_historico (numero, autor, acao, de, para) values (new.numero, v_autor, 'Status', old.status, new.status);
  end if;
  if new.pag_status is distinct from old.pag_status then
    insert into private.pedidos_historico (numero, autor, acao, de, para) values (new.numero, v_autor, 'Pagamento', old.pag_status, new.pag_status);
  end if;
  if new.pag_vencimento is distinct from old.pag_vencimento and new.pag_status = 'pendente' then
    insert into private.pedidos_historico (numero, autor, acao, de, para)
    values (new.numero, v_autor, 'Dia combinado', pg_catalog.to_char(old.pag_vencimento, 'DD/MM/YYYY'), pg_catalog.to_char(new.pag_vencimento, 'DD/MM/YYYY'));
  end if;
  return new;
end;
$$;
revoke all on function private.registrar_historico_pedido() from public, anon, authenticated;
drop trigger if exists pedidos_historico_trg on public.pedidos;
create trigger pedidos_historico_trg after insert or update of status, pag_status, pag_vencimento on public.pedidos
  for each row execute function private.registrar_historico_pedido();

create or replace function public.admin_historico(p_numero text)
 returns table(quando timestamptz, autor text, acao text, de text, para text)
 language plpgsql stable security definer set search_path to ''
as $$
begin
  if not public.eh_admin() then raise exception 'Acesso negado.' using errcode = '42501'; end if;
  return query select h.quando, h.autor, h.acao, h.de, h.para from private.pedidos_historico h where h.numero = p_numero order by h.quando, h.id;
end;
$$;
revoke all on function public.admin_historico(text) from public, anon;
grant execute on function public.admin_historico(text) to authenticated;

insert into private.pedidos_historico (numero, quando, autor, acao, de, para)
select p.numero, p.criado_em, case when p.origem = 'painel' then 'adm' else 'cliente' end,
       case when p.origem = 'painel' then 'Pedido cadastrado no painel' else 'Pedido feito no site' end, null, null
from public.pedidos p
where not exists (select 1 from private.pedidos_historico h where h.numero = p.numero);
