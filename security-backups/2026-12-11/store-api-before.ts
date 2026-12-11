const corsHeaders = {
  "Access-Control-Allow-Origin": "https://renansntoos321-collab.github.io",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin"
};

const allowed = new Set(["criar_pedido_seguro", "consultar_pedido_seguro", "cancelar_pedido_seguro", "validar_cupom_seguro"]);
const limits: Record<string, [number, number]> = {
  criar_pedido_seguro: [5, 3600],
  consultar_pedido_seguro: [30, 60],
  cancelar_pedido_seguro: [5, 3600],
  validar_cupom_seguro: [20, 60]
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const origin = req.headers.get("origin") || "";
  if (origin !== "https://renansntoos321-collab.github.io") {
    return new Response(JSON.stringify({ error: "Origem não autorizada." }), {
      status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Método não permitido." }), {
      status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" }
    });
  }

  try {
    const body = await req.json();
    const action = body?.action;
    const payload = body?.payload;
    if (typeof action !== "string" || !allowed.has(action) || !payload || typeof payload !== "object" || Array.isArray(payload)) {
      return new Response(JSON.stringify({ error: "Requisição inválida." }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }

    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    if (!serviceKey || !supabaseUrl) throw new Error("Configuração interna ausente.");

    // Supabase gateway supplies the client address through the forwarding headers.
    const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    const ip = req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || forwarded || "unknown";
    const [limit, windowSeconds] = limits[action];

    const gate = await fetch(`${supabaseUrl}/rest/v1/rpc/registrar_limite_api`, {
      method: "POST",
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_ip: ip, p_acao: action === "criar_pedido_seguro" ? "criar" : action === "consultar_pedido_seguro" ? "consultar" : action === "cancelar_pedido_seguro" ? "cancelar" : "cupom", p_limite: limit, p_janela_seg: windowSeconds })
    });
    if (!gate.ok) throw new Error("Falha ao verificar limite.");
    const permitted = await gate.json();
    if (permitted !== true) {
      return new Response(JSON.stringify({ error: "Muitas tentativas. Aguarde um pouco e tente novamente." }), {
        status: 429, headers: { ...corsHeaders, "Content-Type": "application/json", "Retry-After": String(windowSeconds) }
      });
    }

    const result = await fetch(`${supabaseUrl}/rest/v1/rpc/${action}`, {
      method: "POST",
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const text = await result.text();
    return new Response(text, {
      status: result.status,
      headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" }
    });
  } catch (_error) {
    return new Response(JSON.stringify({ error: "Não foi possível processar a solicitação." }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" }
    });
  }
});