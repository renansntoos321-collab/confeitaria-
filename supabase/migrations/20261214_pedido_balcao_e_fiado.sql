-- Pedido cadastrado pelo painel (cliente que não usa o site) e controle de pagamento
-- pendente/atrasado ("fiado": paga num dia combinado).
alter table public.pedidos
  add column if not exists origem text not null default 'site',
  add column if not exists pag_status text,
  add column if not exists pag_vencimento date,
  add column if not exists pago_em timestamptz,
  add column if not exists observacao text;
do $$ begin
  alter table public.pedidos add constraint pedidos_origem_ck check (origem in ('site','painel'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.pedidos add constraint pedidos_pag_status_ck check (pag_status is null or pag_status in ('pago','pendente'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.pedidos add constraint pedidos_obs_ck check (observacao is null or char_length(observacao) <= 300);
exception when duplicate_object then null; end $$;

-- Cria o pedido. Itens do cardápio têm preço do banco; itens avulsos têm descrição e valor digitados.
create or replace function public.admin_criar_pedido(
  p_cliente_nome text, p_whatsapp text, p_itens jsonb, p_avulsos jsonb,
  p_para_quando date, p_pagamento text, p_pago boolean, p_vencimento date, p_observacao text)
 returns text language plpgsql security definer set search_path to ''
as $function$
declare
  v_numero text; v_nome text := pg_catalog.btrim(coalesce(p_cliente_nome,''));
  v_zap text := pg_catalog.regexp_replace(coalesce(p_whatsapp,''), '[^0-9]', '', 'g');
  v_item record; v_preco numeric; v_pnome text; v_linha numeric;
  v_total numeric := 0; v_texto text := ''; v_json jsonb := '[]'::jsonb;
  v_av record; v_desc text; v_valor numeric; v_qtd integer;
begin
  if not public.eh_admin() then raise exception 'Acesso negado.' using errcode = '42501'; end if;
  if char_length(v_nome) < 2 or char_length(v_nome) > 80 then raise exception 'Informe o nome do cliente.'; end if;
  if v_zap <> '' then
    if v_zap !~ '^(55)?[0-9]{10,11}$' then raise exception 'WhatsApp inválido. Use DDD + número.'; end if;
    if char_length(v_zap) <= 11 then v_zap := '55' || v_zap; end if;
  end if;
  if coalesce(p_pagamento,'') not in ('Pix','Dinheiro','Cartão','Outro') then raise exception 'Forma de pagamento inválida.'; end if;
  if p_observacao is not null and char_length(p_observacao) > 300 then raise exception 'Observação muito longa.'; end if;
  if not coalesce(p_pago,false) and p_vencimento is null then raise exception 'Informe o dia combinado para o pagamento.'; end if;
  if p_itens is not null and pg_catalog.jsonb_typeof(p_itens) <> 'array' then raise exception 'Itens inválidos.'; end if;
  if p_avulsos is not null and pg_catalog.jsonb_typeof(p_avulsos) <> 'array' then raise exception 'Itens inválidos.'; end if;
  if coalesce(pg_catalog.jsonb_array_length(p_itens),0) + coalesce(pg_catalog.jsonb_array_length(p_avulsos),0) < 1 then raise exception 'Adicione pelo menos um item.'; end if;
  if coalesce(pg_catalog.jsonb_array_length(p_itens),0) > 30 or coalesce(pg_catalog.jsonb_array_length(p_avulsos),0) > 10 then raise exception 'Itens demais.'; end if;

  for v_item in select e.value->>'id' as id, e.value->>'quantidade' as q from pg_catalog.jsonb_array_elements(coalesce(p_itens,'[]'::jsonb)) e loop
    if coalesce(v_item.id,'') !~ '^[0-9]{1,18}$' or coalesce(v_item.q,'') !~ '^[0-9]{1,3}$' then raise exception 'Produto ou quantidade inválidos.'; end if;
    v_qtd := v_item.q::integer;
    if v_qtd < 1 or v_qtd > 999 then raise exception 'Quantidade fora do limite.'; end if;
    select p.nome, p.preco into v_pnome, v_preco from public.produtos p where p.id = v_item.id::bigint;
    if not found then raise exception 'Produto não encontrado.'; end if;
    if v_json @> pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('id', v_item.id::bigint)) then raise exception 'Produto repetido na lista.'; end if;
    v_linha := v_preco * v_qtd; v_total := v_total + v_linha;
    v_json := v_json || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('id', v_item.id::bigint, 'qtd', v_qtd));
    if v_texto <> '' then v_texto := v_texto || '; '; end if;
    v_texto := v_texto || v_qtd || 'x ' || v_pnome || ' — R$ ' || pg_catalog.replace(pg_catalog.to_char(v_linha,'FM999999990.00'),'.',',');
  end loop;

  for v_av in select e.value->>'descricao' as d, e.value->>'valor' as v, e.value->>'quantidade' as q from pg_catalog.jsonb_array_elements(coalesce(p_avulsos,'[]'::jsonb)) e loop
    v_desc := pg_catalog.btrim(coalesce(v_av.d,''));
    if char_length(v_desc) < 1 or char_length(v_desc) > 60 then raise exception 'Descreva o item avulso.'; end if;
    if coalesce(v_av.v,'') !~ '^[0-9]{1,6}(\.[0-9]{1,2})?$' or coalesce(v_av.q,'') !~ '^[0-9]{1,3}$' then raise exception 'Valor ou quantidade do item avulso inválidos.'; end if;
    v_valor := v_av.v::numeric; v_qtd := v_av.q::integer;
    if v_valor <= 0 or v_qtd < 1 then raise exception 'Valor ou quantidade do item avulso inválidos.'; end if;
    v_linha := v_valor * v_qtd; v_total := v_total + v_linha;
    if v_texto <> '' then v_texto := v_texto || '; '; end if;
    v_texto := v_texto || v_qtd || 'x ' || v_desc || ' — R$ ' || pg_catalog.replace(pg_catalog.to_char(v_linha,'FM999999990.00'),'.',',');
  end loop;

  loop
    v_numero := 'P' || pg_catalog.upper(pg_catalog.substr(pg_catalog.translate(pg_catalog.encode(extensions.gen_random_bytes(12),'base64'),'+/=0O1IL',''),1,10));
    exit when char_length(v_numero) = 11 and not exists (select 1 from public.pedidos where numero = v_numero);
  end loop;

  insert into public.pedidos (numero, itens, itens_json, subtotal, total, desconto, status, origem,
    cliente_nome, cliente_whatsapp, pagamento, para_quando, data_especifica,
    pag_status, pag_vencimento, pago_em, observacao, custo)
  values (v_numero, v_texto, v_json, pg_catalog.round(v_total,2), pg_catalog.round(v_total,2), 0, 'Aprovado', 'painel',
    v_nome, nullif(v_zap,''), p_pagamento,
    case when p_para_quando is null then null else pg_catalog.to_char(p_para_quando,'DD/MM/YYYY') end, p_para_quando is not null,
    case when coalesce(p_pago,false) then 'pago' else 'pendente' end,
    case when coalesce(p_pago,false) then null else p_vencimento end,
    case when coalesce(p_pago,false) then now() else null end,
    nullif(pg_catalog.btrim(coalesce(p_observacao,'')),''),
    nullif(private.custo_itens(v_json), 0));
  return v_numero;
end;
$function$;
revoke all on function public.admin_criar_pedido(text,text,jsonb,jsonb,date,text,boolean,date,text) from public, anon;
grant execute on function public.admin_criar_pedido(text,text,jsonb,jsonb,date,text,boolean,date,text) to authenticated;

-- Marca o pagamento como recebido (ou volta para pendente, com novo dia combinado).
create or replace function public.admin_marcar_pago(p_numero text, p_pago boolean, p_vencimento date default null)
 returns text language plpgsql security definer set search_path to ''
as $function$
begin
  if not public.eh_admin() then raise exception 'Acesso negado.' using errcode = '42501'; end if;
  if p_pago then
    update public.pedidos set pag_status = 'pago', pago_em = now(), atualizado_em = now() where numero = p_numero;
  else
    if p_vencimento is null then raise exception 'Informe o dia combinado para o pagamento.'; end if;
    update public.pedidos set pag_status = 'pendente', pag_vencimento = p_vencimento, pago_em = null, atualizado_em = now() where numero = p_numero;
  end if;
  if not found then return 'nao_encontrado'; end if;
  return case when p_pago then 'pago' else 'pendente' end;
end;
$function$;
revoke all on function public.admin_marcar_pago(text,boolean,date) from public, anon;
grant execute on function public.admin_marcar_pago(text,boolean,date) to authenticated;

-- Pedido do painel pode ir direto para "Entregue" (cliente retira no dia).
create or replace function public.admin_mudar_status(p_numero text, p_status text)
 returns text language plpgsql security definer set search_path to ''
as $function$
declare v_atual text; v_cupom text; v_origem text; v_ok boolean;
begin
  if not public.eh_admin() then raise exception 'Acesso negado.' using errcode = '42501'; end if;
  select p.status, p.cupom, p.origem into v_atual, v_cupom, v_origem from public.pedidos p where p.numero = p_numero for update;
  if not found then return 'nao_encontrado'; end if;
  v_ok := case
    when v_atual in ('Recebido', 'Aguardando aprovação', 'Aguardando pagamento') then p_status in ('Aprovado', 'Recusado')
    when v_atual = 'Aprovado' then p_status in ('Em preparo', 'Cancelado') or (v_origem = 'painel' and p_status = 'Entregue')
    when v_atual = 'Em preparo' then p_status in ('Saiu para entrega', 'Cancelado') or (v_origem = 'painel' and p_status = 'Entregue')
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
$function$;
