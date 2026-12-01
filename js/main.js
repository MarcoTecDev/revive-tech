/* Revive Tech · main interactions */
(function () {
  "use strict";
  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => Array.from(c.querySelectorAll(s));
  const CFG = window.REVIVE_CONFIG || {};
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  };

  /* ---------- i18n ---------- */
  let lang = "es";
  const t = (k) => (window.I18N[lang] && window.I18N[lang][k]) || window.I18N.es[k] || k;

  function applyLang(next) {
    lang = window.I18N[next] ? next : "es";
    document.documentElement.lang = lang;
    $$("[data-i18n]").forEach((el) => { el.innerHTML = t(el.dataset.i18n); });
    document.title = t(document.body.dataset.page === "about" ? "meta.aboutTitle" : "meta.title");
    const md = $('meta[name="description"]'); if (md) md.content = t(document.body.dataset.page === "about" ? "meta.aboutDesc" : "meta.desc");
    $$(".lang button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.lang === lang)));
    store.set("rt-lang", lang);
    buildContact();
    document.dispatchEvent(new CustomEvent("rt:lang", { detail: lang }));
  }
  function initialLang() {
    const q = new URLSearchParams(location.search).get("lang");
    if (q && window.I18N[q]) return q;
    const saved = store.get("rt-lang");
    if (saved && window.I18N[saved]) return saved;
    const nav = (navigator.languages && navigator.languages[0]) || navigator.language || "es";
    return nav.toLowerCase().startsWith("es") ? "es" : "en";
  }
  $$(".lang button").forEach((b) => b.addEventListener("click", () => applyLang(b.dataset.lang)));

  /* ---------- Contact links (from js/config.js) ---------- */
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const arrow = '<svg viewBox="0 0 24 24"><path d="M7 17L17 7M8 7h9v9"/></svg>';
  // "34660031421" -> "+34 660 031 421"
  const fmtPhone = (n) => { const d = String(n).replace(/\D/g, ""); return d.length === 11 && d.startsWith("34") ? `+34 ${d.slice(2, 5)} ${d.slice(5, 8)} ${d.slice(8)}` : "+" + d; };
  function buildContact() {
    const items = [];
    if (CFG.whatsapp) items.push(`<a class="clink" href="https://wa.me/${esc(CFG.whatsapp)}" target="_blank" rel="noopener"><small>WhatsApp</small><span>${esc(fmtPhone(CFG.whatsapp))}</span>${arrow}</a>`);
    if (CFG.email) items.push(`<a class="clink" href="mailto:${esc(CFG.email)}"><small>Email</small><span>${esc(CFG.email)}</span>${arrow}</a>`);
    if (CFG.instagram) items.push(`<a class="clink" href="https://instagram.com/${esc(CFG.instagram)}" target="_blank" rel="noopener"><small>Instagram</small><span>@${esc(CFG.instagram)}</span>${arrow}</a>`);
    if (CFG.area) items.push(`<div class="clink clink--static"><small>${t("ct.area")}</small><span>${esc(CFG.area)}</span></div>`);
    if (CFG.chatEndpoint) items.unshift(`<button type="button" class="clink clink--chat" data-open-chat><small>${t("ct.chatLabel")}</small><span>${t("ct.chatOpen")}</span>${arrow}</button>`);
    else if (!CFG.whatsapp && !CFG.email && !CFG.instagram) items.push(`<p class="contact__soon"><span class="live"></span>${t("ct.soon")}</p>`);
    const cl = $("#contactLinks"); if (cl) cl.innerHTML = items.join("");
  }

  /* ---------- Preloader ---------- */
  const pre = $("#preloader");
  let preDone = false;
  const hidePre = () => {
    if (preDone) return; preDone = true;
    document.body.classList.add("is-loaded");
    setTimeout(() => pre && pre.remove(), 800);
  };
  let seen = false;
  try { seen = sessionStorage.getItem("rt-seen") === "1"; sessionStorage.setItem("rt-seen", "1"); } catch (e) {}
  if (reduceMotion || seen) { if (pre) pre.style.display = "none"; hidePre(); }
  else window.addEventListener("load", () => setTimeout(hidePre, 1100));
  setTimeout(hidePre, 3500);

  /* ---------- Scroll progress + nav ---------- */
  const bar = $("#scrollProgress"), nav = $("#nav");
  let ticking = false;
  function onScroll() {
    const h = document.documentElement;
    const max = h.scrollHeight - h.clientHeight;
    bar.style.transform = `scaleX(${max > 0 ? h.scrollTop / max : 0})`;
    nav.classList.toggle("is-scrolled", h.scrollTop > 10);
    ticking = false;
  }
  window.addEventListener("scroll", () => { if (!ticking) { requestAnimationFrame(onScroll); ticking = true; } }, { passive: true });
  onScroll();

  const navLinks = $$(".nav__links a[href^='#']");
  const secObs = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (en.isIntersecting) navLinks.forEach((a) => a.classList.toggle("is-active", a.getAttribute("href") === "#" + en.target.id));
    });
  }, { rootMargin: "-45% 0px -50% 0px" });
  navLinks.map((a) => $(a.getAttribute("href"))).filter(Boolean).forEach((s) => secObs.observe(s));

  /* ---------- Mobile menu ---------- */
  const burger = $("#burger");
  const setMenu = (open) => { document.body.classList.toggle("menu-open", open); burger.setAttribute("aria-expanded", String(open)); };
  burger.addEventListener("click", () => setMenu(!document.body.classList.contains("menu-open")));
  $$("#navLinks a").forEach((a) => a.addEventListener("click", () => setMenu(false)));

  /* ---------- Reveal on scroll ---------- */
  const revObs = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (!en.isIntersecting) return;
      const el = en.target;
      const sib = Array.from(el.parentElement.children).filter((c) => c.classList.contains("reveal"));
      el.style.transitionDelay = Math.min(sib.indexOf(el), 6) * 70 + "ms";
      el.classList.add("is-in");
      revObs.unobserve(el);
    });
  }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
  $$(".reveal").forEach((el) => revObs.observe(el));

  /* ---------- Before / after ---------- */
  const cmp = $("#compare"), range = $("#compareRange");
  if (cmp && range) {
  const setPos = (v) => cmp.style.setProperty("--pos", v + "%");
  range.addEventListener("input", () => setPos(range.value));
  if (!reduceMotion) {
    const cmpObs = new IntersectionObserver((en) => {
      if (!en[0].isIntersecting) return;
      cmpObs.disconnect();
      let start = null;
      const anim = (ts) => {
        if (!start) start = ts;
        const k = Math.min((ts - start) / 1600, 1);
        const v = 50 + Math.sin(k * Math.PI * 2) * 22 * (1 - k);
        range.value = v; setPos(v);
        if (k < 1) requestAnimationFrame(anim);
      };
      setTimeout(() => requestAnimationFrame(anim), 400);
    }, { threshold: 0.5 });
    cmpObs.observe(cmp);
  }
  }

  /* ---------- Process slider with progress bars ---------- */
  const tabs = $$(".steps__tab"), track = $("#stepsTrack"), stepsEl = $("#steps");
  if (stepsEl && track && tabs.length) {
  const DURATION = 5500;
  let current = 0, startTs = null, elapsed = 0, paused = false, inView = false;
  function goTo(i) {
    current = (i + tabs.length) % tabs.length;
    track.style.transform = `translateX(-${current * 100}%)`;
    tabs.forEach((tb, j) => {
      tb.classList.toggle("is-active", j === current);
      tb.setAttribute("aria-selected", String(j === current));
      $("i", tb).style.transform = `scaleX(${j < current ? 1 : 0})`;
    });
    elapsed = 0; startTs = null;
  }
  function loop(ts) {
    if (!paused && inView && !reduceMotion) {
      if (startTs === null) startTs = ts - elapsed;
      elapsed = ts - startTs;
      const p = Math.min(elapsed / DURATION, 1);
      $("i", tabs[current]).style.transform = `scaleX(${p})`;
      if (p >= 1) goTo(current + 1);
    } else startTs = null;
    requestAnimationFrame(loop);
  }
  tabs.forEach((tb, i) => tb.addEventListener("click", () => goTo(i)));
  stepsEl.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") paused = true; });
  stepsEl.addEventListener("pointerleave", () => { paused = false; });
  new IntersectionObserver((en) => { inView = en[0].isIntersecting; }, { threshold: 0.3 }).observe(stepsEl);
  let sx = null;
  track.addEventListener("touchstart", (e) => { sx = e.touches[0].clientX; }, { passive: true });
  track.addEventListener("touchend", (e) => {
    if (sx === null) return;
    const dx = e.changedTouches[0].clientX - sx;
    if (Math.abs(dx) > 40) goTo(current + (dx < 0 ? 1 : -1));
    sx = null;
  });
  goTo(0);
  requestAnimationFrame(loop);
  }

  /* ---------- FAQ: one open at a time ---------- */
  $$(".faq details").forEach((d) => d.addEventListener("toggle", () => {
    if (d.open) $$(".faq details").forEach((o) => { if (o !== d) o.open = false; });
  }));

  $("#year").textContent = new Date().getFullYear();
  applyLang(initialLang());
})();
