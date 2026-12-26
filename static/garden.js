// Garden: in-page navigation with a trail of previous notes, the Topics/All notes panel, link previews,
// search, and the reading mode that tucks the trail away. Vanilla JS, no build step.
// Without JavaScript every note is an ordinary page with ordinary links.
import * as T from "./trail.js";
import { renderLines, continuation } from "./padmd.js";

const root = document.documentElement;
root.classList.add("js");

const config = JSON.parse(document.getElementById("garden-config").textContent);
const BASE = config.base;
const CAP = Math.max(1, config.trailSize | 0);
const R = config.reading;
const motion = matchMedia("(prefers-reduced-motion: reduce)");
const phone = matchMedia("(max-width: 980px)");
const desktop = matchMedia("(min-width: 981px)");

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const animate = () => !motion.matches;
const done = (a) => a.finished.catch(() => {});

const main = $("#main");
const trailEl = $("#trail");
const chipsEl = $("#trail-chips");
const panel = $("#index-panel");
const clearBtn = $("#clear-trail");

// ---------- note data -------------------------------------------------------------------------
const cache = new Map();
function noteData(slug) {
  if (!T.isSlug(slug)) return Promise.reject(new Error("bad slug"));
  if (!cache.has(slug)) {
    const p = fetch(`${BASE}_data/notes/${slug}.json`).then((r) => {
      if (!r.ok) throw new Error(`${r.status}`);
      return r.json();
    });
    p.catch(() => cache.delete(slug));
    cache.set(slug, p);
  }
  return cache.get(slug);
}
const known = new Map();   // slug -> data, for synchronous rendering

// ---------- state -----------------------------------------------------------------------------
const startArticle = $("main > article.note");
let state = { current: startArticle ? startArticle.dataset.slug : null, trail: [] };
const siteTitle = document.title.includes(" · ") ? document.title.split(" · ").pop() : document.title;

function contentEl() {
  return $("main > article.note, main > .page");
}

// ---------- navigation ------------------------------------------------------------------------
let navToken = 0;

async function show(next, { push = true, hash = "", anim = true } = {}) {
  const token = ++navToken;
  let data;
  try {
    data = await noteData(next.current);
  } catch {
    location.href = `${BASE}`;
    return;
  }
  const trailData = await Promise.all(next.trail.map((s) => noteData(s).catch(() => null)));
  if (token !== navToken) return;                       // a newer navigation won
  known.set(data.slug, data);
  next = { current: next.current, trail: next.trail.filter((s, i) => trailData[i]) };
  next.trail.forEach((s, i) => known.set(s, trailData[i]));

  const url = T.href(data.url, next.trail, hash);
  if (push) history.pushState({ garden: 1, state: next, hash }, "", url);
  state = next;
  closeDrawer();
  hidePopover(true);
  closeSearch();

  await swapContent(data, anim && animate(), hash);
  renderTrail(anim && animate());
  markCurrent();
  scratchpad.sync();
  document.title = data.slug === "index" ? siteTitle : `${data.title} · ${siteTitle}`;
  reading.reset();
}

function go(target, hash = "") {
  if (target === state.current) {
    scrollToHash(hash);
    return;
  }
  return show(T.open(state, target, CAP), { hash });
}

function restoreAt(index) {
  if (index < 0 || index >= state.trail.length) return;
  return show(T.restore(state, index, CAP));
}

function clearTrail() {
  state = { current: state.current, trail: [] };
  history.pushState({ garden: 1, state, hash: "" }, "", T.href(location.pathname, []));
  renderTrail(animate());
}

function scrollToHash(hash) {
  const target = hash && document.getElementById(decodeURIComponent(hash.slice(1)));
  if (target) target.scrollIntoView({ block: "start" });
  else window.scrollTo({ top: 0, behavior: "instant" });
}

async function swapContent(data, anim, hash) {
  const old = contentEl();
  const fresh = document.createElement("article");
  fresh.className = "note";
  fresh.dataset.slug = data.slug;
  fresh.dataset.topics = (data.topics || []).join(" ");
  fresh.dataset.name = data.name || data.title;
  fresh.innerHTML = data.html;
  if (old && anim) {
    await done(old.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateX(-24px)" }],
      { duration: 130, easing: "cubic-bezier(.4,0,1,1)" }));
  }
  if (old) old.replaceWith(fresh);
  else main.insertBefore(fresh, $(".site-foot", main));
  scrollToHash(hash);
  main.focus({ preventScroll: true });
  if (anim) {
    fresh.animate([{ opacity: 0, transform: "translateX(16px)" }, { opacity: 1, transform: "none" }],
      { duration: 200, easing: "cubic-bezier(.2,.7,.2,1)" });
  }
}

// ---------- trail rendering -------------------------------------------------------------------
let frontSlug = null;

function stepLabel(i) {
  return i === 0 ? "1 step back" : `${i + 1} steps back`;
}

