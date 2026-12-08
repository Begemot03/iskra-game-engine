// Iskra editor — shell: project state, docks, project tree, tabs, palette, console, assets, settings.
import { isSkeletonFormat } from "/runtime/spine-animator.js";
import { KIND_TITLES, defaultObject, SCALE_MODES, UI_COMPONENTS } from "/runtime/schema.js";
import { h, icon, ibtn, btn, kbd, KIND_ICON, prop, textField, toggle, selectField, num, section, hint } from "./ui.js";
import { openPalette, paletteOpen } from "./palette.js";
import * as SceneEd from "./scene.js";
import * as ObjectEd from "./object.js";
import * as Code from "./code.js";
import * as Paint from "./paint.js";
import { invalidateSkeleton } from "./spine.js";
import { openTranslations, previewLocale } from "./localization.js";
import * as Docs from "./docs.js";
import { openInputActions } from "./input-actions.js";

import { remapCopiedRefs, pruneJoints } from "./instance-refs.js";
import { pruneTemplateLinks } from "./scene-templates.js";
import { assetUses } from "./asset-uses.js";
import { projectProblems } from "./project-check.js";

export { h };
export const S = { project: null, files: [], images: new Map(), tabs: [], active: null, dirty: false };
export const $ = (sel, root = document) => root.querySelector(sel);

// ------------------------------------------------------------------ helpers
const listeners = {};
export function on(e, f) {
  const callbacks = listeners[e] ||= new Set();
  callbacks.add(f);
  return () => callbacks.delete(f);
}
export const emit = (e, ...a) => listeners[e]?.forEach((f) => f(...a));
export const clone = (o) => JSON.parse(JSON.stringify(o));
export function uniqueName(base, taken) {
  const set = new Set(taken);
  if (!set.has(base)) return base;
  let i = 2;
  while (set.has(base + i)) i++;
  return base + i;
}
export const validIdent = (s) => /^[A-Za-zА-Яа-яЁё_][\wА-Яа-яЁё]*$/.test(s);
const store = {
  get(k, d) { try { const v = localStorage.getItem("iskra:" + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("iskra:" + k, JSON.stringify(v)); } catch {} },
};
export { store };

// ------------------------------------------------------------------ server api
const enc = (p) => p.split("/").map(encodeURIComponent).join("/");
const scope = location.pathname.match(/^\/p\/[a-f0-9]+/)?.[0] || "";
async function request(path, options) {
  const r = await fetch(scope + path, options);
  if (!r.ok) throw new Error(`${path}: ${await r.text() || r.status}`);
  return r;
}
export const api = {
  url: (p) => scope + "/project/" + enc(p),
  async text(p) { return (await request("/project/" + enc(p) + "?t=" + Date.now())).text(); },
  async put(p, body) { await request("/project/" + enc(p), { method: "PUT", body }); },
  async del(p) { await request("/project/" + enc(p), { method: "DELETE" }); },
  async files() { S.files = (await (await request("/api/files")).json()).map((f) => f.path); return S.files; },
};

// Concurrent callers wait for the same write. The caller records the revision it sent.
export function sharedSave(write) {
  let pending;
  return () => pending ||= write().finally(() => { pending = null; });
}

let saveTimer = null, projectRevision = 0;
function saveError(e) { setSave("ошибка сохранения"); toast(e.message, true); }
export function changed(opts = {}) {
  projectRevision++;
  S.dirty = true;
  setSave("изменено");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveProject().catch(saveError), opts.now ? 0 : 500);
  emit("change");
}
export const saveProject = sharedSave(async () => {
  clearTimeout(saveTimer);
  while (S.dirty) {
    const revision = projectRevision;
    await api.put("project.json", JSON.stringify(S.project, null, 1));
    S.dirty = revision !== projectRevision;
    if (!S.dirty) emit("projectsaved");
  }
  setSave(anyTabDirty() ? "изменено" : "сохранено");
});
export async function saveAll() {
  try {
    do {
      await saveProject();
      for (const tab of S.tabs) if (tab.ctl.save) await tab.ctl.save();
    } while (S.dirty || anyTabDirty());
    setSave("сохранено");
    return true;
  } catch (e) { saveError(e); return false; }
}
const anyTabDirty = () => S.tabs.some((t) => t.ctl.isDirty?.());
function setSave(t) { const el = $("#save-status"); if (el) el.textContent = t; }

// ------------------------------------------------------------------ images
export function img(name) {
  if (!name) return null;
  let e = S.images.get(name);
  const def = (S.project.assets.images || []).find((i) => i.name === name);
  if (!def) return null;
  if (!e || e.file !== def.file) {
    const im = new Image();
    e = { file: def.file, img: im, ok: false };
    im.onload = () => { e.ok = true; emit("redraw"); scheduleTree(); };
    im.src = api.url(def.file) + "?t=" + Date.now();
    S.images.set(name, e);
  }
  return e.ok ? e.img : null;
}
export function objFrame(def) {
  if (!def) return null;
  if (def.kind === "sprite") {
    const a = (def.animations || [])[0];
    if (!a) return null;
    const im = img(a.image);
    if (!im) return null;
    const fw = a.frameWidth || im.naturalWidth, fh = a.frameHeight || im.naturalHeight;
    const cols = Math.max(1, Math.floor(im.naturalWidth / fw));
    const f = a.frames && a.frames.length ? a.frames[0] : 0;
    if (typeof f === "object") return { img: img(f.image) || im, sx: f.x || 0, sy: f.y || 0, sw: f.w || im.naturalWidth, sh: f.h || im.naturalHeight };
    return { img: im, sx: (f % cols) * fw, sy: Math.floor(f / cols) * fh, sw: fw, sh: fh };
  }
  const im = img(def.image);
  return im ? { img: im, sx: 0, sy: 0, sw: im.naturalWidth, sh: im.naturalHeight } : null;
}
/** Small thumbnail (canvas) of an object, or its kind icon */
export function thumb(def, size = 16) {
  const f = objFrame(def);
  if (!f || def.kind === "tilemap") return icon(KIND_ICON[def.kind] || "box", 14);
  const c = h("canvas", { width: size * 2, height: size * 2, style: `width:${size}px;height:${size}px` });
  const g = c.getContext("2d");
  g.imageSmoothingEnabled = false;
  const k = Math.min((size * 2) / f.sw, (size * 2) / f.sh);
  const w = f.sw * k, hh = f.sh * k;
  try { g.drawImage(f.img, f.sx, f.sy, f.sw, f.sh, (size * 2 - w) / 2, (size * 2 - hh) / 2, w, hh); } catch {}
  return c;
}
export const objDef = (name) => S.project.objects.find((o) => o.name === name);
export const sceneDef = (name) => S.project.scenes.find((s) => s.name === name);
export const activeScene = () => (S.active && S.active.key.startsWith("scene:") ? S.active : null);

// ------------------------------------------------------------------ overlays
export function modal(title, build, okText = "OK") {
  return new Promise((resolve) => {
    const body = h("div", { class: "modal-b" });
    const close = (v) => { ov.remove(); document.removeEventListener("keydown", key, true); resolve(v); };
    const getter = build(body, close);
    const ok = () => { const v = getter ? getter() : true; if (v !== false && v !== undefined) close(v); };
    const key = (e) => {
      if (e.key === "Escape") { e.stopPropagation(); close(null); }
      if (e.key === "Enter" && !e.target.closest("textarea,button")) { e.preventDefault(); e.stopPropagation(); ok(); }
    };
    const ov = h("div", { class: "overlay dim", onmousedown: (e) => { if (e.target === ov) close(null); } },
      h("div", { class: "modal" }, h("div", { class: "modal-h" }, title), body,
        h("div", { class: "modal-f" }, btn("Отмена", () => close(null), { cls: "ghost" }), okText ? btn(okText, ok, { cls: "primary" }) : null)));
    document.body.append(ov);
    document.addEventListener("keydown", key, true);
    setTimeout(() => { const f = body.querySelector("input,select,textarea"); if (f) { f.focus(); f.select?.(); } }, 20);
  });
}
export function prompt(title, value = "", label = "Имя") {
  return modal(title, (body) => {
    const inp = h("input", { class: "txt", value });
    body.append(prop(label, inp));
    return () => inp.value.trim() || false;
  });
}
export function confirm(title, text) {
  return modal(title, (body) => { body.append(h("div", { class: "hint", style: "margin:0" }, text)); return () => true; }, "Да");
}
export function toast(msg, err = false) {
  const t = h("div", { class: "toast" + (err ? " err" : "") }, msg);
  $("#toasts").append(t);
  setTimeout(() => t.remove(), err ? 6000 : 2600);
}
/** items: { label, icon, key, fn, danger } or "-" */
export function menu(x, y, items) {
  document.querySelectorAll(".menu").forEach((m) => m.remove());
  const m = h("div", { class: "menu", style: `left:${x}px;top:${y}px` }, items.filter(Boolean).map((it) => it === "-" ? h("div", { class: "ms" }) :
    h("div", { class: "mi" + (it.danger ? " danger" : ""), onclick: () => { m.remove(); it.fn(); } }, it.icon ? icon(it.icon, 14) : h("span", { style: "width:14px" }), it.label, it.key ? h("span", { class: "k" }, it.key) : null)));
  m.style.left = "0px"; // measure at natural width (near the right edge the box would shrink and wrap)
  document.body.append(m);
  const r = m.getBoundingClientRect();
  m.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 4)) + "px";
  if (y + r.height > innerHeight) m.style.top = Math.max(4, innerHeight - r.height - 4) + "px";
  setTimeout(() => document.addEventListener("mousedown", function off(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener("mousedown", off); } }), 0);
}
export function menuAt(el, items) { const r = el.getBoundingClientRect(); menu(r.left, r.bottom + 2, items); }

