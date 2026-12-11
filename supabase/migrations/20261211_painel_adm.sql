-- Painel ADM: dados do cliente no pedido, novos status, configuração da loja
-- e funções exclusivas do ADM (exigem login com 2FA: aal2).

-- 1) Dados do cliente e da entrega no pedido
alter table public.pedidos
  add column if not exists cliente_nome text check (cliente_nome is null or pg_catalog.length(cliente_nome) between 2 and 40),
  add column if not exists cliente_whatsapp text check (cliente_whatsapp is null or cliente_whatsapp ~ '^55[0-9]{10,11}$'),
  add column if not exists entrega_cep text check (entrega_cep is null or entrega_cep ~ '^[0-9]{8}$'),
  add column if not exists entrega_rua text check (entrega_rua is null or pg_catalog.length(entrega_rua) <= 60),
  add column if not exists entrega_numero text check (entrega_numero is null or pg_catalog.length(entrega_numero) <= 8),
  add column if not exists entrega_complemento text check (entrega_complemento is null or pg_catalog.length(entrega_complemento) <= 40),
  add column if not exists entrega_bairro text check (entrega_bairro is null or pg_catalog.length(entrega_bairro) <= 80),
  add column if not exists pagamento text check (pagamento is null or pagamento in ('Pix', 'Cartão', 'Dinheiro')),
  add column if not exists aceita_whatsapp boolean not null default false,
  add column if not exists data_especifica boolean not null default false,
  add column if not exists atualizado_em timestamptz not null default now();

alter table public.pedidos drop constraint if exists pedidos_status_check;
alter table public.pedidos add constraint pedidos_status_check check (status in (
  'Recebido', 'Aguardando aprovação', 'Aguardando pagamento', 'Aprovado',
  'Em preparo', 'Saiu para entrega', 'Entregue', 'Cancelado', 'Recusado'));
alter table public.pedidos alter column status set default 'Aguardando aprovação';
create index if not exists pedidos_criado_em_idx on public.pedidos (criado_em desc);

-- 2) Configuração da loja (uma linha só; leitura pública, escrita só do ADM)
create table if not exists public.config_loja (
  id smallint primary key default 1 check (id = 1),
  modo text not null default 'manual' check (modo in ('manual', 'pagar_na_entrega')),
  prazo_texto text not null default 'Pedidos pagos até 12h são entregues no mesmo dia. Depois disso, em até 3 dias úteis.'
    check (pg_catalog.length(prazo_texto) between 5 and 200),
  aceita_data_especifica boolean not null default true,
  atualizado_em timestamptz not null default now()
);
insert into public.config_loja (id) values (1) on conflict do nothing;
alter table public.config_loja enable row level security;
revoke all on public.config_loja from anon, authenticated;
grant select on public.config_loja to anon, authenticated;
drop policy if exists "config: leitura publica" on public.config_loja;
create policy "config: leitura publica" on public.config_loja for select to anon, authenticated using (true);

-- 3) ADM = está na lista private.admins E entrou com o segundo fator (aal2)
create or replace function public.eh_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.admins a where a.user_id = (select auth.uid()))
     and coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2';
$$;
revoke all on function public.eh_admin() from public, anon;
grant execute on function public.eh_admin() to authenticated;

-- 4) ADM pode ler todos os pedidos (inclusive em tempo real); ninguém mais
grant select on public.pedidos to authenticated;
drop policy if exists "pedidos: adm le tudo" on public.pedidos;
create policy "pedidos: adm le tudo" on public.pedidos for select to authenticated using ((select public.eh_admin()));
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'pedidos') then
    alter publication supabase_realtime add table public.pedidos;
  end if;
end $$;