function renderTrail(anim) {
  const items = state.trail;
  clearBtn.hidden = items.length === 0;
  renderChips();
  trailEl.hidden = items.length === 0;
  if (!items.length) {
    trailEl.replaceChildren();
    frontSlug = null;
    return;
  }

  // Older notes: keyed sheets so moving ones slide instead of being rebuilt.
  const backs = new Map($$(".sheet.back", trailEl).map((el) => [el.dataset.slug, el]));
  const wanted = items.slice(1);
  for (const [slug, el] of backs) {
    if (wanted.includes(slug)) continue;
    backs.delete(slug);
    if (anim) done(el.animate([{ opacity: 1 }, { opacity: 0, translate: "-14px 0" }], { duration: 220, easing: "ease-in" })).then(() => el.remove());
    else el.remove();
  }
  wanted.forEach((slug, i) => {
    const depth = i + 1;
    const data = known.get(slug);
    let el = backs.get(slug);
    const before = el ? Number(el.dataset.depth) : 0;     // a new back sheet starts where the front sheet was
    if (!el) {
      el = document.createElement("a");
      el.className = "sheet back";
      el.dataset.slug = slug;
      trailEl.prepend(el);
    }
    el.dataset.depth = depth;
    el.dataset.restore = depth;
    el.style.setProperty("--d", depth);
    el.href = T.href(data.url, T.restore(state, depth, CAP).trail);
    el.title = `${data.title} (Alt+${depth + 1})`;
    el.innerHTML = `<span class="sheet-label">${esc(stepLabel(depth))}: ${esc(data.title)}</span>`;
    if (anim && before !== depth) {
      el.animate([{ translate: `${(depth - before) * 8}px 0` }, { translate: "0 0" }], { duration: 260, easing: "cubic-bezier(.2,.7,.2,1)" });
    }
  });

  // The most recent note, shown in full.
  let front = $(".sheet.front", trailEl);
  const data = known.get(items[0]);
  if (!front) {
    front = document.createElement("article");
    front.className = "sheet front";
    trailEl.append(front);
  }
  const changed = frontSlug !== data.slug;
  frontSlug = data.slug;
  const dots = Array.from({ length: Math.min(items.length, 6) }, () => "<i></i>").join("");
  front.setAttribute("aria-label", `${stepLabel(0)}: ${data.title}`);
  front.dataset.slug = data.slug;
  if (changed) {
    front.innerHTML = `<div class="front-in"><div class="front-bar"><span>${stepLabel(0)}<span class="depth" aria-hidden="true">${dots}</span></span><kbd title="Press Alt+1 to go back">Alt 1</kbd></div><div class="front-note">${data.html}</div></div>`;
    for (const el of $$("[id]", front)) el.removeAttribute("id");
    const h1 = $("h1", front);
    if (h1) h1.innerHTML = `<a href="${esc(T.href(data.url, T.restore(state, 0, CAP).trail))}" data-restore="0">${h1.innerHTML}</a>`;
    front.scrollTop = 0;
    if (anim) front.animate([{ opacity: 0, translate: "28px 0" }, { opacity: 1, translate: "0 0" }], { duration: 260, easing: "cubic-bezier(.2,.7,.2,1)" });
  } else {
    $(".depth", front).innerHTML = dots;
    const a = $("h1 a", front);
    if (a) a.href = T.href(data.url, T.restore(state, 0, CAP).trail);
  }
  for (const a of $$("a[data-note]", front)) a.classList.toggle("followed", a.dataset.note === state.current);
}

function renderChips() {
  if (!state.trail.length) {
    chipsEl.hidden = true;
    chipsEl.replaceChildren();
    return;
  }
  chipsEl.hidden = false;
  chipsEl.innerHTML = '<span class="lbl">Trail</span>' + state.trail.map((slug, i) => {
    const d = known.get(slug);
    return `<a class="chip" href="${esc(T.href(d.url, T.restore(state, i, CAP).trail))}" data-restore="${i}">${esc(d.title)}</a>`;
  }).join("");
}

function markCurrent(scroll = false) {
  for (const a of $$('.nav [aria-current="page"]')) if (a.dataset.note) a.removeAttribute("aria-current");
  for (const a of $$(".tmenu-link", panel)) {
    a.classList.remove("holds-current");
    a.toggleAttribute("aria-current", a.pathname === location.pathname);
    if (a.hasAttribute("aria-current")) a.setAttribute("aria-current", "page");
  }
  const article = contentEl();
  const held = new Set(((article && article.dataset.topics) || "").split(" ").filter(Boolean));
  for (const a of $$(".tmenu-link", panel)) {
    const url = a.dataset.topic;
    if ([...held].some((h) => h === url || h.startsWith(url))) a.classList.add("holds-current");
  }
  if (state.current) for (const a of $$(`.nav a[data-note="${state.current}"]`)) a.setAttribute("aria-current", "page");
  const mark = $(".tmenu-link.holds-current, .tmenu-link[aria-current]", panel);
  if (mark && scroll) mark.scrollIntoView({ block: "nearest" });
}

// ---------- clicks, history, keys -------------------------------------------------------------
document.addEventListener("click", (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest("a");
  if (!a || a.target) return;
  if (a.dataset.restore !== undefined) {
    e.preventDefault();
    restoreAt(Number(a.dataset.restore));
    return;
  }
  const slug = a.dataset.note;
  if (!slug) return;
  if (document.body.classList.contains("layout-space")) return;   // topic pages: a normal page load
  e.preventDefault();
  go(slug, new URL(a.href, location.href).hash);
});

addEventListener("popstate", (e) => {
  const s = e.state;
  if (!s || !s.garden || !s.state.current) {
    location.reload();
    return;
  }
  show(s.state, { push: false, hash: s.hash || "" });
});

document.addEventListener("keydown", (e) => {
  const t = e.target;
  const typing = t instanceof HTMLElement && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName));
  if (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    searchInput.focus();
    searchInput.select();
    return;
  }
  if (e.altKey && !e.ctrlKey && !e.metaKey && /^Digit[1-9]$/.test(e.code)) {
    const i = Number(e.code.slice(5)) - 1;
    if (i < state.trail.length) {
      e.preventDefault();
      restoreAt(i);
    }
    return;
  }
  if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === "KeyP") {
    e.preventDefault();
    scratchpad.toggle();
    return;
  }
  if (e.key === "Escape") {
    if (panel.classList.contains("open")) closePanel(true);
    scratchpad.escape();
    hidePopover(true);
  }
});

clearBtn.addEventListener("click", clearTrail);

