import { previewLocale, keyField, displayText, translatedField } from "./localization.js";
// Scene editor: canvas, tools (select / stamp / tile brush), outline by layers, inspector.
import { h, icon, ibtn, btn, num, textField, toggle, selectField, colorField, prop, section, hint, seg, KIND_ICON } from "./ui.js";
import { S, countInstances, changed, on, emit, img, objFrame, objDef, sceneDef, setProps, setOutline, setStatus, openObject, ensureSceneScript, ensureObjectScript, toast, menu, menuAt, clone, createSpriteFromImage, uploadFiles, scheduleTree, uniqueName, run, prompt, confirm, thumb, newObject, renameScene, store, showLeft } from "./app.js";
import { openPalette } from "./palette.js";
import { drawSkeletonPose } from "./spine.js";
import { sceneHistory } from "./scene-history.js";
import { jointNames, addJoint, addRagdoll } from "./scene-joints.js";
import { localAnchor, worldAnchor } from "/runtime/joint-anchors.js";
import { remapCopiedRefs, pruneJoints } from "./instance-refs.js";
import { captureTemplate, copyTemplate } from "./scene-templates.js";
import { addRefSlot, commonSection, behaviorsSection, varsSection, kindSection } from "./object.js";
import { KIND_TITLES } from "/runtime/schema.js";

const DEG = Math.PI / 180;
let clipboard = [], clipboardJoints = [], cutScene = null;
export function updateClipboard(update) { clipboard.forEach(update); }

/** Tilemap grid geometry (rectangles or isometric diamonds); the map's box top-left is at (inst.x, inst.y). Same math as TileData in world.rs. */
export function tmGeo(inst, def) {
  const tw = def.tileWidth || 32, th = def.tileHeight || 32, ih = def.tileImageHeight || th, iso = !!def.isometric;
  const cols = inst.tiles?.cols || 1, rows = inst.tiles?.rows || 1;
  const ox = iso ? inst.x + (rows * tw) / 2 : inst.x, oy = inst.y;
  const nRows = iso ? cols + rows - 1 : rows;
  return {
    tw, th, ih, iso, cols, rows, nRows,
    w: iso ? ((cols + rows) * tw) / 2 : cols * tw, h: iso ? ((cols + rows) * th) / 2 : rows * th,
    /** snap step when moving the map */
    stepX: iso ? tw / 2 : tw, stepY: iso ? th / 2 : th,
    toCell(px, py) { if (!iso) return [(px - ox) / tw, (py - oy) / th]; const a = (px - ox) / tw, b = (py - oy) / th; return [a + b, b - a]; },
    cell(px, py) { const [c, r] = this.toCell(px, py); return [Math.floor(c), Math.floor(r)]; },
    inside(c, r) { return c >= 0 && r >= 0 && c < cols && r < rows; },
    toWorld(c, r) { return iso ? [ox + ((c - r) * tw) / 2, oy + ((c + r) * th) / 2] : [ox + c * tw, oy + r * th]; },
    poly(c, r) { return [[c, r], [c + 1, r], [c + 1, r + 1], [c, r + 1]].map(([a, b]) => this.toWorld(a, b)); },
    /** image rect of a cell, bottom-aligned (tall walls stick up): [x, y] */
    imgPos(c, r) { if (iso) { const [x, y] = this.toWorld(c, r); return [x - tw / 2, y + th - ih]; } return [ox + c * tw, oy + (r + 1) * th - ih]; },
    /** draw rows (diagonals c + r on iso maps) crossing world y range */
    rowsIn(y0, y1) {
      const up = Math.max(0, ih - th);
      const a = iso ? Math.floor((y0 - oy - th) / (th / 2)) : Math.floor((y0 - oy) / th);
      const b = iso ? Math.ceil((y1 + up - oy) / (th / 2)) : Math.floor((y1 + up - oy) / th);
      return [Math.max(0, a), Math.min(nRows - 1, b)];
    },
    /** cells [c, r] of draw row k between world x0..x1 */
    rowCells(k, x0, x1) {
      const out = [];
      if (iso) {
        const a = Math.max(0, k - rows + 1, Math.floor(((x0 - ox) / (tw / 2) + k - 1) / 2)), b = Math.min(cols - 1, k, Math.ceil(((x1 - ox) / (tw / 2) + k + 1) / 2));
        for (let c = a; c <= b; c++) out.push([c, k - c]);
      } else {
        const a = Math.max(0, Math.floor((x0 - ox) / tw)), b = Math.min(cols - 1, Math.floor((x1 - ox) / tw));
        for (let c = a; c <= b; c++) out.push([c, k]);
      }
      return out;
    },
    sortY(k) { return iso ? oy + ((k + 1) * th) / 2 : oy + (k + 0.5) * th; },
  };
}
function defOrigin(def) { return def.origin || (def.kind === "sprite" || def.kind === "particles" ? [0.5, 0.5] : def.kind === "skeleton" ? [0.5, 1] : [0, 0]); }
export function instBox(inst) {
  const def = objDef(inst.type) || { width: 32, height: 32, kind: "sprite" };
  let w = inst.width ?? def.width ?? 32, hh = inst.height ?? def.height ?? 32;
  if (def.kind === "tilemap" && inst.tiles) { const G = tmGeo(inst, def); w = G.w; hh = G.h; }
  const [ox, oy] = defOrigin(def);
  return { def, w, h: hh, ox: inst.flipX ? 1 - ox : ox, oy: inst.flipY ? 1 - oy : oy, a: (def.kind === "tilemap" ? 0 : inst.angle || 0) * DEG };
}
function hit(inst, px, py) {
  const b = instBox(inst);
  if (b.def.kind === "tilemap" && inst.tiles) {
    const G = tmGeo(inst, b.def), [c, r] = G.cell(px, py);
    if (!G.inside(c, r)) return false;
    return (inst.tiles.data[r * inst.tiles.cols + c] ?? -1) >= 0;
  }
  const dx = px - inst.x, dy = py - inst.y, c = Math.cos(-b.a), s = Math.sin(-b.a);
  const x = dx * c - dy * s, y = dx * s + dy * c, x0 = -b.ox * b.w, y0 = -b.oy * b.h;
  return x >= x0 && x <= x0 + b.w && y >= y0 && y <= y0 + b.h;
}
function aabb(inst) {
  const b = instBox(inst);
  const x0 = -b.ox * b.w, y0 = -b.oy * b.h, c = Math.cos(b.a), s = Math.sin(b.a);
  const pts = [[x0, y0], [x0 + b.w, y0], [x0 + b.w, y0 + b.h], [x0, y0 + b.h]].map(([x, y]) => [inst.x + x * c - y * s, inst.y + x * s + y * c]);
  return { l: Math.min(...pts.map((p) => p[0])), t: Math.min(...pts.map((p) => p[1])), r: Math.max(...pts.map((p) => p[0])), b: Math.max(...pts.map((p) => p[1])) };
}
/** Collider in world space: {box: [4 pts]} | {circle: [cx, cy, r]} | null */
function collider(inst) {
  const b = instBox(inst), d = b.def;
  if (!d || d.kind === "tilemap") return null;
  const coll = d.collision || (d.kind === "text" || d.kind === "particles" ? "none" : "box");
  if (coll === "none") return null;
  const cs = d.collisionScale ?? 1;
  const x0 = -b.ox * b.w, y0 = -b.oy * b.h;
  const hb = Array.isArray(d.hitbox) ? d.hitbox : [0, 0, 1, 1];
  const fx = inst.flipX ? [1 - hb[2], 1 - hb[0]] : [hb[0], hb[2]], fy = inst.flipY ? [1 - hb[3], 1 - hb[1]] : [hb[1], hb[3]];
  const cx = x0 + b.w * (fx[0] + fx[1]) / 2, cy = y0 + b.h * (fy[0] + fy[1]) / 2, hw = (b.w * (fx[1] - fx[0]) * cs) / 2, hh = (b.h * (fy[1] - fy[0]) * cs) / 2;
  const c = Math.cos(b.a), s = Math.sin(b.a);
  const W = (lx, ly) => [inst.x + lx * c - ly * s, inst.y + lx * s + ly * c];
  if (coll === "circle") { const p = W(cx, cy); return { circle: [p[0], p[1], Math.min(hw, hh)] }; }
  return { box: [W(cx - hw, cy - hh), W(cx + hw, cy - hh), W(cx + hw, cy + hh), W(cx - hw, cy + hh)] };
}
function imagePoints(inst) {
  const b = instBox(inst), d = b.def;
  const kx = b.w / (d.width || 1), ky = b.h / (d.height || 1), c = Math.cos(b.a), s = Math.sin(b.a);
  return Object.entries(d.points || {}).map(([n, p]) => {
    const lx = p[0] * kx * (inst.flipX ? -1 : 1), ly = p[1] * ky * (inst.flipY ? -1 : 1);
    return [n, inst.x + lx * c - ly * s, inst.y + lx * s + ly * c];
  });
}
const isSolid = (d) => (d?.behaviors || []).some((x) => (x.type === "solid" || x.type === "jumpthru") && x.enabled !== false);

function wrapLines(g, text, maxW) {
  const out = [];
  for (const para of String(text).split("\n")) {
    let line = "";
    for (const word of para.split(" ")) {
      const cand = line ? line + " " + word : word;
      if (line && g.measureText(cand).width > maxW) { out.push(line); line = word; } else line = cand;
    }
    out.push(line);
  }
  return out;
}

