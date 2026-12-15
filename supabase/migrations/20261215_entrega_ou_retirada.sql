-- Cliente escolhe se o pedido é entregue ou retirado no local.
-- Retirada: endereço não é exigido, não há frete e a etapa "Saiu para entrega"
-- vira "Pronto para retirar".

alter table public.pedidos
  add column if not exists tipo_entrega text not null default 'entrega'
  check (tipo_entrega in ('entrega', 'retirada'));

-- Pedidos cadastrados no painel são retirada (o cliente pega no dia).
update public.pedidos set tipo_entrega = 'retirada' where origem = 'painel';

-- criar_pedido_seguro: aceita p_cliente.tipo = 'entrega' | 'retirada'.
do $$
declare d text; o text;
  procedure_troca text[][] := array[
    array['v_frete numeric := 0;',
          'v_frete numeric := 0;' || chr(10) || '  v_tipo text := ''entrega'';'],
    array['    v_aceita := coalesce(p_cliente -> ''aceita_whatsapp'' = ''true''::jsonb, false);',
          '    v_aceita := coalesce(p_cliente -> ''aceita_whatsapp'' = ''true''::jsonb, false);' || chr(10) ||
          '    v_tipo := coalesce(p_cliente ->> ''tipo'', ''entrega'');' || chr(10) ||
          '    if v_tipo not in (''entrega'', ''retirada'') then raise exception ''Escolha entrega ou retirada.''; end if;' || chr(10) ||
          '    if v_tipo = ''retirada'' then v_cep := null; v_rua := ''''; v_num := ''''; v_comp := null; v_bairro := ''''; end if;'],
    array['    if pg_catalog.length(v_rua) not between 1 and 60',
          '    if v_tipo = ''entrega'' and (pg_catalog.length(v_rua) not between 1 and 60'],
    array['       or pg_catalog.length(coalesce(v_comp, '''')) > 40 then',
          '       or pg_catalog.length(coalesce(v_comp, '''')) > 40) then'],
    array['if coalesce(v_cfg.frete_ativo, false) and p_cliente is not null then',
          'if coalesce(v_cfg.frete_ativo, false) and p_cliente is not null and v_tipo = ''entrega'' then'],
    array['    taxa_entrega, entrega_km' || chr(10) || '  ) values (',
          '    taxa_entrega, entrega_km, tipo_entrega' || chr(10) || '  ) values ('],
    array['    v_frete, v_km' || chr(10) || '  );',
          '    v_frete, v_km, v_tipo' || chr(10) || '  );']
  ];
  i int;
begin
  d := pg_get_functiondef('public.criar_pedido_seguro(text,jsonb,text,text,text,jsonb,numeric)'::regprocedure);
  for i in 1 .. array_length(procedure_troca, 1) loop
    o := d;
    d := replace(d, procedure_troca[i][1], procedure_troca[i][2]);
    if d = o then raise exception 'troca % não encontrada', i; end if;
  end loop;
  execute d;
end $$;

-- Etapas: retirada passa por "Pronto para retirar" em vez de "Saiu para entrega".
create or replace function public.admin_mudar_status(p_numero text, p_status text)
returns text language plpgsql security definer set search_path to '' as $function$
declare v_atual text; v_cupom text; v_origem text; v_tipo text; v_ok boolean;
begin
  if not public.eh_admin() then raise exception 'Acesso negado.' using errcode = '42501'; end if;
  select p.status, p.cupom, p.origem, p.tipo_entrega into v_atual, v_cupom, v_origem, v_tipo
    from public.pedidos p where p.numero = p_numero for update;
  if not found then return 'nao_encontrado'; end if;
  v_ok := case
    when v_atual in ('Recebido', 'Aguardando aprovação', 'Aguardando pagamento') then p_status in ('Aprovado', 'Recusado')
    when v_atual = 'Aprovado' then p_status in ('Em preparo', 'Cancelado') or (v_origem = 'painel' and p_status = 'Entregue')
    when v_atual = 'Em preparo' then p_status = 'Cancelado'
      or (v_tipo = 'entrega' and p_status = 'Saiu para entrega')
      or (v_tipo = 'retirada' and p_status = 'Pronto para retirar')
      or (v_origem = 'painel' and p_status = 'Entregue')
    when v_atual = 'Saiu para entrega' then p_status = 'Entregue'
    when v_atual = 'Pronto para retirar' then p_status in ('Entregue', 'Cancelado')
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

-- O cliente vê se é entrega ou retirada em "Meus pedidos".
drop function public.consultar_pedido_seguro(text, text);
create function public.consultar_pedido_seguro(p_numero text, p_token text)
returns table(numero text, itens text, total numeric, status text, para_quando text,
  criado_em timestamp with time zone, subtotal numeric, desconto numeric, cupom text, tipo_entrega text)
language sql security definer set search_path to '' as $function$
  select p.numero, p.itens, p.total, p.status, p.para_quando,
         p.criado_em, p.subtotal, p.desconto, p.cupom, p.tipo_entrega
  from public.pedidos p
  where p.numero = p_numero
    and p_token ~ '^[0-9a-f]{64}$'
    and p.acesso_hash = extensions.digest(p_token, 'sha256')
$function$;
revoke all on function public.consultar_pedido_seguro(text, text) from public, anon, authenticated;
grant execute on function public.consultar_pedido_seguro(text, text) to service_role;

-- Pedido cadastrado no painel entra como retirada.
do $$
declare d text; o text;
begin
  d := pg_get_functiondef('public.admin_criar_pedido(text,text,jsonb,jsonb,date,text,boolean,date,text)'::regprocedure);
  o := d;
  d := replace(d, 'pag_status, pag_vencimento, pago_em, observacao, custo)', 'pag_status, pag_vencimento, pago_em, observacao, custo, tipo_entrega)');
  d := replace(d, 'nullif(private.custo_itens(v_json), 0));', 'nullif(private.custo_itens(v_json), 0), ''retirada'');');
  if d = o or position('''retirada''' in d) = 0 or position('custo, tipo_entrega' in d) = 0 then raise exception 'troca admin_criar_pedido falhou'; end if;
  execute d;
end $$;
-- "Pronto para retirar" conta como venda no resumo e no congelamento de custo.
do $$
declare f regprocedure; d text; o text;
begin
  foreach f in array array['public.admin_dashboard(integer,integer)'::regprocedure, 'private.congelar_custo_produto_apagado()'::regprocedure] loop
    d := pg_get_functiondef(f); o := d;
    d := replace(d, '''Em preparo'', ''Saiu para entrega'', ''Entregue'')', '''Em preparo'', ''Saiu para entrega'', ''Pronto para retirar'', ''Entregue'')');
    if d = o then raise exception 'troca não encontrada em %', f; end if;
    execute d;
  end loop;
end $$;

-- Novo status permitido.
alter table public.pedidos drop constraint pedidos_status_check;
alter table public.pedidos add constraint pedidos_status_check check (status = any (array[
  'Recebido', 'Aguardando aprovação', 'Aguardando pagamento', 'Aprovado', 'Em preparo',
  'Saiu para entrega', 'Pronto para retirar', 'Entregue', 'Cancelado', 'Recusado']));