// ---------- reading mode: tuck the trail away while reading --------------------------------------
const reading = (() => {
  let tucked = false, peek = false, queued = false;

  function apply() {
    queued = false;
    const max = document.documentElement.scrollHeight - innerHeight;
    const y = scrollY;
    let want = false;
    if (max >= R.minScroll) {
      const nearTop = y < (tucked ? R.showAbove : R.hideAfter);
      const nearEnd = max - y < (tucked ? R.showNearEnd : R.hideFromEnd);
      want = !nearTop && !nearEnd;
    }
    tucked = want;
    const tuck = tucked && !peek;
    trailEl.classList.toggle("tucked", tuck);
    trailEl.inert = tuck;
  }
  const schedule = () => {
    if (!queued) {
      queued = true;
      requestAnimationFrame(apply);
    }
  };
  addEventListener("scroll", schedule, { passive: true });
  addEventListener("resize", schedule);
  new ResizeObserver(schedule).observe(main);

  // Moving the pointer into the left margin, or tabbing into the trail, brings it back.
  addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch" || !desktop.matches) return;
    const r = trailEl.getBoundingClientRect();
    const want = !trailEl.hidden && e.clientX < r.right + 16 && e.clientY > r.top - 20;
    if (want !== peek) {
      peek = want;
      schedule();
    }
  }, { passive: true });
  trailEl.addEventListener("focusin", () => { peek = true; schedule(); });
  trailEl.addEventListener("focusout", (e) => {
    if (trailEl.contains(e.relatedTarget)) return;
    peek = false;
    schedule();
  });
  return {
    reset() {
      tucked = false;
      apply();
    },
    schedule,
  };
})();

// ---------- Topics: dropdown from the header, drawer on phones ----------------------------------
const toggleBtn = $("#index-toggle");
const menuBtns = $$("[data-menu]");
const scrim = $("#scrim");
let opener = null;

function openPanel(btn, { focus = true } = {}) {
  const drawer = btn === toggleBtn;
  panel.classList.toggle("drawer", drawer);
  if (drawer) {
    panel.style.left = "";
    panel.getBoundingClientRect();                 // start the slide from off-screen
  } else {
    const r = btn.getBoundingClientRect();
    const w = Math.min(340, innerWidth - 24);
    const left = r.left + r.width / 2 < innerWidth / 2
      ? Math.max(12, r.left - 14)
      : Math.min(innerWidth - w - 12, r.right - w + 14);
    panel.style.left = `${left}px`;
  }
  panel.inert = false;
  panel.classList.add("open");
  scrim.hidden = !drawer;
  opener = btn;
  for (const b of [toggleBtn, ...menuBtns]) b.setAttribute("aria-expanded", String(b === btn));
  markCurrent(true);
  if (focus) {
    const target = $(".tmenu-link[aria-current], .tmenu-link.holds-current", panel) || $(".tmenu-link", panel);
    if (target) target.focus({ preventScroll: true });
  }
}
function closePanel(returnFocus = false) {
  if (!panel.classList.contains("open")) return;
  panel.classList.remove("open");
  scrim.hidden = true;
  for (const b of [toggleBtn, ...menuBtns]) b.setAttribute("aria-expanded", "false");
  if (returnFocus && opener) opener.focus();
  opener = null;
}
function closeDrawer(returnFocus = false) {
  closePanel(returnFocus);
}
toggleBtn.addEventListener("click", () => (opener === toggleBtn ? closePanel(true) : openPanel(toggleBtn)));
// The header's Topics link opens the topics page when clicked; the dropdown appears on hover
// (mouse) or with the Down arrow (keyboard). Touch devices just follow the link.
let menuTimer = 0;
const overMenu = () => (opener && opener.matches(":hover")) || panel.matches(":hover");
for (const b of menuBtns) {
  b.addEventListener("pointerenter", (e) => {
    if (e.pointerType !== "mouse" || phone.matches) return;
    clearTimeout(menuTimer);
    menuTimer = setTimeout(() => { if (opener !== b) openPanel(b, { focus: false }); }, 120);
  });
  b.addEventListener("pointerleave", (e) => {
    if (e.pointerType !== "mouse") return;
    clearTimeout(menuTimer);
    menuTimer = setTimeout(() => { if (opener === b && !overMenu()) closePanel(); }, 220);
  });
  b.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" && !phone.matches) {
      e.preventDefault();
      openPanel(b, { focus: true });
    }
  });
}
panel.addEventListener("pointerenter", () => clearTimeout(menuTimer));
panel.addEventListener("pointerleave", (e) => {
  if (e.pointerType !== "mouse" || !opener || opener === toggleBtn) return;
  clearTimeout(menuTimer);
  menuTimer = setTimeout(() => { if (!overMenu()) closePanel(); }, 220);
});
$("#index-close").addEventListener("click", () => closePanel(true));
scrim.addEventListener("click", () => closePanel(true));
document.addEventListener("pointerdown", (e) => {
  if (opener && opener !== toggleBtn && !panel.contains(e.target) && !opener.contains(e.target)) closePanel();
});
panel.addEventListener("focusout", (e) => {
  if (opener && opener !== toggleBtn && e.relatedTarget && !panel.contains(e.relatedTarget) && e.relatedTarget !== opener) closePanel();
});
addEventListener("resize", () => { if (opener && opener !== toggleBtn) closePanel(); });
phone.addEventListener("change", () => closePanel());

// ---------- link previews ---------------------------------------------------------------------
const pop = $("#popover");
let popTimer = 0, popLink = null;

