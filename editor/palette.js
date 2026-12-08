// Fuzzy picker overlay (quick open, command palette, "add object" picker).
import { h, icon, kbd } from "./ui.js";

let current = null;
export function closePalette() { current?.close(); }
export const paletteOpen = () => !!current;

function fuzzy(q, s) {
  if (!q) return { score: 0, idx: [] };
  const t = s.toLowerCase();
  let qi = 0, score = 0, prev = -2;
  const idx = [];
  for (let i = 0; i < t.length && qi < q.length; i++) {
    if (t[i] === q[qi]) {
      idx.push(i);
      score += 1;
      if (prev === i - 1) score += 4;
      if (i === 0 || /[\s_\-/.:A-ZА-Я]/.test(s[i - 1]) || (s[i] !== t[i])) score += 3;
      prev = i;
      qi++;
    }
  }
  if (qi < q.length) return null;
  if (t.startsWith(q)) score += 10;
  score -= t.length * 0.02;
  return { score, idx };
}
function highlight(label, idx) {
  if (!idx.length) return label;
  const set = new Set(idx);
  const out = [];
  let buf = "", hl = false;
  for (let i = 0; i < label.length; i++) {
    const m = set.has(i);
    if (m !== hl && buf) { out.push(hl ? h("mark", {}, buf) : buf); buf = ""; }
    hl = m;
    buf += label[i];
  }
  if (buf) out.push(hl ? h("mark", {}, buf) : buf);
  return out;
}

/**
 * openPalette({ placeholder, items: [{label, detail, icon, section, run, keywords}], footer })
 */
export function openPalette({ placeholder = "Поиск…", items, footer, query = "", actionLabel = "открыть" }) {
  closePalette();
  const input = h("input", { placeholder, spellcheck: "false", value: query });
  const list = h("div", { class: "pal-list" });
  const box = h("div", { class: "pal" }, h("div", { class: "pal-in" }, icon("search"), input), list,
    h("div", { class: "pal-foot" }, h("span", {}, kbd("↑↓"), " выбор"), h("span", {}, kbd("Enter"), " " + actionLabel), h("span", {}, kbd("Esc"), " закрыть"), footer ? h("span", { class: "grow", style: "text-align:right" }, footer) : null));
  const ov = h("div", { class: "overlay", onmousedown: (e) => { if (e.target === ov) close(); } }, box);
  let shown = [], sel = 0;
  const all = typeof items === "function" ? items() : items;

  function render() {
    const q = input.value.trim().toLowerCase();
    let res = [];
    for (const it of all) {
      let m = fuzzy(q, it.label);
      if (!m && it.keywords) {
        if (it.keywords.toLowerCase().includes(q)) m = { score: 0, idx: [] };
        else if (fuzzy(q, it.keywords)) m = { score: -1, idx: [] };
      }
      if (m) res.push({ it, m });
    }
    if (q) res.sort((a, b) => b.m.score - a.m.score);
    shown = res.slice(0, 300);
    sel = Math.min(sel, Math.max(0, shown.length - 1));
    list.innerHTML = "";
    let lastSec = null;
    shown.forEach(({ it, m }, i) => {
      if (!q && it.section && it.section !== lastSec) { list.append(h("div", { class: "pal-sec" }, it.section)); lastSec = it.section; }
      const ic = typeof it.icon === "string" ? icon(it.icon) : it.icon ? it.icon() : null;
      list.append(h("div", { class: "pal-item" + (it.description ? " described" : "") + (i === sel ? " on" : ""), onmousemove: () => { if (sel !== i) { sel = i; mark(); } }, onclick: () => pick(i) },
        h("span", { class: "ico" }, ic), h("span", { class: "lab" }, highlight(it.label, m.idx), it.description ? h("small", { class: "pal-description" }, it.description) : null), it.detail ? h("span", { class: "det" }, q && it.section ? `${it.detail} · ${it.section}` : it.detail) : q && it.section ? h("span", { class: "det" }, it.section) : null));
    });
    if (!shown.length) list.append(h("div", { class: "empty" }, "Ничего не найдено"));
  }
  function mark() {
    list.querySelectorAll(".pal-item").forEach((el, i) => el.classList.toggle("on", i === sel));
    list.querySelectorAll(".pal-item")[sel]?.scrollIntoView({ block: "nearest" });
  }
  function pick(i) {
    const r = shown[i];
    if (!r) return;
    close();
    r.it.run?.();
  }
  function close() {
    ov.remove();
    if (current && current.ov === ov) current = null;
  }
  input.addEventListener("input", () => { sel = 0; render(); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(shown.length - 1, sel + 1); mark(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(0, sel - 1); mark(); }
    else if (e.key === "PageDown") { e.preventDefault(); sel = Math.min(shown.length - 1, sel + 10); mark(); }
    else if (e.key === "PageUp") { e.preventDefault(); sel = Math.max(0, sel - 10); mark(); }
    else if (e.key === "Enter") { e.preventDefault(); pick(sel); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
  });
  document.body.append(ov);
  render();
  input.focus();
  input.select();
  current = { ov, close };
  return current;
}