export function create(el, tab) {
  const sc = () => sceneDef(tab.key.slice(6));
  const view = { x: -40, y: -40, zoom: 1 };
  let sel = new Set();
  let layerIdx = Math.max(0, sc().layers.findIndex((l) => l.name === "Main"));
  const ed = { hidden: new Set(), locked: new Set(), collapsed: new Set() };
  const gridCfg = store.get("grid", { show: true, snap: true, size: 32 });
  const tool = { mode: "select", tile: 0, stamp: null, template: null };
  let jointKind = "revolute", jointStart = null, selectedJoint = null;
  const history = sceneHistory(sc);
  const { snapshot } = history;
  let drag = null, spaceDown = false, mouse = { x: 0, y: 0, sx: 0, sy: 0, in: false }, dirtyDraw = false, outlineFilter = "", lastClicked = null;

  // ---------------------------------------------------------------- DOM
  const canvas = h("canvas", { tabindex: 0 });
  const stageHint = h("div", { class: "stage-hint", style: "display:none" });
  const stage = h("div", { class: "stage" }, canvas, stageHint);
  const toolbar = h("div", { class: "toolbar" });
  el.classList.add("scene-view");
  el.append(toolbar, stage);
  const g = canvas.getContext("2d");
  const saveGrid = () => store.set("grid", gridCfg);

  function setGridSize(size) { gridCfg.size = Math.max(1, size); saveGrid(); draw(); }
  function toggleGrid(key) { gridCfg[key] = !gridCfg[key]; saveGrid(); renderToolbar(); draw(); }

  function renderToolbar() {
    toolbar.innerHTML = "";
    const tm = selectedTilemap();
    const languages = Object.keys(S.project.localization?.translations || {});
    toolbar.append(...[
      ibtn("cursor", "Выделение (V)", () => setMode("select"), { on: tool.mode === "select" }),
      ibtn("addBox", "Добавить объект или шаблон (A)", () => pickObject(), { on: !!(tool.stamp || tool.template), label: tool.stamp || tool.template?.name || "Добавить" }),
      ibtn("bone", "Создать соединение", (e) => menu(e.clientX, e.clientY,
        Object.entries(jointNames).map(([kind, label]) => ({ label, fn: () => {
          jointKind = kind; jointStart = null; select([]); setMode("joint");
        } }))), { label: "Соединение", on: tool.mode === "joint" }),
      tm ? h("span", { class: "sep" }) : null,
      tm ? ibtn("brush", "Кисть тайлов (B)", () => setMode("paint"), { on: tool.mode === "paint" }) : null,
      tm ? ibtn("tileRect", "Заполненный прямоугольник (R)", () => setMode("rect"), { on: tool.mode === "rect" }) : null,
      tm ? ibtn("eraser", "Ластик тайлов (E)", () => setMode("erase"), { on: tool.mode === "erase" }) : null,
      h("span", { class: "sep" }),
      h("div", { class: "scene-grid-controls" },
        ibtn("grid", "Показать сетку", () => toggleGrid("show"), { on: gridCfg.show }),
        ibtn("magnet", "Привязка к сетке (G)", () => toggleGrid("snap"), { on: gridCfg.snap }),
        ibtn("target", "Показать коллайдеры и точки всех объектов (C)", () => toggleGrid("colliders"), { on: gridCfg.colliders }),
        num({ label: "▦", value: gridCfg.size, min: 1, title: "Размер клетки", onInput: (v) => { gridCfg.size = v; draw(); }, onCommit: setGridSize })),
      ibtn("grid", "Сетка и коллайдеры", (e) => menuAt(e.currentTarget, [
        { label: gridCfg.show ? "Скрыть сетку" : "Показать сетку", fn: () => toggleGrid("show") },
        { label: gridCfg.snap ? "Выключить привязку" : "Включить привязку", key: "G", fn: () => toggleGrid("snap") },
        { label: gridCfg.colliders ? "Скрыть коллайдеры" : "Показать коллайдеры", key: "C", fn: () => toggleGrid("colliders") },
        { label: "Размер клетки…", key: String(gridCfg.size), fn: async () => {
          const value = await prompt("Размер клетки", String(gridCfg.size), "Пиксели");
          if (value === null) return;
          const size = Number(value);
          if (!Number.isFinite(size) || size < 1) return toast("Введите размер от 1 пикселя", true);
          setGridSize(size); renderToolbar();
        } },
      ]), { cls: "scene-grid-menu" }),
      h("span", { class: "sep" }),
      ibtn("undo", "Отменить (Ctrl+Z)", doUndo, { attrs: { disabled: !history.canUndo || undefined } }),
      ibtn("redo", "Повторить (Ctrl+Y)", doRedo, { attrs: { disabled: !history.canRedo || undefined } }),
      h("span", { class: "grow" }),
      languages.length ? h("label", { title: "Язык сцены и запуска по F5" }, selectField(Object.fromEntries(languages.map((l) => [l, l])),
        previewLocale(), (l) => { S.previewLocale = l; renderProps(); draw(); })) : null,
      ibtn("zoomOut", "Отдалить", () => zoomAt(1 / 1.25)),
      h("span", { class: "zoom", title: "100%", onclick: () => zoomAt(1 / view.zoom) }, Math.round(view.zoom * 100) + "%"),
      ibtn("zoomIn", "Приблизить", () => zoomAt(1.25)),
      ibtn("fit", "Вся сцена (Home) · выделенное (F)", () => (sel.size ? focusSel() : fit())),
    ].filter(Boolean));
  }
  const tileMode = () => tool.mode === "rect" || tool.mode === "paint" || tool.mode === "erase";
  let pickingRef = null;
  function setMode(m) {
    if (m !== "joint") jointStart = null;
    if (m !== "ref") pickingRef = null;
    if (drag?.kind === "rect") drag = null;
    tool.mode = m;
    if (m !== "stamp") tool.stamp = null;
    if (m !== "template") tool.template = null;
    canvas.style.cursor = ["stamp", "template", "ref", "joint", "ragdoll"].includes(m) || tileMode() ? "crosshair" : "";
    updateHint(); renderToolbar(); renderProps(); draw();
  }
  function updateHint() {
    let t = null;
    if (tool.mode === "ref") t = [h("b", {}, pickingRef.slot), "Выберите цель на сцене · Esc — отменить"];
    else if (tool.mode === "joint") t = [h("b", {}, jointNames[jointKind]), jointStart
      ? (jointStart.world ? "Укажите неподвижную точку на сцене" : "Выберите второе тело · Shift + клик — прикрепить к миру · Esc — отмена")
      : "Укажите точку крепления на первом физическом теле"];
    else if (tool.mode === "ragdoll") t = ["Клик — поставить регдолл · Esc — отмена"];
    else if (tool.mode === "stamp" || tool.template) t = [h("span", {}, "Размещение"), h("b", {}, tool.stamp || tool.template.name), h("span", { class: "muted" }, "клик — поставить · Alt — без сетки · Esc / ПКМ — выход")];
    else if (tool.mode === "rect") t = [h("b", {}, "Прямоугольник"), h("span", { class: "muted" }, `тайл ${tool.tile} · протяните от угла до угла · ПКМ — стереть область · Esc — отменить`)];
    else if (tool.mode === "paint" || tool.mode === "erase") t = [h("b", {}, tool.mode === "paint" ? "Кисть" : "Ластик"), h("span", { class: "muted" }, `тайл ${tool.tile} · ЛКМ — рисовать · ПКМ — стереть · Alt+клик — взять тайл · Esc — выход`)];
    stageHint.style.display = t ? "" : "none";
    stageHint.innerHTML = "";
    if (t) stageHint.append(...t);
  }

  // ---------------------------------------------------------------- helpers
  const layers = () => sc().layers;
  const layerName = () => (layers()[layerIdx] || layers()[0]).name;
  const instLayer = (inst) => inst.layer ?? layers()[0].name;
  const sx = (x) => (x - view.x) * view.zoom, sy = (y) => (y - view.y) * view.zoom;
  const wx = (x) => x / view.zoom + view.x, wy = (y) => y / view.zoom + view.y;
  const snapV = (v, alt) => (gridCfg.snap && !alt ? Math.round(v / gridCfg.size) * gridCfg.size : Math.round(v));
  function restore(action) {
    if (!action()) return;
    sel = new Set();
    selectedJoint = null;
    drag = null;
    setMode("select");
    changed(); renderAll();
  }
  const doUndo = () => restore(history.undo);
  const doRedo = () => restore(history.redo);
  const visible = (i) => !ed.hidden.has(instLayer(i));
  const editable = (i) => visible(i) && !ed.locked.has(instLayer(i));
  function pick(x, y, accept = editable) {
    const order = layers().map((l) => l.name);
    const list = sc().instances.filter(accept).map((inst, k) => [inst, order.indexOf(instLayer(inst)), k]);
    list.sort((a, b) => a[1] - b[1] || a[2] - b[2]);
    for (let i = list.length - 1; i >= 0; i--) if (hit(list[i][0], x, y)) return list[i][0];
    return null;
  }
  const single = () => (sel.size === 1 ? [...sel][0] : null);
  function selectedTilemap() { const s = single(); return s && objDef(s.type)?.kind === "tilemap" ? s : null; }
  function select(set, opts = {}) {
    if (pickingRef) setMode("select");
    selectedJoint = null;
    sel = set instanceof Set ? set : new Set(set);
    if (!selectedTilemap() && tileMode()) tool.mode = "select";
    renderProps(); renderOutline(); renderToolbar(); updateHint(); draw();
    if (opts.reveal) revealInOutline();
  }

  function jointViews() {
    const bodies = new Map(sc().instances.filter((i) => i.refId).map((i) => [i.refId, i]));
    const views = [];
    for (const joint of sc().joints || []) {
      const a = bodies.get(joint.a), b = bodies.get(joint.b);
      if (!a || !visible(a) || (joint.b !== null && (!b || !visible(b)))) continue;
      views.push({ joint, a, b, start: worldAnchor(a, joint.from), end: worldAnchor(b, joint.to) });
    }
    return views;
  }

  function drawJoints() {
    if (!sc().joints?.length && !jointStart) return;
    g.save();
    for (const { joint, start, end } of jointViews()) {
      g.strokeStyle = joint === selectedJoint ? "#fff" : "#efb760";
      g.fillStyle = "#47331c";
      g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(sx(start.x), sy(start.y)); g.lineTo(sx(end.x), sy(end.y)); g.stroke();
      for (const p of [start, end]) {
        g.beginPath(); g.arc(sx(p.x), sy(p.y), 4, 0, Math.PI * 2); g.fill(); g.stroke();
      }
    }
    if (jointStart) {
      g.strokeStyle = "#efb760"; g.setLineDash([4, 3]);
      g.beginPath(); g.moveTo(sx(jointStart.point.x), sy(jointStart.point.y)); g.lineTo(sx(mouse.x), sy(mouse.y)); g.stroke();
    }
    g.restore();
  }

  function pickJoint(x, y) {
    if (!sc().joints?.length) return null;
    const threshold = 6 / view.zoom;
    for (const item of jointViews().reverse()) {
      if (!editable(item.a) || (item.b && !editable(item.b))) continue;
      for (const [key, p] of [["from", item.start], ["to", item.end]]) {
        if (Math.hypot(x - p.x, y - p.y) <= threshold) return { ...item, key };
      }
      const { start, end } = item, dx = end.x - start.x, dy = end.y - start.y;
      const t = ((x - start.x) * dx + (y - start.y) * dy) / (dx * dx + dy * dy);
      if (t > 0 && t < 1 && Math.hypot(x - start.x - t * dx, y - start.y - t * dy) <= threshold) return item;
    }
    return null;
  }

  function placeJoint(x, y, toWorld) {
    const point = { x, y };
    const body = pick(x, y, (i) => editable(i) && objDef(i.type)?.behaviors?.some((b) => b.type === "physics" && b.enabled !== false));
    if (!jointStart) {
      if (!body) return toast("Выберите объект с поведением «Физика»");
      jointStart = { body, point };
      updateHint(); renderProps(); draw(); return;
    }
    if (!toWorld && (!body || body === jointStart.body)) return toast("Выберите другое тело или нажмите Shift для крепления к миру");
    const { body: first, point: start } = jointStart;
    snapshot();
    selectedJoint = addJoint(sc(), jointKind, first, toWorld ? null : body, start, jointKind === "revolute" ? start : point);
    setMode("select");
    changed(); renderAll();
  }

  function deleteJoint() {
    snapshot();
    sc().joints = sc().joints.filter((j) => j !== selectedJoint);
    selectedJoint = null;
    changed(); renderAll();
  }

  // ---------------------------------------------------------------- view
  function draw() { if (!dirtyDraw) { dirtyDraw = true; requestAnimationFrame(render); } }
  function resize() {
    const r = stage.getBoundingClientRect(), dpr = devicePixelRatio || 1;
    if (!r.width) return;
    canvas.width = Math.max(1, r.width * dpr); canvas.height = Math.max(1, r.height * dpr);
    render();
  }
  function fitRect(l, t, r, b, pad = 40) {
    const R = stage.getBoundingClientRect();
    if (!R.width) return;
    view.zoom = Math.min(8, Math.max(0.03, Math.min((R.width - pad * 2) / Math.max(1, r - l), (R.height - pad * 2) / Math.max(1, b - t))));
    view.x = (l + r) / 2 - R.width / 2 / view.zoom;
    view.y = (t + b) / 2 - R.height / 2 / view.zoom;
    renderToolbar(); draw();
  }
  const fit = () => fitRect(0, 0, sc().width || 1280, sc().height || 720);
  function focusSel() {
    if (!sel.size) return fit();
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
    for (const i of sel) { const a = aabb(i); l = Math.min(l, a.l); t = Math.min(t, a.t); r = Math.max(r, a.r); b = Math.max(b, a.b); }
    const pad = Math.max(r - l, b - t) * 0.6 + 40;
    fitRect(l - pad, t - pad, r + pad, b + pad, 20);
  }
  function zoomAt(k, px, py) {
    const R = stage.getBoundingClientRect();
    px ??= R.width / 2; py ??= R.height / 2;
    const bx = wx(px), by = wy(py);
    view.zoom = Math.min(16, Math.max(0.03, view.zoom * k));
    view.x = bx - px / view.zoom; view.y = by - py / view.zoom;
    renderToolbar(); draw();
  }

  // ---------------------------------------------------------------- rendering
  /** Same 3x3 split as the engine (render.rs nine_slice): corners keep their size. */
  function drawNineSlice(g, f, x0, y0, w, h, sl, sc) {
    const [l, t, r, bt] = sl.map((v) => +v || 0);
    const kx = (l + r) * sc > w && l + r > 0 ? w / ((l + r) * sc) : 1, ky = (t + bt) * sc > h && t + bt > 0 ? h / ((t + bt) * sc) : 1;
    const sxs = [f.sx, f.sx + l, f.sx + f.sw - r, f.sx + f.sw], sys = [f.sy, f.sy + t, f.sy + f.sh - bt, f.sy + f.sh];
    const dxs = [x0, x0 + l * sc * kx, x0 + w - r * sc * kx, x0 + w], dys = [y0, y0 + t * sc * ky, y0 + h - bt * sc * ky, y0 + h];
    for (let ry = 0; ry < 3; ry++) for (let cx = 0; cx < 3; cx++) {
      const sw = sxs[cx + 1] - sxs[cx], sh = sys[ry + 1] - sys[ry], dw = dxs[cx + 1] - dxs[cx], dh = dys[ry + 1] - dys[ry];
      if (sw > 0 && sh > 0 && dw > 0 && dh > 0) { try { g.drawImage(f.img, sxs[cx], sys[ry], sw, sh, dxs[cx], dys[ry], dw + 0.02, dh + 0.02); } catch {} }
    }
  }
  /** Tilemap rows k0..k1 (back to front) in world coordinates, culled to the visible area. */
  function drawTileRows(inst, def, f, k0, k1) {
    const G = tmGeo(inst, def), t = inst.tiles;
    const tcols = Math.max(1, Math.floor(f.img.naturalWidth / G.tw));
    const R = stage.getBoundingClientRect(), x0 = wx(0), x1 = wx(R.width);
    for (let k = k0; k <= k1; k++) for (const [c, r] of G.rowCells(k, x0, x1)) {
      const v = t.data[r * t.cols + c];
      if (v === undefined || v < 0) continue;
      const [px, py] = G.imgPos(c, r);
      g.drawImage(f.img, (v % tcols) * G.tw, Math.floor(v / tcols) * G.ih, G.tw, G.ih, px, py, G.tw + 0.03, G.ih + 0.03);
    }
  }
  function drawInst(inst, alpha = 1, row = -1) {
    const b = instBox(inst), def = b.def;
    if (!def) return;
    const [ox, oy] = defOrigin(def);
    const x0 = -ox * b.w, y0 = -oy * b.h;
    g.save();
    g.translate(sx(inst.x), sy(inst.y));
    g.rotate(b.a);
    g.scale(view.zoom * (inst.flipX ? -1 : 1), view.zoom * (inst.flipY ? -1 : 1));
    g.globalAlpha = (inst.opacity ?? 1) * alpha;
    g.imageSmoothingEnabled = !S.project.settings.pixelArt;
    const f = objFrame(def);
    if (def.kind === "sprite") {
      if (f && Array.isArray(def.slice)) drawNineSlice(g, f, x0, y0, b.w, b.h, def.slice, def.sliceScale ?? 1);
      else if (f) { try { g.drawImage(f.img, f.sx, f.sy, f.sw, f.sh, x0, y0, b.w, b.h); } catch {} }
      else if (def.ragdollPart) { g.fillStyle = inst.color || def.color; g.fillRect(x0, y0, b.w, b.h); }
      else { g.fillStyle = def.color && def.color !== "#ffffff" ? def.color : "#4a5263"; g.fillRect(x0, y0, b.w, b.h); g.fillStyle = "#e6e6e6"; g.font = "11px sans-serif"; g.fillText(def.name, x0 + 3, y0 + 13, b.w - 6); }
    } else if (def.kind === "tiled") {
      if (f) { const pat = g.createPattern(f.img, "repeat"); g.translate(x0, y0); g.fillStyle = pat; g.fillRect(0, 0, b.w, b.h); g.translate(-x0, -y0); }
      else { g.fillStyle = "#353a45"; g.fillRect(x0, y0, b.w, b.h); }
    } else if (def.kind === "tilemap") {
      const t = inst.tiles;
      if (f && t) {
        g.translate(-inst.x, -inst.y); // tiles are drawn in world coordinates
        const R = stage.getBoundingClientRect(), G = tmGeo(inst, def);
        const [k0, k1] = row >= 0 ? [row, row] : G.rowsIn(wy(0), wy(R.height));
        drawTileRows(inst, def, f, k0, k1);
        g.translate(inst.x, inst.y);
      }
      if (row < 0 && (sel.has(inst) || !f)) {
        g.strokeStyle = "rgba(255,255,255,.15)"; g.lineWidth = 1 / view.zoom;
        if (def.isometric && t) { const G = tmGeo(inst, def), pts = [G.toWorld(0, 0), G.toWorld(G.cols, 0), G.toWorld(G.cols, G.rows), G.toWorld(0, G.rows)]; g.beginPath(); pts.forEach(([px, py], k) => (k ? g.lineTo(px - inst.x, py - inst.y) : g.moveTo(px - inst.x, py - inst.y))); g.closePath(); g.stroke(); }
        else g.strokeRect(x0, y0, b.w, b.h);
      }
    } else if (def.kind === "text") {
      const size = inst.props?.fontSize ?? def.fontSize ?? 24;
      g.font = `${def.italic ? "italic " : ""}${def.bold ? "bold " : ""}${size}px ${def.font || "sans-serif"}`;
      const key = inst.textKey ?? def.textKey;
      const literal = inst.text ?? def.text ?? "";
      const text = displayText(key, literal);
      const lines = wrapLines(g, text, b.w);
      const lh = size * (def.lineHeight || 1.2), ch = lines.length * lh, align = def.align || "left";
      g.textAlign = align; g.textBaseline = "middle";
      const tx = x0 + (align === "center" ? b.w / 2 : align === "right" ? b.w : 0);
      const ty = y0 + (def.valign === "middle" ? Math.max(0, (b.h - ch) / 2) : def.valign === "bottom" ? Math.max(0, b.h - ch) : 0);
      if (def.outline > 0) { g.lineWidth = def.outline * 2; g.lineJoin = "round"; g.strokeStyle = def.outlineColor || "#000"; lines.forEach((l, i) => g.strokeText(l, tx, ty + (i + 0.5) * lh)); }
      g.fillStyle = def.color || "#fff";
      lines.forEach((l, i) => g.fillText(l, tx, ty + (i + 0.5) * lh));
      g.setLineDash([4 / view.zoom, 3 / view.zoom]); g.strokeStyle = "rgba(255,255,255,.2)"; g.lineWidth = 1 / view.zoom; g.strokeRect(x0, y0, b.w, b.h); g.setLineDash([]);
    } else if (def.kind === "skeleton") {
      g.save();
      g.scale(b.w / (def.width || 1), b.h / (def.height || 1));
      if (!drawSkeletonPose(g, def)) { g.restore(); g.fillStyle = "#3a404c"; g.fillRect(x0, y0, b.w, b.h); }
      else g.restore();
    } else if (def.kind === "particles") {
      const r = Math.max(6, Math.min(b.w, b.h) / 2);
      const grd = g.createRadialGradient(0, 0, 0, 0, 0, r);
      grd.addColorStop(0, def.particles?.colorStart || "#fff"); grd.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = grd; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "rgba(255,255,255,.6)"; g.lineWidth = 1 / view.zoom;
      g.beginPath(); for (let k = 0; k < 8; k++) { const a = (k * Math.PI) / 4; g.moveTo(Math.cos(a) * r * 0.3, Math.sin(a) * r * 0.3); g.lineTo(Math.cos(a) * r * 0.8, Math.sin(a) * r * 0.8); } g.stroke();
    }
    g.restore();
  }

  function render() {
    dirtyDraw = false;
    if (!el.isConnected || !el.classList.contains("active")) return;
    const dpr = devicePixelRatio || 1, W = canvas.width / dpr, H = canvas.height / dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = "#141517"; g.fillRect(0, 0, W, H);
    const s = sc();
    const LW = s.width || 1280, LH = s.height || 720;
    g.fillStyle = s.background || "#000"; g.fillRect(sx(0), sy(0), LW * view.zoom, LH * view.zoom);
    const order = layers().map((l) => l.name);
    const list = s.instances.map((inst, k) => [inst, order.indexOf(instLayer(inst)), k]).filter(([i]) => visible(i));
    list.sort((a, b) => a[1] - b[1] || a[2] - b[2]);
    const vl = wx(0), vt = wy(0), vr = wx(W), vb = wy(H);
    // y-sorted layers: objects by their bottom edge, tilemaps row by row (same order as the game)
    const lays = layers(), items = [];
    for (const [inst, li, k] of list) {
      const def = objDef(inst.type), ysort = !!lays[li]?.ySort;
      if (def?.kind === "tilemap" && inst.tiles) {
        const G = tmGeo(inst, def);
        if (ysort) { const [k0, k1] = G.rowsIn(vt, vb); for (let r = k0; r <= k1; r++) items.push({ inst, li, key: G.sortY(r), k, row: r }); }
        else items.push({ inst, li, key: k, k, row: -1 });
        continue;
      }
      const a = aabb(inst);
      if (a.r < vl || a.l > vr || a.b < vt || a.t > vb) continue;
      items.push({ inst, li, key: ysort ? a.b + (inst.props?.sortOffset ?? def?.sortOffset ?? 0) : k, k, row: -1 });
    }
    items.sort((a, b) => a.li - b.li || a.key - b.key || a.k - b.k || a.row - b.row);
    for (const it of items) drawInst(it.inst, ed.locked.has(instLayer(it.inst)) ? 0.55 : 1, it.row);
    if (gridCfg.show && gridCfg.size * view.zoom >= 6) {
      g.beginPath();
      const gs = gridCfg.size, x0 = Math.max(0, Math.floor(vl / gs) * gs), x1 = Math.min(LW, vr), y0 = Math.max(0, Math.floor(vt / gs) * gs), y1 = Math.min(LH, vb);
      for (let x = x0; x <= x1; x += gs) { g.moveTo(Math.round(sx(x)) + 0.5, sy(Math.max(0, vt))); g.lineTo(Math.round(sx(x)) + 0.5, sy(y1)); }
      for (let y = y0; y <= y1; y += gs) { g.moveTo(sx(Math.max(0, vl)), Math.round(sy(y)) + 0.5); g.lineTo(sx(x1), Math.round(sy(y)) + 0.5); }
      g.strokeStyle = "rgba(255,255,255,.06)"; g.lineWidth = 1; g.stroke();
    }
    g.strokeStyle = "rgba(255,255,255,.28)"; g.lineWidth = 1; g.strokeRect(Math.round(sx(0)) + 0.5, Math.round(sy(0)) + 0.5, Math.round(LW * view.zoom), Math.round(LH * view.zoom));
    const st = S.project.settings;
    g.setLineDash([5, 4]); g.strokeStyle = "rgba(255,138,61,.5)"; g.strokeRect(Math.round(sx(0)) + 0.5, Math.round(sy(0)) + 0.5, Math.round((st.width || 1280) * view.zoom), Math.round((st.height || 720) * view.zoom)); g.setLineDash([]);
    // stamp ghost
    if (tool.template && mouse.in && !drag) {
      const x = snapV(mouse.x, mouse.alt), y = snapV(mouse.y, mouse.alt);
      for (const inst of tool.template.instances) drawInst({ ...inst, x: inst.x + x, y: inst.y + y }, 0.55);
    }
    if (tool.mode === "stamp" && tool.stamp && mouse.in && !drag) {
      const ghost = placement(tool.stamp, mouse.x, mouse.y, mouse.alt);
      if (ghost) { drawInst(ghost, 0.55); const a = aabb(ghost); g.strokeStyle = "#6ea6ff"; g.setLineDash([3, 3]); g.strokeRect(sx(a.l) + 0.5, sy(a.t) + 0.5, (a.r - a.l) * view.zoom, (a.b - a.t) * view.zoom); g.setLineDash([]); }
    }
    drawJoints();
    // selection
    for (const inst of sel) {
      const b = instBox(inst), x0 = -b.ox * b.w, y0 = -b.oy * b.h;
      g.save(); g.translate(sx(inst.x), sy(inst.y)); g.rotate(b.a);
      g.strokeStyle = "#6ea6ff"; g.lineWidth = 1; g.strokeRect(Math.round(x0 * view.zoom) + 0.5, Math.round(y0 * view.zoom) + 0.5, Math.round(b.w * view.zoom), Math.round(b.h * view.zoom));
      g.fillStyle = "#6ea6ff"; g.fillRect(-2, -2, 4, 4);
      g.restore();
    }
    // colliders & image points (all when toggled, always for the selection)
    const overlay = gridCfg.colliders ? list.map((x) => x[0]).filter((i) => { const a = aabb(i); return !(a.r < vl || a.l > vr || a.b < vt || a.t > vb); }) : [...sel];
    for (const inst of overlay) {
      const d = objDef(inst.type);
      const col = collider(inst);
      if (col) {
        const solid = isSolid(d);
        g.strokeStyle = solid ? "#ffd84a" : "#3cf08a"; g.fillStyle = solid ? "rgba(255,216,74,.18)" : "rgba(60,240,138,.18)"; g.lineWidth = 1.5; g.setLineDash(sel.has(inst) ? [5, 3] : []);
        g.beginPath();
        if (col.circle) g.arc(sx(col.circle[0]), sy(col.circle[1]), col.circle[2] * view.zoom, 0, Math.PI * 2);
        else { col.box.forEach(([x, y], k) => (k ? g.lineTo(sx(x), sy(y)) : g.moveTo(sx(x), sy(y)))); g.closePath(); }
        g.fill(); g.stroke(); g.setLineDash([]);
      }
      if (d && (sel.has(inst) || view.zoom >= 0.5)) for (const [n, x, y] of imagePoints(inst)) {
        g.fillStyle = "#ff8a3d"; g.strokeStyle = "#141517"; g.lineWidth = 1.5; g.beginPath(); g.arc(sx(x), sy(y), 4, 0, Math.PI * 2); g.fill(); g.stroke();
        if (sel.has(inst)) { g.font = "bold 11px sans-serif"; g.lineWidth = 3; g.lineJoin = "round"; g.strokeStyle = "#141517"; g.strokeText(n, sx(x) + 7, sy(y) - 6); g.fillStyle = "#ffb072"; g.fillText(n, sx(x) + 7, sy(y) - 6); }
      }
    }
    if (sel.size > 1) {
      let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
      for (const i of sel) { const a = aabb(i); l = Math.min(l, a.l); t = Math.min(t, a.t); r = Math.max(r, a.r); b = Math.max(b, a.b); }
      g.setLineDash([4, 3]); g.strokeStyle = "rgba(110,166,255,.6)"; g.strokeRect(Math.round(sx(l)) - 3.5, Math.round(sy(t)) - 3.5, Math.round((r - l) * view.zoom) + 7, Math.round((b - t) * view.zoom) + 7); g.setLineDash([]);
    }
    const one = single();
    if (one && tool.mode === "select") for (const hd of handles(one)) {
      g.fillStyle = hd.kind === "rot" ? "#141517" : "#e8ecf2"; g.strokeStyle = "#6ea6ff"; g.lineWidth = 1;
      if (hd.kind === "rot") { g.beginPath(); g.moveTo(hd.ax, hd.ay); g.lineTo(hd.x, hd.y); g.stroke(); g.beginPath(); g.arc(hd.x, hd.y, 4, 0, Math.PI * 2); g.fill(); g.stroke(); }
      else { g.fillRect(Math.round(hd.x) - 3, Math.round(hd.y) - 3, 7, 7); g.strokeRect(Math.round(hd.x) - 3.5, Math.round(hd.y) - 3.5, 7, 7); }
    }
    const tm = selectedTilemap();
    if (drag?.kind === "rect" && drag.tm === tm) {
      const G = tmGeo(tm, objDef(tm.type));
      const [left, top, right, bottom] = rectBounds(drag, G, mouse.x, mouse.y);
      g.beginPath();
      for (const [c, r] of [[left, top], [right + 1, top], [right + 1, bottom + 1], [left, bottom + 1]]) {
        const [x, y] = G.toWorld(c, r);
        g.lineTo(sx(x), sy(y));
      }
      g.closePath();
      g.fillStyle = drag.erase ? "rgba(239,107,115,.18)" : "rgba(110,166,255,.18)";
      g.strokeStyle = drag.erase ? "#ef6b73" : "#6ea6ff";
      g.fill(); g.stroke();
    } else if (tm && tileMode() && mouse.in) {
      const G = tmGeo(tm, objDef(tm.type)), [c, r] = G.cell(mouse.x, mouse.y);
      g.strokeStyle = tool.mode === "erase" ? "#ef6b73" : "#6ea6ff"; g.lineWidth = 1.5;
      g.beginPath(); G.poly(c, r).forEach(([px, py], k) => (k ? g.lineTo(sx(px), sy(py)) : g.moveTo(sx(px), sy(py)))); g.closePath(); g.stroke();
    }
    if (drag && drag.kind === "band") {
      g.fillStyle = "rgba(110,166,255,.08)"; g.strokeStyle = "#6ea6ff"; g.lineWidth = 1;
      const x = Math.min(drag.sx0, mouse.sx), y = Math.min(drag.sy0, mouse.sy), w = Math.abs(mouse.sx - drag.sx0), hh = Math.abs(mouse.sy - drag.sy0);
      g.fillRect(x, y, w, hh); g.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(hh));
    }
    updateStatus();
  }
  function updateStatus() {
    if (S.active !== tab) return;
    setStatus(`${Math.round(mouse.x)}, ${Math.round(mouse.y)}   ·   ${sc().instances.length} шт.${sel.size ? `   ·   выбрано ${sel.size}` : ""}   ·   слой ${layerName()}`);
  }

  function handles(inst) {
    if (objDef(inst.type)?.kind === "tilemap") return [];
    const b = instBox(inst), x0 = -b.ox * b.w, y0 = -b.oy * b.h, c = Math.cos(b.a), s = Math.sin(b.a);
    const P = (lx, ly) => ({ x: sx(inst.x + lx * c - ly * s), y: sy(inst.y + lx * s + ly * c) });
    const out = [];
    for (const hy of [-1, 0, 1]) for (const hx of [-1, 0, 1]) {
      if (!hx && !hy) continue;
      out.push({ kind: "size", hx, hy, ...P(x0 + ((hx + 1) / 2) * b.w, y0 + ((hy + 1) / 2) * b.h) });
    }
    const top = P(x0 + b.w / 2, y0);
    const dist = 18 / view.zoom;
    const rp = P(x0 + b.w / 2, y0 - dist);
    out.push({ kind: "rot", ...rp, ax: top.x, ay: top.y });
    return out;
  }

  // ---------------------------------------------------------------- mutations
  function placement(type, x, y, alt) {
    const def = objDef(type);
    if (!def) return null;
    const inst = { type, x: 0, y: 0, layer: layerName() };
    if (def.kind === "tilemap") {
      const tw = def.tileWidth || 32, th = def.tileHeight || 32;
      const cols = Math.max(1, Math.ceil((def.width || 640) / tw)), rows = Math.max(1, Math.ceil((def.height || 320) / th));
      inst.tiles = { cols, rows, data: new Array(cols * rows).fill(-1) };
      const G = tmGeo(inst, def);
      inst.x = Math.round(x / G.stepX) * G.stepX; inst.y = Math.round(y / G.stepY) * G.stepY;
    } else {
      const b = instBox(inst);
      inst.x = snapV(x - b.ox * b.w, alt) + b.ox * b.w;
      inst.y = snapV(y - b.oy * b.h, alt) + b.oy * b.h;
    }
    return inst;
  }
  function addInstance(type, x, y, alt) {
    const inst = placement(type, x, y, alt);
    if (!inst) return null;
    if (ed.locked.has(inst.layer) || ed.hidden.has(inst.layer)) toast(`Слой «${inst.layer}» скрыт или заблокирован`, true);
    snapshot();
    sc().instances.push(inst);
    changed();
    if (objDef(type).kind === "tilemap") setMode("paint");
    select([inst]);
    scheduleTree();
    return inst;
  }
  function deleteSel() {
    if (!sel.size) return;
    snapshot();
    sc().instances = sc().instances.filter((i) => !sel.has(i));
    pruneJoints(sc());
    sel = new Set(); changed(); renderAll(); scheduleTree();
  }
  function copySelection() {
    clipboard = [...sel].map(clone);
    const ids = new Set(clipboard.map((i) => i.refId));
    clipboardJoints = (sc().joints || []).filter((j) => ids.has(j.a) && (j.b === null || ids.has(j.b))).map(clone);
  }
  async function saveTemplate() {
    if (!sc().instances.some(i => sel.has(i))) return;
    const templates = S.project.templates || [];
    const name = await prompt("Сохранить выделение как шаблон", uniqueName("Группа", templates.map(t => t.name)));
    if (!name) return;
    if (templates.some(t => t.name === name)) return toast("Шаблон с таким именем уже есть", true);
    const template = captureTemplate(name, sc(), sel);
    (S.project.templates ||= []).push(template);
    changed(); scheduleTree(); toast("Шаблон «" + name + "» добавлен в палитру (A)");
  }
  function startTemplate(template) {
    if (!template.instances.length) return toast("В шаблоне нет экземпляров", true);
    tool.template = template;
    setMode("template"); canvas.focus();
  }
  function placeTemplate(template, x, y, alt) {
    const missing = template.instances.find(inst => !objDef(inst.type));
    if (missing) return toast("Шаблон ссылается на неизвестный объект «" + missing.type + "»", true);
    const { instances, joints } = copyTemplate(template, sc(), layerName(), snapV(x, alt), snapV(y, alt));
    const blocked = instances.find(inst => !editable(inst));
    if (blocked) return toast("Слой «" + blocked.layer + "» скрыт или заблокирован", true);
    snapshot();
    sc().instances.push(...instances);
    if (joints.length) (sc().joints ||= []).push(...joints);
    select(instances); changed(); scheduleTree();
  }
  function duplicateSel(offset = true) {
    if (!sel.size) return;
    snapshot();
    const d = offset ? (gridCfg.snap ? gridCfg.size : 16) : 0;
    const copies = [...sel].map((i) => { const c = clone(i); delete c.name; c.x += d; c.y += d; return c; });
    const joints = remapCopiedRefs(copies, new Set(), sc().joints);
    if (joints.length) sc().joints.push(...joints);
    sc().instances.push(...copies);
    changed(); select(copies); scheduleTree();
  }
  function paste() {
    if (!clipboard.length) return;
    snapshot();
    const cx = clipboard.reduce((a, i) => a + i.x, 0) / clipboard.length, cy = clipboard.reduce((a, i) => a + i.y, 0) / clipboard.length;
    const px = mouse.in ? mouse.x : wx(stage.clientWidth / 2), py = mouse.in ? mouse.y : wy(stage.clientHeight / 2);
    const group = clipboardJoints.length > 0;
    const dx = snapV(px - cx), dy = snapV(py - cy);
    const copies = clipboard.filter((i) => objDef(i.type)).map((i) => { const c = clone(i); c.x = group ? i.x + dx : snapV(px); c.y = group ? i.y + dy : snapV(py); if (!layers().some((l) => l.name === c.layer)) c.layer = layerName(); return c; });
    const keep = new Set();
    if (cutScene === sc()) {
      const used = new Set(sc().instances.map((i) => i.refId));
      for (const i of copies) if (i.refId && !used.has(i.refId)) keep.add(i.refId);
    }
    const joints = remapCopiedRefs(copies, keep, clipboardJoints);
    if (joints.length) (sc().joints ||= []).push(...joints);
    cutScene = null;
    sc().instances.push(...copies);
    changed(); select(copies); scheduleTree();
  }
  function reorder(dir) {
    if (!sel.size) return;
    snapshot();
    const arr = sc().instances;
    if (dir === 2 || dir === -2) {
      const items = arr.filter((i) => sel.has(i)), rest = arr.filter((i) => !sel.has(i));
      sc().instances = dir > 0 ? [...rest, ...items] : [...items, ...rest];
    } else {
      const idx = arr.map((x, i) => (sel.has(x) ? i : -1)).filter((i) => i >= 0);
      if (dir > 0) for (const i of idx.reverse()) { let j = i + 1; while (j < arr.length && instLayer(arr[j]) !== instLayer(arr[i])) j++; if (j < arr.length && !sel.has(arr[j])) [arr[i], arr[j]] = [arr[j], arr[i]]; }
      else for (const i of idx) { let j = i - 1; while (j >= 0 && instLayer(arr[j]) !== instLayer(arr[i])) j--; if (j >= 0 && !sel.has(arr[j])) [arr[i], arr[j]] = [arr[j], arr[i]]; }
    }
    changed(); renderOutline(); draw();
  }
  function moveToLayer(insts, lname) { snapshot(); for (const i of insts) i.layer = lname; changed(); renderAll(); }
  function align(how) {
    if (sel.size < 2) return;
    history.recordMove(sel);
    const items = [...sel].map((i) => ({ i, a: aabb(i) }));
    const L = Math.min(...items.map((x) => x.a.l)), R = Math.max(...items.map((x) => x.a.r)), T = Math.min(...items.map((x) => x.a.t)), B = Math.max(...items.map((x) => x.a.b));
    if (how === "l") items.forEach(({ i, a }) => (i.x += L - a.l));
    if (how === "r") items.forEach(({ i, a }) => (i.x += R - a.r));
    if (how === "ch") items.forEach(({ i, a }) => (i.x += (L + R) / 2 - (a.l + a.r) / 2));
    if (how === "t") items.forEach(({ i, a }) => (i.y += T - a.t));
    if (how === "b") items.forEach(({ i, a }) => (i.y += B - a.b));
    if (how === "cv") items.forEach(({ i, a }) => (i.y += (T + B) / 2 - (a.t + a.b) / 2));
    if (how === "dh" || how === "dv") {
      const hz = how === "dh";
      items.sort((p, q) => (hz ? p.a.l - q.a.l : p.a.t - q.a.t));
      const total = items.reduce((s, x) => s + (hz ? x.a.r - x.a.l : x.a.b - x.a.t), 0);
      const gap = ((hz ? R - L : B - T) - total) / (items.length - 1);
      let pos = hz ? L : T;
      for (const { i, a } of items) { if (hz) { i.x += pos - a.l; pos += a.r - a.l + gap; } else { i.y += pos - a.t; pos += a.b - a.t + gap; } }
    }
    for (const i of sel) { i.x = Math.round(i.x * 100) / 100; i.y = Math.round(i.y * 100) / 100; }
    changed(); renderProps(); draw();
  }
  function rectBounds(rect, G, x, y) {
    const [c, r] = G.cell(x, y);
    return [Math.max(0, Math.min(rect.c, c)), Math.max(0, Math.min(rect.r, r)),
      Math.min(G.cols - 1, Math.max(rect.c, c)), Math.min(G.rows - 1, Math.max(rect.r, r))];
  }
  function fillRect(rect, x, y) {
    if (selectedTilemap() !== rect.tm || !editable(rect.tm) || !sc().instances.includes(rect.tm)) return;
    const G = tmGeo(rect.tm, objDef(rect.tm.type));
    const [left, top, right, bottom] = rectBounds(rect, G, x, y);
    const data = rect.tm.tiles.data, value = rect.erase ? -1 : rect.tile;
    let modified = false;
    for (let row = top; row <= bottom; row++) {
      for (let col = left; col <= right; col++) {
        const i = row * G.cols + col;
        if (data[i] === value) continue;
        if (!modified) { snapshot(); modified = true; }
        data[i] = value;
      }
    }
    if (modified) { changed(); renderToolbar(); }
  }
  function paintTile(tm, px, py, erase, setCell) {
    const G = tmGeo(tm, objDef(tm.type)), [c, r] = G.cell(px, py);
    if (!G.inside(c, r)) return;
    const v = erase ? -1 : tool.tile;
    const index = r * tm.tiles.cols + c;
    if (tm.tiles.data[index] !== v) { setCell(index, v); draw(); }
  }
  function resizeTilemap(tm, cols, rows) {
    snapshot();
    const t = tm.tiles, data = new Array(cols * rows).fill(-1), def = objDef(tm.type);
    if (def?.isometric) tm.x -= ((rows - t.rows) * (def.tileWidth || 32)) / 2; // keep cell (0,0) in place
    for (let r = 0; r < Math.min(rows, t.rows); r++) for (let c = 0; c < Math.min(cols, t.cols); c++) data[r * cols + c] = t.data[r * t.cols + c];
    tm.tiles = { cols, rows, data };
    changed(); draw();
  }

  // ---------------------------------------------------------------- add-object picker
  function pickObject() {
    const P = S.project;
    const recent = store.get("recentStamp", []);
    const objs = [...P.objects].sort((a, b) => { const ra = recent.indexOf(a.name), rb = recent.indexOf(b.name); return (ra < 0 ? 999 : ra) - (rb < 0 ? 999 : rb) || (a.folder || "~").localeCompare(b.folder || "~"); });
    openPalette({
      placeholder: "Какой объект или шаблон поставить на сцену?",
      footer: `слой: ${layerName()}`,
      items: [
        { label: "Регдолл", detail: "Манекен из десяти физических тел", icon: "bone", section: "Создать", run: () => { setMode("ragdoll"); canvas.focus(); } },
        ...(P.templates || []).map(t => ({ label: t.name, detail: t.instances.length + " экз.", icon: "layers", section: "Шаблоны", run: () => startTemplate(t) })),
        ...objs.map((o) => ({ label: o.name, detail: KIND_TITLES[o.kind] + ((o.tags || []).length ? " · " + o.tags.join(", ") : ""), icon: () => thumb(o), section: recent.includes(o.name) ? "Недавние" : o.folder || "Объекты", keywords: [o.folder, ...(o.tags || [])].filter(Boolean).join(" "), run: () => startStamp(o.name) })),
        ...(P.assets.images || []).filter((a) => !P.objects.some((o) => o.animations?.[0]?.image === a.name)).map((a) => ({ label: a.name, detail: "создать спрайт из картинки", icon: "image", section: "Картинки без объекта", run: () => startStamp(createSpriteFromImage(a.name).name) })),
        ...Object.keys(KIND_TITLES).map((k) => ({ label: `Новый: ${KIND_TITLES[k]}…`, icon: KIND_ICON[k], section: "Создать", run: () => newObject(k, { place: true }) })),
      ],
    });
  }
  function startStamp(name) {
    if (!objDef(name)) return;
    const recent = store.get("recentStamp", []).filter((n) => n !== name);
    recent.unshift(name);
    store.set("recentStamp", recent.slice(0, 8));
    tool.stamp = name;
    setMode("stamp");
    tool.stamp = name;
    renderToolbar(); updateHint();
    canvas.focus();
  }

  // ---------------------------------------------------------------- input
  const pos = (e) => { const r = canvas.getBoundingClientRect(); return { sx: e.clientX - r.left, sy: e.clientY - r.top }; };
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.addEventListener("mouseenter", () => { mouse.in = true; });
  canvas.addEventListener("mouseleave", () => { mouse.in = false; draw(); });
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    const p = pos(e);
    if (e.ctrlKey || (!e.shiftKey && Math.abs(e.deltaX) < 1 && e.deltaMode === 0 && Math.abs(e.deltaY) >= 50) || e.deltaMode === 1) zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, p.sx, p.sy);
    else { view.x += (e.shiftKey ? e.deltaY : e.deltaX) / view.zoom; if (!e.shiftKey) view.y += e.deltaY / view.zoom; draw(); }
  }, { passive: false });
  canvas.addEventListener("dblclick", (e) => { if (tool.mode !== "select") return; const p = pos(e); const i = pick(wx(p.sx), wy(p.sy)); if (i) openObject(i.type); });
  canvas.addEventListener("mousedown", (e) => {
    canvas.focus();
    const p = pos(e), x = wx(p.sx), y = wy(p.sy);
    mouse = { x, y, ...p, in: true, alt: e.altKey };
    if (e.button === 1 || (e.button === 0 && spaceDown)) { drag = { kind: "pan", sx0: p.sx, sy0: p.sy, vx: view.x, vy: view.y }; e.preventDefault(); return; }
    if (tool.mode === "joint" || tool.mode === "ragdoll") {
      if (e.button === 2) setMode("select");
      else if (e.button === 0 && tool.mode === "joint") placeJoint(x, y, e.shiftKey || jointStart?.world);
      else if (e.button === 0) {
        if (ed.locked.has(layerName()) || ed.hidden.has(layerName())) return toast("Выберите видимый разблокированный слой", true);
        snapshot();
        const parts = addRagdoll(S.project, sc(), layerName(), snapV(x, e.altKey), snapV(y, e.altKey));
        setMode("select"); select(parts); changed(); scheduleTree();
      }
      return;
    }
    if (pickingRef) {
      if (e.button === 2) setMode("select");
      else if (e.button === 0) {
        const target = pick(x, y);
        if (target) bindRef(pickingRef.owner, pickingRef.slot, target);
      }
      return;
    }
    if (tool.template) {
      if (e.button === 2) setMode("select");
      else if (e.button === 0) placeTemplate(tool.template, x, y, e.altKey);
      return;
    }
    if (tool.mode === "stamp") {
      if (e.button === 2) { setMode("select"); return; }
      if (e.button === 0) { addInstance(tool.stamp, x, y, e.altKey); if (tool.mode === "stamp") { /* stay in stamp mode */ } }
      return;
    }
    const tm = selectedTilemap();
    if (tm && tileMode() && (e.button === 0 || e.button === 2)) {
      if (e.altKey && e.button === 0) {
        const G = tmGeo(tm, objDef(tm.type)), [c, r] = G.cell(x, y);
        const v = G.inside(c, r) ? tm.tiles.data[r * tm.tiles.cols + c] : -1;
        if (v >= 0) { tool.tile = v; if (tool.mode !== "rect") tool.mode = "paint"; renderProps(); renderToolbar(); updateHint(); }
        return;
      }
      const erase = e.button === 2 || tool.mode === "erase";
      if (tool.mode === "rect") {
        const G = tmGeo(tm, objDef(tm.type)), [c, r] = G.cell(x, y);
        if (G.inside(c, r) && editable(tm)) drag = { kind: "rect", tm, c, r, tile: tool.tile, erase };
        draw(); return;
      }
      drag = { kind: "paint", tm, erase, setCell: history.beginStroke(tm) };
      paintTile(tm, x, y, erase, drag.setCell);
      return;
    }
    if (e.button === 2) {
      const i = pick(x, y);
      if (i && !sel.has(i)) select([i]);
      if (i) menu(e.clientX, e.clientY, [
        { label: `Объект «${i.type}»`, icon: "gear", fn: () => openObject(i.type) },
        { label: "Скрипт объекта", icon: "code", fn: () => ensureObjectScript(objDef(i.type)) },
        "-",
        { label: "Дублировать", icon: "copy", key: "Ctrl+D", fn: () => duplicateSel() },
        { label: "Сохранить выделение как шаблон…", icon: "save", fn: saveTemplate },
        { label: "На передний план", icon: "up", key: "Shift+]", fn: () => reorder(2) },
        { label: "На задний план", icon: "down", key: "Shift+[", fn: () => reorder(-2) },
        { label: "Переместить на слой…", icon: "layers", fn: () => menu(e.clientX + 20, e.clientY + 20, layers().map((l) => ({ label: l.name, fn: () => moveToLayer([...sel], l.name) }))) },
        "-",
        { label: "Удалить", icon: "trash", key: "Del", danger: true, fn: deleteSel },
      ]);
      else drag = { kind: "pan", sx0: p.sx, sy0: p.sy, vx: view.x, vy: view.y, ctx: { cx: e.clientX, cy: e.clientY } };
      return;
    }
    if (e.button !== 0) return;
    const jointHit = tool.mode === "select" && pickJoint(x, y);
    if (jointHit) {
      select([]);
      selectedJoint = jointHit.joint;
      if (jointHit.key) drag = { kind: "joint", hit: jointHit, snap: false };
      renderProps(); draw(); return;
    }
    if (selectedJoint) select([]);
    const one = single();
    if (one && tool.mode === "select" && !ed.locked.has(instLayer(one))) {
      for (const hd of handles(one)) {
        if (Math.hypot(hd.x - p.sx, hd.y - p.sy) <= 6) {
          const b = instBox(one);
          drag = { kind: hd.kind, hd, inst: one, start: { x: one.x, y: one.y, w: b.w, h: b.h, a: one.angle || 0 }, snap: false };
          return;
        }
      }
    }
    const i = pick(x, y);
    if (i) {
      if (e.shiftKey) { const n = new Set(sel); n.has(i) ? n.delete(i) : n.add(i); select(n, { reveal: true }); return; }
      if (!sel.has(i)) select([i], { reveal: true });
      if (e.ctrlKey || e.metaKey) duplicateSel(false);
      drag = { kind: "move", x0: x, y0: y, items: [...sel].map((s) => ({ s, x: s.x, y: s.y })), primary: (e.ctrlKey || e.metaKey) ? [...sel][0] : i, snap: false };
    } else {
      drag = { kind: "band", sx0: p.sx, sy0: p.sy, add: e.shiftKey, base: new Set(sel) };
      if (!e.shiftKey && sel.size) select([]);
    }
  });
  const onMove = (e) => {
    if (!el.isConnected || !el.classList.contains("active")) return;
    const p = pos(e), x = wx(p.sx), y = wy(p.sy);
    mouse = { ...mouse, x, y, ...p, alt: e.altKey };
    if (!drag) { if (e.target === canvas) { if (tool.mode !== "select") draw(); else updateStatus(); } return; }
    if (drag.kind === "pan") { if (Math.abs(p.sx - drag.sx0) + Math.abs(p.sy - drag.sy0) > 3) drag.moved = true; view.x = drag.vx - (p.sx - drag.sx0) / view.zoom; view.y = drag.vy - (p.sy - drag.sy0) / view.zoom; draw(); return; }
    if (drag.kind === "paint") { if (selectedTilemap() === drag.tm) paintTile(drag.tm, x, y, drag.erase, drag.setCell); return; }
    if (drag.kind === "band" || drag.kind === "rect") { draw(); return; }
    if (!drag.snap) {
      if (drag.kind === "move") history.recordMove(drag.items.map((item) => item.s));
      else snapshot();
      drag.snap = true;
    }
    if (drag.kind === "joint") {
      const { joint, key, a, b } = drag.hit;
      if (key === "from" || joint.kind === "revolute") joint.from = localAnchor(a, { x, y });
      if (key === "to" || joint.kind === "revolute") joint.to = localAnchor(b, { x, y });
      draw(); return;
    }
    if (drag.kind === "move") {
      let dx = x - drag.x0, dy = y - drag.y0;
      const pr = drag.items.find((it) => it.s === drag.primary) || drag.items[0];
      if (pr) {
        const b = instBox(pr.s);
        if (b.def.kind === "tilemap") { const G = tmGeo(pr.s, b.def); dx = Math.round((pr.x + dx) / G.stepX) * G.stepX - pr.x; dy = Math.round((pr.y + dy) / G.stepY) * G.stepY - pr.y; }
        else if (gridCfg.snap && !e.altKey && !b.a) { dx = snapV(pr.x + dx - b.ox * b.w) + b.ox * b.w - pr.x; dy = snapV(pr.y + dy - b.oy * b.h) + b.oy * b.h - pr.y; }
        else { dx = Math.round(dx); dy = Math.round(dy); }
      }
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      for (const it of drag.items) { it.s.x = it.x + dx; it.s.y = it.y + dy; }
      draw();
    } else if (drag.kind === "rot") {
      const inst = drag.inst;
      let a = Math.atan2(y - inst.y, x - inst.x) / DEG + 90;
      a = e.shiftKey ? Math.round(a / 15) * 15 : Math.round(a);
      inst.angle = ((a % 360) + 360) % 360;
      if (inst.angle === 0) delete inst.angle;
      draw();
    } else if (drag.kind === "size") {
      const inst = drag.inst, st = drag.start, b = instBox(inst), hd = drag.hd;
      const a = st.a * DEG, c = Math.cos(a), s = Math.sin(a);
      const dx0 = x - st.x, dy0 = y - st.y, lx = dx0 * c + dy0 * s, ly = -dx0 * s + dy0 * c;
      let left = -b.ox * st.w, right = left + st.w, top = -b.oy * st.h, bottom = top + st.h;
      const snapL = (v, axis) => (gridCfg.snap && !e.altKey && !st.a ? snapV(v + (axis ? st.y : st.x)) - (axis ? st.y : st.x) : Math.round(v));
      if (hd.hx > 0) right = Math.max(left + 1, snapL(lx, 0)); if (hd.hx < 0) left = Math.min(right - 1, snapL(lx, 0));
      if (hd.hy > 0) bottom = Math.max(top + 1, snapL(ly, 1)); if (hd.hy < 0) top = Math.min(bottom - 1, snapL(ly, 1));
      let w = right - left, hh = bottom - top;
      if (e.shiftKey && hd.hx && hd.hy) { const k = Math.max(w / st.w, hh / st.h); w = st.w * k; hh = st.h * k; if (hd.hx < 0) left = right - w; if (hd.hy < 0) top = bottom - hh; }
      const olx = left + b.ox * w, oly = top + b.oy * hh;
      inst.x = Math.round((st.x + olx * c - oly * s) * 100) / 100; inst.y = Math.round((st.y + olx * s + oly * c) * 100) / 100;
      inst.width = Math.round(w); inst.height = Math.round(hh);
      draw();
    }
  };
  const onUp = (e) => {
    if (!drag || !el.isConnected) return;
    const d = drag;
    drag = null;
    if (d.kind === "rect") {
      const p = pos(e);
      fillRect(d, wx(p.sx), wy(p.sy));
    }
    if (d.kind === "pan" && d.ctx && !d.moved) {
      menu(d.ctx.cx, d.ctx.cy, [
        { label: "Добавить объект…", icon: "addBox", key: "A", fn: () => pickObject() },
        clipboard.length ? { label: "Вставить", icon: "copy", key: "Ctrl+V", fn: paste } : null,
        { label: "Выделить всё", key: "Ctrl+A", fn: () => select(sc().instances.filter(editable)) },
        { label: "Показать всю сцену", icon: "fit", key: "Home", fn: fit },
      ]);
    }
    if (d.kind === "band") {
      const x0 = wx(Math.min(d.sx0, mouse.sx)), x1 = wx(Math.max(d.sx0, mouse.sx)), y0 = wy(Math.min(d.sy0, mouse.sy)), y1 = wy(Math.max(d.sy0, mouse.sy));
      if (Math.abs(mouse.sx - d.sx0) > 3 || Math.abs(mouse.sy - d.sy0) > 3) {
        const n = d.add ? new Set(d.base) : new Set();
        for (const i of sc().instances) {
          if (!editable(i)) continue;
          const a = aabb(i);
          const covers = a.l <= x0 && a.r >= x1 && a.t <= y0 && a.b >= y1; // big backgrounds/tilemaps behind the band
          if (a.l < x1 && a.r > x0 && a.t < y1 && a.b > y0 && !covers) n.add(i);
        }
        select(n);
      } else draw();
    }
    if (d.kind === "paint" || d.snap) { changed(); renderProps(); renderToolbar(); }
    draw();
  };
  addEventListener("mousemove", onMove);
  addEventListener("mouseup", onUp);

  const keydown = (e) => {
    if (!el.isConnected || !el.classList.contains("active")) return;
    const t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable || t.closest?.(".monaco-editor"))) return;
    if (document.querySelector(".overlay")) return;
    const ctrl = e.ctrlKey || e.metaKey;
    const k = e.code;
    if (k === "Space") { spaceDown = true; canvas.style.cursor = "grab"; e.preventDefault(); return; }
    if ((e.key === "Delete" || e.key === "Backspace") && (sel.size || selectedJoint)) { e.preventDefault(); if (selectedJoint) deleteJoint(); else deleteSel(); }
    else if (ctrl && k === "KeyZ") { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); }
    else if (ctrl && k === "KeyY") { e.preventDefault(); doRedo(); }
    else if (ctrl && k === "KeyD") { e.preventDefault(); duplicateSel(); }
    else if (ctrl && k === "KeyC") { cutScene = null; copySelection(); if (sel.size) toast(`Скопировано: ${sel.size}`); }
    else if (ctrl && k === "KeyX") { cutScene = sc(); copySelection(); deleteSel(); }
    else if (ctrl && k === "KeyV") { e.preventDefault(); paste(); }
    else if (ctrl && k === "KeyA") { e.preventDefault(); select(sc().instances.filter(editable)); }
    else if (ctrl) return;
    else if (e.key === "Escape") { if (tool.mode !== "select") setMode("select"); else select([]); }
    else if (k === "KeyA") { e.preventDefault(); pickObject(); }
    else if (k === "KeyV") setMode("select");
    else if (k === "KeyB" && selectedTilemap()) setMode("paint");
    else if (k === "KeyR" && selectedTilemap()) setMode("rect");
    else if (k === "KeyE" && selectedTilemap()) setMode("erase");
    else if (k === "KeyF") focusSel();
    else if (k === "KeyC") { toggleGrid("colliders"); }
    else if (e.key === "Home") fit();
    else if (k === "KeyG") { toggleGrid("snap"); toast(gridCfg.snap ? "Привязка включена" : "Привязка выключена"); }
    else if (k === "BracketRight") reorder(e.shiftKey ? 2 : 1);
    else if (k === "BracketLeft") reorder(e.shiftKey ? -2 : -1);
    else if (e.key.startsWith("Arrow") && sel.size) {
      e.preventDefault();
      const st = e.shiftKey ? gridCfg.size || 10 : 1;
      history.recordMove(sel);
      for (const i of sel) { if (e.key === "ArrowLeft") i.x -= st; if (e.key === "ArrowRight") i.x += st; if (e.key === "ArrowUp") i.y -= st; if (e.key === "ArrowDown") i.y += st; }
      changed(); draw(); renderProps();
    }
  };
  const keyup = (e) => { if (e.code === "Space") { spaceDown = false; canvas.style.cursor = tool.mode === "select" ? "" : "crosshair"; } };
  addEventListener("keydown", keydown);
  addEventListener("keyup", keyup);

  canvas.addEventListener("dragover", (e) => { const ty = [...e.dataTransfer.types]; if (ty.includes("text/iskra-object") || ty.includes("text/iskra-image") || ty.includes("text/iskra-skeleton") || ty.includes("Files")) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; const p = pos(e); mouse = { ...mouse, x: wx(p.sx), y: wy(p.sy), ...p }; } });
  canvas.addEventListener("drop", async (e) => {
    e.preventDefault(); e.stopPropagation();
    document.body.classList.remove("dragging");
    const p = pos(e), x = wx(p.sx), y = wy(p.sy);
    const obj = e.dataTransfer.getData("text/iskra-object"), im = e.dataTransfer.getData("text/iskra-image"), skn = e.dataTransfer.getData("text/iskra-skeleton");
    if (skn) { const { createSkeletonObject } = await import("./app.js"); addInstance(createSkeletonObject(skn).name, x, y, e.altKey); }
    else if (obj) addInstance(obj, x, y, e.altKey);
    else if (im) addInstance(createSpriteFromImage(im).name, x, y, e.altKey);
    else if (e.dataTransfer.files.length) {
      const added = await uploadFiles([...e.dataTransfer.files]);
      let k = 0;
      for (const a of added) if (a.kind === "images") { await new Promise((r) => setTimeout(r, 150)); addInstance(createSpriteFromImage(a.name).name, x + k * 40, y); k++; }
    }
  });

  // ---------------------------------------------------------------- outline (left dock)
  let outlineEl = null;
  function revealInOutline() {
    requestAnimationFrame(() => outlineEl?.querySelector(".tree-row.sel")?.scrollIntoView({ block: "nearest" }));
  }
  function renderOutline() {
    if (S.active !== tab) return;
    const s = sc();
    if (!outlineEl) {
      const inp = h("input", { placeholder: "Фильтр по имени, типу, тегу…", spellcheck: "false", value: outlineFilter });
      inp.addEventListener("input", () => { outlineFilter = inp.value.trim().toLowerCase(); renderOutline(); });
      inp.addEventListener("keydown", (e) => { if (e.key === "Escape") { inp.value = ""; outlineFilter = ""; renderOutline(); inp.blur(); } });
      outlineEl = h("div", {}, h("div", { class: "filter" }, icon("search", 14), inp, ibtn("plus", "Новый слой", addLayer, { size: 14 })), h("div", { class: "outline-rows tree" }));
    }
    const rows = outlineEl.querySelector(".outline-rows");
    const scroll = rows.parentElement?.parentElement?.scrollTop ?? 0;
    rows.innerHTML = "";
    const ls = layers();
    const f = outlineFilter;
    const matches = (inst) => {
      if (!f) return true;
      const d = objDef(inst.type);
      return inst.type.toLowerCase().includes(f) || (inst.name || "").toLowerCase().includes(f) || (d?.tags || []).some((t) => t.toLowerCase().includes(f));
    };
    const all = s.instances;
    for (let li = ls.length - 1; li >= 0; li--) {
      const l = ls[li];
      const items = all.filter((i) => instLayer(i) === l.name && matches(i));
      const collapsed = ed.collapsed.has(l.name) && !f;
      const hidden = ed.hidden.has(l.name), locked = ed.locked.has(l.name);
      const lrow = h("div", { class: "layer-row" + (li === layerIdx ? " active" : ""), title: "Клик — активный слой (сюда добавляются объекты). Двойной клик — переименовать",
        onclick: (e) => { if (e.target.closest(".ibtn")) return; layerIdx = li; renderOutline(); renderProps(); updateStatus(); },
        ondblclick: (e) => { if (!e.target.closest(".ibtn")) renameLayer(li); },
        oncontextmenu: (e) => { e.preventDefault(); layerMenu(e.clientX, e.clientY, li); } },
        ibtn(collapsed ? "chevR" : "chevD", "Свернуть", () => { collapsed ? ed.collapsed.delete(l.name) : ed.collapsed.add(l.name); renderOutline(); }, { size: 12 }),
        h("span", { class: "lname" }, l.name, (l.parallax && l.parallax[0] === 0 && l.parallax[1] === 0) ? h("span", { class: "muted", style: "font-weight:400;margin-left:6px;font-size:11px" }, "UI") : null),
        h("span", { class: "cnt" }, items.length),
        ibtn(hidden ? "eyeOff" : "eye", "Показать/скрыть в редакторе", () => { hidden ? ed.hidden.delete(l.name) : ed.hidden.add(l.name); if (!hidden) sel = new Set([...sel].filter((i) => instLayer(i) !== l.name)); renderAll(); }, { size: 14, cls: hidden ? "" : "off" }),
        ibtn(locked ? "lock" : "unlock", "Заблокировать", () => { locked ? ed.locked.delete(l.name) : ed.locked.add(l.name); if (!locked) sel = new Set([...sel].filter((i) => instLayer(i) !== l.name)); renderAll(); }, { size: 14, cls: locked ? "" : "off" }));
      lrow.addEventListener("dragover", (e) => { if ([...e.dataTransfer.types].includes("text/iskra-inst")) { e.preventDefault(); lrow.style.background = "var(--sel)"; } });
      lrow.addEventListener("dragleave", () => { lrow.style.background = ""; });
      lrow.addEventListener("drop", (e) => { e.preventDefault(); lrow.style.background = ""; moveToLayer([...sel], l.name); });
      rows.append(lrow);
      if (collapsed) continue;
      const LIMIT = 400;
      const shown = items.slice(-LIMIT).reverse();
      for (const inst of shown) {
        const d = objDef(inst.type);
        const r = h("div", { class: "tree-row" + (sel.has(inst) ? " sel" : "") + (hidden || locked ? " dim" : ""), draggable: "true",
          onclick: (e) => {
            if (hidden || locked) return;
            if (e.shiftKey && lastClicked && all.includes(lastClicked)) {
              const vis = [...rows.querySelectorAll(".tree-row")].map((x) => x._inst);
              const a = vis.indexOf(lastClicked), b = vis.indexOf(inst);
              const n = new Set(e.ctrlKey ? sel : []);
              for (let k = Math.min(a, b); k <= Math.max(a, b); k++) if (vis[k]) n.add(vis[k]);
              select(n);
            } else if (e.ctrlKey || e.metaKey) { const n = new Set(sel); n.has(inst) ? n.delete(inst) : n.add(inst); select(n); lastClicked = inst; }
            else { select([inst]); lastClicked = inst; }
          },
          ondblclick: () => { select([inst]); focusSel(); },
          oncontextmenu: (e) => { e.preventDefault(); if (!sel.has(inst)) select([inst]); menu(e.clientX, e.clientY, [
            { label: "Показать на сцене", icon: "target", key: "F", fn: focusSel },
            { label: `Объект «${inst.type}»`, icon: "gear", fn: () => openObject(inst.type) },
            { label: "Дублировать", icon: "copy", fn: () => duplicateSel() },
            { label: "Переместить на слой…", icon: "layers", fn: () => menu(e.clientX + 20, e.clientY + 20, layers().map((L) => ({ label: L.name, fn: () => moveToLayer([...sel], L.name) }))) },
            { label: "Удалить", icon: "trash", danger: true, fn: deleteSel },
          ]); },
        }, h("span", { class: "ico" }, d ? thumb(d, 14) : icon("box", 14)), h("span", { class: "name" }, inst.name || inst.type), inst.name ? h("span", { class: "tag" }, inst.type) : null);
        r._inst = inst;
        r.addEventListener("dragstart", (e) => { if (!sel.has(inst)) select([inst]); e.dataTransfer.setData("text/iskra-inst", "1"); e.dataTransfer.effectAllowed = "move"; });
        rows.append(r);
      }
      if (items.length > LIMIT) rows.append(h("div", { class: "empty" }, `…и ещё ${items.length - LIMIT}. Используйте фильтр.`));
      if (!items.length && !f) rows.append(h("div", { class: "empty", style: "padding:4px 26px" }, "пусто"));
    }
    setOutline(outlineEl);
    const panel = outlineEl.parentElement;
    if (panel) panel.scrollTop = scroll;
  }
  function layerMenu(x, y, li) {
    const ls = layers();
    menu(x, y, [
      { label: "Сделать активным", icon: "check", fn: () => { layerIdx = li; renderOutline(); renderProps(); } },
      { label: "Выделить объекты слоя", fn: () => select(sc().instances.filter((i) => instLayer(i) === ls[li].name)) },
      { label: "Переименовать…", icon: "edit", fn: () => renameLayer(li) },
      { label: "Выше", icon: "up", fn: () => moveLayer(li, 1) },
      { label: "Ниже", icon: "down", fn: () => moveLayer(li, -1) },
      "-",
      { label: "Новый слой", icon: "plus", fn: addLayer },
      { label: "Удалить слой", icon: "trash", danger: true, fn: () => deleteLayer(li) },
    ]);
  }
  function moveLayer(li, d) {
    const ls = layers(), j = li + d;
    if (j < 0 || j >= ls.length) return;
    snapshot();
    [ls[li], ls[j]] = [ls[j], ls[li]];
    if (layerIdx === li) layerIdx = j; else if (layerIdx === j) layerIdx = li;
    changed(); renderAll();
  }
  async function addLayer() {
    const n = await prompt("Новый слой", uniqueName("Layer", layers().map((l) => l.name)));
    if (!n) return;
    if (layers().some((l) => l.name === n)) return toast("Такой слой уже есть", true);
    snapshot();
    layers().splice(layerIdx + 1, 0, { name: n });
    layerIdx++;
    changed(); renderAll();
  }
  async function renameLayer(i) {
    const l = layers()[i];
    const n = await prompt("Переименовать слой", l.name);
    if (!n || n === l.name) return;
    if (layers().some((x) => x.name === n)) return toast("Такой слой уже есть", true);
    snapshot();
    for (const inst of sc().instances) if (instLayer(inst) === l.name) inst.layer = n;
    for (const set of [ed.hidden, ed.locked, ed.collapsed]) if (set.has(l.name)) { set.delete(l.name); set.add(n); }
    l.name = n;
    changed(); renderAll();
  }
  async function deleteLayer(li) {
    const ls = layers();
    if (ls.length <= 1) return toast("Должен остаться хотя бы один слой", true);
    const l = ls[li];
    const cnt = sc().instances.filter((x) => instLayer(x) === l.name).length;
    if (cnt && !(await confirm("Удалить слой?", `На слое «${l.name}» ${cnt} объектов — они будут удалены.`))) return;
    snapshot();
    sc().instances = sc().instances.filter((x) => instLayer(x) !== l.name);
    pruneJoints(sc());
    selectedJoint = null;
    ls.splice(li, 1);
    layerIdx = Math.max(0, Math.min(layerIdx, ls.length - 1));
    sel = new Set(); changed(); renderAll();
  }

  // ---------------------------------------------------------------- inspector (right dock)
  let scrubSnap = false;
  const live = (apply) => (v) => { if (!scrubSnap) { snapshot(); scrubSnap = true; } apply(v); draw(); };
  const commit = (apply) => (v) => { if (!scrubSnap) snapshot(); scrubSnap = false; apply(v); changed(); draw(); renderToolbar(); };

  // Each field owns its gesture. A cancelled colour picker or an unchanged
  // input on blur must never consume the next field's undo entry.
  function editField(build, apply, remember = snapshot) {
    let started = false;
    function preview(value) {
      if (!started) { remember(); started = true; }
      apply(value);
      draw();
    }
    const field = build(preview, (value) => {
      preview(value);
      started = false;
      changed(); renderToolbar();
    });
    field.addEventListener("focusout", () => { started = false; });
    return field;
  }
  function positionField(options, apply) {
    return editField((onInput, onCommit) => num({ ...options, onInput, onCommit }),
      apply, () => history.recordMove(sel));
  }

  function renderProps() {
    if (S.active !== tab) return;
    if (!sc()) return;
    const root = h("div");
    if (tool.mode === "joint" && jointStart) {
      root.append(section(jointNames[jointKind], {}, hint("Выберите второе физическое тело на сцене."),
        btn("Прикрепить к миру", () => {
          if (jointKind === "revolute") placeJoint(jointStart.point.x, jointStart.point.y, true);
          else { jointStart.world = true; updateHint(); canvas.focus(); }
        })));
    } else if (selectedJoint && sc().joints?.includes(selectedJoint)) {
      const joint = selectedJoint;
      root.append(inspHead(icon("bone", 16), jointNames[joint.kind], joint.b === null ? "Крепление к миру" : "Между телами",
        [ibtn("trash", "Удалить соединение", deleteJoint)]));
      if (joint.kind !== "revolute") root.append(prop("Длина (px)", num({ value: joint.length, min: 0.01,
        onCommit: (v) => { snapshot(); joint.length = Math.max(0.01, v); changed(); renderToolbar(); } })));
      root.append(hint("Перетащите точку крепления на сцене."));
    } else if (sel.size === 1) root.append(...instanceInspector(single()));
    else if (sel.size > 1) root.append(...multiInspector());
    else root.append(...sceneInspector(sc()));
    setProps(root);
  }

  function inspHead(ico, title, sub, actions) {
    return h("div", { class: "insp-head" }, h("span", { class: "ico" }, ico), h("div", { class: "t" }, h("b", {}, title), h("small", {}, sub)), actions);
  }

  function bindRef(owner, slot, target) {
    if (sc().instances.includes(owner)) {
      snapshot();
      if (target) {
        target.refId ||= crypto.randomUUID();
        owner.refs = { ...owner.refs, [slot]: target.refId };
      } else if (owner.refs) delete owner.refs[slot];
      changed();
    }
    setMode("select");
  }
  function refInspector(inst, def) {
    const slots = def.refSlots || [];
    const instances = sc().instances;
    const label = (target, index) => target.name || `${target.type} · ${instLayer(target)} · #${index + 1}`;
    return section("Ссылки экземпляра", { key: "i-refs", badge: slots.length || "", actions: [
      ibtn("plus", "Добавить поле ссылки для " + def.name, () => addRefSlot(def, renderProps)),
    ] }, slots.map((slot) => {
      const id = inst.refs && Object.hasOwn(inst.refs, slot) ? inst.refs[slot] : null;
      const index = id ? instances.findIndex((i) => i.refId === id) : -1;
      const title = index >= 0 ? label(instances[index], index) : id ? "Цель удалена" : "Выбрать цель…";
      return prop(slot, btn(title, () => openPalette({ placeholder: "Цель для this.refs." + slot, items: () =>
        instances.map((target, i) => ({ label: label(target, i), detail: target.type, run: () => bindRef(inst, slot, target) })) }), { cls: "ghost" }),
        ibtn("target", "Указать цель на сцене", () => { pickingRef = { owner: inst, slot }; setMode("ref"); canvas.focus(); }),
        id ? ibtn("x", "Снять ссылку", () => bindRef(inst, slot, null)) : null);
    }));
  }

  function instanceInspector(inst) {
    const def = objDef(inst.type);
    if (!def) return [h("div", { class: "empty" }, "Неизвестный объект " + inst.type)];
    const b = instBox(inst);
    const out = [];
    out.push(inspHead(thumb(def, 20), inst.name || def.name, inst.name ? `${def.name} · ${KIND_TITLES[def.kind]}` : KIND_TITLES[def.kind], [
      ibtn("open", "Открыть редактор объекта", () => openObject(def.name)),
      ibtn("code", def.script ? "Скрипт объекта" : "Создать скрипт", () => ensureObjectScript(def)),
      ibtn("save", "Сохранить выделение как шаблон…", saveTemplate),
      ibtn("trash", "Удалить экземпляр (Del)", deleteSel),
    ]));
    out.push(h("div", { class: "insp-div" }, "Этот экземпляр"));
    const isTm = def.kind === "tilemap";
    out.push(section("Трансформ", { key: "i-tr" },
      prop("Позиция", positionField({ label: "X", value: inst.x }, (v) => { inst.x = v; }), positionField({ label: "Y", value: inst.y }, (v) => { inst.y = v; })),
      !isTm ? prop("Размер", num({ label: "W", value: b.w, min: 1, onInput: live((v) => (inst.width = v)), onCommit: commit((v) => (inst.width = Math.max(1, v))) }), num({ label: "H", value: b.h, min: 1, onInput: live((v) => (inst.height = v)), onCommit: commit((v) => (inst.height = Math.max(1, v))) }),
        ibtn("undo", "Исходный размер", () => { snapshot(); delete inst.width; delete inst.height; changed(); renderProps(); draw(); }, { size: 14 })) : null,
      !isTm ? prop("Угол", num({ label: "°", value: inst.angle || 0, onInput: live((v) => (inst.angle = v)), onCommit: commit((v) => { inst.angle = ((v % 360) + 360) % 360; if (!inst.angle) delete inst.angle; }) }),
        num({ label: "α", value: inst.opacity ?? 1, step: 0.01, min: 0, max: 1, title: "Непрозрачность", onInput: live((v) => (inst.opacity = v)), onCommit: commit((v) => { inst.opacity = v; if (v === 1) delete inst.opacity; }) })) : null,
      def.kind === "sprite" || def.kind === "tiled" ? prop("Отразить", toggle(!!inst.flipX, (v) => { snapshot(); if (v) inst.flipX = true; else delete inst.flipX; changed(); draw(); }, "X"), toggle(!!inst.flipY, (v) => { snapshot(); if (v) inst.flipY = true; else delete inst.flipY; changed(); draw(); }, "Y")) : null));
    const sceneButton = def.behaviors?.find((b) => b.type === "button" && b.clickAction === "gotoScene");
    out.push(section("Экземпляр", { key: "i-inst" },
      prop("Имя", textField(inst.name || "", (v) => { snapshot(); v = v.trim(); if (v) inst.name = v; else delete inst.name; changed(); renderOutline(); renderProps(); }, { placeholder: 'для game.find("…")' })),
      prop("Слой", selectField(Object.fromEntries(layers().map((l) => [l.name, l.name])), instLayer(inst), (v) => moveToLayer([inst], v))),
      sceneButton ? prop("Переход", selectField({
        "": sceneButton.targetScene ? "По умолчанию · " + sceneButton.targetScene : "По умолчанию (не задан)",
        ...Object.fromEntries(S.project.scenes.map((s) => [s.name, s.name])),
      }, inst.props?.buttonTargetScene || "", (v) => {
        snapshot();
        if (v) (inst.props ||= {}).buttonTargetScene = v;
        else if (inst.props) delete inst.props.buttonTargetScene;
        changed();
      })) : null,
      prop("Порядок", h("div", { class: "tool-row" }, ibtn("up", "Выше (])", () => reorder(1), { size: 14 }), ibtn("down", "Ниже ([)", () => reorder(-1), { size: 14 }), btn("Наверх", () => reorder(2), { cls: "ghost" }), btn("Вниз", () => reorder(-2), { cls: "ghost" })))));
    if (def.kind === "text") {
      const key = inst.textKey ?? def.textKey;
      const literal = inst.text ?? def.text ?? "";
      out.push(section("Текст", { key: "i-text" },
        keyField(inst.textKey, (key) => {
          snapshot();
          if (key === "*") delete inst.textKey; else inst.textKey = key;
          changed(); renderProps(); draw();
        }, literal, def.textKey || ""),
        key ? translatedField(key, literal, 3) : editField((onInput, onCommit) => textField(literal, onCommit, { area: true, rows: 3, onInput }), (v) => { inst.text = v; }),
        prop("Размер", num({ label: "px", value: inst.props?.fontSize ?? def.fontSize ?? 24, min: 1, onInput: live((v) => { inst.props ||= {}; inst.props.fontSize = v; }), onCommit: commit((v) => { inst.props ||= {}; inst.props.fontSize = v; }) }))));
    }
    const vars = Object.entries(def.vars || {});
    if (vars.length) {
      out.push(section("Переменные экземпляра", { key: "i-vars", badge: vars.length }, vars.map(([k, dv]) => {
        const cur = inst.vars?.[k];
        const set = (v) => { snapshot(); inst.vars ||= {}; if (v === dv || v === undefined) delete inst.vars[k]; else inst.vars[k] = v; if (!Object.keys(inst.vars).length) delete inst.vars; changed(); };
        if (typeof dv === "boolean") return prop(k, toggle(cur ?? dv, set));
        if (typeof dv === "number") return prop(k, num({ value: cur ?? dv, onCommit: set }), cur !== undefined ? ibtn("undo", `Сбросить к ${dv}`, () => { set(undefined); renderProps(); }, { size: 14 }) : null);
        return prop(k, textField(cur ?? "", (v) => set(v === "" ? undefined : v), { placeholder: String(dv) }));
      })));
    }
    out.push(refInspector(inst, def));
    if (isTm) out.push(tilemapSection(inst, def));
    out.push(...typeSections(def));
    return out;
  }

  function typeSections(def) {
    const ctx = { key: "insp", save: () => { changed(); emit("objectchange", def.name); draw(); }, render: () => renderProps() };
    return [
      behaviorsSection(def, ctx),
      def.kind !== "tilemap" ? kindSection(def, ctx) : null,
      commonSection(def, ctx),
      varsSection(def, ctx),
      h("div", { class: "insp-div" }, "Все экземпляры ", h("b", {}, def.name), " · ", h("span", { "data-instance-count": def.name }, countInstances(def.name)), " на сценах"),
    ].filter(Boolean);
  }

  function tilemapSection(tm, def) {
    const tw = def.tileWidth || 32, th = def.tileImageHeight || def.tileHeight || 32;
    const pal = h("div", { class: "palette-img" });
    const im = img(def.image);
    if (im) {
      const z = Math.max(1, Math.min(3, Math.floor(260 / im.naturalWidth) || 1));
      const c = h("canvas", { width: im.naturalWidth * z, height: im.naturalHeight * z });
      const cg = c.getContext("2d");
      cg.imageSmoothingEnabled = false;
      cg.drawImage(im, 0, 0, c.width, c.height);
      const tcols = Math.max(1, Math.floor(im.naturalWidth / tw));
      cg.strokeStyle = "#6ea6ff"; cg.lineWidth = 2;
      cg.strokeRect((tool.tile % tcols) * tw * z + 1, Math.floor(tool.tile / tcols) * th * z + 1, tw * z - 2, th * z - 2);
      c.onclick = (e) => { const r = c.getBoundingClientRect(); tool.tile = Math.floor((e.clientY - r.top) / (th * z)) * tcols + Math.floor((e.clientX - r.left) / (tw * z)); setMode(tileMode() ? tool.mode : "paint"); };
      pal.append(c);
    } else pal.append(h("div", { class: "empty" }, "Задайте картинку тайлсета в настройках объекта ниже."));
    return section("Тайлмап", { key: "i-tm" },
      prop("Сетка", num({ label: "↔", value: tm.tiles.cols, min: 1, title: "Колонки", onCommit: (v) => resizeTilemap(tm, Math.max(1, v | 0), tm.tiles.rows) }), num({ label: "↕", value: tm.tiles.rows, min: 1, title: "Ряды", onCommit: (v) => resizeTilemap(tm, tm.tiles.cols, Math.max(1, v | 0)) })),
      prop("Инструмент", seg({ select: icon("cursor", 14), paint: icon("brush", 14), rect: icon("tileRect", 14), erase: icon("eraser", 14) }, tool.mode === "stamp" ? "select" : tool.mode, setMode)),
      h("div", { class: "tool-row", style: "margin-top:4px" }, btn("Залить", () => { snapshot(); tm.tiles.data.fill(tool.tile); changed(); draw(); }, { cls: "ghost" }), btn("Очистить", () => { snapshot(); tm.tiles.data.fill(-1); changed(); draw(); }, { cls: "ghost" })),
      pal);
  }

  function multiInspector() {
    const items = [...sel];
    const same = (f) => { const v = f(items[0]); return items.every((i) => f(i) === v) ? v : undefined; };
    const box = () => { let l = Infinity, t = Infinity; for (const i of items) { const a = aabb(i); l = Math.min(l, a.l); t = Math.min(t, a.t); } return { l, t }; };
    const bb = box();
    const types = [...new Set(items.map((i) => i.type))];
    const moveBy = (axis) => { let last = axis === "x" ? bb.l : bb.t; return (v) => { const d = v - last; last = v; for (const i of items) i[axis] += d; }; };
    const mx = moveBy("x"), my = moveBy("y");
    const W = same((i) => instBox(i).w), H = same((i) => instBox(i).h), A = same((i) => i.angle || 0), O = same((i) => i.opacity ?? 1);
    const setAll = (fn) => (v) => { for (const i of items) fn(i, v); };
    const out = [inspHead(icon("copy", 16), `Выбрано: ${items.length}`, types.length === 1 ? types[0] : `${types.length} типов`, [ibtn("copy", "Дублировать (Ctrl+D)", () => duplicateSel()), ibtn("trash", "Удалить (Del)", deleteSel)])];
    out.push(h("div", { class: "insp-div" }, "Выбранные экземпляры"));
    out.push(btn("Сохранить выделение как шаблон…", saveTemplate, { cls: "ghost" }));
    out.push(section("Выравнивание", { key: "m-align" },
      h("div", { class: "tool-row" },
        ibtn("alL", "По левому краю", () => align("l")), ibtn("alCH", "По центру (гориз.)", () => align("ch")), ibtn("alR", "По правому краю", () => align("r")),
        h("span", { class: "sep", style: "width:1px;background:var(--line-2);margin:0 4px" }),
        ibtn("alT", "По верху", () => align("t")), ibtn("alCV", "По центру (верт.)", () => align("cv")), ibtn("alB", "По низу", () => align("b")),
        h("span", { class: "sep", style: "width:1px;background:var(--line-2);margin:0 4px" }),
        ibtn("distH", "Распределить по горизонтали", () => align("dh"), { attrs: { disabled: items.length < 3 || undefined } }), ibtn("distV", "Распределить по вертикали", () => align("dv"), { attrs: { disabled: items.length < 3 || undefined } }))));
    out.push(section("Трансформ", { key: "m-tr" },
      prop("Позиция", positionField({ label: "X", value: bb.l, title: "Левый край группы" }, mx), positionField({ label: "Y", value: bb.t, title: "Верхний край группы" }, my)),
      prop("Размер", num({ label: "W", value: W, mixed: W === undefined, min: 1, onInput: live(setAll((i, v) => (i.width = v))), onCommit: commit(setAll((i, v) => (i.width = v))) }), num({ label: "H", value: H, mixed: H === undefined, min: 1, onInput: live(setAll((i, v) => (i.height = v))), onCommit: commit(setAll((i, v) => (i.height = v))) })),
      prop("Угол", num({ label: "°", value: A, mixed: A === undefined, onInput: live(setAll((i, v) => (i.angle = v))), onCommit: commit(setAll((i, v) => (i.angle = v))) }), num({ label: "α", value: O, mixed: O === undefined, step: 0.01, min: 0, max: 1, onInput: live(setAll((i, v) => (i.opacity = v))), onCommit: commit(setAll((i, v) => (i.opacity = v))) })),
      prop("Слой", selectField({ "": "—", ...Object.fromEntries(layers().map((l) => [l.name, l.name])) }, same(instLayer) ?? "", (v) => v && moveToLayer(items, v))),
      prop("Порядок", h("div", { class: "tool-row" }, btn("Наверх", () => reorder(2), { cls: "ghost" }), btn("Вниз", () => reorder(-2), { cls: "ghost" })))));
    if (types.length === 1) out.push(...typeSections(objDef(types[0])));
    return out;
  }

  function sceneInspector(s) {
    const out = [inspHead(icon("scene", 16), s.name, `сцена · ${s.instances.length} объектов`, [
      ibtn("edit", "Переименовать", () => renameScene(s)),
      ibtn("code", s.script ? "Скрипт сцены" : "Создать скрипт сцены", () => ensureSceneScript(s)),
      ibtn("play", "Запустить сцену", () => run(s.name)),
    ])];
    out.push(section("Сцена", { key: "s-scene" },
      prop("Размер", num({ label: "W", value: s.width || 1280, min: 1, onCommit: commit((v) => (s.width = v)) }), num({ label: "H", value: s.height || 720, min: 1, onCommit: commit((v) => (s.height = v)) })),
      prop("Фон", editField((onInput, onCommit) => colorField(s.background || "#000000", onCommit, onInput), (v) => { s.background = v; })),
      prop("Скрипт", h("span", { class: "muted", style: "flex:1;overflow:hidden;text-overflow:ellipsis" }, s.script ? s.script.replace(/^scripts\//, "") : "нет"), btn(s.script ? "Открыть" : "Создать", () => ensureSceneScript(s), { cls: "ghost" })),
    ));
    const l = layers()[layerIdx] || layers()[0];
    const par = l.parallax || [1, 1];
    const isUI = par[0] === 0 && par[1] === 0;
    out.push(section(`Слой «${l.name}»`, { key: "s-layer", actions: [ibtn("list", "Показать слои", () => showLeft("outline"), { size: 14 })] },
      prop("UI-слой", toggle(isUI, (v) => { snapshot(); if (v) { l.parallax = [0, 0]; l.zoomRate = 0; } else { delete l.parallax; delete l.zoomRate; } changed(); renderAll(); }, "не двигается с камерой")),
      !isUI ? prop("Параллакс", num({ label: "X", value: par[0], step: 0.05, onCommit: commit((v) => { l.parallax = [v, (l.parallax || [1, 1])[1]]; }) }), num({ label: "Y", value: par[1], step: 0.05, onCommit: commit((v) => { l.parallax = [(l.parallax || [1, 1])[0], v]; }) })) : null,
      prop("Видим в игре", toggle(l.visible !== false, (v) => { snapshot(); if (v) delete l.visible; else l.visible = false; changed(); })),
      !isUI ? prop("Сортировка по Y", toggle(!!l.ySort, (v) => { snapshot(); if (v) l.ySort = true; else delete l.ySort; changed(); renderProps(); draw(); }, "кто ниже — тот впереди")) : null,
      !isUI && l.ySort ? hint("Для изометрии и вида сверху: персонажи заходят за стены и деревья. Сортировка идёт по нижнему краю объекта (ногам), тайлмап — по рядам клеток. Пол лучше держать на отдельном слое ниже.") : null,
    ));
    return out;
  }

  function renderAll() { renderProps(); renderOutline(); renderToolbar(); updateHint(); draw(); }

  // ---------------------------------------------------------------- lifecycle
  const ro = new ResizeObserver(() => resize());
  ro.observe(stage);
  const unsubscribe = [
    on("change", () => {
      if (tool.template && !S.project.templates?.includes(tool.template)) setMode("select");
      draw();
      if (S.active !== tab) return;
      const counter = document.querySelector("#props [data-instance-count]");
      if (counter) counter.textContent = countInstances(counter.dataset.instanceCount);
    }),
    on("redraw", draw),
    on("layout", () => requestAnimationFrame(resize)),
    on("objectchange", () => { if (S.active === tab) draw(); }),
    on("behaviormeta", () => { if (S.active === tab && sel.size) renderProps(); }),
  ];
  renderToolbar();
  requestAnimationFrame(() => { resize(); fit(); });
  return {
    ownsProps: true,
    ownsStatus: true,
    outline: true,
    onShow() { requestAnimationFrame(() => { resize(); }); renderToolbar(); renderProps(); renderOutline(); updateStatus(); },
    revealInstance(inst) { select([inst], { reveal: true }); focusSel(); },
    onHide() { if (drag?.kind === "rect") drag = null; if (["stamp", "template", "joint", "ragdoll", "ref"].includes(tool.mode)) setMode("select"); },
    dispose() { unsubscribe.forEach((off) => off()); ro.disconnect(); removeEventListener("keydown", keydown); removeEventListener("keyup", keyup); removeEventListener("mousemove", onMove); removeEventListener("mouseup", onUp); },
    updateHistory(update) {
      if (tool.stamp) {
        const stamp = { type: tool.stamp };
        update(stamp);
        tool.stamp = stamp.type;
      }
      history.updateInstances(update);
    },
    startStamp,
    startTemplate,
    pickObject,
    commands: () => [
      { label: "Сцена: показать всю", detail: "Home", icon: "fit", run: fit },
      { label: "Сцена: к выделенному", detail: "F", icon: "target", run: focusSel },
      { label: "Сцена: выделить всё", detail: "Ctrl+A", icon: "cursor", run: () => select(sc().instances.filter(editable)) },
      sel.size ? { label: "Сцена: удалить выделенное", detail: "Del", icon: "trash", run: deleteSel } : null,
      sel.size ? { label: "Сцена: дублировать", detail: "Ctrl+D", icon: "copy", run: () => duplicateSel() } : null,
      sel.size ? { label: "Сохранить выделение как шаблон…", icon: "save", run: saveTemplate } : null,
      sel.size > 1 ? { label: "Выровнять по левому краю", icon: "alL", run: () => align("l") } : null,
      sel.size > 1 ? { label: "Выровнять по верху", icon: "alT", run: () => align("t") } : null,
      sel.size > 2 ? { label: "Распределить по горизонтали", icon: "distH", run: () => align("dh") } : null,
      { label: "Сцена: новый слой", icon: "layers", run: addLayer },
      { label: gridCfg.snap ? "Сцена: выключить привязку" : "Сцена: включить привязку", detail: "G", icon: "magnet", run: () => { toggleGrid("snap"); } },
      ...sc().instances.filter((i) => i.name).map((i) => ({ label: `Найти на сцене: ${i.name}`, detail: i.type, icon: "target", section: "На сцене", run: () => { select([i], { reveal: true }); focusSel(); } })),
    ].filter(Boolean),
  };
}