function previewable(a) {
  return a && a.dataset.note && !a.closest("#popover, .index-panel, .top, .search-results, .chips, .sheet.back, .site-foot")
    && a.dataset.note !== state.current;
}
async function showPopover(a) {
  let data;
  try { data = await noteData(a.dataset.note); } catch { return; }
  if (popLink !== a || !a.isConnected) return;
  pop.innerHTML = `<div class="meta"><span class="mat mat-${esc(data.maturity)}">${esc(data.maturity[0].toUpperCase() + data.maturity.slice(1))}</span><span class="dotsep">${esc(data.type)}</span></div><b class="pop-title">${esc(data.title)}</b><p class="pop-body">${esc(data.excerpt)}</p>`;
  pop.hidden = false;
  const r = a.getBoundingClientRect();
  const w = pop.offsetWidth, h = pop.offsetHeight;
  const left = Math.min(Math.max(12, r.left - 16), innerWidth - w - 12);
  let top = r.bottom + 10;
  if (top + h > innerHeight - 12) top = Math.max(12, r.top - h - 10);
  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;
  if (animate()) pop.animate([{ opacity: 0, translate: "0 4px" }, { opacity: 1, translate: "0 0" }], { duration: 140, easing: "ease-out" });
}
function hidePopover(now = false) {
  clearTimeout(popTimer);
  const hide = () => {
    pop.hidden = true;
    popLink = null;
  };
  if (now) hide();
  else popTimer = setTimeout(hide, 180);
}
function schedulePopover(a) {
  clearTimeout(popTimer);
  popLink = a;
  popTimer = setTimeout(() => showPopover(a), pop.hidden ? 350 : 120);
}
document.addEventListener("pointerover", (e) => {
  if (e.pointerType !== "mouse") return;            // no hover previews for touch and pen
  if (e.target.closest("#popover")) {
    clearTimeout(popTimer);
    return;
  }
  const a = e.target.closest("a[data-note]");
  if (previewable(a)) schedulePopover(a);
});
document.addEventListener("pointerout", (e) => {
  const from = e.target.closest("a[data-note], #popover");
  if (from && !from.contains(e.relatedTarget)) hidePopover();
});
document.addEventListener("focusin", (e) => {
  const a = e.target.closest && e.target.closest("a[data-note]");
  if (previewable(a) && a.matches(":focus-visible")) schedulePopover(a);
  else if (!e.target.closest("#popover")) hidePopover(true);
});
addEventListener("scroll", () => { if (!pop.hidden) hidePopover(true); }, { passive: true });

// ---------- search ----------------------------------------------------------------------------
const searchInput = $("#search-input");
const narrow = matchMedia("(max-width: 980px)");
const placeholder = () => { searchInput.placeholder = narrow.matches ? "Search" : "Search notes…"; };
narrow.addEventListener("change", placeholder);
placeholder();
const searchBox = $("#search-results");
let indexPromise = null;
let selected = -1;

function loadIndex() {
  indexPromise ??= fetch(`${BASE}_data/search.json`).then((r) => r.json()).then((list) => list.map((d) => ({
    ...d, lt: d.t.toLowerCase(), ld: (d.d || "").toLowerCase(), lg: [...d.g, ...d.p].join(" ").toLowerCase(), lx: d.x.toLowerCase(),
  })));
  return indexPromise;
}

function runSearch(list, query) {
  const terms = query.toLowerCase().split(/\s+/).filter((t) => t.length > 0);
  if (!terms.length) return [];
  const hits = [];
  for (const d of list) {
    let score = 0;
    let ok = true;
    for (const term of terms) {
      let s = 0;
      if (d.lt.includes(term)) s += d.lt.startsWith(term) ? 14 : 9;
      if (d.ld.includes(term)) s += 4;
      if (d.lg.includes(term)) s += 3;
      let at = d.lx.indexOf(term), n = 0;
      while (at !== -1 && n < 6) { n++; at = d.lx.indexOf(term, at + term.length); }
      s += n;
      if (!s) { ok = false; break; }
      score += s;
    }
    if (ok) hits.push({ d, score });
  }
  hits.sort((a, b) => b.score - a.score || a.d.t.localeCompare(b.d.t));
  return hits.map((h) => ({ ...h.d, snip: snippet(h.d, terms) }));
}