// ------------------------------------------------------------------ tabs
export function openTab(key, title, factory) {
  let t = S.tabs.find((t) => t.key === key);
  if (!t) {
    const el = h("div", { class: "view" });
    $("#views").append(el);
    t = { key, title, el, ctl: null };
    S.tabs.push(t);
    t.ctl = factory(el, t) || {};
  }
  activate(t);
  return t;
}
export function activate(t) {
  if (S.active && S.active !== t) { S.active.el.classList.remove("active"); S.active.ctl.onHide?.(); }
  $("#welcome")?.remove();
  if (S.active !== t && t.key.startsWith("scene:")) launchScene = sceneDef(t.key.slice(6));
  S.active = t;
  updateLaunchLabel();
  t.el.classList.add("active");
  t.ctl.onShow?.();
  if (!t.ctl.ownsProps) setProps(t.ctl.props ? t.ctl.props() : null);
  if (!t.ctl.outline) setOutline(null);
  if (!t.ctl.ownsStatus) setStatus("");
  renderTabs();
  scheduleTree();
  store.set("lastTab:" + S.project.name, t.key);
}
export async function closeTab(t) {
  if (t.ctl.isDirty?.() && !(await confirm("Закрыть без сохранения?", `В «${t.title}» есть несохранённые изменения.`))) return;
  t.ctl.dispose?.();
  t.el.remove();
  const i = S.tabs.indexOf(t);
  S.tabs.splice(i, 1);
  if (S.active === t) {
    S.active = null;
    const n = S.tabs[i] || S.tabs[i - 1];
    if (n) activate(n);
    else { setProps(null); setOutline(null); setStatus(""); showWelcome(); scheduleTree(); }
  }
  renderTabs();
}
export function renameTab(oldKey, newKey, title) {
  const t = S.tabs.find((t) => t.key === oldKey);
  if (t) { t.key = newKey; t.title = title; t.ctl.renamed?.(title); renderTabs(); }
}
export function closeTabByKey(key) { const t = S.tabs.find((t) => t.key === key); if (t) { t.ctl.isDirty = () => false; closeTab(t); } }
const TAB_ICON = { scene: "scene", object: "box", script: "code", settings: "gear", translations: "type", controls: "keyboard", image: "image", animation: "image", docs: "list" };
export function renderTabs() {
  const nav = $("#tabs");
  nav.innerHTML = "";
  for (const t of S.tabs) {
    const kind = t.key.split(":")[0];
    nav.append(h("div", { class: "tab" + (t === S.active ? " active" : ""), title: t.key.slice(kind.length + 1),
      onmousedown: (e) => { if (e.button === 1) { e.preventDefault(); closeTab(t); } else if (e.button === 0) activate(t); } },
      icon(TAB_ICON[kind] || "box", 14), h("span", {}, t.title), t.ctl.isDirty?.() ? h("span", { class: "dot" }) : null,
      h("button", { class: "x", title: "Закрыть", onmousedown: (e) => e.stopPropagation(), onclick: (e) => { e.stopPropagation(); closeTab(t); } }, icon("x", 12))));
  }
  const a = S.active;
  const crumb = $("#crumb");
  crumb.innerHTML = "";
  if (a) crumb.append(icon("chevR", 12), a.key.startsWith("script:") ? a.key.slice(7) : a.title);
}
on("tabchange", () => {
  renderTabs();
  setSave(S.dirty || anyTabDirty() ? "изменено" : "сохранено");
});

function showWelcome() {
  if ($("#welcome")) return;
  const k = (keys, t) => [h("span", {}, keys.map((x) => kbd(x))), h("span", {}, t)];
  $("#views").append(h("div", { id: "welcome", class: "view active" }, h("div", { class: "welcome" },
    h("h2", {}, h("span", { class: "brand" }, "✦"), "Искра"),
    h("div", { class: "keys" },
      k(["Ctrl", "P"], "Найти сцену, объект, скрипт"),
      k(["Ctrl", "Shift", "P"], "Все команды"),
      k(["A"], "Добавить объект на сцену"),
      k(["F5"], "Запустить игру"),
      k(["F1"], "Справка: как писать скрипты"),
      k(["Ctrl", "B"], "Панель проекта"),
      k(["Ctrl", "J"], "Консоль игры")),
    h("p", { style: "margin-top:18px;line-height:1.6" }, "Перетащите картинки и звуки в окно — они добавятся в проект. Картинку можно бросить прямо на сцену: создастся спрайт."))));
}

// ------------------------------------------------------------------ docks & panels
export function setProps(content) {
  const p = $("#props");
  p.innerHTML = "";
  p.append(content || h("div"));
}
let leftPanel = "project";
export function setOutline(content) {
  const p = $("#panel-outline");
  p.innerHTML = "";
  p.append(content || h("div", { class: "empty" }, "Откройте сцену, чтобы увидеть её объекты по слоям."));
}
export function showLeft(which) {
  leftPanel = which;
  store.set("leftPanel", which);
  $("#panel-project").classList.toggle("hidden", which !== "project");
  $("#panel-outline").classList.toggle("hidden", which !== "outline");
  $("#left-tabs").querySelectorAll(".dock-tab").forEach((b) => b.classList.toggle("on", b.dataset.p === which));
  $("#dock-left").classList.remove("hidden");
  saveLayout();
}
let statusText = "";
export function setStatus(t) { statusText = t; const el = $("#st-text"); if (el) el.textContent = t; }

function toggleDock(id) {
  if (id === "#dock-right" && S.active?.key.startsWith("object:")) return;
  $(id).classList.toggle("hidden"); saveLayout(); emit("layout");
}
function toggleConsole(force) {
  const c = $("#console");
  c.classList.toggle("hidden", force === undefined ? !c.classList.contains("hidden") : !force);
  saveLayout(); emit("layout");
}
function saveLayout() {
  store.set("layout", {
    left: !$("#dock-left").classList.contains("hidden"), right: !$("#dock-right").classList.contains("hidden"), console: !$("#console").classList.contains("hidden"),
    lw: $("#dock-left").offsetWidth || 250, rw: parseFloat($("#dock-right").style.width) || 300, ch: $("#console").offsetHeight || 180, panel: leftPanel,
  });
}
function initLayout() {
  const L = store.get("layout", {});
  if (L.lw) $("#dock-left").style.width = L.lw + "px";
  if (L.rw) $("#dock-right").style.width = L.rw + "px";
  if (L.ch) $("#console").style.height = L.ch + "px";
  if (L.left === false) $("#dock-left").classList.add("hidden");
  if (L.right === false) $("#dock-right").classList.add("hidden");
  if (L.console) $("#console").classList.remove("hidden");
  leftPanel = L.panel || "project";
  // resizers
  document.querySelectorAll(".resizer").forEach((r) => r.addEventListener("mousedown", (e) => {
    e.preventDefault();
    const dock = r.parentElement, left = r.dataset.dock === "left", x0 = e.clientX, w0 = dock.offsetWidth;
    r.classList.add("drag");
    const mv = (ev) => { dock.style.width = Math.max(180, Math.min(620, w0 + (left ? ev.clientX - x0 : x0 - ev.clientX))) + "px"; emit("layout"); };
    const up = () => { r.classList.remove("drag"); removeEventListener("mousemove", mv); removeEventListener("mouseup", up); saveLayout(); };
    addEventListener("mousemove", mv); addEventListener("mouseup", up);
  }));
  $(".resizer-h").addEventListener("mousedown", (e) => {
    e.preventDefault();
    const c = $("#console"), y0 = e.clientY, h0 = c.offsetHeight;
    const mv = (ev) => { c.style.height = Math.max(80, Math.min(innerHeight * 0.7, h0 + y0 - ev.clientY)) + "px"; emit("layout"); };
    const up = () => { removeEventListener("mousemove", mv); removeEventListener("mouseup", up); saveLayout(); };
    addEventListener("mousemove", mv); addEventListener("mouseup", up);
  });
}

// ------------------------------------------------------------------ project tree
let treeFilter = "";
let treeTimer = 0;
export function scheduleTree() { if (!treeTimer) treeTimer = requestAnimationFrame(() => { treeTimer = 0; renderTree(); }); }
export const renderSidebar = scheduleTree;
const groupOpen = store.get("groups", { scenes: true, objects: true, scripts: true, images: false, sounds: false, fonts: false, skeletons: true });

function revealTreeResource(group, key) {
  showLeft("project");
  groupOpen[group] = true;
  treeFilter = "";
  const filter = $("#panel-project .filter input");
  if (filter) filter.value = "";
  renderTree();
  const row = $(`#panel-project [data-tree-key="${CSS.escape(key)}"]`);
  if (row) {
    row.classList.add("sel");
    row.tabIndex = -1;
    row.focus({ preventScroll: true });
    row.scrollIntoView({ block: "nearest" });
  }
}

