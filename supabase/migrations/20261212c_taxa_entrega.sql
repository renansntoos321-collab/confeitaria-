-- Taxa de entrega: R$ X a cada Y km pela rota de carro, raio máximo e frete grátis
-- a partir de um valor. A distância é calculada no servidor (store-api + OpenRouteService);
-- o endereço da loja fica em private (não aparece no site).

alter table public.config_loja
  add column if not exists frete_ativo boolean not null default false,
  add column if not exists frete_km_faixa numeric(5,2) not null default 3 check (frete_km_faixa > 0 and frete_km_faixa <= 50),
  add column if not exists frete_valor_faixa numeric(8,2) not null default 5 check (frete_valor_faixa >= 0 and frete_valor_faixa <= 500),
  add column if not exists frete_raio_km numeric(6,2) not null default 15 check (frete_raio_km > 0 and frete_raio_km <= 100),
  add column if not exists frete_gratis_a_partir numeric(10,2) default 60 check (frete_gratis_a_partir is null or frete_gratis_a_partir >= 0);

alter table public.pedidos
  add column if not exists taxa_entrega numeric(10,2) not null default 0 check (taxa_entrega >= 0),
  add column if not exists entrega_km numeric(8,2) check (entrega_km is null or entrega_km >= 0);

create table if not exists private.loja_local (
  id smallint primary key default 1 check (id = 1),
  endereco text check (endereco is null or pg_catalog.length(endereco) <= 200),
  cep text check (cep is null or cep ~ '^[0-9]{8}$'),
  lat double precision,
  lon double precision,
  atualizado_em timestamptz not null default now()
);
insert into private.loja_local (id) values (1) on conflict do nothing;

create table if not exists private.frete_cache (
  chave text primary key,
  km numeric(8,2) not null,
  criado_em timestamptz not null default now()
);

-- Limite por IP também para o cálculo de frete
create or replace function public.registrar_limite_api(p_ip text, p_acao text, p_limite integer, p_janela_seg integer)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_hash text;
  v_count integer;
begin
  if p_ip is null or pg_catalog.length(p_ip) < 3 or pg_catalog.length(p_ip) > 200
     or p_acao not in ('criar','consultar','cancelar','cupom','frete')
     or p_limite < 1 or p_limite > 100
     or p_janela_seg < 1 or p_janela_seg > 86400 then
    return false;
  end if;

  v_hash := pg_catalog.encode(extensions.digest(p_ip, 'sha256'), 'hex');
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_hash || ':' || p_acao, 0));

  select pg_catalog.count(*)::integer into v_count
  from private.api_rate_limits
  where ip_hash = v_hash
    and action = p_acao
    and created_at > now() - pg_catalog.make_interval(secs => p_janela_seg);

  if v_count >= p_limite then
    return false;
  end if;

  insert into private.api_rate_limits(ip_hash, action) values (v_hash, p_acao);

  if random() < 0.02 then
    delete from private.api_rate_limits where created_at < now() - interval '2 days';
  end if;
  return true;
end;
$function$;

-- ADM: ler e salvar as regras de entrega e o endereço da loja
create or replace function public.admin_ler_entrega()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare r jsonb;
begin
  if not public.eh_admin() then raise exception 'Acesso negado.' using errcode = '42501'; end if;
  select pg_catalog.jsonb_build_object(
    'ativo', c.frete_ativo, 'km_faixa', c.frete_km_faixa, 'valor_faixa', c.frete_valor_faixa,
    'raio_km', c.frete_raio_km, 'gratis_a_partir', c.frete_gratis_a_partir,
    'endereco', l.endereco, 'cep', l.cep, 'lat', l.lat, 'lon', l.lon)
  into r
  from public.config_loja c cross join private.loja_local l
  where c.id = 1 and l.id = 1;
  return r;
end;
$$;
revoke all on function public.admin_ler_entrega() from public, anon;
grant execute on function public.admin_ler_entrega() to authenticated;