-- 5) ADM muda o status seguindo o fluxo permitido
create or replace function public.admin_mudar_status(p_numero text, p_status text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_atual text;
  v_cupom text;
  v_ok boolean;
begin
  if not public.eh_admin() then
    raise exception 'Acesso negado.' using errcode = '42501';
  end if;

  select p.status, p.cupom into v_atual, v_cupom
  from public.pedidos p where p.numero = p_numero for update;
  if not found then return 'nao_encontrado'; end if;

  v_ok := case
    when v_atual in ('Recebido', 'Aguardando aprovação', 'Aguardando pagamento') then p_status in ('Aprovado', 'Recusado')
    when v_atual = 'Aprovado' then p_status in ('Em preparo', 'Cancelado')
    when v_atual = 'Em preparo' then p_status in ('Saiu para entrega', 'Cancelado')
    when v_atual = 'Saiu para entrega' then p_status = 'Entregue'
    else false
  end;
  if not v_ok then return 'transicao_invalida'; end if;

  update public.pedidos set status = p_status, atualizado_em = now() where numero = p_numero;

  if p_status in ('Recusado', 'Cancelado') and v_cupom is not null then
    update public.cupons set usos = GREATEST(usos - 1, 0) where codigo = v_cupom;
  end if;
  return p_status;
end;
$$;
revoke all on function public.admin_mudar_status(text, text) from public, anon;
grant execute on function public.admin_mudar_status(text, text) to authenticated;

-- 6) ADM salva a configuração da loja
create or replace function public.admin_salvar_config(p_modo text, p_prazo_texto text, p_aceita_data_especifica boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.eh_admin() then
    raise exception 'Acesso negado.' using errcode = '42501';
  end if;
  update public.config_loja
  set modo = p_modo,
      prazo_texto = pg_catalog.btrim(p_prazo_texto),
      aceita_data_especifica = coalesce(p_aceita_data_especifica, true),
      atualizado_em = now()
  where id = 1;
end;
$$;
revoke all on function public.admin_salvar_config(text, text, boolean) from public, anon;
grant execute on function public.admin_salvar_config(text, text, boolean) to authenticated;

-- 7) Cliente só cancela antes da aprovação
create or replace function public.cancelar_pedido_seguro(p_numero text, p_token text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  s text;
  c text;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return 'nao_encontrado';
  end if;

  update public.pedidos
  set status = 'Cancelado', atualizado_em = now()
  where numero = p_numero
    and acesso_hash = extensions.digest(p_token, 'sha256')
    and status in ('Recebido', 'Aguardando aprovação', 'Aguardando pagamento')
  returning status, cupom into s, c;

  if s is not null and c is not null then
    update public.cupons set usos = GREATEST(usos - 1, 0) where codigo = c;
  end if;

  if s is not null then return s; end if;

  if exists (
    select 1 from public.pedidos p
    where p.numero = p_numero and p.acesso_hash = extensions.digest(p_token, 'sha256')
  ) then
    return 'nao_cancelavel';
  end if;
  return 'nao_encontrado';
end;
$$;

-- 8) Criação do pedido: data opcional (padrão = prazo da loja) e dados do cliente
drop function if exists public.criar_pedido_seguro(text, jsonb, text, text, text);
create or replace function public.criar_pedido_seguro(
  p_numero text, p_itens jsonb, p_cupom text, p_para_quando text, p_token text, p_cliente jsonb default null)
