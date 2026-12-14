-- Defesa extra pedida na auditoria: as tabelas privadas já não são alcançáveis pela API
-- (anon/authenticated sem USAGE no schema private). Com RLS ligado e nenhuma política,
-- só o dono (postgres, via funções SECURITY DEFINER) e o service_role (BYPASSRLS) acessam.
-- Testado: eh_admin, admin_dashboard, registrar_limite_api e srv_frete_contexto continuam funcionando.
alter table private.admins enable row level security;
alter table private.api_rate_limits enable row level security;
alter table private.pedidos_arquivados enable row level security;
alter table private.loja_local enable row level security;
alter table private.frete_cache enable row level security;
