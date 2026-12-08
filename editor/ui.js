// UI kit: DOM helper, icons and flat inspector controls (Zed-like).

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "class") el.className = v;
    else if (k === "style") el.style.cssText = v;
    else if (k === "value") el.value = v;
    else if (k === "checked") el.checked = !!v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat(Infinity)) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

// ------------------------------------------------------------------ icons (16×16, stroke)
const I = {
  keyboard: '<rect x="1" y="3.5" width="14" height="9" rx="1.5"/><path d="M3.5 6h1m2 0h1m2 0h1m1.5 0h.5M3.5 8.5h1m2 0h1m2 0h1m1.5 0h.5M5.5 10.5h5"/>',
  play: '<path d="M4.5 3l8.5 5-8.5 5z" fill="currentColor" stroke="none"/>',
  save: '<path d="M2.5 2.5h8.5l2.5 2.5v8.5h-11z"/><path d="M5 2.5v3.5h5v-3.5M5 13.5v-4h6v4"/>',
  gear: '<circle cx="8" cy="8" r="2.2"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4"/>',
  download: '<path d="M8 2v8M4.5 6.5L8 10l3.5-3.5M2.5 13.5h11"/>',
  search: '<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14"/>',
  plus: '<path d="M8 3v10M3 8h10"/>',
  x: '<path d="M4 4l8 8M12 4l-8 8"/>',
  chevR: '<path d="M6 4l4 4-4 4"/>',
  chevD: '<path d="M4 6l4 4 4-4"/>',
  eye: '<path d="M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/>',
  eyeOff: '<path d="M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z"/><path d="M2 2l12 12"/>',
  lock: '<path d="M3.5 7h9v7h-9z"/><path d="M5.5 7V5a2.5 2.5 0 015 0v2"/>',
  unlock: '<path d="M3.5 7h9v7h-9z"/><path d="M5.5 7V5a2.5 2.5 0 014.8-1"/>',
  layers: '<path d="M8 2l6 3-6 3-6-3z"/><path d="M2 8l6 3 6-3M2 11l6 3 6-3"/>',
  scene: '<path d="M2 3h12v10H2zM2 6h12"/>',
  box: '<path d="M8 1.8l5.5 3v6.4L8 14.2l-5.5-3V4.8z"/><path d="M2.5 4.8L8 8l5.5-3.2M8 8v6.2"/>',
  type: '<path d="M3 3.5h10M8 3.5V13M6 13h4"/>',
  tileRect: '<rect x="2" y="3" width="12" height="10" fill="currentColor" fill-opacity=".28"/><path d="M2 3h12v10H2z"/>',
  grid: '<path d="M2 2h12v12H2zM6 2v12M10 2v12M2 6h12M2 10h12"/>',
  tiles: '<path d="M2 2h5v5H2zM9 2h5v5H9zM2 9h5v5H2zM9 9h5v5H9z"/>',
  sparkle: '<path d="M8 1.5v4M8 10.5v4M1.5 8h4M10.5 8h4M3.8 3.8l2 2M10.2 10.2l2 2M3.8 12.2l2-2M10.2 5.8l2-2"/>',
  image: '<path d="M2 3h12v10H2z"/><circle cx="6" cy="6.5" r="1.2"/><path d="M2 12l4-4 3 3 2-2 3 3"/>',
  music: '<path d="M6 12V3l7-1.5v9"/><circle cx="4.5" cy="12" r="1.5"/><circle cx="11.5" cy="10.5" r="1.5"/>',
  code: '<path d="M5.5 4.5L2 8l3.5 3.5M10.5 4.5L14 8l-3.5 3.5"/>',
  font: '<path d="M2.5 13L6 3.5 9.5 13M3.8 9.8h4.4M11 13V8.5M11 8.5c0-1 .7-1.5 1.5-1.5s1.5.5 1.5 1.5V13M11 11h3"/>',
  folder: '<path d="M2 3.5h4l1.5 1.5H14V13H2z"/>',
  panelL: '<path d="M2 2.5h12v11H2zM6 2.5v11"/>',
  panelR: '<path d="M2 2.5h12v11H2zM10 2.5v11"/>',
  panelB: '<path d="M2 2.5h12v11H2zM2 10h12"/>',
  terminal: '<path d="M2 2.5h12v11H2z"/><path d="M4.5 6l2 2-2 2M8 10.5h3.5"/>',
  magnet: '<path d="M3 2.5v5.5a5 5 0 0010 0V2.5h-3V8a2 2 0 01-4 0V2.5zM3 5h3M10 5h3"/>',
  undo: '<path d="M5 3L2 6l3 3"/><path d="M2 6h7a3.5 3.5 0 010 7H6"/>',
  redo: '<path d="M11 3l3 3-3 3"/><path d="M14 6H7a3.5 3.5 0 000 7h3"/>',
  fit: '<path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4"/>',
  trash: '<path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4"/>',
  copy: '<path d="M5 5h9v9H5z"/><path d="M11 5V2H2v9h3"/>',
  cursor: '<path d="M3 2l10 5.5-4.3 1.2L6.8 13z"/>',
  brush: '<path d="M14 2L8 8"/><path d="M8.5 9.5c-.5 2.5-3 4-6 3.5 1-1 .8-3.5 3-4.7z"/>',
  eraser: '<path d="M9 2.5l4.5 4.5-6 6H4l-2-2z"/><path d="M5.5 6l4.5 4.5M7.5 13.5H14"/>',
  addBox: '<path d="M2 2h12v12H2z"/><path d="M8 5v6M5 8h6"/>',
  alL: '<path d="M2 2v12M5 5h8M5 10h5"/>',
  alCH: '<path d="M8 2v12M4 5h8M5.5 10h5"/>',
  alR: '<path d="M14 2v12M3 5h8M6 10h5"/>',
  alT: '<path d="M2 2h12M5 5v8M10 5v5"/>',
  alCV: '<path d="M2 8h12M5 4v8M10 5.5v5"/>',
  alB: '<path d="M2 14h12M5 3v8M10 6v5"/>',
  distH: '<path d="M2 2v12M14 2v12M6.5 5v6M9.5 5v6"/>',
  distV: '<path d="M2 2h12M2 14h12M5 6.5h6M5 9.5h6"/>',
  dots: '<circle cx="3.5" cy="8" r=".9" fill="currentColor"/><circle cx="8" cy="8" r=".9" fill="currentColor"/><circle cx="12.5" cy="8" r=".9" fill="currentColor"/>',
  target: '<circle cx="8" cy="8" r="5"/><path d="M8 1v3M8 12v3M1 8h3M12 8h3"/>',
  up: '<path d="M8 13V3M4 7l4-4 4 4"/>',
  down: '<path d="M8 3v10M4 9l4 4 4-4"/>',
  open: '<path d="M9 2h5v5M14 2L7.5 8.5M12 9.5V14H2V4h4.5"/>',
  edit: '<path d="M10.5 2.5l3 3-8 8H2.5v-3z"/>',
  check: '<path d="M3 8.5l3 3 7-7"/>',
  zoomIn: '<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14M5 7h4M7 5v4"/>',
  zoomOut: '<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5L14 14M5 7h4"/>',
  bolt: '<path d="M9 1.5L3.5 9h4L7 14.5 12.5 7h-4z"/>',
  warn: '<path d="M8 2l6.5 11.5h-13z"/><path d="M8 6.5v3M8 11.5v.1"/>',
  err: '<circle cx="8" cy="8" r="6"/><path d="M5.5 5.5l5 5M10.5 5.5l-5 5"/>',
  bone: '<circle cx="3.5" cy="3.5" r="1.8"/><circle cx="12.5" cy="12.5" r="1.8"/><path d="M4.8 4.8l6.4 6.4"/>',
  list: '<path d="M5 4h9M5 8h9M5 12h9M2 4h.1M2 8h.1M2 12h.1"/>',
};
const NS = "http://www.w3.org/2000/svg";
export function icon(name, size = 16) {
  const s = document.createElementNS(NS, "svg");
  s.setAttribute("viewBox", "0 0 16 16");
  s.setAttribute("width", size);
  s.setAttribute("height", size);
  s.setAttribute("fill", "none");
  s.setAttribute("stroke", "currentColor");
  s.setAttribute("stroke-width", "1.3");
  s.setAttribute("stroke-linecap", "round");
  s.setAttribute("stroke-linejoin", "round");
  s.classList.add("i");
  s.innerHTML = I[name] || I.box;
  return s;
}
export const KIND_ICON = { sprite: "box", text: "type", tiled: "grid", tilemap: "tiles", particles: "sparkle", skeleton: "bone" };