function renderTree() {
  const P = S.project;
  if (!P) return;
  const panel = $("#panel-project");
  let tree = panel.querySelector(".tree");
  if (!tree) {
    const inp = h("input", { placeholder: "Фильтр…  (Ctrl+P — поиск везде)", spellcheck: "false" });
    inp.addEventListener("input", () => { treeFilter = inp.value.trim().toLowerCase(); renderTree(); });
    inp.addEventListener("keydown", (e) => { if (e.key === "Escape") { inp.value = ""; treeFilter = ""; renderTree(); inp.blur(); } });
    tree = h("div", { class: "tree" });
    panel.append(h("div", { class: "filter" }, icon("search", 14), inp), tree);
  }
  const scroll = panel.scrollTop;
  tree.innerHTML = "";
  const activeKey = S.active ? S.active.key : "";
  const match = (s) => !treeFilter || s.toLowerCase().includes(treeFilter);

  const group = (id, title, items, onAdd, addTitle, count) => {
    const open = treeFilter ? true : groupOpen[id] !== false;
    tree.append(h("div", { class: "tree-group", onclick: (e) => { if (e.target.closest(".ibtn")) return; groupOpen[id] = !open; store.set("groups", groupOpen); renderTree(); } },
      icon(open ? "chevD" : "chevR", 12), h("span", {}, title), h("span", { class: "cnt" }, (count ?? items.length) || ""), h("span", { class: "grow" }),
      onAdd ? ibtn("plus", addTitle, (e) => { e.stopPropagation(); onAdd(e.currentTarget); }, { size: 14 }) : null));
    if (open) tree.append(...items);
  };
  const row = ({ key, ico, name, meta, open, menu: menuFn, acts = [], drag, title, dim }) => {
    const r = h("div", { class: "tree-row" + (activeKey === key ? " active" : "") + (dim ? " dim" : ""), "data-tree-key": key, title: title || name, onclick: open,
      oncontextmenu: (e) => { if (menuFn) { e.preventDefault(); menuFn(e.clientX, e.clientY); } } },
      h("span", { class: "ico" }, ico), h("span", { class: "name" }, name), meta ? h("span", { class: "meta" }, meta) : null,
      h("span", { class: "acts" }, acts, menuFn ? ibtn("dots", "Действия", (e) => { e.stopPropagation(); const b = e.currentTarget.getBoundingClientRect(); menuFn(b.left, b.bottom); }, { size: 14 }) : null));
    if (drag) { r.draggable = true; r.addEventListener("dragstart", (e) => { e.dataTransfer.setData(drag[0], drag[1]); e.dataTransfer.effectAllowed = "copy"; }); }
    return r;
  };

  if (match("Переводы")) tree.append(row({ key: "translations:", ico: icon("type", 14), name: "Переводы", open: () => openTranslations() }));
  if (match("Управление")) tree.append(row({ key: "controls:", ico: icon("keyboard", 14), name: "Управление", open: () => openInputActions() }));
  group("scenes", "Сцены", P.scenes.filter((s) => match(s.name)).map((s) => row({
    key: "scene:" + s.name, ico: icon("scene", 14), name: s.name, meta: P.settings.startScene === s.name ? "старт" : `${s.instances.length}`,
    open: () => openScene(s.name), menu: (x, y) => sceneMenu(x, y, s),
  })), () => addScene(), "Новая сцена");

  const sceneTab = activeScene();
  if (P.templates?.length) group("templates", "Шаблоны", P.templates.filter(t => match(t.name)).map(t => row({
    key: "template:" + t.name, ico: icon("layers", 14), name: t.name, meta: t.instances.length + " экз.",
    title: "Разместить шаблон на сцене",
    open: () => {
      if (sceneTab) sceneTab.ctl.startTemplate(t);
      else openPalette({ placeholder: "На какой сцене разместить шаблон?", items: P.scenes.map(s => ({
        label: s.name, icon: "scene", run: () => openScene(s.name).ctl.startTemplate(t),
      })) });
    },
    menu: (x, y) => templateMenu(x, y, t),
  })));
  const objRow = (o, nested) => {
    const r = row({
      key: "object:" + o.name, ico: thumb(o), name: o.name, meta: (o.tags || []).join(" "),
      title: `${o.name} — ${KIND_TITLES[o.kind]}. Перетащите на сцену или в папку`,
      open: () => openObject(o.name), menu: (x, y) => objectMenu(x, y, o), drag: ["text/iskra-object", o.name],
      acts: sceneTab ? [ibtn("addBox", "Поставить на открытую сцену", (e) => { e.stopPropagation(); sceneTab.ctl.startStamp?.(o.name); }, { size: 14 })] : [],
    });
    if (nested) r.style.paddingLeft = "38px";
    return r;
  };
  const dropTarget = (el, folder) => {
    el.addEventListener("dragover", (e) => { if ([...e.dataTransfer.types].includes("text/iskra-object")) { e.preventDefault(); el.classList.add("drop"); } });
    el.addEventListener("dragleave", () => el.classList.remove("drop"));
    el.addEventListener("drop", (e) => {
      const n = e.dataTransfer.getData("text/iskra-object");
      el.classList.remove("drop");
      if (!n) return;
      e.preventDefault(); e.stopPropagation();
      const o = objDef(n);
      if (!o || (o.folder || "") === folder) return;
      if (folder) o.folder = folder; else delete o.folder;
      if (folder) groupOpen["f:" + folder] = true;
      changed(); scheduleTree();
    });
  };
  const objs = P.objects.filter((o) => match(o.name) || (o.tags || []).some(match) || (o.folder && match(o.folder)));
  const folders = [...new Set(objs.filter((o) => o.folder).map((o) => o.folder))].sort((x, y) => x.localeCompare(y));
  const objItems = [];
  for (const f of folders) {
    const open = treeFilter ? true : groupOpen["f:" + f] !== false;
    const inside = objs.filter((o) => o.folder === f);
    const fr = h("div", { class: "tree-row folder", title: "Папка. Перетащите объект сюда, чтобы переложить",
      onclick: () => { groupOpen["f:" + f] = !open; store.set("groups", groupOpen); scheduleTree(); },
      oncontextmenu: (e) => { e.preventDefault(); folderMenu(e.clientX, e.clientY, f); } },
      h("span", { class: "ico" }, icon(open ? "chevD" : "chevR", 12)), h("span", { class: "ico" }, icon("folder", 14)), h("span", { class: "name" }, f), h("span", { class: "meta" }, inside.length),
      h("span", { class: "acts" }, ibtn("dots", "Действия", (e) => { e.stopPropagation(); const b = e.currentTarget.getBoundingClientRect(); folderMenu(b.left, b.bottom, f); }, { size: 14 })));
    fr.style.paddingLeft = "6px";
    dropTarget(fr, f);
    objItems.push(fr);
    if (open) objItems.push(...inside.map((o) => objRow(o, true)));
  }
  objItems.push(...objs.filter((o) => !o.folder).map((o) => objRow(o, false)));
  group("objects", "Объекты", objItems, (b) => menuAt(b, [
    ...Object.keys(KIND_TITLES).map((k) => ({ label: KIND_TITLES[k], icon: KIND_ICON[k], fn: () => newObject(k) })),
    "-",
    { label: "Новая папка…", icon: "folder", fn: async () => { const n = await prompt("Новая папка", "Враги", "Папка"); if (n) { groupOpen["f:" + n] = true; toast("Перетащите объекты в папку «" + n + "» или выберите «В папку…» в меню объекта"); folderDraft.add(n); scheduleTree(); } } },
  ]), "Новый объект", objs.length);
  for (const f of folderDraft) if (!folders.includes(f) && !P.objects.some((o) => o.folder === f)) {
    const fr = h("div", { class: "tree-row folder dim" }, h("span", { class: "ico" }), h("span", { class: "ico" }, icon("folder", 14)), h("span", { class: "name" }, f), h("span", { class: "meta" }, "пусто"));
    fr.style.paddingLeft = "6px";
    dropTarget(fr, f);
    const groupEl = [...tree.querySelectorAll(".tree-group")].find((g) => g.textContent.startsWith("Объекты"));
    groupEl?.after(fr);
  }
  const objGroupEl = [...tree.querySelectorAll(".tree-group")].find((g) => g.textContent.startsWith("Объекты"));
  if (objGroupEl) dropTarget(objGroupEl, "");

  const scripts = S.files.filter((f) => f.startsWith("scripts/") && f.endsWith(".js"));
  group("scripts", "Скрипты", scripts.filter((f) => match(f)).map((f) => row({
    key: "script:" + f, ico: icon("code", 14), name: f.replace(/^scripts\//, ""), open: () => openScript(f), menu: (x, y) => scriptMenu(x, y, f),
  })), () => addScript(), "Новый скрипт");

  group("images", "Изображения", (P.assets.images || []).filter((a) => match(a.name)).map((a) => {
    const i = img(a.name);
    return row({ key: "image:" + a.name, ico: i ? h("img", { src: i.src }) : icon("image", 14), name: a.name, meta: i ? `${i.naturalWidth}×${i.naturalHeight}` : "",
      title: "Клик — редактировать. Перетащите на сцену — создастся спрайт", open: () => openImage(a.name), menu: (x, y) => assetMenu(x, y, "images", a), drag: ["text/iskra-image", a.name] });
  }), (b) => menuAt(b, [{ label: "Нарисовать новую…", icon: "brush", fn: async () => { const n = await newImage(); if (n) openImage(n.name); } }, { label: "Нарисовать спрайт…", icon: "box", fn: () => drawSprite() }, { label: "Загрузить…", icon: "download", fn: () => pickFiles("image/*") }]), "Добавить картинку");
  group("sounds", "Звуки", (P.assets.sounds || []).filter((a) => match(a.name)).map((a) => row({
    key: "sound:" + a.name, ico: icon("music", 14), name: a.name, title: "Клик — прослушать", open: () => new Audio(api.url(a.file)).play(), menu: (x, y) => assetMenu(x, y, "sounds", a),
  })), () => pickFiles("audio/*"), "Загрузить звуки");
  group("skeletons", "Скелеты", (P.assets.skeletons || []).filter((a) => match(a.name)).map((a) => row({
    key: "skeleton:" + a.name, ico: icon("bone", 14), name: a.name, title: "Spine Animator. Перетащите на сцену — создастся объект", open: () => openObject(createSkeletonObject(a.name).name),
    menu: (x, y) => assetMenu(x, y, "skeletons", a), drag: ["text/iskra-skeleton", a.name],
  })), () => importSkeleton(), "Импорт из Spine Animator (.json + .png)");
  group("fonts", "Шрифты", (P.assets.fonts || []).filter((a) => match(a.name)).map((a) => row({
    key: "font:" + a.name, ico: icon("font", 14), name: a.name, open: () => {}, menu: (x, y) => assetMenu(x, y, "fonts", a),
  })), () => pickFiles(".ttf,.otf,.woff,.woff2"), "Загрузить шрифты");
  panel.scrollTop = scroll;
}

// ------------------------------------------------------------------ open things
export function openScene(name) { return openTab("scene:" + name, name, (el, t) => SceneEd.create(el, t, name)); }
export function openObject(name) { return openTab("object:" + name, name, (el, t) => ObjectEd.create(el, t, name)); }
export function openScript(path, line) { const t = openTab("script:" + path, path.replace(/^scripts\//, "").replace(/^.*\//, ""), (el, t) => Code.create(el, t, path)); if (line) t.ctl.reveal?.(line); return t; }
export function openImage(name) { return openTab("image:" + name, name, (el, t) => Paint.create(el, t)); }
const animationTabKeys = new WeakMap();
let nextAnimationTab = 0;
export function openAnimation(object, animation) {
  if (!animationTabKeys.has(animation)) animationTabKeys.set(animation, "animation:" + ++nextAnimationTab);
  return openTab(animationTabKeys.get(animation), object.name + " · " + animation.name,
    (el, tab) => Paint.create(el, tab, { object, animation }));
}

export function openDocs(query) {
  openTab("docs:", "Справка", (el) => Docs.create(el));
  const d = Docs.docsApi();
  if (d && query) d.find(query);
}
export function openDocAt(topic, anchor) { openTab("docs:", "Справка", (el) => Docs.create(el)); Docs.docsApi()?.show(topic, anchor); }
export function openSettings() { return openTab("settings:", "Настройки", (el) => createSettings(el)); }

// ------------------------------------------------------------------ context menus
function sceneMenu(x, y, s) {
  const P = S.project;
  menu(x, y, [
    { label: "Открыть", icon: "scene", fn: () => openScene(s.name) },
    { label: "Запустить", icon: "play", fn: () => run(s.name) },
    { label: "Сделать стартовой", icon: "bolt", fn: () => { P.settings.startScene = s.name; changed(); scheduleTree(); } },
    { label: s.script ? "Скрипт сцены" : "Создать скрипт сцены", icon: "code", fn: () => ensureSceneScript(s) },
    "-",
    { label: "Переименовать…", icon: "edit", fn: () => renameScene(s) },
    ...duplicateMenu(s, P.scenes),
    { label: "Удалить", icon: "trash", danger: true, fn: async () => {
      if (P.scenes.length <= 1) return toast("Нельзя удалить последнюю сцену", true);
      if (!(await confirm("Удалить сцену?", `Сцена «${s.name}» будет удалена.`))) return;
      P.scenes.splice(P.scenes.indexOf(s), 1);
      if (P.settings.startScene === s.name) P.settings.startScene = P.scenes[0].name;
      closeTabByKey("scene:" + s.name); changed(); scheduleTree();
    } },
  ]);
}
async function scriptMentions(name) {
  const matches = [], errors = [];
  for (const path of S.files.filter((f) => /\.m?js$/i.test(f))) {
    try {
      const source = await scriptSource(path);
      source.split(/\r?\n/).forEach((text, i) => {
        if (text.includes(name)) matches.push({ path, line: i + 1, text: text.trim() });
      });
    } catch (e) { errors.push(path + " — " + e.message); }
  }
  return { matches, errors };
}
async function showScriptReferences(old, name) {
  const { matches, errors } = await scriptMentions(old);
  if (matches.length) logLine(`«${old}» → «${name}». Проверьте совпадения в скриптах:`);
  for (const match of matches) logLine(match.text, "", match);
  for (const error of errors) logLine(error, "warn");
  if (matches.length || errors.length) toggleConsole(true);
}

function renameBehaviorRefs(kind, old, name) {
  for (const object of S.project.objects) {
    for (const behavior of object.behaviors || []) {
      if (kind === "object" && behavior.type === "npc" && behavior.target === old) behavior.target = name;
      for (const [key, param] of Object.entries(UI_COMPONENTS[behavior.type]?.params || {})) {
        if (param.type === kind && behavior[key] === old) behavior[key] = name;
      }
    }
  }
}

export function renameInstances(update) {
  for (const scene of S.project.scenes) scene.instances.forEach(update);
  for (const template of S.project.templates || []) template.instances.forEach(update);
  SceneEd.updateClipboard(update);
  for (const tab of S.tabs) tab.ctl.updateHistory?.(update);
}

export async function renameScene(s) {
  const P = S.project;
  const n = await prompt("Переименовать сцену", s.name);
  if (!n || n === s.name) return;
  if (sceneDef(n)) return toast("Сцена с таким именем уже есть", true);
  const old = s.name;
  s.name = n;
  if (P.settings.startScene === old) P.settings.startScene = n;
  for (const object of P.objects) {
    for (const behavior of object.behaviors || []) {
      if (behavior.type === "button" && behavior.targetScene === old) behavior.targetScene = n;
    }
  }
  renameInstances((inst) => { if (inst.props?.buttonTargetScene === old) inst.props.buttonTargetScene = n; });
  renameTab("scene:" + old, "scene:" + n, n);
  changed(); scheduleTree();
  await showScriptReferences(old, n);
}
const folderDraft = new Set();
async function moveToFolder(o) {
  const all = [...new Set([...S.project.objects.map((x) => x.folder).filter(Boolean), ...folderDraft])];
  const n = await modal("Переложить в папку", (body) => {
    const inp = h("input", { class: "txt", value: o.folder || "", placeholder: "пусто — без папки", list: "folders-dl" });
    body.append(prop("Папка", inp), h("datalist", { id: "folders-dl" }, all.map((f) => h("option", { value: f }))));
    return () => ({ v: inp.value.trim() });
  });
  if (!n) return;
  if (n.v) { o.folder = n.v; groupOpen["f:" + n.v] = true; } else delete o.folder;
  changed(); scheduleTree();
}
function folderMenu(x, y, f) {
  const P = S.project;
  menu(x, y, [
    { label: "Переименовать…", icon: "edit", fn: async () => { const n = await prompt("Переименовать папку", f, "Папка"); if (!n || n === f) return; for (const o of P.objects) if (o.folder === f) o.folder = n; groupOpen["f:" + n] = true; changed(); scheduleTree(); } },
    { label: "Расформировать (объекты останутся)", icon: "x", fn: () => { for (const o of P.objects) if (o.folder === f) delete o.folder; folderDraft.delete(f); changed(); scheduleTree(); } },
  ]);
}
function objectMenu(x, y, o) {
  const sc = activeScene();
  menu(x, y, [
    sc ? { label: "Поставить на сцену", icon: "addBox", fn: () => sc.ctl.startStamp?.(o.name) } : null,
    { label: "Настроить", icon: "gear", fn: () => openObject(o.name) },
    { label: o.script ? "Открыть скрипт" : "Создать скрипт", icon: "code", fn: () => ensureObjectScript(o) },
    "-",
    { label: "Переименовать…", icon: "edit", fn: () => renameObject(o) },
    { label: o.folder ? `В папку… (сейчас «${o.folder}»)` : "В папку…", icon: "folder", fn: () => moveToFolder(o) },
    ...duplicateMenu(o, S.project.objects),
    { label: "Удалить", icon: "trash", danger: true, fn: () => deleteObject(o) },
  ]);
}
function scriptSource(path) {
  const tab = S.tabs.find((t) => t.key === "script:" + path);
  return tab?.ctl.text?.() ?? api.text(path);
}

export function duplicateMenu(source, collection, onCopy) {
  async function duplicate(withScript) {
    const copy = clone(source);
    try {
      if (withScript) {
        const path = copy.script;
        const dot = path.lastIndexOf(".");
        const stem = dot > path.lastIndexOf("/") ? path.slice(0, dot) : path;
        const ext = path.slice(stem.length);
        const files = await api.files();
        let n = 2;
        while (files.includes(stem + n + ext)) n++;
        copy.script = stem + n + ext;
        const body = await scriptSource(path);
        await request("/project/" + enc(copy.script) + "?new=1", { method: "PUT", body });
        S.files.push(copy.script);
      } else delete copy.script;
      copy.name = uniqueName(source.name, collection.map((item) => item.name));
      if (collection === S.project.scenes) {
        const joints = remapCopiedRefs(copy.instances, new Set(), copy.joints);
        if (copy.joints) copy.joints = joints;
        collection.push(copy);
      } else collection.splice(collection.indexOf(source) + 1, 0, copy);
      changed(); scheduleTree();
      onCopy?.(copy);
    } catch (e) { toast("Не удалось дублировать: " + e.message, true); }
  }
  return source.script ? [
    { label: "Дублировать со своей копией скрипта", icon: "copy", fn: () => duplicate(true) },
    { label: "Дублировать без скрипта", icon: "copy", fn: () => duplicate(false) },
  ] : [{ label: "Дублировать", icon: "copy", fn: () => duplicate(false) }];
}
export function countInstances(name) {
  let count = 0;
  for (const scene of S.project.scenes) for (const inst of scene.instances) if (inst.type === name) count++;
  return count;
}
function templateMenu(x, y, template) {
  const templates = S.project.templates;
  menu(x, y, [
    { label: "Переименовать…", icon: "edit", fn: async () => {
      const name = await prompt("Переименовать шаблон", template.name);
      if (!name || name === template.name) return;
      if (templates.some(t => t.name === name)) return toast("Имя занято", true);
      template.name = name;
      changed(); scheduleTree(); activeScene()?.ctl.onShow();
    } },
    { label: "Удалить шаблон…", icon: "trash", danger: true, fn: async () => {
      if (!await confirm("Удалить шаблон?", "«" + template.name + "» будет удалён из палитры. Размещённые экземпляры сохранятся.")) return;
      S.project.templates = templates.filter(t => t !== template);
      changed(); scheduleTree();
    } },
  ]);
}
export async function deleteObject(o) {
  const P = S.project;
  const used = countInstances(o.name);
  const templates = (P.templates || []).filter(t => t.instances.some(i => i.type === o.name));
  const templateInfo = templates.length ? ` Также экземпляры будут удалены из шаблонов (${templates.length}). Опустевшие шаблоны будут удалены.` : "";
  if (!(await confirm("Удалить объект?", `«${o.name}» и все его экземпляры на сценах (${used} шт.) будут удалены.${templateInfo} Файл скрипта останется.`))) return;
  P.objects.splice(P.objects.indexOf(o), 1);
  for (const s of P.scenes) {
    s.instances = s.instances.filter((i) => i.type !== o.name);
    pruneJoints(s);
  }
  for (const template of templates) {
    template.instances = template.instances.filter(i => i.type !== o.name);
    pruneTemplateLinks(template);
  }
  if (templates.length) P.templates = P.templates.filter(t => t.instances.length);
  closeTabByKey("object:" + o.name); changed(); scheduleTree();
}
export async function renameObject(o, newName) {
  const n = newName ?? (await prompt("Переименовать объект", o.name));
  if (!n || n === o.name) return false;
  if (!validIdent(n)) { toast("Имя: буквы, цифры и _, не с цифры", true); return false; }
  if (objDef(n)) { toast("Объект с таким именем уже есть", true); return false; }
  const old = o.name;
  o.name = n;
  renameInstances((inst) => { if (inst.type === old) inst.type = n; });
  renameBehaviorRefs("object", old, n);
  renameTab("object:" + old, "object:" + n, n);
  changed(); scheduleTree();
  await showScriptReferences(old, n);
  return true;
}
function scriptMenu(x, y, f) {
  menu(x, y, [
    { label: "Открыть", icon: "code", fn: () => openScript(f) },
    { label: "Удалить", icon: "trash", danger: true, fn: async () => {
      if (!(await confirm("Удалить скрипт?", f))) return;
      await api.del(f);
      for (const o of S.project.objects) if (o.script === f) delete o.script;
      for (const s of S.project.scenes) if (s.script === f) delete s.script;
      if (S.project.settings.mainScript === f) delete S.project.settings.mainScript;
      closeTabByKey("script:" + f); changed(); await api.files(); scheduleTree();
    } },
  ]);
}
async function showAssetUses(kind, asset, deleting = false) {
  const { matches, errors } = await scriptMentions(asset.name);
  const uses = assetUses(S.project, kind, asset.name);
  return modal(deleting ? "Удалить файл?" : "Где используется", (body, close) => {
    body.append(h("b", {}, asset.name), h("div", { class: "muted" }, asset.file));
    const list = h("div", { class: "asset-uses" });
    body.append(list);
    function link(label, open) {
      list.append(btn(label, () => { close(false); open(); }, { cls: "ghost" }));
    }
    list.append(h("strong", {}, "Ссылки в проекте · " + uses.length));
    for (const use of uses) {
      if (use.scene) link(use.scene.name + " → " + use.label, () => openScene(use.scene.name).ctl.revealInstance(use.inst));
      else if (use.template) link("Шаблон " + use.template.name + " → " + use.label, () => revealTreeResource("templates", "template:" + use.template.name));
      else link(use.object.name + " → " + use.label, () => openObject(use.object.name).ctl.showPane(use.pane, use.animation));
    }
    list.append(h("strong", {}, "Текстовые совпадения в скриптах · " + matches.length));
    for (const m of matches) link(m.path + ":" + m.line + " · " + m.text, () => openScript(m.path, m.line));
    for (const error of errors) list.append(h("div", { class: "hint" }, "Не удалось проверить " + error));
    if (deleting && uses.length) body.append(h("div", { class: "hint" }, "После удаления перечисленные ссылки потеряют ресурс."));
    return () => true;
  }, deleting ? "Удалить файл" : "Готово");
}
function assetMenu(x, y, kind, a) {
  const P = S.project;
  menu(x, y, [
    { label: "Где используется", icon: "search", fn: () => showAssetUses(kind, a) },
    kind === "images" ? { label: "Редактировать", icon: "brush", fn: () => openImage(a.name) } : null,
    kind === "skeletons" ? { label: "Создать объект", icon: "bone", fn: () => openObject(createSkeletonObject(a.name).name) } : null,
    kind === "skeletons" ? { label: "Обновить (заново импортировать)…", icon: "download", fn: () => importSkeleton() } : null,
    kind === "images" ? { label: "Создать спрайт", icon: "box", fn: () => { const o = createSpriteFromImage(a.name); openObject(o.name); } } : null,
    { label: "Переименовать…", icon: "edit", fn: async () => {
      const n = await prompt("Новое имя", a.name);
      if (!n || n === a.name) return;
      if (P.assets[kind].some((x) => x.name === n)) return toast("Имя занято", true);
      const old = a.name;
      a.name = n;
      if (kind === "images") {
        S.images.delete(old);
        renameTab("image:" + old, "image:" + n, n);
      } else if (kind === "skeletons") invalidateSkeleton(old);
      for (const use of assetUses(P, kind, old)) use.owner[use.key] = n;
      if (kind === "fonts") renameInstances((inst) => { if (inst.props?.font === old) inst.props.font = n; });
      changed(); scheduleTree();
      await showScriptReferences(old, n);
    } },
    { label: "Удалить", icon: "trash", danger: true, fn: async () => {
      if (!(await showAssetUses(kind, a, true))) return;
      try {
        await api.del(a.file);
        P.assets[kind].splice(P.assets[kind].indexOf(a), 1);
        if (kind === "images") { closeTabByKey("image:" + a.name); S.images.delete(a.name); }
        if (kind === "skeletons") invalidateSkeleton(a.name);
        changed(); scheduleTree(); await api.files();
      } catch (e) { toast(e.message, true); }
    } },
  ]);
}

// ------------------------------------------------------------------ creating
const CLASS_FOR = { sprite: "Sprite", text: "Text", tiled: "TiledBackground", tilemap: "Tilemap", particles: "Particles", skeleton: "Skeleton" };
export async function ensureObjectScript(o) {
  if (!o.script) {
    const path = `scripts/${o.name}.js`;
    if (!S.files.includes(path)) {
      await api.put(path, `// Скрипт объекта ${o.name}. this — текущий экземпляр.\nexport default class ${o.name} extends ${CLASS_FOR[o.kind]} {\n  onCreate() {\n  }\n\n  onUpdate(dt) {\n  }\n}\n`);
      await api.files();
    }
    o.script = path;
    changed({ now: true }); scheduleTree();
    emit("objectchange", o.name);
  }
  openScript(o.script);
}
export async function ensureSceneScript(s) {
  if (!s.script) {
    const path = `scripts/scenes/${s.name}.js`;
    if (!S.files.includes(path)) {
      await api.put(path, `// Скрипт сцены ${s.name}\nexport default class extends Scene {\n  onStart() {\n  }\n\n  onUpdate(dt) {\n  }\n}\n`);
      await api.files();
    }
    s.script = path;
    changed({ now: true }); scheduleTree();
  }
  openScript(s.script);
}
export async function ensureMainScript() {
  const P = S.project;
  if (!P.settings.mainScript) {
    const path = "scripts/main.js";
    if (!S.files.includes(path)) await api.put(path, `// Главный скрипт: работает во всех сценах.\nexport default {\n  onStart() {\n    game.vars.score = 0;\n  },\n  onUpdate(dt) {\n  },\n};\n`);
    P.settings.mainScript = path;
    changed({ now: true }); await api.files(); scheduleTree();
  }
  openScript(P.settings.mainScript);
}
export function importSkeleton() {
  const inp = $("#file-input");
  inp.accept = ".json,.png";
  inp.value = "";
  inp.onchange = () => uploadFiles([...inp.files]);
  inp.click();
  toast("Выберите оба файла экспорта: <имя>.json и <имя>.png");
}
export function createSkeletonObject(skelName) {
  const P = S.project;
  const existing = P.objects.find((o) => o.kind === "skeleton" && o.skeleton === skelName);
  if (existing) return existing;
  let name = skelName.replace(/[^\wА-Яа-яЁё]/g, "_").replace(/^(\d)/, "_$1");
  name = uniqueName(name[0].toUpperCase() + name.slice(1), P.objects.map((o) => o.name));
  const o = defaultObject("skeleton", name);
  o.skeleton = skelName;
  P.objects.push(o);
  changed(); scheduleTree();
  return o;
}
export function createSpriteFromImage(imageName) {
  const P = S.project;
  const existing = P.objects.find((o) => o.kind === "sprite" && o.animations?.[0]?.image === imageName);
  if (existing) return existing;
  const im = img(imageName);
  let name = imageName.replace(/[^\wА-Яа-яЁё]/g, "_").replace(/^(\d)/, "_$1");
  name = uniqueName(name[0].toUpperCase() + name.slice(1), P.objects.map((o) => o.name));
  const o = defaultObject("sprite", name);
  o.animations[0].image = imageName;
  if (im) { o.width = im.naturalWidth; o.height = im.naturalHeight; }
  P.objects.push(o);
  changed(); scheduleTree();
  return o;
}
/** Create a blank PNG in assets/. opts: { w, h, name } → asset or null */
export async function newImage(opts = {}) {
  const P = S.project;
  let w = opts.w || 32, hh = opts.h || 32;
  const res = await modal(opts.title || "Новая картинка", (body) => {
    const name = h("input", { class: "txt", value: uniqueName(opts.name || "sprite", (P.assets.images || []).map((a) => a.name)) });
    const W = num({ label: "W", value: w, min: 1, max: 4096, onCommit: (v) => (w = Math.round(v)) });
    const H = num({ label: "H", value: hh, min: 1, max: 4096, onCommit: (v) => (hh = Math.round(v)) });
    const presets = h("div", { class: "tool-row" }, [16, 32, 64, 128].map((s) => btn(`${s}×${s}`, () => { w = hh = s; W.querySelector("input").value = s; H.querySelector("input").value = s; }, { cls: "ghost" })));
    body.append(prop("Имя", name), prop("Размер", W, H), prop("", presets));
    return () => {
      const n = name.value.trim().replace(/[^\wА-Яа-яЁё\-]/g, "_");
      if (!n) return false;
      if ((P.assets.images || []).some((a) => a.name === n)) { toast("Картинка с таким именем уже есть", true); return false; }
      return { name: n };
    };
  }, "Создать");
  if (!res) return null;
  const c = document.createElement("canvas");
  c.width = w; c.height = hh;
  const blob = await new Promise((r) => c.toBlob(r, "image/png"));
  let file = `assets/${res.name}.png`;
  if (S.files.includes(file)) file = `assets/${res.name}_${Date.now() % 10000}.png`;
  await api.put(file, blob);
  P.assets.images.push({ name: res.name, file });
  groupOpen.images = true;
  changed(); await api.files(); scheduleTree();
  return { name: res.name, w, h: hh };
}
/** New image + sprite object using it, opened in the pixel editor */
export async function drawSprite() {
  const a = await newImage({ title: "Нарисовать спрайт", name: "sprite" });
  if (!a) return;
  const P = S.project;
  const o = defaultObject("sprite", uniqueName(a.name[0].toUpperCase() + a.name.slice(1), P.objects.map((x) => x.name)));
  o.animations[0].image = a.name;
  o.width = a.w; o.height = a.h;
  P.objects.push(o);
  changed(); scheduleTree();
  P.assets.images.find((image) => image.name === a.name).animationSheet = true;
  openAnimation(o, o.animations[0]);
  toast(`Создан объект «${o.name}». Рисуйте и сохраните (Ctrl+S).`);
}
async function addScene() {
  const P = S.project;
  const n = await prompt("Новая сцена", uniqueName("Scene", P.scenes.map((s) => s.name)));
  if (!n) return;
  if (sceneDef(n)) return toast("Такая сцена уже есть", true);
  P.scenes.push({ name: n, width: P.settings.width, height: P.settings.height, background: "#22252e", layers: [{ name: "Background" }, { name: "Main" }, { name: "UI", parallax: [0, 0], zoomRate: 0 }], instances: [] });
  changed(); scheduleTree(); openScene(n);
}
/** New object dialog. opts.place → put it on the active scene right away (stamp mode). */
export async function newObject(kind = "sprite", opts = {}) {
  const P = S.project;
  const kinds = Object.keys(KIND_TITLES);
  const base = { sprite: "Sprite", text: "Text", tiled: "Background", tilemap: "Tilemap", particles: "Particles", skeleton: "Skeleton" };
  const res = await modal("Новый объект", (body) => {
    const name = h("input", { class: "txt", value: uniqueName(base[kind], P.objects.map((o) => o.name)) });
    const kindsEl = h("div", { class: "kinds" });
    const imgSel = h("select", { class: "sel" }, h("option", { value: "" }, "— нет —"), (P.assets.images || []).map((i) => h("option", { value: i.name }, i.name)));
    const drawKinds = () => {
      kindsEl.innerHTML = "";
      for (const k of kinds) kindsEl.append(h("button", { class: k === kind ? "on" : "", onclick: () => {
        const auto = !name.value.trim() || name.value.startsWith("undefined") || Object.values(base).some((b) => name.value.startsWith(b));
        kind = k; drawKinds();
        if (auto) name.value = uniqueName(base[k], P.objects.map((o) => o.name));
        imgRow.style.display = k === "text" ? "none" : "";
      } }, icon(KIND_ICON[k], 18), KIND_TITLES[k]));
    };
    const imgRow = prop("Картинка", imgSel);
    drawKinds();
    imgRow.style.display = kind === "text" ? "none" : "";
    body.append(prop("Имя", name), kindsEl, imgRow);
    return () => {
      const n = name.value.trim();
      if (!validIdent(n)) { toast("Имя: буквы, цифры и _, не с цифры", true); return false; }
      if (objDef(n)) { toast("Объект с таким именем уже есть", true); return false; }
      return { name: n, image: imgSel.value };
    };
  }, "Создать");
  if (!res) return null;
  const o = defaultObject(kind, res.name);
  if (res.image) {
    const im = img(res.image);
    if (kind === "sprite") { o.animations[0].image = res.image; if (im) { o.width = im.naturalWidth; o.height = im.naturalHeight; } }
    else o.image = res.image;
    if (kind === "tiled" && im) { o.width = im.naturalWidth; o.height = im.naturalHeight; }
  }
  P.objects.push(o);
  changed(); scheduleTree();
  const sc = activeScene();
  if (opts.place && sc) sc.ctl.startStamp?.(o.name);
  else openObject(o.name);
  return o;
}
async function addScript() {
  const n = await prompt("Новый скрипт", "utils", "Файл");
  if (!n) return;
  const path = `scripts/${n.replace(/\.js$/, "")}.js`;
  if (S.files.includes(path)) return openScript(path);
  await api.put(path, `// Общий модуль. Подключение в другом скрипте:\n// import { hello } from "./${n}.js";\n\nexport function hello() {\n  log("Привет!");\n}\n`);
  await api.files(); scheduleTree(); openScript(path);
}

// ------------------------------------------------------------------ uploads
const EXT = { images: ["png", "jpg", "jpeg", "gif", "webp", "svg"], sounds: ["wav", "mp3", "ogg", "m4a"], fonts: ["ttf", "otf", "woff", "woff2"] };
export async function uploadFiles(files) {
  const P = S.project;
  const added = [];
  files = [...files];
  // Spine Animator exports: <name>.json (Sustav or legacy format) + its atlas png
  for (const f of files.filter((x) => /\.json$/i.test(x.name))) {
    let json = null;
    try { json = JSON.parse(await f.text()); } catch {}
    files.splice(files.indexOf(f), 1);
    if (!json || !isSkeletonFormat(json.format)) { toast(`${f.name}: это не экспорт Spine Animator`, true); continue; }
    const atlasName = json.atlas?.image;
    const png = files.find((x) => x.name === atlasName);
    if (!png) { toast(`${f.name}: выберите вместе с ним атлас «${atlasName}»`, true); continue; }
    files.splice(files.indexOf(png), 1);
    const base = f.name.replace(/\.json$/i, "").replace(/[^\wА-Яа-яЁё\-]/g, "_");
    const dir = `assets/spine/${base}`;
    await api.put(`${dir}/${f.name}`, f);
    await api.put(`${dir}/${atlasName}`, png);
    P.assets.skeletons ||= [];
    const file = `${dir}/${f.name}`;
    let a = P.assets.skeletons.find((x) => x.file === file);
    if (!a) { a = { name: uniqueName(base, P.assets.skeletons.map((x) => x.name)), file }; P.assets.skeletons.push(a); }
    invalidateSkeleton(a.name);
    added.push({ kind: "skeletons", name: a.name });
  }
  for (const f of files) {
    const ext = f.name.split(".").pop().toLowerCase();
    const kind = Object.keys(EXT).find((k) => EXT[k].includes(ext));
    if (!kind) { toast(`Неизвестный тип файла: ${f.name}`, true); continue; }
    const safe = f.name.replace(/[^\wА-Яа-яЁё.\-]/g, "_");
    const path = `assets/${safe}`;
    await api.put(path, f);
    P.assets[kind] ||= [];
    const exist = P.assets[kind].find((a) => a.file === path);
    if (exist) { S.images.delete(exist.name); added.push({ kind, name: exist.name }); continue; }
    const name = uniqueName(safe.replace(/\.[^.]+$/, ""), P.assets[kind].map((a) => a.name));
    P.assets[kind].push({ name, file: path });
    added.push({ kind, name });
  }
  if (added.length) {
    for (const a of added) groupOpen[a.kind] = true;
    changed(); await api.files(); scheduleTree(); emit("redraw");
    toast(`Добавлено: ${added.map((a) => a.name).join(", ")}`);
  }
  return added;
}
export function pickFiles(accept) {
  const inp = $("#file-input");
  inp.accept = accept;
  inp.value = "";
  inp.onchange = () => uploadFiles([...inp.files]);
  inp.click();
}

// ------------------------------------------------------------------ console
let errCount = 0, warnCount = 0;
export function logLine(text, cls = "", source) {
  const el = h("div", { class: cls });
  if (source) el.append(h("a", { onclick: () => openScript(source.path, source.line) }, `${source.path}:${source.line}`), " ");
  const re = /\/project\/(scripts\/[^\s?:)]+\.js)(?:\?[^\s:)]*)?:(\d+)(?::\d+)?/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    el.append(text.slice(last, m.index));
    const [, file, line] = m;
    el.append(h("a", { onclick: () => openScript(file, +line) }, `${file}:${line}`));
    last = re.lastIndex;
  }
  el.append(text.slice(last));
  const body = $("#console-body");
  body.append(el);
  while (body.childNodes.length > 800) body.firstChild.remove();
  body.scrollTop = body.scrollHeight;
  if (cls === "error") { errCount++; toggleConsole(true); }
  if (cls === "warn") warnCount++;
  renderStatus();
}
const chan = new BroadcastChannel("iskra-dev:" + scope + "/project/");
chan.onmessage = (e) => {
  const m = e.data || {};
  if (m.type === "log") logLine(m.msg);
  else if (m.type === "warn") logLine(m.msg, "warn");
  else if (m.type === "error") logLine(m.msg, "error");
  else if (m.type === "started") { errCount = 0; warnCount = 0; logLine(`▶ Игра запущена — сцена ${m.scene}`, "info"); }
};

// ------------------------------------------------------------------ run / export
let previewWin = null, launchScene = null;
async function checkProject() {
  let issues;
  try {
    issues = await projectProblems(S.project, await api.files(), api.text);
  } catch (e) {
    toast("Не удалось проверить проект: " + e.message, true);
    return;
  }
  if (!issues.length) return toast("Проверка завершена. Проблем не найдено.");
  modal("Проверка проекта · " + issues.length, (body, close) => {
    const list = h("div", { class: "asset-uses" });
    for (const issue of issues) {
      list.append(btn(issue.label + " — " + issue.message, () => {
        close();
        if (issue.template) revealTreeResource("templates", "template:" + issue.template.name);
        else if (issue.scene) {
          const tab = openScene(issue.scene.name);
          if (issue.inst) tab.ctl.revealInstance(issue.inst);
        } else if (issue.object) {
          const tab = openObject(issue.object.name);
          if (issue.pane) tab.ctl.showPane(issue.pane);
        } else if (issue.asset) {
          const prefix = { images: "image", sounds: "sound", fonts: "font", skeletons: "skeleton" }[issue.kind];
          revealTreeResource(issue.kind, prefix + ":" + issue.asset.name);
        } else openSettings();
      }, { cls: "ghost" }));
    }
    body.append(list);
  }, null);
}
function startLabel() {
  const first = sceneDef(S.project.settings.startScene) || S.project.scenes[0];
  return first ? "Игра с начала — " + first.name : "Игра с начала";
}
function launchLabel() {
  return launchScene ? "Запустить " + launchScene.name : startLabel();
}
function updateLaunchLabel() {
  if (launchScene && !S.project.scenes.includes(launchScene)) launchScene = null;
  const label = $("#launch-label");
  if (label) label.textContent = launchLabel();
}
on("change", updateLaunchLabel);
export async function run(sceneName, extraPlayer = false) {
  if (sceneName !== undefined) launchScene = sceneDef(sceneName) || null;
  updateLaunchLabel();
  const sc = launchScene?.name;
  const params = new URLSearchParams();
  if (sc) params.set("scene", sc);
  if (previewLocale()) params.set("lang", previewLocale());
  const url = scope + "/play/" + (params.size ? "?" + params : "");
  const opening = extraPlayer || !previewWin || previewWin.closed;
  const player = opening ? window.open("about:blank", extraPlayer ? "_blank" : "iskra-preview" + scope) : previewWin;
  if (!extraPlayer) previewWin = player;
  if (!await saveAll()) {
    if (opening) player?.close();
    return;
  }
  if (player && !player.closed) { player.location.href = url; player.focus(); }
  else toast("Браузер заблокировал окно — разрешите всплывающие окна или откройте " + location.origin + url, true);
}
const kb = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + " МБ" : (b / 1024).toFixed(1) + " КБ");
function logReport(res) {
  const t = res.rows.reduce((a, r) => [a[0] + r.before, a[1] + r.after], [0, 0]);
  logLine(`Сборка: ${res.path}`, "info");
  for (const r of res.rows) logLine(`  ${r.cat.padEnd(10)} ${kb(r.before).padStart(10)} → ${kb(r.after).padStart(10)}   ${r.before ? Math.round(100 - (r.after * 100) / r.before) : 0}% меньше`);
  logLine(`  ${"Итого".padEnd(10)} ${kb(t[0]).padStart(10)} → ${kb(t[1]).padStart(10)}${res.zip ? `   ·   ZIP ${kb(res.zip)}` : ""}`, "info");
  if (res.skipped.length) logLine(`  Не вошли в сборку (не используются): ${res.skipped.join(", ")}`, "warn");
  for (const h of res.hints) logLine("  Совет: " + h, "warn");
  toggleConsole(true); renderStatus();
}
const PLATFORM_TITLES = { web: "Веб (без SDK)", poki: "Poki", crazygames: "CrazyGames", yandex: "Яндекс Игры" };
const curPlatform = () => S.project.settings.platform || "web";
/** platform: undefined = from settings */
async function runBuild(platform, archive = false) {
  if (!await saveAll()) return;
  const plat = platform || curPlatform();
  toast(`Сборка для ${PLATFORM_TITLES[plat] || plat}…`);
  try {
    const response = await request("/api/build?platform=" + encodeURIComponent(plat) + (archive ? "&archive=1" : ""), { method: "POST" });
    const form = archive ? await response.formData() : null;
    const res = form ? JSON.parse(form.get("report")) : await response.json();
    if (!res.ok) throw new Error(res.error);
    logLine(`Площадка: ${PLATFORM_TITLES[res.platform] || res.platform}`, "info");
    logReport(res);
    if (["server", "host"].includes(S.project.settings.networkMode)) logLine("Сервер игры: dist-server/ · запуск: node server.mjs", "info");
    if (form) {
      const name = res.path.split(/[\\/]/).at(-2) || "game";
      const url = URL.createObjectURL(form.get("archive"));
      const link = h("a", { href: url, download: name + (res.platform === "web" ? "" : "-" + res.platform) + ".zip" });
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
    return res;
  } catch (e) { toast(e.message, true); return null; }
}
const exportZip = (platform) => runBuild(platform, true);
async function exportDir(platform) { const r = await runBuild(platform); if (r) toast("Готово: " + r.path); }
function exportMenu(anchor) {
  const cur = curPlatform();
  menuAt(anchor, [
    { label: `Скачать .zip — ${PLATFORM_TITLES[cur]} (из настроек)`, icon: "download", fn: () => exportZip(cur) },
    { label: "Собрать в папку dist/", icon: "folder", fn: () => exportDir(cur) },
    "-",
    ...Object.entries(PLATFORM_TITLES).filter(([k]) => k !== cur).map(([k, t]) => ({ label: `Скачать .zip для ${t}`, icon: "download", fn: () => exportZip(k) })),
    "-",
    { label: "Площадка по умолчанию…", icon: "gear", fn: openSettings },
  ]);
}

// ------------------------------------------------------------------ settings page
function createSettings(el) {
  const P = S.project, st = P.settings;
  const page = h("div", { class: "page" });
  el.append(page);
  const set = (k) => (v) => { st[k] = v; changed(); };
  const render = () => {
    page.innerHTML = "";
    page.append(h("div", { class: "page-in" },
      h("div", { class: "page-head" }, h("span", { style: "font-size:18px;font-weight:600" }, "Настройки проекта")),
      section("Игра", { key: "set-game" },
        prop("Название", textField(st.title, set("title"))),
        prop("Стартовая сцена", selectField(Object.fromEntries(P.scenes.map((s) => [s.name, s.name])), st.startScene, (v) => { st.startScene = v; changed(); scheduleTree(); })),
        prop("Главный скрипт", h("span", { class: "muted", style: "flex:1" }, st.mainScript || "нет"), btn(st.mainScript ? "Открыть" : "Создать", ensureMainScript, { icon: "code" }))),
      section("Мультиплеер", { key: "set-network" },
        prop("Режим", selectField({ off: "Выключен", host: "Ведущий игрок", server: "Серверные правила" }, st.networkMode || "off", async value => {
          if (value === "server" && !S.files.includes("server/rules.mjs")) {
            try {
              await request("/project/server/rules.mjs?new=1", { method: "PUT", body: "/**\n * @param {NetServerRoom} room\n * @returns {NetServerRules}\n */\nexport default function rules(room) {\n  return {\n    join(id) {},\n    command(id, name, data) {},\n    leave(id) {},\n  };\n}\n" });
              await api.files();
            } catch (error) { toast(error.message, true); render(); return; }
          }
          st.networkMode = value; changed(); render();
        })),
        ...(st.networkMode && st.networkMode !== "off" ? [
          prop("Игроков в комнате", num({ value: st.networkCapacity ?? 4, min: 1, max: 256, step: 1, onCommit: v => set("networkCapacity")(Math.round(v)) })),
          prop("Сервер публикации", textField(st.networkUrl || "", set("networkUrl"))),
          ...(st.networkMode === "server" ? [btn("Открыть правила комнаты", () => openScript("server/rules.mjs"), { icon: "code" })] : []),
        ] : [])),
      section("Экран", { key: "set-screen" },
        prop("Разрешение", num({ label: "W", value: st.width, min: 1, onCommit: set("width") }), num({ label: "H", value: st.height, min: 1, onCommit: set("height") })),
        prop("Масштабирование", selectField({ letterbox: "Вписать с полосами", "letterbox-integer": "Вписать целым масштабом (пиксель-арт)", "scale-outer": "Расширять видимую область", stretch: "Растянуть", none: "Без масштабирования" }, st.scaleMode || "letterbox", set("scaleMode"))),
        prop("Пиксель-арт", toggle(!!st.pixelArt, set("pixelArt"), "чёткие пиксели без сглаживания"))),
      section("Сборка", { key: "set-build" },
        prop("Площадка", selectField(PLATFORM_TITLES, st.platform || "web", (v) => { if (v === "web") delete st.platform; else st.platform = v; changed(); render(); })),
        h("div", { class: "muted", style: "font-size:12px;margin:-2px 0 8px;line-height:1.45" },
          (st.platform || "web") === "web"
            ? "Обычная веб-сборка (itch.io, свой сайт). Вызовы platform.* работают, реклама просто не показывается."
            : `При сборке в index.html подключается SDK ${PLATFORM_TITLES[st.platform]}. В превью (F5) реклама симулируется окном, а вызовы platform.* видны в консоли. API одинаковый для всех площадок — F1 → «Площадки и реклама».`),
        prop("Оптимизация", toggle(st.optimize !== false, (v) => { if (v) delete st.optimize; else st.optimize = false; changed(); }, "сжимать картинки, звуки, код и JSON при экспорте"))),
      section("Физика", { key: "set-phys" },
        prop("Гравитация", num({ value: st.gravity ?? 1000, step: 10, onCommit: set("gravity"), suffix: "px/с²" })))));
  };
  render();
  return { onShow: render };
}
void SCALE_MODES;

// ------------------------------------------------------------------ palette: quick open & commands
function quickItems() {
  const P = S.project;
  const items = [];
  for (const s of P.scenes) items.push({ label: s.name, detail: `${s.instances.length} объектов`, icon: "scene", section: "Сцены", run: () => openScene(s.name) });
  for (const o of P.objects) items.push({ label: o.name, detail: KIND_TITLES[o.kind] + ((o.tags || []).length ? " · " + o.tags.join(", ") : ""), icon: () => thumb(o), section: "Объекты", keywords: (o.tags || []).join(" "), run: () => openObject(o.name) });
  for (const f of S.files.filter((f) => f.startsWith("scripts/") && f.endsWith(".js"))) items.push({ label: f.replace(/^scripts\//, ""), icon: "code", section: "Скрипты", run: () => openScript(f) });
  for (const a of P.assets.skeletons || []) items.push({ label: a.name, detail: "скелет", icon: "bone", section: "Скелеты", run: () => openObject(createSkeletonObject(a.name).name) });
  for (const a of P.assets.images || []) items.push({ label: a.name, detail: a.file, icon: "image", section: "Изображения", run: () => openImage(a.name) });
  for (const d of Docs.docIndex()) items.push({ label: d.title, icon: "list", section: "Справка", run: () => openDocAt(d.topic, d.entry) });
  return items;
}
export function commands() {
  const sc = activeScene();
  const list = [
    { label: launchLabel(), detail: "F5", icon: "play", run: () => run() },
    { label: "Проверить проект", icon: "search", run: checkProject },
    launchScene ? { label: startLabel(), icon: "play", run: () => run(null) } : null,
    { label: "Сохранить всё", detail: "Ctrl+S", icon: "save", run: saveAll },
    sc ? { label: "Добавить объект на сцену", detail: "A", icon: "addBox", run: () => sc.ctl.pickObject?.() } : null,
    { label: "Новый объект", icon: "plus", run: () => newObject("sprite", { place: !!sc }) },
    ...Object.keys(KIND_TITLES).map((k) => ({ label: `Новый объект: ${KIND_TITLES[k]}`, icon: KIND_ICON[k], run: () => newObject(k, { place: !!sc }) })),
    { label: "Новая сцена", icon: "scene", run: addScene },
    { label: "Новый скрипт", icon: "code", run: addScript },
    { label: "Новое своё поведение (компонент)…", icon: "bolt", run: () => import("./object.js").then((m) => m.createScriptBehavior(null, {})) },
    { label: "Главный скрипт", icon: "code", run: ensureMainScript },
    { label: "Нарисовать спрайт…", icon: "brush", run: () => drawSprite() },
    { label: "Новая картинка…", icon: "image", run: async () => { const n = await newImage(); if (n) openImage(n.name); } },
    { label: "Загрузить картинки", icon: "image", run: () => pickFiles("image/*") },
    { label: "Импорт скелета из Spine Animator…", icon: "bone", run: importSkeleton },
    { label: "Загрузить звуки", icon: "music", run: () => pickFiles("audio/*") },
    { label: "Переводы", icon: "type", run: () => openTranslations() },
    { label: "Управление", icon: "keyboard", run: () => openInputActions() },
    { label: "Настройки проекта", icon: "gear", run: openSettings },
    hubMode ? { label: "Все проекты (хаб)", icon: "folder", run: toHub } : null,
    { label: "Справка: как писать скрипты", detail: "F1", icon: "list", run: () => openDocs() },
    { label: "Экспорт: скачать .zip", detail: PLATFORM_TITLES[curPlatform()], icon: "download", run: () => exportZip() },
    { label: "Экспорт: собрать в dist/", detail: PLATFORM_TITLES[curPlatform()], icon: "download", run: () => exportDir() },
    ...Object.entries(PLATFORM_TITLES).map(([k, t]) => ({ label: `Экспорт для ${t}: скачать .zip`, icon: "download", run: () => exportZip(k) })),
    { label: "Панель проекта", detail: "Ctrl+B", icon: "panelL", run: () => toggleDock("#dock-left") },
    { label: "Структура сцены", icon: "list", run: () => showLeft("outline") },
    { label: "Инспектор", detail: "Ctrl+Alt+B", icon: "panelR", run: () => toggleDock("#dock-right") },
    { label: "Консоль игры", detail: "Ctrl+J", icon: "terminal", run: () => toggleConsole() },
    { label: "Очистить консоль", icon: "trash", run: () => { $("#console-body").innerHTML = ""; errCount = warnCount = 0; renderStatus(); } },
    S.active ? { label: "Закрыть вкладку", detail: "Ctrl+W", icon: "x", run: () => closeTab(S.active) } : null,
    ...(sc?.ctl.commands?.() || []),
  ];
  return list.filter(Boolean).map((c) => ({ ...c, section: c.section || "Команды" }));
}
export function quickOpen() { openPalette({ placeholder: "Сцены, объекты, скрипты, команды…", items: () => [...quickItems(), ...commands()] }); }
export function commandPalette() { openPalette({ placeholder: "Команда…", items: commands }); }

// ------------------------------------------------------------------ chrome (titlebar / statusbar)
function renderStatus() {
  const sb = $("#statusbar");
  sb.innerHTML = "";
  const L = !$("#dock-left").classList.contains("hidden"), R = !$("#dock-right").classList.contains("hidden"), C = !$("#console").classList.contains("hidden");
  sb.append(
    ibtn("panelL", "Панель проекта (Ctrl+B)", () => { toggleDock("#dock-left"); renderStatus(); }, { on: L, size: 14 }),
    h("button", { class: "ibtn" + (C ? " on" : ""), title: "Консоль игры (Ctrl+J)", onclick: () => { toggleConsole(); renderStatus(); } },
      icon("terminal", 14), h("span", { class: "st-errs" + (errCount ? "" : " zero") }, icon("err", 12)), h("span", {}, errCount), h("span", { style: "color:var(--warn)" }, warnCount ? "⚠ " + warnCount : "")),
    h("span", { class: "st-item", id: "st-text" }, statusText),
    h("span", { class: "grow" }),
    h("span", { class: "st-item" }, `${S.project.objects.length} объектов · ${S.project.scenes.length} сцен`),
    ibtn("panelR", "Инспектор (Ctrl+Alt+B)", () => { toggleDock("#dock-right"); renderStatus(); }, { on: R, size: 14 }));
}
let hubMode = false;
export async function toHub() {
  if (!await saveAll()) return;
  try { await request("/api/close", { method: "POST" }); }
  catch (e) { toast(e.message, true); return; }
  location.href = "/";
}
function renderChrome() {
  const P = S.project;
  request("/api/info").then((r) => r.json()).then((i) => {
    hubMode = !!i.hub;
    if (!hubMode) return;
    const b = document.querySelector("#titlebar .brand");
    const back = h("button", { class: "ibtn", title: "Все проекты", onclick: toHub }, icon("folder", 14), h("span", {}, "Проекты"));
    b.after(back);
  }).catch(() => {});
  $("#project-name").textContent = P.settings.title || P.name || "";
  document.title = (P.settings.title || P.name) + " — Искра";
  const sb = $("#tb-search");
  sb.innerHTML = "";
  sb.append(icon("search", 14), "Поиск и команды", kbd("Ctrl P"));
  sb.onclick = quickOpen;
  const a = $("#tb-actions");
  a.innerHTML = "";
  a.style.display = "flex";
  a.style.gap = "2px";
  a.append(
    ibtn("save", "Сохранить всё (Ctrl+S)", saveAll),
    ibtn("list", "Справка — как писать скрипты (F1)", () => openDocs()),
    ibtn("gear", "Настройки проекта", openSettings),
    ibtn("download", "Экспорт (сборка для площадки)", (e) => exportMenu(e.currentTarget)),
    h("button", { class: "btn run", title: "Запустить (F5)", onclick: () => run() }, icon("play", 14), h("span", { id: "launch-label" }, launchLabel())),
    ibtn("chevD", "Выбрать, что запустить", (e) => menuAt(e.currentTarget, [
      { label: "Проверить проект", icon: "search", fn: checkProject },
      { label: startLabel(), icon: "play", fn: () => run(null) },
      ...(P.settings.networkMode && P.settings.networkMode !== "off" ? [{ label: "Открыть ещё одного игрока", icon: "play", fn: () => run(undefined, true) }] : []),
      ...P.scenes.map((scene) => ({ label: "Запустить " + scene.name, icon: "scene", fn: () => run(scene.name) })),
    ])));
  const lt = $("#left-tabs");
  lt.innerHTML = "";
  lt.append(
    h("button", { class: "dock-tab", "data-p": "project", onclick: () => showLeft("project") }, icon("folder", 14), "Проект"),
    h("button", { class: "dock-tab", "data-p": "outline", onclick: () => showLeft("outline") }, icon("layers", 14), "Сцена"));
  $("#console-actions").append(ibtn("trash", "Очистить", () => { $("#console-body").innerHTML = ""; errCount = warnCount = 0; renderStatus(); }, { size: 14 }), ibtn("x", "Закрыть (Ctrl+J)", () => { toggleConsole(false); renderStatus(); }, { size: 14 }));
}
on("change", () => { if (S.project) { renderStatus(); } });

// ------------------------------------------------------------------ boot
async function init() {
  try {
    S.project = JSON.parse(await api.text("project.json"));
  } catch (e) {
    document.body.replaceChildren(h("div", { class: "welcome" }, h("h2", {}, "Не удалось открыть project.json"), h("p", {}, e.message)));
    return;
  }
  const P = S.project;
  P.settings ||= {}; P.assets ||= {}; P.assets.images ||= []; P.assets.sounds ||= []; P.assets.fonts ||= []; P.assets.skeletons ||= []; P.objects ||= []; P.scenes ||= [];
  for (const s of P.scenes) { s.instances ||= []; s.layers ||= [{ name: "Main" }]; }
  await api.files();
  for (const im of P.assets.images) img(im.name);
  initLayout();
  renderChrome();
  showLeft(leftPanel);
  renderStatus();
  scheduleTree();
  setProps(null);
  setOutline(null);
  showWelcome();

  addEventListener("keydown", (e) => {
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.key === "F5" || (e.key === "Enter" && ctrl)) { e.preventDefault(); run(); }
    else if (ctrl && e.code === "KeyS") { e.preventDefault(); saveAll(); }
    else if (ctrl && e.shiftKey && e.code === "KeyP") { e.preventDefault(); commandPalette(); }
    else if (ctrl && e.code === "KeyP") { e.preventDefault(); quickOpen(); }
    else if (ctrl && e.altKey && e.code === "KeyB") { e.preventDefault(); toggleDock("#dock-right"); renderStatus(); }
    else if (ctrl && e.code === "KeyB") { e.preventDefault(); toggleDock("#dock-left"); renderStatus(); }
    else if (e.key === "F1") { e.preventDefault(); openDocs(); }
    else if (ctrl && e.code === "KeyJ") { e.preventDefault(); toggleConsole(); renderStatus(); }
    else if (ctrl && e.code === "KeyW" && S.active && !paletteOpen()) { e.preventDefault(); closeTab(S.active); }
  });
  // the editor has its own context menus: never show the browser one (except in text fields)
  addEventListener("contextmenu", (e) => { if (!e.target.closest?.("input, textarea, [contenteditable], .monaco-editor")) e.preventDefault(); });
  addEventListener("beforeunload", (e) => { if (S.dirty || anyTabDirty()) { saveProject().catch(saveError); e.preventDefault(); } });

  let depth = 0;
  const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes("Files");
  addEventListener("dragenter", (e) => { if (hasFiles(e)) { depth++; document.body.classList.add("dragging"); } });
  addEventListener("dragleave", (e) => { if (hasFiles(e) && --depth <= 0) { depth = 0; document.body.classList.remove("dragging"); } });
  addEventListener("dragover", (e) => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener("drop", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    document.body.classList.remove("dragging");
    uploadFiles([...e.dataTransfer.files]);
  });

  const last = store.get("lastTab:" + P.name, null);
  if (last && last.startsWith("scene:") && sceneDef(last.slice(6))) openScene(last.slice(6));
  else if (P.scenes[0]) openScene(P.settings.startScene && sceneDef(P.settings.startScene) ? P.settings.startScene : P.scenes[0].name);
  logLine("F5 — запустить игру в отдельном окне (перезагружается при сохранении). Ошибки скриптов появятся здесь.", "info");
}
init();
