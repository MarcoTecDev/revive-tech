/* Revive Tech · AI chat widget
   Talks to the Cloudflare Worker set in REVIVE_CONFIG.chatEndpoint.
   If no endpoint is configured, the widget is not shown. */
(function () {
  "use strict";
  const CFG = window.REVIVE_CONFIG || {};
  const ENDPOINT = (CFG.chatEndpoint || "").replace(/\/+$/, "");
  if (!ENDPOINT) return;

  const STORE_KEY = "rt-chat";
  const MAX_LEN = 800;
  const lang = () => (document.documentElement.lang === "en" ? "en" : "es");
  const t = (k) => (window.I18N[lang()] && window.I18N[lang()][k]) || window.I18N.es[k] || k;

  let history = [];
  try { history = JSON.parse(sessionStorage.getItem(STORE_KEY) || "[]"); } catch (e) { history = []; }
  const save = () => { try { sessionStorage.setItem(STORE_KEY, JSON.stringify(history.slice(-30))); } catch (e) {} };

  /* ---------- DOM ---------- */
  const root = document.createElement("div");
  root.className = "chat";
  root.innerHTML = `
    <button class="chat__fab" type="button" aria-expanded="false" aria-controls="chatPanel">
      <svg class="chat__ico-open" viewBox="0 0 24 24"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>
      <svg class="chat__ico-close" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>
    </button>
    <section class="chat__panel" id="chatPanel" role="dialog" aria-modal="false" hidden>
      <header class="chat__head">
        <img src="assets/logo-icon-light.png" alt="" width="28" height="28">
        <div><b>Revive Tech</b><span class="chat__status"><i></i><span data-chat="status"></span></span></div>
        <button class="chat__x" type="button" data-chat-close><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      </header>
      <div class="chat__log" aria-live="polite"></div>
      <div class="chat__chips"></div>
      <form class="chat__form">
        <input type="text" maxlength="${MAX_LEN}" autocomplete="off" required>
        <button type="submit" class="chat__send"><svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button>
      </form>
      <div class="chat__foot">
        <p class="chat__note" data-chat="note"></p>
        ${CFG.whatsapp ? `<a class="chat__wa" href="https://wa.me/${String(CFG.whatsapp).replace(/\D/g, "")}" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.5-.4h-.5a.9.9 0 0 0-.7.3 2.8 2.8 0 0 0-.9 2.1 4.9 4.9 0 0 0 1 2.6 11.2 11.2 0 0 0 4.3 3.8c1.6.7 2.2.7 3 .6.5-.1 1.5-.6 1.7-1.2s.2-1.1.2-1.2-.2-.2-.4-.3z"/></svg><span data-chat="wa"></span></a>` : ""}
      </div>
    </section>`;
  document.body.appendChild(root);

  const fab = root.querySelector(".chat__fab");
  const panel = root.querySelector(".chat__panel");
  const log = root.querySelector(".chat__log");
  const chips = root.querySelector(".chat__chips");
  const form = root.querySelector(".chat__form");
  const input = form.querySelector("input");
  const sendBtn = form.querySelector(".chat__send");
  let busy = false;

  // Strip simple markdown the model may add (shown as plain text anyway)
  const tidy = (s) => s.replace(/\*\*(.+?)\*\*/g, "$1").replace(/__(.+?)__/g, "$1")
    .replace(/^#{1,6}\s+/gm, "").replace(/`([^`]+)`/g, "$1").trim();

  // Turn phone numbers, emails and links in bot replies into safe, clickable links
  const LINK_RE = /(https?:\/\/[^\s<>"']+|[\w.+-]+@[\w-]+\.[\w.-]+|\+?\d[\d\s]{7,14}\d)/g;
  function appendLinked(el, text) {
    let last = 0;
    text.replace(LINK_RE, (m, _g, idx) => {
      let token = m, trail = "";
      while (/[.,;:!?)]$/.test(token)) { trail = token.slice(-1) + trail; token = token.slice(0, -1); }
      el.appendChild(document.createTextNode(text.slice(last, idx)));
      let href = null;
      if (/^https?:\/\//.test(token)) href = token;
      else if (token.includes("@")) href = "mailto:" + token;
      else {
        const digits = token.replace(/\D/g, "");
        if (digits.length >= 9) href = "https://wa.me/" + (digits.length === 9 ? "34" + digits : digits);
      }
      if (href) {
        const a = document.createElement("a");
        a.href = href; a.textContent = token;
        if (!href.startsWith("mailto:")) { a.target = "_blank"; a.rel = "noopener"; }
        el.appendChild(a);
      } else el.appendChild(document.createTextNode(token));
      if (trail) el.appendChild(document.createTextNode(trail));
      last = idx + m.length;
      return m;
    });
    el.appendChild(document.createTextNode(text.slice(last)));
  }

  function bubble(role, text, extra) {
    const el = document.createElement("div");
    el.className = `chat__msg chat__msg--${role}${extra ? " " + extra : ""}`;
    if (role === "bot") appendLinked(el, text); // plain text + safe links, never model HTML
    else el.textContent = text;
    log.appendChild(el);
    log.scrollTop = log.scrollHeight;
    return el;
  }

  function renderStatic() {
    root.querySelector('[data-chat="status"]').textContent = t("chat.status");
    root.querySelector('[data-chat="note"]').textContent = t("chat.note");
    const wa = root.querySelector('[data-chat="wa"]'); if (wa) wa.textContent = t("chat.wa");
    input.placeholder = t("chat.placeholder");
    input.setAttribute("aria-label", t("chat.placeholder"));
    fab.setAttribute("aria-label", t("chat.open"));
    root.querySelector("[data-chat-close]").setAttribute("aria-label", t("chat.close"));
    sendBtn.setAttribute("aria-label", t("chat.send"));
    panel.setAttribute("aria-label", t("chat.title"));
  }

  function renderLog() {
    log.innerHTML = "";
    bubble("bot", t("chat.hello"));
    history.forEach((m) => bubble(m.role === "user" ? "user" : "bot", m.content));
    chips.innerHTML = "";
    if (!history.length) {
      ["chat.s1", "chat.s2", "chat.s3"].forEach((k) => {
        const b = document.createElement("button");
        b.type = "button"; b.className = "chat__chip"; b.textContent = t(k);
        b.addEventListener("click", () => send(t(k)));
        chips.appendChild(b);
      });
    }
  }

  function setOpen(open) {
    panel.hidden = !open;
    root.classList.toggle("is-open", open);
    fab.setAttribute("aria-expanded", String(open));
    if (open) { log.scrollTop = log.scrollHeight; setTimeout(() => input.focus(), 50); }
  }

  async function send(text) {
    text = (text || "").trim().slice(0, MAX_LEN);
    if (!text || busy) return;
    busy = true; sendBtn.disabled = true; chips.innerHTML = "";
    history.push({ role: "user", content: text }); save();
    bubble("user", text);
    input.value = "";
    const typing = bubble("bot", "", "chat__typing");
    typing.innerHTML = "<span></span><span></span><span></span>";

    let reply = null, err = "unavailable";
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 30000);
      const res = await fetch(ENDPOINT + "/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history.slice(-16), lang: lang() }),
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      const data = await res.json().catch(() => ({}));
      if (data && typeof data.reply === "string" && data.reply.trim()) reply = tidy(data.reply);
      else if (data && data.error) err = data.error;
    } catch (e) { err = "unavailable"; }

    typing.remove();
    if (reply) {
      history.push({ role: "assistant", content: reply }); save();
      bubble("bot", reply);
    } else {
      history.pop(); save(); // let the visitor retry the same message later
      bubble("bot", t(err === "rate_limited" ? "chat.errRate" : "chat.errDown"), "chat__msg--error");
    }
    busy = false; sendBtn.disabled = false;
    if (!panel.hidden) input.focus();
  }

  fab.addEventListener("click", () => setOpen(panel.hidden));
  root.querySelector("[data-chat-close]").addEventListener("click", () => setOpen(false));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !panel.hidden) setOpen(false); });
  document.addEventListener("click", (e) => { if (e.target.closest("[data-open-chat]")) { e.preventDefault(); setOpen(true); } });
  form.addEventListener("submit", (e) => { e.preventDefault(); send(input.value); });
  document.addEventListener("rt:lang", () => { renderStatic(); renderLog(); });

  renderStatic();
  renderLog();
})();
