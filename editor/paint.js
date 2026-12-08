// Built-in pixel editor for project images (sprites, sheets, tilesets).
import { frameEditor } from "./animation-paint.js";
import { h, ibtn, btn, num, prop, section, colorField } from "./ui.js";
import { S, api, sharedSave, changed, emit, toast, setProps, setStatus, scheduleTree, createSpriteFromImage, openObject, store, on } from "./app.js";

const PALETTE = [
  "#000000", "#1b1b2f", "#3b3b54", "#5a6478", "#8a909c", "#c2c7d0", "#ffffff",
  "#5c3a21", "#a0663a", "#d99a5b", "#ffcf9e",
  "#ff4d6d", "#ff8a3d", "#ffd23f", "#fff4b0",
  "#3f9a36", "#6bd04f", "#b6f5a0",
  "#1e5bb8", "#4aa8ff", "#9fd8ff",
  "#7a3fbf", "#c77dff", "#ff6fa8",
];
const ZOOMS = [1, 2, 3, 4, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48, 64];
const TOOLS = [
  ["pencil", "brush", "Карандаш (B)"], ["eraser", "eraser", "Ластик (E)"], ["fill", "bolt", "Заливка (G)"],
  ["line", "edit", "Линия (L)"], ["rect", "addBox", "Прямоугольник (R)"], ["pick", "target", "Пипетка (I, или Alt+клик)"],
];
const hex = (r, g, b) => "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
const rgba = (c) => { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255]; };