/** Ghost icon button */
export function ibtn(name, title, onclick, opts = {}) {
  return h("button", { class: "ibtn" + (opts.on ? " on" : "") + (opts.cls ? " " + opts.cls : ""), title, onclick, ...(opts.attrs || {}) }, icon(name, opts.size || 16), opts.label ? h("span", {}, opts.label) : null);
}
/** Text button (optionally with icon) */
export function btn(label, onclick, opts = {}) {
  return h("button", { class: "btn" + (opts.cls ? " " + opts.cls : ""), title: opts.title, onclick }, opts.icon ? icon(opts.icon, 14) : null, label);
}
export function kbd(t) { return h("kbd", {}, t); }

// ------------------------------------------------------------------ inspector controls
const fmt = (v, p = 2) => {
  if (v === undefined || v === null || Number.isNaN(v)) return "";
  const k = 10 ** p;
  return String(Math.round(v * k) / k);
};
function evalNum(s) {
  s = String(s).trim().replace(",", ".");
  if (s === "") return NaN;
  if (!/^[\d\s.+\-*/()]+$/.test(s)) return NaN;
  try { return Number(Function(`"use strict";return (${s})`)()); } catch { return NaN; }
}

/**
 * Number field with a scrubbable label: drag the label horizontally to change.
 * Supports simple math ("32*4"). mixed=true shows "—" (multi-selection).
 */