function snippet(d, terms) {
  const at = Math.min(...terms.map((t) => d.lx.indexOf(t)).filter((i) => i >= 0));
  if (!isFinite(at)) return esc(d.d || d.x.slice(0, 140));
  const from = Math.max(0, d.x.lastIndexOf(" ", Math.max(0, at - 60)) + 1);
  const to = Math.min(d.x.length, at + 110);
  let text = esc(d.x.slice(from, to));
  for (const t of terms) {
    const re = new RegExp(`(${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "gi");
    text = text.replace(re, "<mark>$1</mark>");
  }
  return (from > 0 ? "…" : "") + text + (to < d.x.length ? "…" : "");
}

function resultHtml(r, i) {
  return `<a class="sr-item" role="option" id="sr-${i}" aria-selected="false" href="${esc(r.u)}" data-note="${esc(r.s)}"><span class="sr-title"><span class="mat-dot mat-${esc(r.m)}" aria-hidden="true"></span>${esc(r.t)}</span><span class="sr-snip">${r.snip}</span></a>`;
}

async function updateResults() {
  const q = searchInput.value.trim();
  if (!q) return closeSearch(false);
  const results = runSearch(await loadIndex(), q).slice(0, 8);
  if (searchInput.value.trim() !== q) return;
  selected = results.length ? 0 : -1;
  searchBox.innerHTML = results.length ? results.map(resultHtml).join("") : '<div class="sr-empty">No notes match.</div>';
  searchBox.hidden = false;
  searchInput.setAttribute("aria-expanded", "true");
  highlight();
}
function highlight() {
  $$(".sr-item", searchBox).forEach((el, i) => el.setAttribute("aria-selected", String(i === selected)));
  const el = $(`#sr-${selected}`);
  if (el) {
    searchInput.setAttribute("aria-activedescendant", el.id);
    el.scrollIntoView({ block: "nearest" });
  } else searchInput.removeAttribute("aria-activedescendant");
}
function closeSearch(clear = true) {
  searchBox.hidden = true;
  searchBox.replaceChildren();
  searchInput.setAttribute("aria-expanded", "false");
  searchInput.removeAttribute("aria-activedescendant");
  if (clear && document.activeElement !== searchInput) searchInput.value = "";
  selected = -1;
}
searchInput.addEventListener("focus", loadIndex, { once: true });
searchInput.addEventListener("input", updateResults);
searchInput.addEventListener("keydown", (e) => {
  const items = $$(".sr-item", searchBox);
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    if (!items.length) return;
    e.preventDefault();
    selected = (selected + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length;
    highlight();
  } else if (e.key === "Escape") {
    searchInput.value = "";
    closeSearch();
    searchInput.blur();
  }
});
searchInput.closest("form").addEventListener("submit", (e) => {
  const item = $$(".sr-item", searchBox)[Math.max(0, selected)];
  if (item) {
    e.preventDefault();
    searchInput.value = "";
    searchInput.blur();
    go(item.dataset.note);
  }
});
searchInput.closest("form").addEventListener("focusout", (e) => {
  if (!e.currentTarget.contains(e.relatedTarget)) setTimeout(() => closeSearch(false), 120);
});

const searchPage = $("#search-page");
if (searchPage) {
  const q = new URLSearchParams(location.search).get("q") || "";
  searchInput.value = q;
  loadIndex().then((list) => {
    const results = q.trim() ? runSearch(list, q) : [];
    searchPage.innerHTML = q.trim()
      ? `<p class="section-label">${results.length} result${results.length === 1 ? "" : "s"} for “${esc(q)}”</p>` + results.map(resultHtml).join("")
      : "<p>Type in the search box above.</p>";
  });
}

// ---------- scratchpad: notes while reading, kept in this browser --------------------------------
// A small live-Markdown editor: the text is plain Markdown (stored in localStorage, so it survives page
// loads, in-page navigation and browser restarts, and stays in sync between tabs; nothing leaves the
// browser). It is re-rendered with padmd.js on every change, so quotes look like quotes and [[links]]
// like links, while the Markdown characters stay visible (faded). Ctrl/Cmd+click opens a link.
const scratchpad = (() => {
  const pad = $("#pad"), editor = $("#pad-text"), toggleBtn = $("#pad-toggle"), status = $("#pad-status");
  const TEXT = "garden-scratchpad", DOCKED = "garden-scratchpad-docked";
  const wideScreen = matchMedia("(min-width: 1340px)");
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
  };
  let text = store.get(TEXT) ?? "";
  let drawerOpen = false, saveTimer = 0, statusTimer = 0, lastSelection = null, lastCaret = null;
  const undo = [], redo = [];
  let lastTyping = 0;

  // ---- text <-> DOM ----
  function readText(root) {                       // the same rules renderLines() writes by
    const lines = [];
    let cur = null;
    const open = () => { if (cur === null) cur = ""; };
    const close = () => { if (cur !== null) { lines.push(cur); cur = null; } };
    (function walk(node) {
      for (const c of node.childNodes) {
        if (c.nodeType === 3) { open(); cur += c.data; }
        else if (c.nodeName === "BR") { if (c.nextSibling) { open(); close(); } else open(); }
        else if (/^(DIV|P|LI|H[1-6]|BLOCKQUOTE|PRE)$/.test(c.nodeName)) { close(); open(); walk(c); close(); }
        else if (c.nodeType === 1) walk(c);
      }
    })(root);
    close();
    return lines.join("\n");
  }
  function offsets() {
    const sel = document.getSelection();
    if (!sel || !sel.rangeCount || !editor.contains(sel.anchorNode)) return null;
    const r = sel.getRangeAt(0);
    const upTo = (node, off) => {
      const pre = document.createRange();
      pre.selectNodeContents(editor);
      pre.setEnd(node, off);
      return readText(pre.cloneContents()).length;
    };
    const start = upTo(r.startContainer, r.startOffset);
    return { start, end: r.collapsed ? start : upTo(r.endContainer, r.endOffset) };
  }
  function pointAt(offset) {
    const lines = editor.children;
    let rem = Math.max(0, offset);
    for (let i = 0; i < lines.length; i++) {
      const len = lines[i].textContent.length;
      if (rem <= len || i === lines.length - 1) {
        const walker = document.createTreeWalker(lines[i], NodeFilter.SHOW_TEXT);
        let n;
        rem = Math.min(rem, len);
        while ((n = walker.nextNode())) {
          if (rem <= n.data.length) return [n, rem];
          rem -= n.data.length;
        }
        return [lines[i], 0];
      }
      rem -= len + 1;
    }
    return [editor, 0];
  }
  function select(start, end = start) {
    const sel = document.getSelection();
    const r = document.createRange();
    r.setStart(...pointAt(start));
    r.setEnd(...pointAt(end));
    sel.removeAllRanges();
    sel.addRange(r);
    lastCaret = { start, end };
  }
  function render() {
    editor.innerHTML = renderLines(text);
    editor.classList.toggle("is-empty", text === "");
    resolveLinks();
  }
  // The line(s) holding the caret or selection show their Markdown symbols; all others are rendered.
  const lineOf = (offset) => text.slice(0, offset).split("\n").length - 1;
  function activate(range) {
    const lines = editor.children;
    const from = range && document.activeElement === editor ? lineOf(range.start) : -1;
    const to = range && document.activeElement === editor ? lineOf(range.end) : -2;
    for (let i = 0; i < lines.length; i++) lines[i].classList.toggle("is-active", i >= from && i <= to);
  }

  // ---- links: resolve [[names]] against the site's notes ----
  let names = null;
  function resolveLinks() {
    if (!editor.querySelector(".md-link")) return;
    (names ? Promise.resolve(names) : Promise.resolve().then(loadIndex).then((list) => {   // after start-up: the search code is defined below
      names = new Map();
      for (const d of list) for (const k of [d.n, d.t, d.s, ...(d.a || [])]) if (k && !names.has(k.toLowerCase())) names.set(k.toLowerCase(), d);
      return names;
    })).then((map) => {
      for (const el of editor.querySelectorAll(".md-link")) {
        const hit = map.get(el.dataset.target.toLowerCase());
        el.classList.toggle("md-missing", !hit);
        el.title = hit ? `${hit.t} (Ctrl+click to open)` : "No note with this name";
      }
    }).catch(() => {});
    for (const el of editor.querySelectorAll(".md-ext")) el.title = `${el.dataset.href} (Ctrl+click to open)`;
  }
  editor.addEventListener("click", (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    const link = e.target.closest(".md-link, .md-ext");
    if (!link) return;
    e.preventDefault();
    if (link.classList.contains("md-ext")) {
      const href = link.dataset.href;
      if (/^https?:\/\//i.test(href)) window.open(href, "_blank", "noopener,noreferrer");
      return;
    }
    const hit = names && names.get(link.dataset.target.toLowerCase());
    if (hit) go(hit.s);
  });
  const modKey = (e) => editor.classList.toggle("mod-down", e.ctrlKey || e.metaKey);
  addEventListener("keydown", modKey);
  addEventListener("keyup", modKey);
  addEventListener("blur", () => editor.classList.remove("mod-down"));

  // ---- editing ----
  function change(next, caret, { typing = false } = {}) {
    if (next !== text) {
      const now = Date.now();
      if (!(typing && now - lastTyping < 800 && undo.length)) {
        undo.push({ text, caret: lastCaret ? lastCaret.start : text.length });
        if (undo.length > 300) undo.shift();
      }
      lastTyping = typing ? now : 0;
      redo.length = 0;
      text = next;
      scheduleSave();
    }
    render();
    if (document.activeElement === editor) {
      activate({ start: caret, end: caret });
      select(caret);
    } else lastCaret = { start: caret, end: caret };
  }
  function history(from, to) {
    const entry = from.pop();
    if (!entry) return;
    to.push({ text, caret: lastCaret ? lastCaret.start : text.length });
    text = entry.text;
    lastTyping = 0;
    scheduleSave();
    render();
    const caret = Math.min(entry.caret, text.length);
    activate({ start: caret, end: caret });
    select(caret);
  }
  const charBefore = (i) => (i >= 2 && /[\uDC00-\uDFFF]/.test(text[i - 1]) ? i - 2 : i - 1);
  const charAfter = (i) => (/[\uD800-\uDBFF]/.test(text[i] || "") ? i + 2 : i + 1);
  const wordBefore = (i) => { const m = /(\w+\W*|\W+)$/u.exec(text.slice(0, i)); return m ? i - m[0].length : 0; };
  const wordAfter = (i) => { const m = /^(\W*\w+|\W+)/u.exec(text.slice(i)); return m ? i + m[0].length : text.length; };
  const lineStart = (i) => text.lastIndexOf("\n", i - 1) + 1;
  const lineEnd = (i) => { const j = text.indexOf("\n", i); return j === -1 ? text.length : j; };

  editor.addEventListener("beforeinput", (e) => {
    const type = e.inputType;
    if (type === "insertCompositionText") return;          // IME: let the browser compose, re-read afterwards
    const sel = offsets() || { start: text.length, end: text.length };
    let { start, end } = sel;
    e.preventDefault();
    const put = (s, a = start, b = end, typing = false) => change(text.slice(0, a) + s + text.slice(b), a + s.length, { typing });
    switch (type) {
      case "insertText":
      case "insertReplacementText": {
        const data = e.data ?? (e.dataTransfer && e.dataTransfer.getData("text/plain")) ?? "";
        return put(data, start, end, type === "insertText" && start === end && data.length === 1);
      }
      case "insertParagraph":
      case "insertLineBreak": {
        const next = continuation(text.slice(lineStart(start), start));
        if (next.endList && start === end) return change(text.slice(0, lineStart(start)) + text.slice(start), lineStart(start));
        return put(next.insert || "\n");
      }
      case "insertFromPaste":
      case "insertFromDrop":
      case "insertFromYank":
        return put(((e.dataTransfer && e.dataTransfer.getData("text/plain")) || "").replace(/\r\n?/g, "\n"));
      case "deleteContentBackward":
        if (start !== end) return put("");
        return start > 0 ? put("", charBefore(start), end, true) : undefined;
      case "deleteContentForward":
        if (start !== end) return put("");
        return end < text.length ? put("", start, charAfter(end), true) : undefined;
      case "deleteWordBackward": return put("", start === end ? wordBefore(start) : start, end);
      case "deleteWordForward": return put("", start, start === end ? wordAfter(end) : end);
      case "deleteSoftLineBackward":
      case "deleteHardLineBackward": return put("", start === end ? lineStart(start) : start, end);
      case "deleteSoftLineForward":
      case "deleteHardLineForward": return put("", start, start === end ? lineEnd(end) : end);
      case "deleteByCut":
      case "deleteByDrag":
      case "deleteContent": return put("");
      case "historyUndo": return history(undo, redo);
      case "historyRedo": return history(redo, undo);
      case "formatBold": return put(`**${text.slice(start, end)}**`);
      case "formatItalic": return put(`*${text.slice(start, end)}*`);
      default: return undefined;                          // anything else would break the one-div-per-line structure
    }
  });
  editor.addEventListener("compositionend", () => {
    const caret = offsets();
    change(readText(editor), caret ? caret.start : text.length);
  });
  editor.addEventListener("keydown", (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.altKey && e.key.toLowerCase() === "z") {
      e.preventDefault();
      history(e.shiftKey ? redo : undo, e.shiftKey ? undo : redo);
    } else if (mod && !e.altKey && e.key.toLowerCase() === "y") {
      e.preventDefault();
      history(redo, undo);
    }
  });
  for (const kind of ["copy", "cut"]) {
    editor.addEventListener(kind, (e) => {
      const sel = offsets();
      if (!sel || sel.start === sel.end) return;
      e.preventDefault();
      e.clipboardData.setData("text/plain", text.slice(sel.start, sel.end));   // copy the Markdown, not the styling
      if (kind === "cut") change(text.slice(0, sel.start) + text.slice(sel.end), sel.start);
    });
  }
  document.addEventListener("selectionchange", () => {
    const inEditor = offsets();
    activate(inEditor);
    if (inEditor) { lastCaret = inEditor; return; }
    const sel = document.getSelection();
    const article = contentEl();
    if (sel && !sel.isCollapsed && article && article.contains(sel.anchorNode) && sel.toString().trim()) {
      lastSelection = { text: sel.toString().trim(), name: noteName() };
    }
  });

  // ---- saving, status ----
  function say(msg, warn = false, revert = true) {
    clearTimeout(statusTimer);
    status.textContent = msg;
    status.classList.toggle("warn", warn);
    if (revert && !warn) statusTimer = setTimeout(() => { status.textContent = "Saved"; }, 1800);
  }
  let dirty = false;
  function save() {
    clearTimeout(saveTimer);
    dirty = false;
    if (store.set(TEXT, text)) say("Saved", false, false);
    else say("Not saved: this browser blocks storage", true);
  }
  function scheduleSave() {
    dirty = true;
    say("Saving…", false, false);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 300);
  }
  addEventListener("pagehide", () => { if (dirty) save(); });   // only unsaved edits; never overwrite another tab's text
  addEventListener("storage", (e) => {
    if (e.key === TEXT && document.activeElement !== editor && !dirty) {
      text = e.newValue ?? "";
      render();
    }
    if (e.key === DOCKED) layout();
  });

  // ---- showing and hiding ----
  function layout() {
    const docked = wideScreen.matches;
    const visible = docked ? store.get(DOCKED) === "1" : drawerOpen;
    pad.hidden = !visible;
    pad.classList.toggle("drawer", !docked);
    document.body.classList.toggle("pad-docked", docked && visible);
    toggleBtn.setAttribute("aria-expanded", String(visible));
  }
  function focusEditor() {
    editor.focus({ preventScroll: true });
    const caret = lastCaret ? Math.min(lastCaret.start, text.length) : text.length;
    activate({ start: caret, end: caret });
    select(caret);
  }
  editor.addEventListener("blur", () => activate(null));
  function setOpen(open, focus = false) {
    if (wideScreen.matches) store.set(DOCKED, open ? "1" : "0");
    else drawerOpen = open;
    layout();
    if (open && !wideScreen.matches && animate()) {
      pad.animate([{ transform: "translateX(40px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 220, easing: "cubic-bezier(.2,.7,.2,1)" });
    }
    if (open && focus) focusEditor();
    if (!open && pad.contains(document.activeElement)) toggleBtn.focus();
  }

  // ---- buttons ----
  function noteName() {
    const a = contentEl();
    return a && a.matches("article.note") ? a.dataset.name || $("h1", a)?.textContent : null;
  }
  function insert(snippet, block = false) {
    const at = lastCaret || { start: text.length, end: text.length };
    let before = text.slice(0, at.start);
    const after = text.slice(at.end);
    if (block) {
      if (before && !before.endsWith("\n\n")) before += before.endsWith("\n") ? "\n" : "\n\n";
      if (after && !after.startsWith("\n")) snippet += "\n";
    } else if (before && !/\s$/.test(before)) {
      snippet = " " + snippet;
    }
    editor.focus({ preventScroll: true });
    change(before + snippet + after, before.length + snippet.length);
    select(before.length + snippet.length);
  }
  function sync() {
    $("#pad-link").disabled = !noteName();
  }
  toggleBtn.addEventListener("click", () => setOpen(pad.hidden, true));
  $("#pad-close").addEventListener("click", () => setOpen(false));
  $("#pad-link").addEventListener("click", () => { const n = noteName(); if (n) insert(`[[${n}]]`); });
  $("#pad-quote").addEventListener("click", () => {
    if (!lastSelection) return say("Select some text in the note first");
    const quoted = lastSelection.text.split(/\n+/).map((l) => `> ${l.trim()}`).join("\n");
    insert(`${quoted}\n> — ${lastSelection.name ? `[[${lastSelection.name}]]` : document.title}`, true);
    lastSelection = null;
  });
  $("#pad-copy").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(text);
      say("Copied");
    } catch {
      say("Copy failed: select the text and press Ctrl+C", true);
    }
  });
  $("#pad-download").addEventListener("click", () => {
    const blob = new Blob([text], { type: "text/markdown" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `scratchpad-${new Date().toISOString().slice(0, 10)}.md`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $("#pad-clear").addEventListener("click", () => {
    if (text && !confirm("Clear the scratchpad? (Ctrl+Z in the scratchpad brings it back.)")) return;
    editor.focus({ preventScroll: true });
    change("", 0);
  });
  wideScreen.addEventListener("change", () => { drawerOpen = false; layout(); });

  render();
  layout();
  sync();
  return {
    sync,
    text: () => text,
    toggle: () => setOpen(pad.hidden, true),
    escape() { if (!wideScreen.matches && drawerOpen) setOpen(false); },
  };
})();

// ---------- theme -----------------------------------------------------------------------------
const themeBtn = $("#theme-toggle");
const systemDark = matchMedia("(prefers-color-scheme: dark)");
const themePick = $("#theme-pick"), themeMenu = $("#theme-menu");
const themeItems = $$("button", themeMenu);
const themeMode = () => root.dataset.theme || (systemDark.matches ? "dark" : "light");
function markTheme() {
  const mode = themeMode();
  const next = `Switch to ${mode === "dark" ? "light" : "dark"}`;
  themeBtn.setAttribute("aria-label", `${next}; down arrow lists all themes`);
  for (const b of themeItems) {
    b.setAttribute("aria-checked", String(b.dataset.setPalette === root.dataset.palette && b.dataset.setMode === mode));
  }
}
function setTheme(palette, mode) {
  root.dataset.palette = palette;
  root.dataset.theme = mode;
  try {
    localStorage.setItem("palette", palette);
    localStorage.setItem("theme", mode);
  } catch { /* storage unavailable */ }
  markTheme();
}
function openThemes(open, { focus = false, returnFocus = false } = {}) {
  clearTimeout(themeTimer);
  themeMenu.hidden = !open;
  themeBtn.setAttribute("aria-expanded", String(open));
  if (open && focus) (themeItems.find((b) => b.getAttribute("aria-checked") === "true") || themeItems[0]).focus();
  else if (!open && returnFocus) themeBtn.focus();
}
// Mouse: hovering lists the themes, clicking switches between the light and dark theme of the same colours.
// Keyboard: Enter switches, the Down arrow opens the list. Touch has no hover, so a tap opens the list.
let themeTimer = 0, themeTouch = false;
themePick.addEventListener("pointerenter", (e) => {
  if (e.pointerType !== "mouse") return;
  clearTimeout(themeTimer);
  themeTimer = setTimeout(() => openThemes(true), 120);
});
themePick.addEventListener("pointerleave", (e) => {
  if (e.pointerType !== "mouse") return;
  clearTimeout(themeTimer);
  themeTimer = setTimeout(() => openThemes(false), 220);
});
themeBtn.addEventListener("pointerdown", (e) => { themeTouch = e.pointerType === "touch"; });
themeBtn.addEventListener("click", () => {
  if (themeTouch) openThemes(themeMenu.hidden);
  else setTheme(root.dataset.palette, themeMode() === "dark" ? "light" : "dark");
  themeTouch = false;
});
themeMenu.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  setTheme(b.dataset.setPalette, b.dataset.setMode);
  openThemes(false, { returnFocus: true });
});
themePick.addEventListener("keydown", (e) => {
  if (themeMenu.hidden) {
    if (e.key === "ArrowDown") { e.preventDefault(); openThemes(true, { focus: true }); }
    return;
  }
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (step) {
    e.preventDefault();
    const at = themeItems.indexOf(document.activeElement);
    if (at < 0) openThemes(true, { focus: true });
    else themeItems[(at + step + themeItems.length) % themeItems.length].focus();
  } else if (e.key === "Escape") {
    e.stopPropagation();
    openThemes(false, { returnFocus: true });
  } else if (e.key === "Tab") openThemes(false);
});
document.addEventListener("pointerdown", (e) => { if (!themePick.contains(e.target)) openThemes(false); });
systemDark.addEventListener("change", markTheme);
markTheme();

// ---------- footnotes in the margin -----------------------------------------------------------
// On wide screens with the scratchpad closed, each footnote sits next to its reference; notes that would
// overlap are pushed down. Anywhere else they stay in the list at the end of the note.
const marginRoom = matchMedia("(min-width: 1340px)");
function placeFootnotes() {
  const article = contentEl();
  const list = article && $(".prose .footnotes", article);
  if (!list) return;
  const inMargin = marginRoom.matches && !document.body.classList.contains("pad-docked");
  list.classList.toggle("in-margin", inMargin);
  let free = 0;
  for (const li of $$("ol > li", list)) {
    const ref = inMargin && document.getElementById(li.id.replace(/^fn/, "fnref"));
    if (!ref) { li.style.top = ""; continue; }
    const top = Math.max(free, ref.getBoundingClientRect().top - article.getBoundingClientRect().top);
    li.style.top = `${Math.round(top)}px`;
    free = top + li.offsetHeight + 14;
  }
}
new ResizeObserver(placeFootnotes).observe(main);            // window size, fonts and images
new MutationObserver(placeFootnotes).observe(main, { childList: true });                              // another note
new MutationObserver(placeFootnotes).observe(document.body, { attributeFilter: ["class"] });          // scratchpad
new MutationObserver(placeFootnotes).observe(root, { attributeFilter: ["data-palette"] });            // other fonts
placeFootnotes();

// ---------- start -----------------------------------------------------------------------------
(async function start() {
  const params = new URLSearchParams(location.search);
  // Drop unknown notes first, then cap, so a stale entry does not cost a slot.
  const wantedTrail = T.parse(params.get("trail"), state.current, 32);
  const data = await Promise.all(wantedTrail.map((s) => noteData(s).catch(() => null)));
  state.trail = wantedTrail.filter((s, i) => data[i]).slice(0, CAP);
  state.trail.forEach((s) => known.set(s, data[wantedTrail.indexOf(s)]));
  if (state.current) {
    noteData(state.current).then((d) => known.set(d.slug, d)).catch(() => {});
    const clean = T.href(location.pathname, state.trail, location.hash);
    history.replaceState({ garden: 1, state, hash: location.hash }, "", clean);
  } else {
    history.replaceState({ garden: 1, state: { current: null, trail: state.trail }, page: true }, "", location.href);
  }
  renderTrail(false);
  markCurrent();
  reading.reset();
  root.classList.add("ready");
})();
