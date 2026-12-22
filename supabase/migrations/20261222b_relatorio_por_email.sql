-- Relatório semanal de segurança por e-mail, só para o e-mail da confeitaria.
-- O destino fica no segredo AVISO_EMAIL da função: quem chama não escolhe para onde vai.
-- O banco guarda o texto e manda só o código do relatório; a função o "reivindica" uma única vez.
create table if not exists private.relatorios (
  id uuid primary key default gen_random_uuid(),
  titulo text not null check (char_length(titulo) between 3 and 150),
  texto text not null check (char_length(texto) between 10 and 30000),
  criado_em timestamptz not null default now(),
  enviado_em timestamptz
);
alter table private.relatorios enable row level security;
revoke all on private.relatorios from public, anon, authenticated, service_role;

create or replace function public.srv_reivindicar_relatorio(p_id uuid, p_chave text)
 returns table(titulo text, texto text)
 language sql security definer set search_path to ''
as $$
  update private.relatorios r set enviado_em = now()
   where private.aviso_chave_ok(p_chave)
     and r.id = p_id and r.enviado_em is null and r.criado_em > now() - interval '15 minutes'
  returning r.titulo, r.texto;
$$;
create or replace function public.srv_liberar_relatorio(p_id uuid, p_chave text)
 returns void language sql security definer set search_path to ''
as $$ update private.relatorios set enviado_em = null
       where private.aviso_chave_ok(p_chave) and id = p_id and criado_em > now() - interval '15 minutes'; $$;
revoke all on function public.srv_reivindicar_relatorio(uuid, text) from public, anon, authenticated;
revoke all on function public.srv_liberar_relatorio(uuid, text) from public, anon, authenticated;
grant execute on function public.srv_reivindicar_relatorio(uuid, text) to service_role;
grant execute on function public.srv_liberar_relatorio(uuid, text) to service_role;

-- Uso (só o dono do banco): select private.enviar_relatorio('Título', 'Texto do relatório');
create or replace function private.enviar_relatorio(p_titulo text, p_texto text)
 returns text language plpgsql security definer set search_path to ''
as $$
declare v_chave text; v_id uuid;
begin
  if (select count(*) from private.relatorios where criado_em > now() - interval '24 hours') >= 5 then
    return 'nao enviado: limite de 5 relatorios em 24 horas';
  end if;
  select c.valor into v_chave from private.config_interna c where c.nome = 'aviso_chave';
  if v_chave is null then return 'nao enviado: chave interna ausente'; end if;
  insert into private.relatorios (titulo, texto) values (p_titulo, p_texto) returning id into v_id;
  perform net.http_post(
    url := 'https://zppiskgkkjsrmsyopynq.supabase.co/functions/v1/enviar-relatorio',
    body := pg_catalog.jsonb_build_object('id', v_id),
    headers := pg_catalog.jsonb_build_object('Content-Type', 'application/json', 'x-aviso-chave', v_chave),
    timeout_milliseconds := 8000);
  return 'na fila: ' || v_id;
end;
$$;
revoke all on function private.enviar_relatorio(text, text) from public, anon, authenticated, service_role;
