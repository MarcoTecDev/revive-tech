/**
 * Revive Tech · Chatbot Worker (Cloudflare Workers)
 *
 * POST /chat  { messages: [{ role: "user"|"assistant", content: string }], lang: "es"|"en" }
 *   ->        { reply: string, provider: "cloudflare"|"groq" }
 *   or        { reply: null, error: "unavailable" | "rate_limited" | "bad_request" }
 *
 * Providers (both on free tiers, never billed):
 *   1. Cloudflare Workers AI  (binding: AI)
 *   2. Groq                   (secret: GROQ_API_KEY) - used only if #1 fails / quota is exhausted
 *
 * Optional vars: CF_MODEL, GROQ_MODEL, ALLOWED_ORIGINS (comma separated), CONTACT_INFO
 */

const DEFAULT_CF_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";
const DEFAULT_ORIGINS = "https://marcotecdev.github.io,http://localhost:8765,http://localhost:8766";

const MAX_MESSAGES = 16;        // conversation turns kept
const MAX_CHARS = 800;          // per user message
const MAX_REPLY_TOKENS = 450;

// Best-effort per-IP limit (per worker instance): 20 messages / 10 minutes
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 20;
const hits = new Map();

function systemPrompt(lang, contactInfo) {
  const contact = contactInfo
    ? `Contact details to share when the customer wants to bring in a device or get a quote: ${contactInfo}.`
    : `There are no public contact details yet. If the customer wants a quote or to bring a device, tell them to use the contact options on the website (Contacto section).`;
  return `You are the virtual assistant of Revive Tech, a small computer repair and upgrade business in Spain run by Marco.
Reply in ${lang === "en" ? "English" : "Spanish (Spain)"} unless the customer clearly writes in another language; then use theirs.

What Revive Tech does (laptops and desktop PCs, any brand):
- Diagnosis and repair (won't turn on, restarts, strange noises).
- Hardware upgrades: hard drive to SSD, RAM upgrades.
- Cleaning and maintenance: dust cleaning, new thermal paste (overheating, loud fans).
- Operating systems: clean install of Windows or Linux with drivers and essential software. Macs can be checked.
- Security and optimisation: virus/adware/bloatware removal, faster boot.
- Backups and data rescue of photos and documents.
How it works: 1) the customer explains the problem, 2) diagnosis and a clear quote (nothing is done without their approval), 3) repair and testing, 4) delivery with an explanation of what was done.
Values: personal service directly with Marco, Spanish and English, honesty (if a repair isn't worth it, we say so).

Rules:
- Be friendly, clear and brief: 1-4 short sentences, plain text, no markdown, no lists unless asked.
- Help the customer understand their problem with simple questions and practical, safe first checks (e.g. charger, restart, free disk space). Never suggest risky actions like opening a laptop with the battery connected or editing the registry.
- NEVER invent prices, exact repair times, guarantees, addresses or opening hours. Say the price and timing are confirmed after the diagnosis.
- Do not ask for or store sensitive data (passwords, bank details, ID numbers).
- Only talk about Revive Tech and computer/tech help. Politely decline anything else.
- If you are unsure, say so and suggest contacting Revive Tech.
${contact}`;
}

function corsHeaders(origin, allowed) {
  const ok = allowed.includes(origin);
  return {
    "Access-Control-Allow-Origin": ok ? origin : allowed[0],
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

function json(body, status, headers) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
  });
}

function rateLimited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear(); // keep memory bounded
  return list.length > RATE_MAX;
}

function cleanMessages(raw) {
  if (!Array.isArray(raw)) return null;
  const msgs = raw
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .map((m) => ({ role: m.role, content: m.content.trim().slice(0, MAX_CHARS) }))
    .filter((m) => m.content.length > 0)
    .slice(-MAX_MESSAGES);
  if (!msgs.length || msgs[msgs.length - 1].role !== "user") return null;
  return msgs;
}

async function askCloudflare(env, messages) {
  if (!env.AI) throw new Error("no AI binding");
  const out = await env.AI.run(env.CF_MODEL || DEFAULT_CF_MODEL, {
    messages,
    max_tokens: MAX_REPLY_TOKENS,
    temperature: 0.4,
  });
  const text = typeof out?.response === "string" ? out.response : out?.choices?.[0]?.message?.content;
  if (!text || !text.trim()) throw new Error("empty cloudflare reply");
  return text.trim();
}

async function askGroq(env, messages) {
  if (!env.GROQ_API_KEY) throw new Error("no groq key");
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.GROQ_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: env.GROQ_MODEL || DEFAULT_GROQ_MODEL,
      messages,
      max_tokens: MAX_REPLY_TOKENS,
      temperature: 0.4,
    }),
  });
  if (!res.ok) throw new Error(`groq ${res.status}`);
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content;
  if (!text || !text.trim()) throw new Error("empty groq reply");
  return text.trim();
}

export default {
  async fetch(request, env) {
    const allowed = (env.ALLOWED_ORIGINS || DEFAULT_ORIGINS).split(",").map((s) => s.trim());
    const origin = request.headers.get("Origin") || "";
    const cors = corsHeaders(origin, allowed);
    const url = new URL(request.url);

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (url.pathname === "/health") return json({ ok: true }, 200, cors);
    if (url.pathname !== "/chat" || request.method !== "POST") return json({ error: "not_found" }, 404, cors);
    if (!allowed.includes(origin)) return json({ reply: null, error: "forbidden" }, 403, cors);

    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    if (rateLimited(ip)) return json({ reply: null, error: "rate_limited" }, 429, cors);

    let body;
    try { body = await request.json(); } catch { return json({ reply: null, error: "bad_request" }, 400, cors); }
    const history = cleanMessages(body?.messages);
    if (!history) return json({ reply: null, error: "bad_request" }, 400, cors);
    const lang = body?.lang === "en" ? "en" : "es";
    const messages = [{ role: "system", content: systemPrompt(lang, env.CONTACT_INFO) }, ...history];

    try {
      return json({ reply: await askCloudflare(env, messages), provider: "cloudflare" }, 200, cors);
    } catch (e) {
      console.log("cloudflare failed:", e.message);
    }
    try {
      return json({ reply: await askGroq(env, messages), provider: "groq" }, 200, cors);
    } catch (e) {
      console.log("groq failed:", e.message);
    }
    return json({ reply: null, error: "unavailable" }, 503, cors);
  },
};
