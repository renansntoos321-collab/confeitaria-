// Avisa a dona da loja por e-mail quando entra um pedido (site ou painel).
// Chamada pelo banco (gatilho em public.pedidos) com o número do pedido e a chave interna
// (cabeçalho x-aviso-chave, guardada em private.config_interna — nunca no código).
// Segurança: sem a chave certa o banco não entrega nada; com ela, o pedido é "reivindicado"
// uma única vez e só nos primeiros 15 minutos, então não há e-mail repetido.
// Segredos (Supabase > Edge Functions > Secrets): RESEND_API_KEY e AVISO_EMAIL.
const PAINEL = "https://confeitaria.renansntoos321.workers.dev/adm-dig/";

const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const brl = (v: unknown) => "R$ " + Number(v || 0).toFixed(2).replace(".", ",");
const dataBR = (d: unknown) => (d ? String(d).split("-").reverse().join("/") : "");
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });

async function rpc(url: string, key: string, fn: string, body: unknown) {
  const r = await fetch(`${url}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`rpc ${fn} ${r.status}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false }, 405);
  const chave = req.headers.get("x-aviso-chave") ?? "";
  if (!/^[0-9a-f]{64}$/.test(chave)) return json({ ok: false }, 401);
  const texto = await req.text();
  if (texto.length > 200) return json({ ok: false }, 400);
  let numero = "";
  try { numero = String(JSON.parse(texto)?.numero ?? ""); } catch { return json({ ok: false }, 400); }
  if (!/^P[A-Z0-9]{6,12}$/.test(numero)) return json({ ok: false }, 400);

  const resend = Deno.env.get("RESEND_API_KEY"), para = Deno.env.get("AVISO_EMAIL");
  const url = Deno.env.get("SUPABASE_URL"), key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!resend || !para || !url || !key) return json({ ok: false, motivo: "e-mail não configurado" });

  const linhas = await rpc(url, key, "srv_reivindicar_aviso", { p_numero: numero, p_chave: chave });
  const p = Array.isArray(linhas) ? linhas[0] : null;
  if (!p) return json({ ok: true, enviado: false });

  const doPainel = p.origem === "painel";
  const assunto = doPainel ? `📝 Lembrete: encomenda ${p.numero} — ${p.cliente_nome ?? ""}` : `🧁 Novo pedido no site: ${p.numero} — ${brl(p.total)}`;
  const end = [p.entrega_rua && `${p.entrega_rua}, ${p.entrega_numero || "s/n"}`, p.entrega_complemento, p.entrega_bairro, p.entrega_cep && `CEP ${p.entrega_cep}`].filter(Boolean).join(" · ");
  const pag = p.pag_status === "pendente" ? `⏳ Vai pagar depois — combinado para ${dataBR(p.pag_vencimento)}` : p.pag_status === "pago" ? "✓ Já pago" : "";
  const linha = (rot: string, val: string) => val ? `<tr><td style="padding:6px 0;color:#6b5853;font-size:13px;width:120px;vertical-align:top">${rot}</td><td style="padding:6px 0;color:#2b1c19;font-size:15px">${val}</td></tr>` : "";
  const html = `<div style="font-family:Arial,sans-serif;background:#fbf5ef;padding:24px">
  <div style="max-width:520px;margin:auto;background:#fff;border-radius:18px;padding:24px;border:1px solid #ecdcd3">
    <p style="margin:0;color:#a22a4c;font-weight:bold;letter-spacing:2px;font-size:12px">DIG CONFEITARIA</p>
    <h1 style="margin:8px 0 4px;color:#2b1613;font-size:22px">${doPainel ? "Encomenda cadastrada no painel" : "Chegou um pedido novo! 🧁"}</h1>
    <p style="margin:0 0 16px;color:#6b5853">Pedido <b>${esc(p.numero)}</b> · ${esc(p.status)}</p>
    <table style="width:100%;border-collapse:collapse">
      ${linha("Cliente", esc(p.cliente_nome))}
      ${linha("WhatsApp", esc(p.cliente_whatsapp))}
      ${linha("Itens", esc(p.itens).split("; ").join("<br>"))}
      ${linha("Total", `<b>${brl(p.total)}</b>`)}
      ${linha("Pagamento", esc([p.pagamento, pag].filter(Boolean).join(" · ")))}
      ${linha("Para quando", esc(p.para_quando))}
      ${linha("Entrega", esc(end))}
      ${linha("Observação", esc(p.observacao))}
    </table>
    <p style="margin:22px 0 0"><a href="${PAINEL}" style="display:inline-block;background:#c4375f;color:#fff;text-decoration:none;padding:12px 20px;border-radius:999px;font-weight:bold">Abrir o painel</a></p>
  </div></div>`;

  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${resend}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: Deno.env.get("AVISO_REMETENTE") || "DIG Confeitaria <onboarding@resend.dev>", to: [para], subject: assunto, html }),
  });
  if (!r.ok) {
    console.warn("aviso: resend HTTP", r.status, (await r.text()).slice(0, 300));
    await rpc(url, key, "srv_liberar_aviso", { p_numero: numero, p_chave: chave }).catch(() => {});
    return json({ ok: false, motivo: "falha no envio" }, 502);
  }
  return json({ ok: true, enviado: true });
});
