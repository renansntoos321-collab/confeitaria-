// Envia o relatório semanal de segurança para o e-mail da confeitaria.
// Chamada só pelo banco (private.enviar_relatorio) com o código do relatório e a chave interna
// (cabeçalho x-aviso-chave). O destino é sempre o segredo AVISO_EMAIL: quem chama não escolhe.
// Segredos (Supabase > Edge Functions > Secrets): RESEND_API_KEY e AVISO_EMAIL.
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
/* Código curto do destino: permite conferir para onde vai sem revelar o endereço. */
const codigo = async (t: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t.trim().toLowerCase())))].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 12);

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
  const corpo = await req.text();
  if (corpo.length > 200) return json({ ok: false }, 400);
  let id = "";
  try { id = String(JSON.parse(corpo)?.id ?? ""); } catch { return json({ ok: false }, 400); }
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) return json({ ok: false }, 400);

  const resend = Deno.env.get("RESEND_API_KEY"), para = Deno.env.get("AVISO_EMAIL");
  const url = Deno.env.get("SUPABASE_URL"), key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!resend || !para || !url || !key) return json({ ok: false, motivo: "e-mail não configurado" });

  const linhas = await rpc(url, key, "srv_reivindicar_relatorio", { p_id: id, p_chave: chave });
  const r = Array.isArray(linhas) ? linhas[0] : null;
  if (!r) return json({ ok: true, enviado: false });

  const texto = esc(r.texto).replace(/^#{1,4}\s*(.+)$/gm, "<b>$1</b>").replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>").replace(/\r?\n/g, "<br>");
  const html = `<div style="font-family:Arial,sans-serif;background:#fbf5ef;padding:24px">
  <div style="max-width:640px;margin:auto;background:#fff;border-radius:18px;padding:24px;border:1px solid #ecdcd3">
    <p style="margin:0;color:#a22a4c;font-weight:bold;letter-spacing:2px;font-size:12px">DIG CONFEITARIA</p>
    <h1 style="margin:8px 0 16px;color:#2b1613;font-size:20px">${esc(r.titulo)}</h1>
    <div style="color:#2b1c19;font-size:15px;line-height:1.55">${texto}</div>
  </div></div>`;
  const e = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${resend}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: Deno.env.get("AVISO_REMETENTE") || "DIG Confeitaria <onboarding@resend.dev>", to: [para], subject: String(r.titulo).replace(/[\r\n]+/g, " "), html }),
  });
  if (!e.ok) {
    console.warn("relatorio: resend HTTP", e.status);
    await rpc(url, key, "srv_liberar_relatorio", { p_id: id, p_chave: chave }).catch(() => {});
    return json({ ok: false, motivo: "falha no envio", http: e.status }, 502);
  }
  return json({ ok: true, enviado: true, destino: await codigo(para) });
});
