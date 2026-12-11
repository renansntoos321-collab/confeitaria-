-- Painel de gestão: dashboard de vendas, cardápio, cupons, custos (ingredientes,
-- receitas e despesas) e fotos dos produtos. Tudo restrito ao ADM (eh_admin = lista
-- de ADM + login com segundo fator).

-- 1) Pedidos: itens estruturados (para custo e mais vendidos) e custo congelado na aprovação
alter table public.pedidos
  add column if not exists itens_json jsonb,
  add column if not exists custo numeric(10,2) check (custo is null or custo >= 0);

update public.pedidos p set itens_json = (
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('id', pr.id, 'qtd', m[1]::integer))
  from pg_catalog.regexp_split_to_table(p.itens, '; ') as t(linha)
  cross join lateral pg_catalog.regexp_match(t.linha, '^([0-9]+)x (.+) — R\$') as m
  join public.produtos pr on pr.nome = m[2]
) where p.itens_json is null and p.itens is not null;

-- 2) Produtos: rendimento da receita + edição pelo ADM
alter table public.produtos
  add column if not exists rendimento integer not null default 1 check (rendimento between 1 and 1000);
alter table public.produtos
  add constraint produtos_nome_tam check (pg_catalog.length(pg_catalog.btrim(nome)) between 1 and 60),
  add constraint produtos_categoria_tam check (pg_catalog.length(pg_catalog.btrim(categoria)) between 1 and 30),
  add constraint produtos_descricao_tam check (pg_catalog.length(descricao) <= 200),
  add constraint produtos_imagem_https check (imagem is null or imagem = '' or imagem like 'https://%');

create policy "produtos: adm le" on public.produtos for select to authenticated using ((select public.eh_admin()));
create policy "produtos: adm cria" on public.produtos for insert to authenticated with check ((select public.eh_admin()));
create policy "produtos: adm edita" on public.produtos for update to authenticated using ((select public.eh_admin())) with check ((select public.eh_admin()));
create policy "produtos: adm apaga" on public.produtos for delete to authenticated using ((select public.eh_admin()));
grant select, insert, update, delete on public.produtos to authenticated;

-- 3) Cupons: gestão pelo ADM
create policy "cupons: adm le" on public.cupons for select to authenticated using ((select public.eh_admin()));
create policy "cupons: adm cria" on public.cupons for insert to authenticated with check ((select public.eh_admin()));
create policy "cupons: adm edita" on public.cupons for update to authenticated using ((select public.eh_admin())) with check ((select public.eh_admin()));
create policy "cupons: adm apaga" on public.cupons for delete to authenticated using ((select public.eh_admin()));
grant select, insert, update, delete on public.cupons to authenticated;

-- 4) Ingredientes (preço pago pela embalagem) e receitas (quanto vai em cada produto)
create table public.ingredientes (
  id bigint generated always as identity primary key,
  nome text not null check (pg_catalog.length(pg_catalog.btrim(nome)) between 1 and 60),
  unidade text not null check (unidade in ('g', 'ml', 'un')),
  embalagem_qtd numeric(12,3) not null check (embalagem_qtd > 0),
  embalagem_preco numeric(10,2) not null check (embalagem_preco >= 0),
  atualizado_em timestamptz not null default now()
);
create table public.receita_itens (
  produto_id bigint not null references public.produtos(id) on delete cascade,
  ingrediente_id bigint not null references public.ingredientes(id) on delete cascade,
  quantidade numeric(12,3) not null check (quantidade > 0),
  primary key (produto_id, ingrediente_id)
);
create index receita_itens_ingrediente_idx on public.receita_itens(ingrediente_id);

-- 5) Despesas avulsas do mês (gás, embalagens, entrega...)
create table public.despesas (
  id bigint generated always as identity primary key,
  data date not null default (CURRENT_TIMESTAMP AT TIME ZONE 'America/Sao_Paulo')::date,
  descricao text not null check (pg_catalog.length(pg_catalog.btrim(descricao)) between 1 and 80),
  categoria text not null default 'Outros' check (categoria in ('Ingredientes', 'Embalagens', 'Gás e energia', 'Entrega', 'Equipamentos', 'Divulgação', 'Outros')),
  valor numeric(10,2) not null check (valor > 0),
  criado_em timestamptz not null default now()
);
create index despesas_data_idx on public.despesas(data);