create or replace function public.admin_salvar_entrega(
  p_ativo boolean, p_km_faixa numeric, p_valor_faixa numeric, p_raio_km numeric,
  p_gratis_a_partir numeric, p_endereco text, p_cep text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_end text := nullif(pg_catalog.btrim(coalesce(p_endereco, '')), '');
  v_cep text := nullif(pg_catalog.regexp_replace(coalesce(p_cep, ''), '[^0-9]', '', 'g'), '');
  v_atual private.loja_local%rowtype;
begin
  if not public.eh_admin() then raise exception 'Acesso negado.' using errcode = '42501'; end if;
  if v_end is not null and pg_catalog.length(v_end) > 200 then raise exception 'Endereço muito longo.'; end if;
  if v_cep is not null and v_cep !~ '^[0-9]{8}$' then raise exception 'CEP da loja inválido.'; end if;
  if p_ativo and (v_end is null or v_cep is null) then
    raise exception 'Informe o endereço e o CEP da loja antes de ligar a taxa de entrega.';
  end if;
  update public.config_loja set
    frete_ativo = coalesce(p_ativo, false), frete_km_faixa = p_km_faixa, frete_valor_faixa = p_valor_faixa,
    frete_raio_km = p_raio_km, frete_gratis_a_partir = p_gratis_a_partir, atualizado_em = now()
  where id = 1;
  select * into v_atual from private.loja_local where id = 1 for update;
  if v_atual.endereco is distinct from v_end or v_atual.cep is distinct from v_cep then
    update private.loja_local set endereco = v_end, cep = v_cep, lat = null, lon = null, atualizado_em = now() where id = 1;
    delete from private.frete_cache;
  end if;
  return 'ok';
end;
$$;
revoke all on function public.admin_salvar_entrega(boolean, numeric, numeric, numeric, numeric, text, text) from public, anon;
grant execute on function public.admin_salvar_entrega(boolean, numeric, numeric, numeric, numeric, text, text) to authenticated;

-- Servidor (store-api): contexto do frete e gravação do resultado. Só service_role.
create or replace function public.srv_frete_contexto(p_chave text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'ativo', c.frete_ativo, 'km_faixa', c.frete_km_faixa, 'valor_faixa', c.frete_valor_faixa,
    'raio_km', c.frete_raio_km, 'gratis_a_partir', c.frete_gratis_a_partir,
    'endereco', l.endereco, 'cep', l.cep, 'lat', l.lat, 'lon', l.lon,
    'km_cache', (select f.km from private.frete_cache f
                  where f.chave = p_chave and f.criado_em > now() - interval '30 days'))
  from public.config_loja c cross join private.loja_local l
  where c.id = 1 and l.id = 1
$$;
revoke all on function public.srv_frete_contexto(text) from public, anon, authenticated;
grant execute on function public.srv_frete_contexto(text) to service_role;

create or replace function public.srv_frete_registrar(p_chave text, p_km numeric, p_lat double precision, p_lon double precision)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_lat is not null and p_lon is not null then
    update private.loja_local set lat = p_lat, lon = p_lon where id = 1 and lat is null;
  end if;
  if p_chave ~ '^[0-9a-f]{64}$' and p_km is not null and p_km >= 0 and p_km < 1000 then
    insert into private.frete_cache (chave, km) values (p_chave, pg_catalog.round(p_km, 2))
    on conflict (chave) do update set km = excluded.km, criado_em = now();
    if random() < 0.05 then delete from private.frete_cache where criado_em < now() - interval '30 days'; end if;
  end if;
end;
$$;
revoke all on function public.srv_frete_registrar(text, numeric, double precision, double precision) from public, anon, authenticated;
grant execute on function public.srv_frete_registrar(text, numeric, double precision, double precision) to service_role;

-- Pedido passa a somar a taxa de entrega
drop function if exists public.criar_pedido_seguro(text, jsonb, text, text, text, jsonb);
create or replace function public.criar_pedido_seguro(
  p_numero text, p_itens jsonb, p_cupom text, p_para_quando text, p_token text, p_cliente jsonb default null,
  p_frete_km numeric default null)
returns table(r_total numeric, r_desconto numeric, r_mensagem text, r_itens text, r_subtotal numeric, r_numero text,
  r_frete numeric, r_km numeric)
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
  v_frete numeric := 0;
  v_km numeric := null;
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
        v_existing.itens, v_existing.subtotal, v_existing.numero,
        v_existing.taxa_entrega, v_existing.entrega_km;
    else
      return query select 0::numeric, 0::numeric,
        'Não foi possível confirmar esta tentativa. Atualize a página e confira seus pedidos.'::text,
        ''::text, 0::numeric, p_numero, 0::numeric, null::numeric;
    end if;
    return;
  end if;

  select x.r_subtotal, x.r_itens into v_subtotal, v_itens from private.calcular_itens(p_itens) x;

  if p_cupom is not null and pg_catalog.btrim(p_cupom) <> '' then
    select * into c from public.cupons where codigo = pg_catalog.upper(pg_catalog.btrim(p_cupom)) for update;
    if not found or not c.ativo then
      return query select 0::numeric, 0::numeric, 'Cupom inválido.'::text, v_itens, v_subtotal, p_numero, 0::numeric, null::numeric; return;
    end if;
    if c.validade is not null and c.validade < CURRENT_DATE then
      return query select 0::numeric, 0::numeric, 'Esse cupom expirou.'::text, v_itens, v_subtotal, p_numero, 0::numeric, null::numeric; return;
    end if;
    if c.usos_max is not null and c.usos >= c.usos_max then
      return query select 0::numeric, 0::numeric, 'Esse cupom esgotou.'::text, v_itens, v_subtotal, p_numero, 0::numeric, null::numeric; return;
    end if;
    if v_subtotal < c.minimo then
      return query select 0::numeric, 0::numeric,
        ('Pedido mínimo de R$ ' || pg_catalog.to_char(c.minimo, 'FM999990D00'))::text, v_itens, v_subtotal, p_numero, 0::numeric, null::numeric; return;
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
      return query select 0::numeric, 0::numeric, 'Esse cupom esgotou.'::text, v_itens, v_subtotal, p_numero, 0::numeric, null::numeric; return;
    end if;
  end if;

  -- Taxa de entrega: a distância vem do servidor (store-api), nunca do navegador.
  if coalesce(v_cfg.frete_ativo, false) and p_cliente is not null then
    if p_frete_km is null or p_frete_km < 0 then
      raise exception 'Não foi possível calcular a entrega para este endereço. Confira o CEP e o número.';
    end if;
    v_km := pg_catalog.round(p_frete_km, 1);
    if v_km > v_cfg.frete_raio_km then
      raise exception 'Este endereço fica a % km e entregamos até % km.',
        pg_catalog.replace(v_km::text, '.', ','),
        pg_catalog.replace(pg_catalog.trim_scale(v_cfg.frete_raio_km)::text, '.', ',');
    end if;
    v_frete := GREATEST(1, pg_catalog.ceil(v_km / v_cfg.frete_km_faixa)) * v_cfg.frete_valor_faixa;
    if v_cfg.frete_gratis_a_partir is not null
       and (v_subtotal - v_desconto) >= v_cfg.frete_gratis_a_partir then
      v_frete := 0;
    end if;
  end if;

  insert into public.pedidos(
    numero, itens, subtotal, desconto, cupom, total, para_quando, data_especifica, status,
    acesso_hash, idempotency_hash,
    cliente_nome, cliente_whatsapp, entrega_cep, entrega_rua, entrega_numero,
    entrega_complemento, entrega_bairro, pagamento, aceita_whatsapp, itens_json,
    taxa_entrega, entrega_km
  ) values (
    p_numero, v_itens, v_subtotal, v_desconto, v_codigo, GREATEST(v_subtotal - v_desconto, 0) + v_frete,
    p_para_quando, p_para_quando is not null, 'Aguardando aprovação',
    extensions.digest(p_token, 'sha256'), v_fingerprint,
    nullif(v_nome, ''), nullif(v_tel, ''), v_cep, nullif(v_rua, ''), nullif(v_num, ''),
    v_comp, nullif(v_bairro, ''), v_pag, v_aceita,
    (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', (e.value ->> 'id')::bigint, 'qtd', (e.value ->> 'quantidade')::integer))
       from pg_catalog.jsonb_array_elements(p_itens) as e(value)),
    v_frete, v_km
  );

  return query select GREATEST(v_subtotal - v_desconto, 0) + v_frete, v_desconto, 'ok'::text, v_itens, v_subtotal, p_numero,
    v_frete, v_km;
end;
$$;
revoke all on function public.criar_pedido_seguro(text, jsonb, text, text, text, jsonb, numeric) from public, anon, authenticated;
grant execute on function public.criar_pedido_seguro(text, jsonb, text, text, text, jsonb, numeric) to service_role;
