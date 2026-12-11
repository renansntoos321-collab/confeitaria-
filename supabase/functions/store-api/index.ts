const ORIGIN = "https://renansntoos321-collab.github.io";
const HOSTNAME = "renansntoos321-collab.github.io";
const MAX_BODY = 32 * 1024;
const TIMEOUT_MS = 8_000;

const corsHeaders = {
  "Access-Control-Allow-Origin": ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "600",
  "Vary": "Origin",
};

const allowed = new Set([
  "criar_pedido_seguro",
  "consultar_pedido_seguro",
  "cancelar_pedido_seguro",
  "validar_cupom_seguro",
]);

const limits: Record<string, [number, number]> = {
  criar_pedido_seguro: [20, 3600],
  consultar_pedido_seguro: [30, 60],
  cancelar_pedido_seguro: [5, 3600],
  validar_cupom_seguro: [20, 60],
};

function reply(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
      ...extra,
    },
  });
}

async function readLimited(req: Request): Promise<string | null> {
  const declared = Number(req.headers.get("content-length") || "0");
  if (Number.isFinite(declared) && declared > MAX_BODY) return null;
  if (!req.body) return null;

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(merged);
}

const CAMPOS_CLIENTE: Record<string, number> = {
  nome: 40, whatsapp: 20, cep: 9, rua: 60, numero: 8, complemento: 40, bairro: 80, pagamento: 10,
};
function validCliente(c: unknown): boolean {
  if (!c || typeof c !== "object" || Array.isArray(c)) return false;
  const o = c as Record<string, unknown>;
  return Object.keys(o).every(k => k === "aceita_whatsapp" ? typeof o[k] === "boolean"
    : Object.hasOwn(CAMPOS_CLIENTE, k) && typeof o[k] === "string" && (o[k] as string).length <= CAMPOS_CLIENTE[k]);
}

function validPayload(action: string, payload: Record<string, unknown>): boolean {
  const keys = Object.keys(payload);
  if (action === "criar_pedido_seguro") {
    return keys.every(k => ["p_numero", "p_itens", "p_cupom", "p_para_quando", "p_token", "p_cliente"].includes(k))
      && typeof payload.p_numero === "string" && /^P[A-HJ-NP-Z2-9]{10}$/.test(payload.p_numero)
      && typeof payload.p_token === "string" && /^[0-9a-f]{64}$/.test(payload.p_token)
      && (payload.p_para_quando === null || payload.p_para_quando === undefined
        || (typeof payload.p_para_quando === "string" && payload.p_para_quando.length <= 40))
      && (payload.p_cliente === undefined || validCliente(payload.p_cliente))
      && (payload.p_cupom === null || (typeof payload.p_cupom === "string" && payload.p_cupom.length <= 20))
      && Array.isArray(payload.p_itens) && payload.p_itens.length >= 1 && payload.p_itens.length <= 30;
  }
  if (action === "consultar_pedido_seguro" || action === "cancelar_pedido_seguro") {
    return keys.every(k => ["p_numero", "p_token"].includes(k))
      && typeof payload.p_numero === "string" && /^P[A-HJ-NP-Z2-9]{10}$/.test(payload.p_numero)
      && typeof payload.p_token === "string" && /^[0-9a-f]{64}$/.test(payload.p_token);
  }
  if (action === "validar_cupom_seguro") {
    return keys.every(k => ["p_itens", "p_codigo"].includes(k))
      && typeof payload.p_codigo === "string" && payload.p_codigo.length >= 3 && payload.p_codigo.length <= 20
      && Array.isArray(payload.p_itens) && payload.p_itens.length >= 1 && payload.p_itens.length <= 30;
  }
  return false;
}

// Cloudflare Turnstile: confere o token anti-robô antes de criar um pedido.
// Falha fechada: sem a chave secreta configurada, nenhum pedido é criado.
async function captchaValido(token: unknown, ip: string, signal: AbortSignal): Promise<boolean | null> {
  const secret = Deno.env.get("TURNSTILE_SECRET_KEY");
  if (!secret) return null;
  if (typeof token !== "string" || token.length < 10 || token.length > 2048) return false;
  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  if (ip !== "unknown") form.append("remoteip", ip);
  const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: form,
    signal,
  });
  if (!r.ok) {
    console.warn("captcha: siteverify HTTP", r.status);
    return false;
  }
  const out = await r.json() as {
    success?: boolean; hostname?: string; action?: string; "error-codes"?: unknown;
  };
  const ok = out.success === true && out.hostname === HOSTNAME && out.action === "pedido";
  // Registra só o motivo da recusa (nunca a chave nem o token) para diagnóstico.
  if (!ok) {
    console.warn("captcha recusado", JSON.stringify({
      success: out.success === true,
      erros: out["error-codes"],
      hostname: out.hostname,
      action: out.action,
    }));
  }
  return ok;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") || "";
  if (origin !== ORIGIN) return reply({ error: "Origem não autorizada." }, 403);
  if (req.method === "OPTIONS") return reply("ok", 200);
  if (req.method !== "POST") return reply({ error: "Método não permitido." }, 405);

  let raw: string | null;
  try {
    raw = await readLimited(req);
  } catch {
    return reply({ error: "Corpo da requisição inválido." }, 400);
  }
  if (raw === null) return reply({ error: "Requisição muito grande ou sem conteúdo." }, 413);

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return reply({ error: "JSON inválido." }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return reply({ error: "Requisição inválida." }, 400);
  }

  const action = (body as Record<string, unknown>).action;
  const payload = (body as Record<string, unknown>).payload;
  if (typeof action !== "string" || !allowed.has(action)
      || !payload || typeof payload !== "object" || Array.isArray(payload)
      || !validPayload(action, payload as Record<string, unknown>)) {
    return reply({ error: "Requisição inválida." }, 400);
  }

  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  if (!serviceKey || !supabaseUrl) return reply({ error: "Serviço temporariamente indisponível." }, 503);

  // Only use the Cloudflare-provided client IP; never trust user-controlled X-Forwarded-For.
  const ip = req.headers.get("cf-connecting-ip")?.trim() || "unknown";
  const [limit, windowSeconds] = limits[action];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    "Content-Type": "application/json",
  };

  try {
    const gate = await fetch(`${supabaseUrl}/rest/v1/rpc/registrar_limite_api`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        p_ip: ip,
        p_acao: action === "criar_pedido_seguro" ? "criar"
          : action === "consultar_pedido_seguro" ? "consultar"
          : action === "cancelar_pedido_seguro" ? "cancelar" : "cupom",
        p_limite: limit,
        p_janela_seg: windowSeconds,
      }),
      signal: controller.signal,
    });
    if (!gate.ok) return reply({ error: "Não foi possível validar a solicitação." }, 503);
    const permitted = await gate.json();
    if (permitted !== true) {
      return reply({ error: "Muitas tentativas. Aguarde um pouco e tente novamente." }, 429, {
        "Retry-After": String(windowSeconds),
      });
    }

    if (action === "criar_pedido_seguro") {
      const ok = await captchaValido((body as Record<string, unknown>).captcha, ip, controller.signal);
      if (ok === null) return reply({ error: "Serviço temporariamente indisponível." }, 503);
      if (!ok) return reply({ error: "Verificação anti-robô inválida." }, 403);
    }

    const result = await fetch(`${supabaseUrl}/rest/v1/rpc/${action}`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const text = await result.text();
    return reply(text, result.status);
  } catch {
    return reply({ error: "Não foi possível processar a solicitação. Tente novamente." }, 503);
  } finally {
    clearTimeout(timer);
  }
});
