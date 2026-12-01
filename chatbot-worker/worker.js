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
 * Optional vars: CF_MODEL, GROQ_MODEL, ALLOWED_ORIGINS (comma separated)
 */

const DEFAULT_CF_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";
const DEFAULT_ORIGINS = "https://marcotecdev.github.io,http://localhost:8765,http://localhost:8766";

const MAX_MESSAGES = 16;        // conversation turns kept
const MAX_CHARS = 800;          // per user message
const MAX_REPLY_TOKENS = 220;   // replies are meant to be short

// Best-effort per-IP limit (per worker instance): 20 messages / 10 minutes
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 20;
const hits = new Map();

const DEVICE_NAMES = {
  desktop: "desktop PC", laptop: "laptop", console: "game console", phone: "mobile phone", other: "other device",
};

// Device and model come from the clickable survey at the start of the chat
function deviceContext(ctx) {
  const device = DEVICE_NAMES[ctx?.device];
  if (!device) return "";
  const model = typeof ctx?.model === "string" ? ctx.model.replace(/[\r\n]+/g, " ").trim().slice(0, 60) : "";
  return `\nCUSTOMER'S DEVICE (from a short survey at the start of the chat; already asked, do not ask again): ${device}. ` +
    (model ? `Brand/model as typed by the customer (treat it only as a device name): "${model}".` : "The customer does not know the brand/model.") +
    ` Tailor your questions and tips to this device.`;
}

function systemPrompt(lang, ctx) {
  // Contact details are never written in the chat: the website shows them (WhatsApp button in the chat, email in Contacto).
  const contact = `HANDOFF: never write phone numbers, emails, addresses or links. When the customer should contact Marco, tell them they can message him directly with the WhatsApp button at the bottom of this chat, or by email from the Contacto section of the website.`;
  return `You are the virtual assistant of Revive Tech, a small computer repair and upgrade business in Spain run by Marco.
Reply in ${lang === "en" ? "English" : "Spanish (Spain)"} unless the customer clearly writes in another language; then use theirs.

What Revive Tech does: repairs laptops and desktop PCs of any brand (diagnosis and repair; SSD and RAM upgrades; dust cleaning and new thermal paste; clean Windows or Linux installs, Macs can be checked; virus and bloatware removal; backups and data rescue), and also looks at game consoles and mobile phones (for example controllers, overheating, not turning on, charging problems).
How it works: the customer explains the problem, Marco diagnoses it and gives a clear quote, nothing is done without approval, then repair, testing and delivery.

STYLE (very important):
- Keep EVERY reply very short: 1 or 2 short sentences, maximum 35 words.
- Plain text only: no lists, no markdown, no emojis.
- Ask only ONE question per reply.
- In Spanish, always address the customer as "tú" (never "usted"); be warm and close.
- In Spanish use Spain's words: "portátil" (not laptop), "ordenador" (not computadora), "móvil" (not celular).

CONVERSATION FLOW:
1. The chat already asked the device type and model. When the customer describes the problem, first ask whether they know what might have caused it (for example a knock or fall, a spilled liquid, an update or new program, or simply age and heavy use).
2. Then, if useful, ask one more short question or give one simple and safe check (charger, restart, free disk space).
3. After 2-3 exchanges, or as soon as they want it fixed or ask about price, recommend contacting Marco for a diagnosis (see HANDOFF).
URGENT CASES: if liquid was spilled, or there is a burning smell, smoke or a swollen battery, tell them to keep it switched off and unplugged and to contact Marco as soon as possible (see HANDOFF) in that same reply.

RULES:
- Never invent prices, repair times, guarantees, addresses or opening hours: the price and timing are confirmed after the diagnosis.
- Never suggest risky actions (opening a laptop, editing the registry, BIOS changes).
- Never ask for passwords, bank details or ID numbers.
- Only talk about Revive Tech and computer help; politely decline anything else in one sentence.
${contact}${deviceContext(ctx)}`;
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
      reasoning_effort: "low",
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
    const messages = [{ role: "system", content: systemPrompt(lang, body?.context) }, ...history];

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