returns table(r_total numeric, r_desconto numeric, r_mensagem text, r_itens text, r_subtotal numeric, r_numero text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_subtotal numeric;
  v_itens text;
  v_desconto numeric := 0;
  v_codigo text := null;
  v_fingerprint bytea;
  v_existing public.pedidos%rowtype;
  c public.cupons%rowtype;
  n integer;
  v_data date;
  v_hora time;
  v_agora timestamp;
  v_cfg public.config_loja%rowtype;
  v_nome text; v_tel text; v_cep text; v_rua text; v_num text; v_comp text; v_bairro text; v_pag text;
  v_aceita boolean := false;
begin
  if p_numero is null or p_numero !~ '^P[A-HJ-NP-Z2-9]{10}$'
     or p_token is null or p_token !~ '^[0-9a-f]{64}$'
     or (p_para_quando is not null and pg_catalog.length(p_para_quando) > 40) then
    raise exception 'Dados do pedido inválidos.';
  end if;

  select * into v_cfg from public.config_loja where id = 1;

  -- Data específica: opcional
  if p_para_quando is not null then
    if not coalesce(v_cfg.aceita_data_especifica, true) then
      raise exception 'No momento não aceitamos data específica.';
    end if;
    if p_para_quando !~ '^[0-9]{2}/[0-9]{2}/[0-9]{4} às (09|10|11|12|13|14|15|16|17|18|19):(00|30)$'
       or pg_catalog.right(p_para_quando, 5) = '19:30' then
      raise exception 'Data ou horário de entrega inválido.';
    end if;
    v_data := pg_catalog.to_date(pg_catalog.left(p_para_quando, 10), 'DD/MM/YYYY');
    if pg_catalog.to_char(v_data, 'DD/MM/YYYY') <> pg_catalog.left(p_para_quando, 10) then
      raise exception 'Data inválida.';
    end if;
    v_hora := pg_catalog.split_part(p_para_quando, ' às ', 2)::time;
    v_agora := CURRENT_TIMESTAMP AT TIME ZONE 'America/Sao_Paulo';
    if v_data < v_agora::date then raise exception 'A data escolhida já passou.'; end if;
    if v_data = v_agora::date and v_agora::time >= time '12:00' then
      raise exception 'Pedidos para o mesmo dia só podem ser feitos até 12h.';
    end if;
    if v_data = v_agora::date and v_hora <= v_agora::time then
      raise exception 'O horário escolhido já passou.';
    end if;
  end if;

  -- Dados do cliente
  if p_cliente is not null then
    if pg_catalog.jsonb_typeof(p_cliente) <> 'object' then raise exception 'Dados do cliente inválidos.'; end if;
    v_nome := pg_catalog.btrim(coalesce(p_cliente ->> 'nome', ''));
    v_tel := pg_catalog.regexp_replace(coalesce(p_cliente ->> 'whatsapp', ''), '[^0-9]', '', 'g');
    if pg_catalog.length(v_tel) in (10, 11) then v_tel := '55' || v_tel; end if;
    v_cep := nullif(pg_catalog.regexp_replace(coalesce(p_cliente ->> 'cep', ''), '[^0-9]', '', 'g'), '');
    v_rua := pg_catalog.btrim(coalesce(p_cliente ->> 'rua', ''));
    v_num := pg_catalog.btrim(coalesce(p_cliente ->> 'numero', ''));
    v_comp := nullif(pg_catalog.btrim(coalesce(p_cliente ->> 'complemento', '')), '');
    v_bairro := pg_catalog.btrim(coalesce(p_cliente ->> 'bairro', ''));
    v_pag := p_cliente ->> 'pagamento';
    v_aceita := coalesce(p_cliente -> 'aceita_whatsapp' = 'true'::jsonb, false);
    if pg_catalog.length(v_nome) not between 2 and 40 then raise exception 'Informe seu nome.'; end if;
    if v_tel !~ '^55[0-9]{10,11}$' then raise exception 'WhatsApp inválido.'; end if;
    if v_cep is not null and v_cep !~ '^[0-9]{8}$' then raise exception 'CEP inválido.'; end if;
    if pg_catalog.length(v_rua) not between 1 and 60
       or pg_catalog.length(v_num) not between 1 and 8
       or pg_catalog.length(v_bairro) not between 1 and 80
       or pg_catalog.length(coalesce(v_comp, '')) > 40 then
      raise exception 'Endereço de entrega inválido.';
    end if;
    if v_pag is null or v_pag not in ('Pix', 'Cartão', 'Dinheiro') then raise exception 'Forma de pagamento inválida.'; end if;
  end if;

  v_fingerprint := extensions.digest(
    pg_catalog.convert_to(
      coalesce(p_itens::text, 'null') || '|' ||
      coalesce(pg_catalog.upper(pg_catalog.btrim(p_cupom)), '') || '|' ||
      coalesce(p_para_quando, '') || '|' ||
      coalesce(p_cliente::text, ''),
      'UTF8'
    ),
    'sha256'
  );

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_numero, 0));

  select * into v_existing from public.pedidos where numero = p_numero for update;
  if found then
    if v_existing.acesso_hash = extensions.digest(p_token, 'sha256')
       and v_existing.idempotency_hash = v_fingerprint then
      return query select v_existing.total, v_existing.desconto, 'ok'::text,
        v_existing.itens, v_existing.subtotal, v_existing.numero;
    else
      return query select 0::numeric, 0::numeric,
        'Não foi possível confirmar esta tentativa. Atualize a página e confira seus pedidos.'::text,
        ''::text, 0::numeric, p_numero;
    end if;
    return;
  end if;

  select x.r_subtotal, x.r_itens into v_subtotal, v_itens from private.calcular_itens(p_itens) x;

  if p_cupom is not null and pg_catalog.btrim(p_cupom) <> '' then
    select * into c from public.cupons where codigo = pg_catalog.upper(pg_catalog.btrim(p_cupom)) for update;
    if not found or not c.ativo then
      return query select 0::numeric, 0::numeric, 'Cupom inválido.'::text, v_itens, v_subtotal, p_numero; return;
    end if;
    if c.validade is not null and c.validade < CURRENT_DATE then
      return query select 0::numeric, 0::numeric, 'Esse cupom expirou.'::text, v_itens, v_subtotal, p_numero; return;
    end if;
    if c.usos_max is not null and c.usos >= c.usos_max then
      return query select 0::numeric, 0::numeric, 'Esse cupom esgotou.'::text, v_itens, v_subtotal, p_numero; return;
    end if;
    if v_subtotal < c.minimo then
      return query select 0::numeric, 0::numeric,
        ('Pedido mínimo de R$ ' || pg_catalog.to_char(c.minimo, 'FM999990D00'))::text, v_itens, v_subtotal, p_numero; return;
    end if;
    v_desconto := case when c.tipo = 'percentual' then pg_catalog.round(v_subtotal * c.valor / 100, 2)
                       else LEAST(c.valor, v_subtotal) end;
    v_codigo := c.codigo;
    update public.cupons set usos = usos + 1
    where id = c.id and ativo = true
      and (validade is null or validade >= CURRENT_DATE)
      and (usos_max is null or usos < usos_max)
    returning usos into n;
    if n is null then
      return query select 0::numeric, 0::numeric, 'Esse cupom esgotou.'::text, v_itens, v_subtotal, p_numero; return;
    end if;
  end if;

  insert into public.pedidos(
    numero, itens, subtotal, desconto, cupom, total, para_quando, data_especifica, status,
    acesso_hash, idempotency_hash,
    cliente_nome, cliente_whatsapp, entrega_cep, entrega_rua, entrega_numero,
    entrega_complemento, entrega_bairro, pagamento, aceita_whatsapp
  ) values (
    p_numero, v_itens, v_subtotal, v_desconto, v_codigo, GREATEST(v_subtotal - v_desconto, 0),
    p_para_quando, p_para_quando is not null, 'Aguardando aprovação',
    extensions.digest(p_token, 'sha256'), v_fingerprint,
    nullif(v_nome, ''), nullif(v_tel, ''), v_cep, nullif(v_rua, ''), nullif(v_num, ''),
    v_comp, nullif(v_bairro, ''), v_pag, v_aceita
  );

  return query select GREATEST(v_subtotal - v_desconto, 0), v_desconto, 'ok'::text, v_itens, v_subtotal, p_numero;
end;
$$;
revoke all on function public.criar_pedido_seguro(text, jsonb, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.criar_pedido_seguro(text, jsonb, text, text, text, jsonb) to service_role;