export function create(el, tab, target) {
  const asset = () => (S.project.assets.images || []).find((a) => a.name === tab.key.slice(6));
  let doc = document.createElement("canvas");
  let dg = doc.getContext("2d", { willReadFrequently: true });
  const st = { tool: "pencil", color: store.get("paintColor", "#ff8a3d"), size: 1, mirror: false, grid: true, filled: false, zoom: 8, ox: 0, oy: 0, fw: 0, fh: 0 };
  const recent = store.get("paintRecent", []);
  const undo = [], redo = [];
  let revision = 0, loaded = false, dirty = false, drag = null, hoverPx = null, spaceDown = false;

  const view = h("canvas", { tabindex: 0 });
  const stage = h("div", { class: "stage" }, view);
  const toolbar = h("div", { class: "toolbar" });
  el.append(toolbar, stage);
  const vg = view.getContext("2d");

  function setDocument(frame) {
    doc = frame;
    dg = doc.getContext("2d", { willReadFrequently: true });
  }
  const preview = h("canvas", { class: "paint-preview" });
  const animation = target && frameEditor(target, preview, {
    select(frame) { setDocument(frame); draw(); updatePreview(); },
    push: remember, touch, draw, preview: updatePreview,
  });
  if (animation) el.append(animation.element);

  // ---------------------------------------------------------------- load
  function load() {
    if (animation) {
      animation.load().then(() => {
        loaded = true;
        fit(); renderToolbar(); renderProps();
      }).catch((e) => toast("Не удалось открыть кадры: " + e.message, true));
      return;
    }
    const a = asset();
    if (!a) return;
    const im = new Image();
    im.onload = () => {
      doc.width = im.naturalWidth; doc.height = im.naturalHeight;
      dg.clearRect(0, 0, doc.width, doc.height);
      dg.drawImage(im, 0, 0);
      loaded = true;
      const an = S.project.objects.flatMap((o) => o.animations || []).find((x) => x.image === a.name && x.frameWidth);
      if (an) { st.fw = an.frameWidth; st.fh = an.frameHeight || an.frameWidth; }
      const tm = S.project.objects.find((o) => o.kind === "tilemap" && o.image === a.name);
      if (tm) { st.fw = tm.tileWidth || 32; st.fh = tm.tileHeight || 32; }
      fit(); renderToolbar(); renderProps();
    };
    im.onerror = () => toast("Не удалось открыть " + a.file, true);
    im.src = api.url(a.file) + "?t=" + Date.now();
  }

  // ---------------------------------------------------------------- history
  const snap = () => animation ? animation.snapshot() : ({ w: doc.width, h: doc.height, data: dg.getImageData(0, 0, doc.width, doc.height) });
  function remember() { undo.push(snap()); if (undo.length > 80) undo.shift(); redo.length = 0; renderToolbar(); }
  function push() {
    remember();
    if (animation) setDocument(animation.writable());
  }
  function apply(s) {
    if (animation) animation.restore(s);
    else { doc.width = s.w; doc.height = s.h; dg.putImageData(s.data, 0, 0); }
  }
  function doUndo() { if (!undo.length) return; redo.push(snap()); apply(undo.pop()); touch(); renderToolbar(); renderProps(); }
  function doRedo() { if (!redo.length) return; undo.push(snap()); apply(redo.pop()); touch(); renderToolbar(); renderProps(); }
  function touch() { revision++; if (!dirty) { dirty = true; emit("tabchange"); renderToolbar(); } animation?.updateTile(); draw(); updatePreview(); }

  // ---------------------------------------------------------------- drawing ops
  function plot(x, y, erase) {
    const s = st.size, o = Math.floor((s - 1) / 2);
    const pts = [[x, y]];
    if (st.mirror) pts.push([doc.width - 1 - x, y]);
    for (const [px, py] of pts) {
      if (erase) dg.clearRect(px - o, py - o, s, s);
      else { dg.fillStyle = st.color; dg.fillRect(px - o, py - o, s, s); }
    }
  }
  function line(x0, y0, x1, y1, fn) {
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      fn(x0, y0);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  function rectShape(x0, y0, x1, y1, fn) {
    const [l, r] = [Math.min(x0, x1), Math.max(x0, x1)], [t, b] = [Math.min(y0, y1), Math.max(y0, y1)];
    for (let y = t; y <= b; y++) for (let x = l; x <= r; x++) if (st.filled || x === l || x === r || y === t || y === b) fn(x, y);
  }
  function flood(x, y, erase) {
    const W = doc.width, H = doc.height;
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const id = dg.getImageData(0, 0, W, H), d = id.data;
    const i0 = (y * W + x) * 4, tgt = [d[i0], d[i0 + 1], d[i0 + 2], d[i0 + 3]];
    const rep = erase ? [0, 0, 0, 0] : rgba(st.color);
    if (tgt.every((v, k) => v === rep[k])) return;
    const same = (i) => (tgt[3] === 0 ? d[i + 3] === 0 : d[i] === tgt[0] && d[i + 1] === tgt[1] && d[i + 2] === tgt[2] && d[i + 3] === tgt[3]);
    const stack = [[x, y]];
    while (stack.length) {
      const [cx, cy] = stack.pop();
      if (cx < 0 || cy < 0 || cx >= W || cy >= H) continue;
      const i = (cy * W + cx) * 4;
      if (!same(i)) continue;
      d[i] = rep[0]; d[i + 1] = rep[1]; d[i + 2] = rep[2]; d[i + 3] = rep[3];
      stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
    }
    dg.putImageData(id, 0, 0);
  }
  function pickColor(x, y) {
    if (x < 0 || y < 0 || x >= doc.width || y >= doc.height) return;
    const p = dg.getImageData(x, y, 1, 1).data;
    if (p[3] === 0) return;
    setColor(hex(p[0], p[1], p[2]));
  }
  function setColor(c) {
    st.color = c;
    store.set("paintColor", c);
    const i = recent.indexOf(c);
    if (i >= 0) recent.splice(i, 1);
    recent.unshift(c);
    recent.length = Math.min(recent.length, 12);
    store.set("paintRecent", recent);
    renderProps();
  }
  function resizeDoc(w, hh, anchorCenter) {
    push();
    const old = snap();
    doc.width = w; doc.height = hh;
    const tmp = document.createElement("canvas");
    tmp.width = old.w; tmp.height = old.h;
    tmp.getContext("2d").putImageData(old.data, 0, 0);
    dg.drawImage(tmp, anchorCenter ? Math.floor((w - old.w) / 2) : 0, anchorCenter ? Math.floor((hh - old.h) / 2) : 0);
    touch(); fit(); renderProps();
  }
  function flip(horizontal) {
    push();
    const tmp = document.createElement("canvas");
    tmp.width = doc.width; tmp.height = doc.height;
    tmp.getContext("2d").drawImage(doc, 0, 0);
    dg.clearRect(0, 0, doc.width, doc.height);
    dg.save();
    if (horizontal) { dg.translate(doc.width, 0); dg.scale(-1, 1); } else { dg.translate(0, doc.height); dg.scale(1, -1); }
    dg.drawImage(tmp, 0, 0);
    dg.restore();
    touch();
  }

  // ---------------------------------------------------------------- view
  function fit() {
    const r = stage.getBoundingClientRect();
    if (!r.width || !doc.width) return;
    const k = Math.min((r.width - 60) / doc.width, (r.height - 60) / doc.height);
    st.zoom = ZOOMS.filter((z) => z <= k).pop() || 1;
    st.ox = Math.round((r.width - doc.width * st.zoom) / 2);
    st.oy = Math.round((r.height - doc.height * st.zoom) / 2);
    renderToolbar(); draw();
  }
  function zoomAt(dir, px, py) {
    const r = stage.getBoundingClientRect();
    px ??= r.width / 2; py ??= r.height / 2;
    const i = ZOOMS.indexOf(st.zoom);
    const nz = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, (i < 0 ? 5 : i) + dir))];
    const bx = (px - st.ox) / st.zoom, by = (py - st.oy) / st.zoom;
    st.zoom = nz;
    st.ox = Math.round(px - bx * nz); st.oy = Math.round(py - by * nz);
    renderToolbar(); draw();
  }
  let pending = false;
  function draw() { if (!pending) { pending = true; requestAnimationFrame(render); } }
  function resize() { const r = stage.getBoundingClientRect(), dpr = devicePixelRatio || 1; if (!r.width) return; view.width = r.width * dpr; view.height = r.height * dpr; if (loaded && !st._fitted) { st._fitted = true; fit(); } render(); }
  function render() {
    pending = false;
    if (!el.classList.contains("active")) return;
    const dpr = devicePixelRatio || 1, W = view.width / dpr, H = view.height / dpr, z = st.zoom;
    vg.setTransform(dpr, 0, 0, dpr, 0, 0);
    vg.fillStyle = "#141517"; vg.fillRect(0, 0, W, H);
    if (!loaded) return;
    const dw = doc.width * z, dh = doc.height * z;
    // checkerboard
    const cs = Math.max(4, Math.min(16, z * 2));
    vg.save(); vg.beginPath(); vg.rect(st.ox, st.oy, dw, dh); vg.clip();
    vg.fillStyle = "#2a2b30"; vg.fillRect(st.ox, st.oy, dw, dh);
    vg.fillStyle = "#212226";
    for (let y = 0; y < dh; y += cs) for (let x = ((y / cs) % 2) * cs; x < dw; x += cs * 2) vg.fillRect(st.ox + x, st.oy + y, cs, cs);
    vg.restore();
    vg.imageSmoothingEnabled = false;
    vg.drawImage(doc, st.ox, st.oy, dw, dh);
    const previous = animation?.previous();
    if (previous) {
      vg.globalAlpha = 0.3;
      vg.drawImage(previous, st.ox, st.oy, dw, dh);
      vg.globalAlpha = 1;
    }
    // preview of line / rect
    if (drag && (drag.tool === "line" || drag.tool === "rect") && hoverPx) {
      vg.fillStyle = drag.erase ? "rgba(239,107,115,.6)" : st.color;
      const fn = (x, y) => { const o = Math.floor((st.size - 1) / 2); vg.fillRect(st.ox + (x - o) * z, st.oy + (y - o) * z, st.size * z, st.size * z); if (st.mirror) vg.fillRect(st.ox + (doc.width - 1 - x - o) * z, st.oy + (y - o) * z, st.size * z, st.size * z); };
      if (drag.tool === "line") line(drag.x0, drag.y0, hoverPx.x, hoverPx.y, fn); else rectShape(drag.x0, drag.y0, hoverPx.x, hoverPx.y, fn);
    }
    // pixel grid
    if (st.grid && z >= 6) {
      vg.beginPath();
      for (let x = 0; x <= doc.width; x++) { vg.moveTo(st.ox + x * z + 0.5, st.oy); vg.lineTo(st.ox + x * z + 0.5, st.oy + dh); }
      for (let y = 0; y <= doc.height; y++) { vg.moveTo(st.ox, st.oy + y * z + 0.5); vg.lineTo(st.ox + dw, st.oy + y * z + 0.5); }
      vg.strokeStyle = "rgba(255,255,255,.06)"; vg.lineWidth = 1; vg.stroke();
    }
    // frame grid
    if (st.fw > 0 && st.fh > 0) {
      vg.beginPath();
      for (let x = st.fw; x < doc.width; x += st.fw) { vg.moveTo(st.ox + x * z + 0.5, st.oy); vg.lineTo(st.ox + x * z + 0.5, st.oy + dh); }
      for (let y = st.fh; y < doc.height; y += st.fh) { vg.moveTo(st.ox, st.oy + y * z + 0.5); vg.lineTo(st.ox + dw, st.oy + y * z + 0.5); }
      vg.strokeStyle = "rgba(110,166,255,.55)"; vg.stroke();
    }
    if (st.mirror) { vg.strokeStyle = "rgba(255,138,61,.6)"; vg.setLineDash([4, 4]); vg.beginPath(); vg.moveTo(st.ox + dw / 2 + 0.5, st.oy); vg.lineTo(st.ox + dw / 2 + 0.5, st.oy + dh); vg.stroke(); vg.setLineDash([]); }
    vg.strokeStyle = "rgba(255,255,255,.25)"; vg.strokeRect(st.ox - 0.5, st.oy - 0.5, dw + 1, dh + 1);
    // brush cursor
    if (hoverPx && !spaceDown && st.tool !== "fill" && st.tool !== "pick") {
      const o = Math.floor((st.size - 1) / 2);
      vg.strokeStyle = st.tool === "eraser" ? "#ef6b73" : "#e8ecf2"; vg.lineWidth = 1;
      vg.strokeRect(st.ox + (hoverPx.x - o) * z + 0.5, st.oy + (hoverPx.y - o) * z + 0.5, st.size * z - 1, st.size * z - 1);
    }
    if (S.active === tab) setStatus(`${doc.width}×${doc.height}${hoverPx ? `   ·   ${hoverPx.x}, ${hoverPx.y}` : ""}   ·   ${st.zoom * 100}%${dirty ? "   ·   не сохранено" : ""}`);
  }

  // ---------------------------------------------------------------- input
  const toPx = (e) => { const r = view.getBoundingClientRect(); return { x: Math.floor((e.clientX - r.left - st.ox) / st.zoom), y: Math.floor((e.clientY - r.top - st.oy) / st.zoom), sx: e.clientX - r.left, sy: e.clientY - r.top }; };
  view.addEventListener("contextmenu", (e) => e.preventDefault());
  view.addEventListener("wheel", (e) => { e.preventDefault(); const p = toPx(e); if (e.ctrlKey || Math.abs(e.deltaY) >= 50 || e.deltaMode === 1) zoomAt(e.deltaY < 0 ? 1 : -1, p.sx, p.sy); else { st.ox -= e.deltaX; st.oy -= e.deltaY; draw(); } }, { passive: false });
  view.addEventListener("mouseleave", () => { hoverPx = null; draw(); });
  view.addEventListener("mousedown", (e) => {
    view.focus();
    if (!loaded) return;
    const p = toPx(e);
    if (e.button === 1 || (e.button === 0 && spaceDown)) { drag = { pan: true, sx: p.sx, sy: p.sy, ox: st.ox, oy: st.oy }; e.preventDefault(); return; }
    const erase = e.button === 2 || st.tool === "eraser";
    if (e.altKey || st.tool === "pick") { pickColor(p.x, p.y); return; }
    if (st.tool === "fill") { push(); flood(p.x, p.y, erase); touch(); return; }
    push();
    drag = { tool: st.tool === "eraser" ? "pencil" : st.tool, erase, x0: p.x, y0: p.y, lx: p.x, ly: p.y };
    if (drag.tool === "pencil") { plot(p.x, p.y, erase); touch(); }
  });
  const onMove = (e) => {
    if (!el.isConnected || !el.classList.contains("active")) return;
    const p = toPx(e);
    if (e.target === view || drag) { hoverPx = p.x >= 0 && p.y >= 0 && p.x < doc.width && p.y < doc.height ? { x: p.x, y: p.y } : drag ? { x: p.x, y: p.y } : null; }
    if (drag?.pan) { st.ox = drag.ox + p.sx - drag.sx; st.oy = drag.oy + p.sy - drag.sy; draw(); return; }
    if (drag?.tool === "pencil") { line(drag.lx, drag.ly, p.x, p.y, (x, y) => plot(x, y, drag.erase)); drag.lx = p.x; drag.ly = p.y; touch(); return; }
    draw();
  };
  const onUp = (e) => {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.pan) return;
    const p = toPx(e);
    if (d.tool === "line") { line(d.x0, d.y0, p.x, p.y, (x, y) => plot(x, y, d.erase)); touch(); }
    if (d.tool === "rect") { rectShape(d.x0, d.y0, p.x, p.y, (x, y) => plot(x, y, d.erase)); touch(); }
    if (!d.erase && st.color !== recent[0]) setColor(st.color);
  };
  addEventListener("mousemove", onMove);
  addEventListener("mouseup", onUp);
  const keydown = (e) => {
    if (!el.isConnected || !el.classList.contains("active")) return;
    const t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT")) return;
    if (drag || document.querySelector(".overlay")) return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.code === "Space") { spaceDown = true; view.style.cursor = "grab"; e.preventDefault(); return; }
    if (ctrl && e.code === "KeyZ") { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); return; }
    if (ctrl && e.code === "KeyY") { e.preventDefault(); doRedo(); return; }
    if (ctrl) return;
    const map = { KeyB: "pencil", KeyE: "eraser", KeyG: "fill", KeyL: "line", KeyR: "rect", KeyI: "pick" };
    if (map[e.code]) { st.tool = map[e.code]; renderToolbar(); draw(); }
    else if (e.code === "KeyM") { st.mirror = !st.mirror; renderToolbar(); draw(); }
    else if (e.code === "BracketRight") { st.size = Math.min(16, st.size + 1); renderToolbar(); draw(); }
    else if (e.code === "BracketLeft") { st.size = Math.max(1, st.size - 1); renderToolbar(); draw(); }
    else if (e.key === "Home") fit();
    else if (e.key === "+" || e.key === "=") zoomAt(1);
    else if (e.key === "-") zoomAt(-1);
  };
  const keyup = (e) => { if (e.code === "Space") { spaceDown = false; view.style.cursor = ""; } };
  addEventListener("keydown", keydown);
  addEventListener("keyup", keyup);

  // ---------------------------------------------------------------- UI
  function renderToolbar() {
    toolbar.innerHTML = "";
    toolbar.append(...[
      ...TOOLS.map(([id, ic, t]) => ibtn(ic, t, () => { st.tool = id; renderToolbar(); }, { on: st.tool === id })),
      h("span", { class: "sep" }),
      num({ label: "⌀", value: st.size, min: 1, max: 16, title: "Размер кисти ([ ])", onCommit: (v) => { st.size = Math.round(v); draw(); } }),
      ibtn("distH", "Зеркальное рисование (M)", () => { st.mirror = !st.mirror; renderToolbar(); draw(); }, { on: st.mirror }),
      st.tool === "rect" ? ibtn("tiles", "Залитый прямоугольник", () => { st.filled = !st.filled; renderToolbar(); }, { on: st.filled }) : null,
      ibtn("grid", "Пиксельная сетка", () => { st.grid = !st.grid; renderToolbar(); draw(); }, { on: st.grid }),
      h("span", { class: "sep" }),
      ibtn("undo", "Отменить (Ctrl+Z)", doUndo, { attrs: { disabled: !undo.length || undefined } }),
      ibtn("redo", "Повторить (Ctrl+Y)", doRedo, { attrs: { disabled: !redo.length || undefined } }),
      h("span", { class: "grow" }),
      ibtn("zoomOut", "Отдалить (−)", () => zoomAt(-1)),
      h("span", { class: "zoom", onclick: fit, title: "Вписать (Home)" }, st.zoom * 100 + "%"),
      ibtn("zoomIn", "Приблизить (+)", () => zoomAt(1)),
      h("span", { class: "sep" }),
      btn(dirty ? "Сохранить" : "Сохранено", () => save().catch((e) => toast(e.message, true)), { icon: "save", cls: dirty ? "primary" : "ghost", title: "Ctrl+S" })].filter(Boolean));
    toolbar.querySelectorAll(".num").forEach((n) => (n.style.width = "64px"));
  }

  function updatePreview() {
    const source = animation?.preview() || doc;
    if (!source.width) return;
    const longest = Math.max(source.width, source.height);
    const k = animation ? 76 / longest : Math.max(1, Math.min(4, Math.floor(240 / longest)));
    const w = Math.max(1, Math.round(source.width * k)), height = Math.max(1, Math.round(source.height * k));
    if (preview.width !== w) preview.width = w;
    if (preview.height !== height) preview.height = height;
    const g = preview.getContext("2d");
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, preview.width, preview.height);
    g.drawImage(source, 0, 0, preview.width, preview.height);
  }
  function renderProps() {
    if (S.active !== tab) return;
    const a = asset();
    if (animation && !loaded) { setProps(null); return; }
    if (!animation && !a) { setProps(h("div", { class: "empty" }, "Картинка удалена")); return; }
    const sw = (c) => h("button", { class: "pal-sw" + (c === st.color ? " on" : ""), style: `background:${c}`, title: c, onclick: () => setColor(c) });
    let nw = doc.width, nh = doc.height;
    const users = animation ? [] : S.project.objects.filter((o) => o.image === a.name || (o.animations || []).some((x) => x.image === a.name));
    updatePreview();
    setProps(h("div", {},
      section("Цвет", { key: "p-color" },
        colorField(st.color, (c) => setColor(c), (c) => { st.color = c; }),
        h("div", { class: "pal-grid" }, PALETTE.map(sw)),
        recent.length ? h("div", { class: "pal-grid", style: "margin-top:6px" }, recent.map(sw)) : null),
      section("Холст", { key: "p-canvas" },
        !animation && prop("Размер", num({ label: "W", value: doc.width, min: 1, max: 4096, onCommit: (v) => (nw = Math.round(v)) }), num({ label: "H", value: doc.height, min: 1, max: 4096, onCommit: (v) => (nh = Math.round(v)) })),
        !animation && prop("", h("div", { class: "tool-row" }, btn("Изменить", () => resizeDoc(nw, nh, false), { cls: "ghost", title: "Содержимое остаётся в левом верхнем углу" }), btn("От центра", () => resizeDoc(nw, nh, true), { cls: "ghost" }))),
        !animation && prop("Кадр", num({ label: "W", value: st.fw, min: 0, title: "Сетка кадров/тайлов (0 — нет)", onCommit: (v) => { st.fw = v; draw(); } }), num({ label: "H", value: st.fh, min: 0, onCommit: (v) => { st.fh = v; draw(); } })),
        prop("Отразить", h("div", { class: "tool-row" }, btn("↔", () => flip(true), { cls: "ghost", title: "По горизонтали" }), btn("↕", () => flip(false), { cls: "ghost", title: "По вертикали" }), btn("Очистить", () => { push(); dg.clearRect(0, 0, doc.width, doc.height); touch(); }, { cls: "ghost danger" })))),
      !animation && section("Просмотр", { key: "p-prev" }, h("div", { class: "paint-prev-box" }, preview),
        users.length ? prop("Используют", h("div", { class: "tool-row" }, users.map((o) => btn(o.name, () => openObject(o.name), { cls: "ghost" }))))
          : btn("Создать спрайт из картинки", async () => { try { await save(); } catch (e) { toast(e.message, true); return; } const o = createSpriteFromImage(a.name); o.width = st.fw || doc.width; o.height = st.fh || doc.height; if (st.fw) { o.animations[0].frameWidth = st.fw; o.animations[0].frameHeight = st.fh; } changed(); openObject(o.name); }, { icon: "box", cls: "primary" }))));
  }

  const save = sharedSave(async () => {
    const a = asset();
    if (!dirty) return;
    if ((!a && !animation) || !loaded) throw new Error("Изображение недоступно");
    const sent = revision;
    if (animation) await animation.save();
    else {
      const blob = await new Promise((r) => doc.toBlob(r, "image/png"));
      if (!blob) throw new Error("Не удалось создать PNG");
      await api.put(a.file, blob);
      S.images.delete(a.name);
      if (a.animationSheet) { delete a.animationSheet; changed(); }
      emit("imagewritten", a.name);
    }
    dirty = revision !== sent;
    emit("tabchange"); emit("redraw"); emit("change");
    scheduleTree();
    renderToolbar(); draw();
  });

  const ro = new ResizeObserver(resize);
  ro.observe(stage);
  const offImage = animation && on("imagewritten", (name) => animation.imageWritten(name));
  const offLayout = on("layout", () => { if (el.isConnected) requestAnimationFrame(resize); });
  renderToolbar();
  load();
  return {
    ownsStatus: true,
    ownsProps: true,
    isDirty: () => dirty,
    save,
    onShow() {
      if (animation && loaded && !dirty && animation.stale()) {
        loaded = false;
        undo.length = redo.length = 0;
        load();
      }
      requestAnimationFrame(resize); renderProps();
    },
    onHide() { animation?.hide(); },
    dispose() { animation?.hide(); offImage?.(); offLayout(); ro.disconnect(); removeEventListener("mousemove", onMove); removeEventListener("mouseup", onUp); removeEventListener("keydown", keydown); removeEventListener("keyup", keyup); },
  };
}