alter table public.ingredientes enable row level security;
alter table public.receita_itens enable row level security;
alter table public.despesas enable row level security;
create policy "ingredientes: adm" on public.ingredientes for all to authenticated using ((select public.eh_admin())) with check ((select public.eh_admin()));
create policy "receita: adm" on public.receita_itens for all to authenticated using ((select public.eh_admin())) with check ((select public.eh_admin()));
create policy "despesas: adm" on public.despesas for all to authenticated using ((select public.eh_admin())) with check ((select public.eh_admin()));
revoke all on public.ingredientes, public.receita_itens, public.despesas from anon, authenticated;
grant select, insert, update, delete on public.ingredientes, public.receita_itens, public.despesas to authenticated;

-- 6) Custo dos itens de um pedido pelas receitas atuais
create or replace function private.custo_itens(p_itens jsonb)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(pg_catalog.round(sum(
    (e.value ->> 'qtd')::numeric * coalesce(c.custo_lote, 0) / greatest(c.rendimento, 1)
  ), 2), 0)
  from pg_catalog.jsonb_array_elements(coalesce(p_itens, '[]'::jsonb)) as e(value)
  left join (
    select p.id, p.rendimento,
           sum(ri.quantidade * i.embalagem_preco / i.embalagem_qtd) as custo_lote
    from public.produtos p
    left join public.receita_itens ri on ri.produto_id = p.id
    left join public.ingredientes i on i.id = ri.ingrediente_id
    group by p.id, p.rendimento
  ) c on c.id = (e.value ->> 'id')::bigint
$$;
revoke all on function private.custo_itens(jsonb) from public, anon, authenticated;

-- Congela o custo quando o pedido é aprovado (mudança de preço depois não altera o passado)
create or replace function private.congelar_custo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'Aprovado' and old.status is distinct from 'Aprovado' and new.custo is null then
    new.custo := private.custo_itens(new.itens_json);
  end if;
  return new;
end;
$$;
revoke all on function private.congelar_custo() from public, anon, authenticated;
create trigger pedidos_congelar_custo before update of status on public.pedidos
  for each row execute function private.congelar_custo();

