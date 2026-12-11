-- Resumo do ADM passa a contar pedidos cancelados/recusados e o valor perdido em cada período.
do $do$
declare d text; n text;
begin
  d := pg_catalog.pg_get_functiondef('public.admin_dashboard(integer,integer)'::regprocedure);
  n := pg_catalog.replace(d,
$a$        'despesas', (select coalesce(sum(d.valor), 0) from public.despesas d where d.data >= pe.ini and d.data < pe.fim)$a$,
$b$        'despesas', (select coalesce(sum(d.valor), 0) from public.despesas d where d.data >= pe.ini and d.data < pe.fim),
        'cancelados', (select count(*) from public.pedidos c
                        where c.status in ('Cancelado', 'Recusado')
                          and (c.criado_em AT TIME ZONE 'America/Sao_Paulo')::date >= pe.ini
                          and (c.criado_em AT TIME ZONE 'America/Sao_Paulo')::date < pe.fim),
        'valor_cancelado', (select coalesce(sum(c.total), 0) from public.pedidos c
                        where c.status in ('Cancelado', 'Recusado')
                          and (c.criado_em AT TIME ZONE 'America/Sao_Paulo')::date >= pe.ini
                          and (c.criado_em AT TIME ZONE 'America/Sao_Paulo')::date < pe.fim)$b$);
  if n = d then raise exception 'admin_dashboard não foi alterada'; end if;
  execute n;
end
$do$;
