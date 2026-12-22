// Endereços onde a loja está publicada (GitHub Pages e Cloudflare).
const ORIGINS = new Set([
  "https://renansntoos321-collab.github.io",
  "https://confeitaria.renansntoos321.workers.dev",
]);
const HOSTNAMES = new Set([...ORIGINS].map(o => new URL(o).hostname));
const MAX_BODY = 32 * 1024;
const TIMEOUT_MS = 15_000;

const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "600",
  "Vary": "Origin",
};

const allowed = new Set([
  "criar_pedido_seguro",
  "consultar_pedido_seguro",
  "consultar_status_seguro",
  "cancelar_pedido_seguro",
  "validar_cupom_seguro",
  "calcular_frete",
]);

const limits: Record<string, [number, number]> = {
  criar_pedido_seguro: [20, 3600],
  consultar_pedido_seguro: [30, 60],
  consultar_status_seguro: [20, 60],
  cancelar_pedido_seguro: [5, 3600],
  validar_cupom_seguro: [20, 60],
  calcular_frete: [30, 600],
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
  nome: 40, whatsapp: 20, cep: 9, rua: 60, numero: 8, complemento: 40, bairro: 80, pagamento: 10, tipo: 8,
};
function validCliente(c: unknown): boolean {
  if (!c || typeof c !== "object" || Array.isArray(c)) return false;
  const o = c as Record<string, unknown>;
  if (o.tipo !== undefined && o.tipo !== "entrega" && o.tipo !== "retirada") return false;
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
  if (action === "consultar_status_seguro") {
    // Consulta só pelo número: devolve situação e itens (sem dado pessoal).
    return keys.length === 1 && keys[0] === "p_numero"
      && typeof payload.p_numero === "string" && /^P[A-HJ-NP-Z2-9]{10}$/.test(payload.p_numero);
  }
  if (action === "calcular_frete") {
    return keys.every(k => ["p_cep", "p_rua", "p_numero", "p_bairro"].includes(k))
      && typeof payload.p_cep === "string" && /^[0-9]{8}$/.test(payload.p_cep)
      && typeof payload.p_numero === "string" && payload.p_numero.trim().length >= 1 && payload.p_numero.length <= 8
      && (payload.p_rua === undefined || (typeof payload.p_rua === "string" && payload.p_rua.length <= 60))
      && (payload.p_bairro === undefined || (typeof payload.p_bairro === "string" && payload.p_bairro.length <= 80));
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
  const ok = out.success === true && typeof out.hostname === "string" && HOSTNAMES.has(out.hostname) && out.action === "pedido";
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

// ---------- Taxa de entrega ----------
// Distância pela rota de carro (OpenRouteService). O endereço da loja fica no banco (private)
// e a chave ORS_API_KEY nos segredos da função. Resultados ficam em cache por 30 dias.
type FreteCtx = {
  ativo: boolean; km_faixa: number; valor_faixa: number; raio_km: number; gratis_a_partir: number | null;
  endereco: string | null; cep: string | null; lat: number | null; lon: number | null; km_cache: number | null;
};
class FreteErro extends Error {
  constructor(msg: string, public status = 422) { super(msg); }
}
const CAMADAS_OK = new Set(["address", "street", "venue", "postalcode", "neighbourhood"]);

async function sha256hex(t: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, "0")).join("");
}
function normalizar(t: string): string {
  return t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
function haversineKm(a: [number, number], b: [number, number]): number {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad, dLon = (b[0] - a[0]) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
async function viaCep(cep: string, signal: AbortSignal): Promise<Record<string, string> | null> {
  try {
    const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`, { signal });
    if (!r.ok) return null;
    const d = await r.json();
    return d && !d.erro ? d : null;
  } catch { return null; }
}
async function geocodificar(texto: string, chave: string, foco: [number, number] | null, signal: AbortSignal)
  : Promise<[number, number] | null> {
  const u = new URL("https://api.openrouteservice.org/geocode/search");
  u.searchParams.set("text", texto);
  u.searchParams.set("boundary.country", "BR");
  u.searchParams.set("size", "1");
  if (foco) {
    u.searchParams.set("focus.point.lon", String(foco[0]));
    u.searchParams.set("focus.point.lat", String(foco[1]));
  }
  const r = await fetch(u, { headers: { Authorization: chave, Accept: "application/json" }, signal });
  if (!r.ok) {
    console.warn("frete: geocode HTTP", r.status);
    if (r.status === 401 || r.status === 403) throw new FreteErro("Cálculo de entrega indisponível no momento.", 503);
    return null;
  }
  const d = await r.json();
  const f = d?.features?.[0];
  if (!f || !CAMADAS_OK.has(f.properties?.layer)) return null;
  const c = f.geometry?.coordinates;
  return Array.isArray(c) && c.length === 2 ? [Number(c[0]), Number(c[1])] : null;
}
async function rotaKm(de: [number, number], para: [number, number], chave: string, signal: AbortSignal)
  : Promise<number | null> {
  const r = await fetch("https://api.openrouteservice.org/v2/directions/driving-car", {
    method: "POST",
    headers: { Authorization: chave, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ coordinates: [de, para], radiuses: [1000, 1000] }),
    signal,
  });
  if (!r.ok) { console.warn("frete: rota HTTP", r.status); return null; }
  const d = await r.json();
  const m = d?.routes?.[0]?.summary?.distance;
  return typeof m === "number" ? m / 1000 : (m === undefined && d?.routes?.[0] ? 0 : null);
}
async function srv(supabaseUrl: string, headers: Record<string, string>, fn: string, body: unknown, signal: AbortSignal) {
  const r = await fetch(`${supabaseUrl}/rest/v1/rpc/${fn}`, { method: "POST", headers, body: JSON.stringify(body), signal });
  if (!r.ok) throw new FreteErro("Cálculo de entrega indisponível no momento.", 503);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}
/** Retorna o contexto do frete e a distância (km) até o endereço, ou ctx.ativo=false. */
async function distanciaEntrega(
  end: { cep: string; rua?: string; numero: string; bairro?: string },
  supabaseUrl: string, headers: Record<string, string>, signal: AbortSignal,
): Promise<{ ctx: FreteCtx; km: number | null }> {
  const cep = end.cep.replace(/\D/g, "");
  const chaveCache = await sha256hex([cep, normalizar(end.numero), normalizar(end.rua || "")].join("|"));
  const ctx = await srv(supabaseUrl, headers, "srv_frete_contexto", { p_chave: chaveCache }, signal) as FreteCtx;
  if (!ctx || !ctx.ativo) return { ctx: ctx || ({ ativo: false } as FreteCtx), km: null };
  if (ctx.km_cache !== null && ctx.km_cache !== undefined) return { ctx, km: Number(ctx.km_cache) };
  const chave = Deno.env.get("ORS_API_KEY");
  if (!chave || !ctx.endereco || !ctx.cep) throw new FreteErro("Cálculo de entrega indisponível no momento.", 503);

  let loja: [number, number] | null = ctx.lat !== null && ctx.lon !== null ? [Number(ctx.lon), Number(ctx.lat)] : null;
  let lojaNova = false;
  if (!loja) {
    const vl = await viaCep(ctx.cep, signal);
    const cidade = vl ? `${vl.localidade} - ${vl.uf}` : "";
    loja = await geocodificar(`${ctx.endereco}, ${cidade}, ${ctx.cep}, Brasil`, chave, null, signal);
    if (!loja) throw new FreteErro("Não encontrei o endereço da loja no mapa. Confira o endereço no painel.", 503);
    lojaNova = true;
  }

  const v = await viaCep(cep, signal);
  if (!v) throw new FreteErro("CEP não encontrado. Confira o CEP digitado.");
  const rua = (end.rua || v.logradouro || "").trim();
  const bairro = (v.bairro || (end.bairro || "").split(" - ")[0] || "").trim();
  const texto = [rua && `${rua}, ${end.numero.trim()}`, bairro, `${v.localidade} - ${v.uf}`, cep, "Brasil"]
    .filter(Boolean).join(", ");
  let cliente = await geocodificar(texto, chave, loja, signal);
  if (!cliente) cliente = await geocodificar(`${cep}, ${v.localidade} - ${v.uf}, Brasil`, chave, loja, signal);
  if (!cliente) throw new FreteErro("Não consegui localizar esse endereço. Confira a rua, o número e o CEP.");

  const reta = haversineKm(loja, cliente);
  let km: number | null;
  if (reta > Math.max(60, Number(ctx.raio_km) * 4)) km = reta; // muito longe: nem calcula rota
  else km = await rotaKm(loja, cliente, chave, signal);
  if (km === null) throw new FreteErro("Não consegui calcular a rota até esse endereço agora. Tente de novo.", 503);
  km = Math.round(km * 100) / 100;
  await srv(supabaseUrl, headers, "srv_frete_registrar", {
    p_chave: chaveCache, p_km: km, p_lat: lojaNova ? loja[1] : null, p_lon: lojaNova ? loja[0] : null,
  }, signal);
  return { ctx, km };
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") || "";
  if (!ORIGINS.has(origin)) return reply({ error: "Origem não autorizada." }, 403);
  const res = await atender(req);
  res.headers.set("Access-Control-Allow-Origin", origin);
  return res;
});

async function atender(req: Request): Promise<Response> {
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
          : action === "consultar_status_seguro" ? "consultar"
          : action === "cancelar_pedido_seguro" ? "cancelar"
          : action === "calcular_frete" ? "frete" : "cupom",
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

    if (action === "calcular_frete") {
      const p = payload as Record<string, string>;
      try {
        const { ctx, km } = await distanciaEntrega(
          { cep: p.p_cep, rua: p.p_rua, numero: p.p_numero, bairro: p.p_bairro }, supabaseUrl, headers, controller.signal);
        if (!ctx.ativo) return reply({ ativo: false });
        const raio = Number(ctx.raio_km);
        const fora = km !== null && Math.round(km * 10) / 10 > raio;
        const taxa = km === null || fora ? null
          : Math.max(1, Math.ceil((Math.round(km * 10) / 10) / Number(ctx.km_faixa))) * Number(ctx.valor_faixa);
        return reply({
          ativo: true, km, fora, taxa, raio_km: raio,
          km_faixa: Number(ctx.km_faixa), valor_faixa: Number(ctx.valor_faixa),
          gratis_a_partir: ctx.gratis_a_partir === null ? null : Number(ctx.gratis_a_partir),
        });
      } catch (e) {
        if (e instanceof FreteErro) return reply({ error: e.message }, e.status);
        throw e;
      }
    }

    if (action === "criar_pedido_seguro") {
      const ok = await captchaValido((body as Record<string, unknown>).captcha, ip, controller.signal);
      if (ok === null) return reply({ error: "Serviço temporariamente indisponível." }, 503);
      if (!ok) return reply({ error: "Verificação anti-robô inválida." }, 403);
      // A distância da entrega é calculada aqui, nunca aceita do navegador.
      const cli = (payload as Record<string, unknown>).p_cliente as Record<string, string> | undefined;
      // Retirada no local: sem endereço e sem frete.
      if (cli && cli.tipo !== "retirada") {
        const cep = String(cli.cep || "").replace(/\D/g, "");
        try {
          if (!/^[0-9]{8}$/.test(cep) || !String(cli.numero || "").trim()) {
            const ctx = await srv(supabaseUrl, headers, "srv_frete_contexto", { p_chave: "" }, controller.signal);
            if (ctx && ctx.ativo) return reply({ error: "Informe o CEP e o número para calcular a entrega." }, 422);
          } else {
            const { ctx, km } = await distanciaEntrega(
              { cep, rua: cli.rua, numero: String(cli.numero), bairro: cli.bairro }, supabaseUrl, headers, controller.signal);
            if (ctx.ativo) (payload as Record<string, unknown>).p_frete_km = km;
          }
        } catch (e) {
          if (e instanceof FreteErro) return reply({ error: e.message }, e.status);
          throw e;
        }
      }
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
}