-- 7) Custo por produto (para a tela do cardápio)
create or replace function public.admin_custos_produtos()
returns table(produto_id bigint, custo_lote numeric, custo_unitario numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.eh_admin() then raise exception 'Acesso negado.' using errcode = '42501'; end if;
  return query
    select p.id,
           pg_catalog.round(coalesce(sum(ri.quantidade * i.embalagem_preco / i.embalagem_qtd), 0), 2),
           pg_catalog.round(coalesce(sum(ri.quantidade * i.embalagem_preco / i.embalagem_qtd), 0) / greatest(p.rendimento, 1), 2)
    from public.produtos p
    left join public.receita_itens ri on ri.produto_id = p.id
    left join public.ingredientes i on i.id = ri.ingrediente_id
    group by p.id, p.rendimento;
end;
$$;
revoke all on function public.admin_custos_produtos() from public, anon;
grant execute on function public.admin_custos_produtos() to authenticated;

-- 8) Resumo de vendas: mês escolhido, mês anterior, ano, ano anterior e 12 meses
create or replace function public.admin_dashboard(p_ano integer, p_mes integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_ini date;
  v_fim date;
  v_ant date;
  v_ano_ini date;
  v_corte date;
  v_hoje date := (CURRENT_TIMESTAMP AT TIME ZONE 'America/Sao_Paulo')::date;
  v_res jsonb;
begin
  if not public.eh_admin() then raise exception 'Acesso negado.' using errcode = '42501'; end if;
  if p_ano not between 2020 and 2100 or p_mes not between 1 and 12 then raise exception 'Mês inválido.'; end if;
  v_ini := pg_catalog.make_date(p_ano, p_mes, 1);
  v_fim := (v_ini + interval '1 month')::date;
  v_ant := (v_ini - interval '1 month')::date;
  v_ano_ini := pg_catalog.make_date(p_ano, 1, 1);
  -- "Ano" = 1º de janeiro até o fim do mês escolhido (ou até hoje, se for o mês atual)
  v_corte := least(v_fim, greatest(v_hoje + 1, v_ini + 1));

  with vendas as (
    select (p.criado_em AT TIME ZONE 'America/Sao_Paulo')::date as dia,
           p.total,
           coalesce(p.custo, private.custo_itens(p.itens_json)) as custo,
           p.itens_json
    from public.pedidos p
    where p.status in ('Aprovado', 'Em preparo', 'Saiu para entrega', 'Entregue')
      and p.criado_em >= ((v_ano_ini - interval '1 year')::timestamp AT TIME ZONE 'America/Sao_Paulo')
  ),
  periodo(chave, ini, fim) as (values
    ('mes', v_ini, v_fim),
    ('mes_anterior', v_ant, v_ini),
    ('ano', v_ano_ini, v_corte),
    ('ano_anterior', (v_ano_ini - interval '1 year')::date, v_ano_ini),
    -- mesmo trecho do ano anterior, para comparar de forma justa
    ('ano_anterior_parcial', (v_ano_ini - interval '1 year')::date, (v_corte - interval '1 year')::date)
  ),
  resumo as (
    select pe.chave,
      pg_catalog.jsonb_build_object(
        'faturamento', coalesce(sum(v.total), 0),
        'pedidos', count(v.dia),
        'custo_produtos', coalesce(sum(v.custo), 0),
        'despesas', (select coalesce(sum(d.valor), 0) from public.despesas d where d.data >= pe.ini and d.data < pe.fim)
      ) as dados
    from periodo pe
    left join vendas v on v.dia >= pe.ini and v.dia < pe.fim
    group by pe.chave, pe.ini, pe.fim
  ),
  meses as (
    select g::date as mes from pg_catalog.generate_series((v_ini - interval '11 months')::date, v_ini, interval '1 month') g
  ),
  serie as (
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'mes', pg_catalog.to_char(m.mes, 'YYYY-MM'),
      'faturamento', (select coalesce(sum(v.total), 0) from vendas v where v.dia >= m.mes and v.dia < (m.mes + interval '1 month')::date),
      'pedidos', (select count(*) from vendas v where v.dia >= m.mes and v.dia < (m.mes + interval '1 month')::date)
    ) order by m.mes) as s
    from meses m
  ),
  top as (
    select pg_catalog.jsonb_agg(t order by t.qtd desc, t.nome) as s from (
      select coalesce(pr.nome, 'Produto removido') as nome, sum((e.value ->> 'qtd')::integer) as qtd
      from vendas v
      cross join lateral pg_catalog.jsonb_array_elements(coalesce(v.itens_json, '[]'::jsonb)) as e(value)
      left join public.produtos pr on pr.id = (e.value ->> 'id')::bigint
      where v.dia >= v_ini and v.dia < v_fim
      group by 1 order by 2 desc limit 5
    ) t
  )
  select pg_catalog.jsonb_build_object(
    'resumo', (select pg_catalog.jsonb_object_agg(chave, dados) from resumo),
    'serie', (select s from serie),
    'top', coalesce((select s from top), '[]'::jsonb),
    'aguardando', (select count(*) from public.pedidos where status in ('Recebido', 'Aguardando aprovação', 'Aguardando pagamento')),
    'hoje', v_hoje
  ) into v_res;
  return v_res;
end;
$$;
revoke all on function public.admin_dashboard(integer, integer) from public, anon;
grant execute on function public.admin_dashboard(integer, integer) to authenticated;

-- 9) Fotos dos produtos (Storage). Leitura pública pelo link; só o ADM envia/apaga.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('produtos', 'produtos', true, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
create policy "fotos produtos: adm envia" on storage.objects for insert to authenticated
  with check (bucket_id = 'produtos' and (select public.eh_admin()));
create policy "fotos produtos: adm apaga" on storage.objects for delete to authenticated
  using (bucket_id = 'produtos' and (select public.eh_admin()));

-- 10) Pedido passa a guardar os itens estruturados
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
    entrega_complemento, entrega_bairro, pagamento, aceita_whatsapp, itens_json
  ) values (
    p_numero, v_itens, v_subtotal, v_desconto, v_codigo, GREATEST(v_subtotal - v_desconto, 0),
    p_para_quando, p_para_quando is not null, 'Aguardando aprovação',
    extensions.digest(p_token, 'sha256'), v_fingerprint,
    nullif(v_nome, ''), nullif(v_tel, ''), v_cep, nullif(v_rua, ''), nullif(v_num, ''),
    v_comp, nullif(v_bairro, ''), v_pag, v_aceita,
    (select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'id', (e.value ->> 'id')::bigint, 'qtd', (e.value ->> 'quantidade')::integer))
       from pg_catalog.jsonb_array_elements(p_itens) as e(value))
  );

  return query select GREATEST(v_subtotal - v_desconto, 0), v_desconto, 'ok'::text, v_itens, v_subtotal, p_numero;
end;
$$;
revoke all on function public.criar_pedido_seguro(text, jsonb, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.criar_pedido_seguro(text, jsonb, text, text, text, jsonb) to service_role;