export function num({ label, value, step = 1, min, max, mixed, onInput, onCommit, title, precision = 2, suffix }) {
  const clampV = (v) => { if (min !== undefined) v = Math.max(min, v); if (max !== undefined) v = Math.min(max, v); return v; };
  const inp = h("input", { class: "num-i", type: "text", spellcheck: "false", value: mixed ? "" : fmt(value, precision), placeholder: mixed ? "—" : "" });
  let cur = value;
  const commit = () => {
    const v = evalNum(inp.value);
    if (Number.isNaN(v)) { inp.value = mixed ? "" : fmt(cur, precision); return; }
    cur = clampV(v);
    inp.value = fmt(cur, precision);
    mixed = false;
    onCommit?.(cur);
  };
  inp.addEventListener("change", commit);
  inp.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { inp.blur(); }
    else if (e.key === "Escape") { inp.value = mixed ? "" : fmt(cur, precision); inp.blur(); }
    else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const base = Number.isNaN(evalNum(inp.value)) ? (cur || 0) : evalNum(inp.value);
      cur = clampV(base + (e.key === "ArrowUp" ? 1 : -1) * step * (e.shiftKey ? 10 : 1));
      inp.value = fmt(cur, precision); mixed = false;
      onCommit?.(cur);
    }
  });
  const kids = [];
  if (label !== undefined) {
    const lab = h("span", { class: "num-l", title: (title ? title + "\n" : "") + "Тяните влево/вправо, чтобы изменить (Shift ×10, Alt ×0.1)" }, label);
    lab.addEventListener("mousedown", (e) => {
      e.preventDefault();
      const x0 = e.clientX, v0 = mixed ? 0 : (cur ?? 0);
      let moved = false;
      document.body.classList.add("scrubbing");
      const mv = (ev) => {
        const dx = ev.clientX - x0;
        if (Math.abs(dx) < 2 && !moved) return;
        moved = true;
        const k = ev.shiftKey ? 10 : ev.altKey ? 0.1 : 1;
        cur = clampV(v0 + Math.round(dx / 2) * step * k);
        inp.value = fmt(cur, precision); mixed = false;
        onInput?.(cur);
      };
      const up = () => {
        removeEventListener("mousemove", mv); removeEventListener("mouseup", up);
        document.body.classList.remove("scrubbing");
        if (moved) onCommit?.(cur); else { inp.focus(); inp.select(); }
      };
      addEventListener("mousemove", mv); addEventListener("mouseup", up);
    });
    kids.push(lab);
  }
  kids.push(inp);
  if (suffix) kids.push(h("span", { class: "num-s" }, suffix));
  return h("div", { class: "num", title }, kids);
}

export function textField(value, onCommit, opts = {}) {
  const i = h(opts.area ? "textarea" : "input", { class: "txt", value: value ?? "", placeholder: opts.placeholder || "", rows: opts.rows, spellcheck: "false" });
  if (opts.onInput) i.addEventListener("input", () => opts.onInput(i.value));
  i.addEventListener("change", () => onCommit(i.value));
  if (!opts.area) i.addEventListener("keydown", (e) => { if (e.key === "Enter") i.blur(); });
  return i;
}
export function toggle(checked, onChange, label) {
  const i = h("input", { type: "checkbox", class: "tgl", checked });
  i.addEventListener("change", () => onChange(i.checked));
  return label ? h("label", { class: "tgl-l" }, i, h("span", {}, label)) : i;
}
export function selectField(options, value, onChange) {
  const s = h("select", { class: "sel" }, Object.entries(options).map(([v, t]) => h("option", { value: v, selected: String(value) === String(v) }, t)));
  s.addEventListener("change", () => onChange(s.value));
  return s;
}
export function colorField(value, onChange, onInput) {
  const sw = h("input", { type: "color", class: "swatch", value: value || "#ffffff" });
  const tx = h("input", { class: "txt mono", value: value || "#ffffff", spellcheck: "false" });
  sw.addEventListener("input", () => { tx.value = sw.value; onInput?.(sw.value); });
  sw.addEventListener("change", () => onChange(sw.value));
  tx.addEventListener("change", () => { if (/^#[0-9a-f]{6}$/i.test(tx.value)) { sw.value = tx.value; onChange(tx.value); } else tx.value = sw.value; });
  return h("div", { class: "color" }, sw, tx);
}
/** Property row: label + control(s) */
export function prop(label, ...controls) {
  return h("div", { class: "prop" }, h("div", { class: "prop-l", title: typeof label === "string" ? label : "" }, label), h("div", { class: "prop-c" }, controls));
}
export function seg(options, value, onChange) {
  const el = h("div", { class: "seg" });
  for (const [v, t] of Object.entries(options)) {
    el.append(h("button", { class: String(value) === String(v) ? "on" : "", onclick: () => onChange(v), title: typeof t === "string" ? t : "" }, typeof t === "string" ? t : t));
  }
  return el;
}

/** Collapsible section with uppercase header (state remembered by key) */
export function section(title, opts = {}, ...kids) {
  const key = "iskra:sec:" + (opts.key || title);
  let open = opts.open ?? true;
  try { const v = localStorage.getItem(key); if (v !== null) open = v === "1"; } catch {}
  const body = h("div", { class: "sec-b" }, kids);
  const chev = icon(open ? "chevD" : "chevR", 14);
  const head = h("div", { class: "sec-h", onclick: (e) => {
    if (e.target.closest(".sec-a")) return;
    open = !open;
    try { localStorage.setItem(key, open ? "1" : "0"); } catch {}
    el.classList.toggle("closed", !open);
    chev.innerHTML = open ? I.chevD : I.chevR;
  } }, chev, h("span", { class: "sec-t" }, title), opts.badge !== undefined ? h("span", { class: "badge" }, opts.badge) : null, h("span", { class: "grow" }), h("span", { class: "sec-a" }, opts.actions || []));
  const el = h("div", { class: "sec" + (open ? "" : " closed") }, head, body);
  return el;
}
export function hint(...t) { return h("div", { class: "hint" }, ...t); }
export function empty(t) { return h("div", { class: "empty" }, t); }
