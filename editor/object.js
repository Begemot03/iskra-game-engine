import { keyField, translatedField } from "./localization.js";
import { openInputActions } from "./input-actions.js";
// Object type editor (navigation by panes) + reusable sections for the scene inspector.
import { BEHAVIORS, KIND_TITLES, PARTICLE_PARAMS, UI_COMPONENTS } from "/runtime/schema.js";
import { h, icon, ibtn, btn, KIND_ICON, prop, num, textField, toggle, selectField, colorField, section, seg, hint } from "./ui.js";
import { openPalette } from "./palette.js";
import { behaviorMeta, componentProperty, behaviorTemplate } from "./scriptmeta.js";
import { skelAsset, drawSkeletonPose, skeletonBounds, playPreview } from "./spine.js";
import { createParticlePreview } from "./particle-preview.js";
import { on } from "./app.js";
import { S, changed, emit, renameInstances, img, objDef, objFrame, ensureObjectScript, renameObject, uploadFiles, toast, validIdent, menuAt, activeScene, duplicateMenu, deleteObject, openObject, activate, store, newImage, openImage, openAnimation, thumb, importSkeleton, api, openScript, prompt as askName, confirm, scheduleTree } from "./app.js";

const parseFrames = (s) => {
  const out = [];
  for (const part of String(s).split(/[,\s]+/).filter(Boolean)) {
    const m = part.match(/^(\d+)\s*-\s*(\d+)$/);
    if (m) { const a = +m[1], b = +m[2]; for (let i = a; a <= b ? i <= b : i >= b; a <= b ? i++ : i--) out.push(i); }
    else if (/^\d+$/.test(part)) out.push(+part);
  }
  return out;
};
const fmtFrames = (arr) => {
  const out = [];
  for (let i = 0; i < arr.length; i++) {
    let j = i;
    while (j + 1 < arr.length && typeof arr[j + 1] === "number" && arr[j + 1] === arr[j] + 1) j++;
    out.push(j - i >= 2 ? `${arr[i]}-${arr[j]}` : j > i ? `${arr[i]}, ${arr[j]}` : `${arr[i]}`);
    i = j;
  }
  return out.join(", ");
};
const collapsedBeh = new Set();

/** Image dropdown: existing images, "draw new…", "upload…" */
function imageSelect(value, onChange, drawSize) {
  const s = h("select", { class: "sel" }, h("option", { value: "" }, "— нет —"), (S.project.assets.images || []).map((i) => h("option", { value: i.name, selected: value === i.name }, i.name)),
    h("option", { value: "__draw" }, "Нарисовать новую…"), h("option", { value: "__upload" }, "Загрузить…"));
  s.onchange = async () => {
    const v = s.value;
    s.value = value || "";
    if (v === "__upload") {
      const inp = h("input", { type: "file", accept: "image/*" });
      inp.onchange = async () => { const added = await uploadFiles([...inp.files]); const a = added.find((x) => x.kind === "images"); if (a) onChange(a.name); };
      inp.click();
      return;
    }
    if (v === "__draw") {
      const a = await newImage(drawSize ? drawSize() : {});
      if (a) { onChange(a.name); openImage(a.name); }
      return;
    }
    onChange(v);
  };
  return s;
}
const imageRow = (label, value, onChange, drawSize) => prop(label, imageSelect(value, onChange, drawSize), value ? ibtn("edit", "Редактировать картинку", () => openImage(value), { size: 14 }) : null);

// ------------------------------------------------------------------ content builders
function originGrid(d, setOrigin) {
  const og = d.origin || [0.5, 0.5];
  return h("div", { class: "origin-grid" }, [0, 0.5, 1].flatMap((y) => [0, 0.5, 1].map((x) => h("button", { class: og[0] === x && og[1] === y ? "on" : "", title: `${x}, ${y}`, onclick: () => setOrigin(x, y) }))));
}
function hitboxRows(d, ctx) {
  const og = d.origin || [0.5, 0.5];
  const sv = (k) => (v) => { d[k] = v; ctx.save(); };
  const setOrigin = (x, y) => { d.origin = [x, y]; ctx.save(); ctx.render(); };
  return [
    d.kind !== "tilemap" ? prop("Опора", originGrid(d, setOrigin), num({ label: "X", value: og[0], step: 0.05, precision: 3, onCommit: (v) => setOrigin(v, og[1]) }), num({ label: "Y", value: og[1], step: 0.05, precision: 3, onCommit: (v) => setOrigin(og[0], v) })) : null,
    d.kind !== "text" && d.kind !== "particles" ? prop("Коллизия", seg({ box: "▭", circle: "◯", none: "нет" }, d.collision || "box", (v) => { d.collision = v; ctx.save(); ctx.render(); }), num({ label: "×", value: d.collisionScale ?? 1, step: 0.05, min: 0.05, title: "Масштаб хитбокса", onCommit: sv("collisionScale") })) : null,
    ...(d.kind === "sprite" || d.kind === "skeleton" || d.kind === "tiled" ? hitboxRectRow(d, ctx) : []),
  ];
}
/** Hitbox as a part of the image: [left, top, right, bottom] fractions. "Ноги" — a low box for top-down / isometric walking. */
function hitboxRectRow(d, ctx) {
  const hb = Array.isArray(d.hitbox) ? d.hitbox : [0, 0, 1, 1];
  const set = (k, v) => { const n = [...hb]; n[k] = Math.max(0, Math.min(100, v)) / 100; if (n[0] > n[2]) n[k === 0 ? 2 : 0] = n[k]; if (n[1] > n[3]) n[k === 1 ? 3 : 1] = n[k]; save(n); };
  const save = (n) => { if (n.every((v, k) => v === [0, 0, 1, 1][k])) delete d.hitbox; else d.hitbox = n.map((v) => +v.toFixed(3)); ctx.save(); ctx.render(); };
  return [
    prop("Хитбокс, %", ...["L", "T", "R", "B"].map((l, k) => num({ label: l, value: Math.round(hb[k] * 100), min: 0, max: 100, step: 5, title: ["Левый край", "Верхний край", "Правый край", "Нижний край"][k] + " — % от размера объекта", onCommit: (v) => set(k, v) }))),
    prop("", btn("Только ноги", () => save([0.2, 0.8, 0.8, 1]), { cls: "ghost", title: "Хитбокс у ног — для вида сверху и изометрии: верхней частью герой заходит за стены" }),
      Array.isArray(d.hitbox) ? btn("Весь объект", () => save([0, 0, 1, 1]), { cls: "ghost" }) : null),
  ];
}
function tagField(d, ctx) {
  const known = [...new Set(S.project.objects.flatMap((object) => object.tags || []))].sort();
  const list = h("datalist", { id: "tags-" + crypto.randomUUID() });
  const input = textField((d.tags || []).join(", "), (value) => {
    d.tags = [...new Set(value.split(",").map((tag) => tag.trim()).filter(Boolean))];
    ctx.save();
  }, { placeholder: "Выберите тег или введите новый" });
  input.setAttribute("list", list.id);
  function suggest() {
    const parts = input.value.split(",");
    parts.pop();
    const prefix = parts.length ? parts.join(",") + ", " : "";
    const used = parts.map((s) => s.trim());
    list.replaceChildren(...known.filter((tag) => !used.includes(tag)).map((tag) => h("option", { value: prefix + tag })));
  }
  suggest();
  input.addEventListener("input", suggest);
  return prop("Теги", input, list);
}

export async function addRefSlot(d, refresh) {
  const key = await askName("Новая ссылка для всех " + d.name, "", "Имя в this.refs");
  if (!key) return;
  if (!validIdent(key) || (d.refSlots || []).includes(key)) return toast("Введите свободное имя поля", true);
  (d.refSlots ||= []).push(key);
  changed(); refresh();
}

function refSlotsSection(d, ctx) {
  return section("Поля ссылок", { key: ctx.key + "-refs", actions: [
    ibtn("plus", "Добавить поле ссылки", () => addRefSlot(d, ctx.render)),
  ] }, (d.refSlots || []).map((slot) => prop(slot, h("span", { class: "muted" }, "Цель задаётся на сцене"),
    ibtn("trash", "Удалить поле у всех экземпляров", async () => {
      if (!await confirm("Удалить поле ссылки?", `Связь «${slot}» будет удалена у всех экземпляров ${d.name}.`)) return;
      d.refSlots = d.refSlots.filter((key) => key !== slot);
      renameInstances((inst) => { if (inst.type === d.name && inst.refs) delete inst.refs[slot]; });
      ctx.save(); ctx.render();
    }))));
}

function propsRows(d, ctx) {
  const sv = (k) => (v) => { d[k] = v; ctx.save(); };
  return [
    prop("Размер", num({ label: "W", value: d.width ?? 64, min: 1, onCommit: sv("width") }), num({ label: "H", value: d.height ?? 64, min: 1, onCommit: sv("height") })),
    tagField(d, ctx),
    d.kind === "sprite" || d.kind === "tiled" ? prop("Тонировка", colorField(d.color || "#ffffff", sv("color"))) : null,
    d.kind === "sprite" ? prop("9-slice", toggle(Array.isArray(d.slice), (v) => { if (v) d.slice = [8, 8, 8, 8]; else { delete d.slice; delete d.sliceScale; } ctx.save(); ctx.render(); }, "углы не растягиваются (панели, кнопки)")) : null,
    d.kind === "sprite" && Array.isArray(d.slice) ? prop("Края, px",
      ...["L", "T", "R", "B"].map((l, k) => num({ label: l, value: d.slice[k] ?? 0, min: 0, step: 1, onCommit: (v) => { d.slice[k] = Math.max(0, Math.round(v)); ctx.save(); } }))) : null,
    d.kind === "sprite" && Array.isArray(d.slice) ? prop("Масштаб краёв", num({ value: d.sliceScale ?? 1, min: 0.1, step: 0.5, precision: 2, onCommit: (v) => { if (v === 1) delete d.sliceScale; else d.sliceScale = v; ctx.save(); } })) : null,
    d.kind !== "text" ? prop("Смешивание", selectField({ normal: "Обычное", additive: "Сложение", multiply: "Умножение" }, d.blend || "normal", sv("blend"))) : null,
    prop("Глобальный", toggle(!!d.global, sv("global"), "живёт между сценами")),
    d.kind === "sprite" || d.kind === "skeleton" ? prop("Виден сквозь стены", toggle(!!d.xray, (v) => { if (v) d.xray = true; else delete d.xray; ctx.save(); }, "стены и крыши перед ним прозрачнеют")) : null,
    d.kind !== "text" && d.kind !== "particles" ? prop("Прозрачная стена", toggle(d.occluder ?? d.kind === "tilemap", (v) => { if (v === (d.kind === "tilemap")) delete d.occluder; else d.occluder = v; ctx.save(); }, "когда закрывает героя")) : null,
  ];
}
function behaviorsContent(d, ctx) {
  d.behaviors ||= [];
  return d.behaviors.map((b, i) => {
    if (b.type === "script") return scriptBehaviorCard(d, ctx, b, i);
    if (UI_COMPONENTS[b.type]) return uiComponentCard(d, ctx, b, i);
    const sch = BEHAVIORS[b.type];
    if (!sch) return h("div", { class: "beh" }, "Неизвестное поведение " + b.type);
    const ck = d.name + ":" + b.type;
    const params = Object.entries(sch.params).map(([k, p]) => {
      const set = (v) => { b[k] = v; if (b[k] === p.def) delete b[k]; ctx.save(); };
      if (p.type === "target") {
        const names = S.project.objects.flatMap((o) => [o.name, ...(o.tags || [])]);
        if (b[k]) names.push(b[k]);
        return prop(p.label, selectField({ "": "— только патруль —", ...Object.fromEntries(names.map((n) => [n, n])) }, b[k] || "", set));
      }
      if (p.type === "bool") return prop(p.label, toggle(b[k] ?? p.def, set));
      if (p.type === "select") return prop(p.label, selectField(p.options, b[k] ?? p.def, (v) => set(+v)));
      return prop(p.label, num({ value: b[k] ?? p.def, step: Math.abs(p.def) >= 100 ? 10 : Math.abs(p.def) >= 2 ? 1 : 0.05, precision: 3, onCommit: set }));
    });
    const el = h("div", { class: "beh" + (collapsedBeh.has(ck) ? " closed" : "") },
      h("div", { class: "beh-h", title: sch.desc, onclick: (e) => { if (e.target.closest("button,input")) return; collapsedBeh.has(ck) ? collapsedBeh.delete(ck) : collapsedBeh.add(ck); el.classList.toggle("closed"); } },
        toggle(b.enabled !== false, (v) => { if (v) delete b.enabled; else b.enabled = false; ctx.save(); }),
        h("b", { title: `${sch.title} — в коде: this.${sch.prop}` }, sch.title),
        ibtn("x", "Убрать поведение", () => { d.behaviors.splice(i, 1); ctx.save(); ctx.render(); }, { size: 14 })),
      params.length ? h("div", { class: "beh-b" }, params) : null);
    if (!params.length) el.classList.add("closed");
    return el;
  });
}
/** Editor field for a UI component parameter (see UI_COMPONENTS in schema.js). */
function uiParamField(p, value, set) {
  switch (p.type) {
    case "scene": return selectField({ "": "— выбрать —", ...Object.fromEntries(S.project.scenes.map((s) => [s.name, s.name])) }, value, set);
    case "bool": return toggle(value, set);
    case "select": return selectField(p.options, value, set);
    case "color": return colorField(value, set);
    case "object": return selectField({ "": "— нет —", ...Object.fromEntries(S.project.objects.map((o) => [o.name, o.name])) }, value, set);
    case "sound": return selectField({ "": "— нет —", ...Object.fromEntries((S.project.assets.sounds || []).map((a) => [a.name, a.name])) }, value, set);
    case "inputAction": {
      const select = selectField({ "": "— нет —", ...Object.fromEntries((S.project.settings.inputActions || []).map(a => [a.name, a.name])) }, value, set);
      return [select, ibtn("edit", "Открыть управление", () => openInputActions(select.value))];
    }
    case "string": return textField(value, set, { placeholder: p.placeholder || "" });
    default: return num({ value, step: Math.abs(p.def) >= 100 ? 10 : Math.abs(p.def) >= 2 ? 1 : 0.05, precision: 3, onCommit: set });
  }
}
function uiComponentCard(d, ctx, b, i) {
  const sch = UI_COMPONENTS[b.type];
  const ck = d.name + ":" + b.type;
  const params = Object.entries(sch.params).flatMap(([k, p]) => {
    if (k === "targetScene" && b.clickAction !== "gotoScene") return [];
    if ((k === "soundOnText" || k === "soundOffText") && (b.clickAction !== "toggleMute" || d.kind !== "text")) return [];
    return [prop(h("span", { title: p.hint ? `${p.label} — ${p.hint}` : p.label }, p.label), uiParamField(p, b[k] ?? p.def, (v) => {
      if (v === p.def) delete b[k]; else b[k] = v;
      ctx.save();
      if (k === "clickAction" || k === "targetScene") ctx.render();
    }))];
  });
  const el = h("div", { class: "beh" + (collapsedBeh.has(ck) ? " closed" : "") },
    h("div", { class: "beh-h", title: sch.desc, onclick: (e) => { if (e.target.closest("button,input")) return; collapsedBeh.has(ck) ? collapsedBeh.delete(ck) : collapsedBeh.add(ck); el.classList.toggle("closed"); } },
      toggle(b.enabled !== false, (v) => { if (v) delete b.enabled; else b.enabled = false; ctx.save(); }),
      icon(sch.icon || "bolt", 14), h("b", { title: `${sch.title} — в коде: this.${sch.prop}` }, sch.title),
      ibtn("x", "Убрать компонент", () => { d.behaviors.splice(i, 1); ctx.save(); ctx.render(); }, { size: 14 })),
    h("div", { class: "beh-b" }, h("div", { class: "muted", style: "font-size:12px;line-height:1.45;margin-bottom:6px" }, sch.desc), params));
  return el;
}
function scriptBehaviorCard(d, ctx, b, i) {
  const meta = behaviorMeta(b.script);
  const name = meta ? meta.name : b.script.split("/").pop().replace(/\.js$/, "");
  const ck = d.name + ":" + b.script;
  const params = meta ? Object.entries(meta.params).map(([k, def]) => {
    const set = (v) => { b[k] = v; if (b[k] === def) delete b[k]; ctx.save(); };
    if (typeof def === "boolean") return prop(k, toggle(b[k] ?? def, set));
    if (typeof def === "number") return prop(k, num({ value: b[k] ?? def, step: Math.abs(def) >= 100 ? 10 : Math.abs(def) >= 2 ? 1 : 0.05, precision: 3, onCommit: set }));
    if (typeof def === "string" && /^#[0-9a-f]{6}$/i.test(def)) return prop(k, colorField(b[k] ?? def, set));
    return prop(k, textField(b[k] ?? def, set));
  }) : [];
  const el = h("div", { class: "beh" + (collapsedBeh.has(ck) ? " closed" : "") },
    h("div", { class: "beh-h", title: b.script, onclick: (e) => { if (e.target.closest("button,input")) return; collapsedBeh.has(ck) ? collapsedBeh.delete(ck) : collapsedBeh.add(ck); el.classList.toggle("closed"); } },
      icon("code", 14), h("b", { title: meta?.prop ? `${name} — в коде: this.${componentProperty(d, b, meta)}` : b.script }, name),
      ibtn("edit", "Открыть скрипт поведения", () => openScript(b.script), { size: 14 }),
      ibtn("x", "Убрать поведение", () => { d.behaviors.splice(i, 1); ctx.save(); ctx.render(); }, { size: 14 })),
    meta?.error ? h("div", { class: "beh-b", style: "color:var(--err)" }, "Ошибка в скрипте: " + meta.error) : params.length ? h("div", { class: "beh-b" }, params) : null);
  if (!params.length && !meta?.error) el.classList.add("closed");
  return el;
}
export async function createScriptBehavior(d, ctx) {
  const n = await askName("Своё поведение", "Health", "Имя класса");
  if (!n) return;
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(n)) return toast("Имя: латинские буквы и цифры, например Health или Patrol", true);
  const path = `scripts/behaviors/${n}.js`;
  if (!S.files.includes(path)) { await api.put(path, behaviorTemplate(n)); await api.files(); }
  if (d && !(d.behaviors ||= []).some((b) => b.script === path)) { d.behaviors.push({ type: "script", script: path }); ctx.save(); ctx.render(); }
  scheduleTree();
  openScript(path);
}
function addBehaviorBtn(d, ctx, label = true) {
  return ibtn("plus", "Добавить поведение", () => {
    const behaviors = d.behaviors ||= [];
    const add = (behavior) => {
      behaviors.push(behavior);
      ctx.save();
      ctx.render();
    };
    const items = [];
    const schemas = Object.entries({ ...BEHAVIORS, ...UI_COMPONENTS });
    for (const section of ["Движение", "Столкновения и физика", "Эффекты и границы сцены", "Интерфейс"]) {
      for (const [type, schema] of schemas) {
        if ((schema.section || "Интерфейс") !== section || behaviors.some((b) => b.type === type)) continue;
        items.push({ section, label: schema.title, description: schema.desc.split(". ")[0].replace(/\.$/, ""),
          keywords: `${schema.alias || ""} ${type} this.${schema.prop} ${schema.desc}`,
          icon: schema.icon || "bolt", run: () => add({ type }) });
      }
    }
    const section = "Свои поведения";
    for (const script of S.files) {
      if (!script.startsWith("scripts/behaviors/") || !script.endsWith(".js") || behaviors.some((b) => b.script === script)) continue;
      items.push({ section, label: script.slice("scripts/behaviors/".length, -3), icon: "code", run: () => add({ type: "script", script }) });
    }
    items.push({ section, label: "Создать своё поведение…", icon: "plus", run: () => createScriptBehavior(d, ctx) });
    openPalette({ placeholder: "Найти поведение…", items, actionLabel: "выбрать" });
  }, { size: 14, label: label ? "Добавить" : undefined });
}
function varsContent(d, ctx) {
  d.vars ||= {};
  return Object.entries(d.vars).map(([k, v]) => {
    const t = typeof v;
    const rename = (nk) => {
      nk = nk.trim();
      if (nk === k) return;
      if (!validIdent(nk) || nk in d.vars) { toast("Некорректное или занятое имя", true); ctx.render(); return; }
      d.vars = Object.fromEntries(Object.entries(d.vars).map(([kk, vv]) => [kk === k ? nk : kk, vv]));
      ctx.save();
    };
    const setV = (nv) => { d.vars[k] = nv; ctx.save(); };
    const val = t === "boolean" ? toggle(v, setV) : t === "number" ? num({ value: v, precision: 4, onCommit: setV }) : textField(v, setV);
    return h("div", { class: "vars-row" }, textField(k, rename),
      selectField({ number: "число", string: "строка", boolean: "да/нет" }, t, (nt) => { d.vars[k] = nt === "number" ? 0 : nt === "boolean" ? false : ""; ctx.save(); ctx.render(); }),
      val, ibtn("x", "Удалить", () => { delete d.vars[k]; ctx.save(); ctx.render(); }, { size: 14 }));
  });
}
function addVarBtn(d, ctx, label = true) {
  return ibtn("plus", "Добавить переменную", () => { d.vars ||= {}; let i = 1; while (("var" + i) in d.vars) i++; d.vars["var" + i] = 0; ctx.save(); ctx.render(); }, { size: 14, label: label ? "Добавить" : undefined });
}
function kindContent(d, ctx, preview = null) {
  const sv = (k) => (v) => { d[k] = v; ctx.save(); };
  const svr = (k) => (v) => { d[k] = v; ctx.save(); ctx.render(); };
  if (d.kind === "text") {
    const fonts = ["sans-serif", "serif", "monospace", "Arial", "Georgia", "Verdana", "Impact", "Courier New", ...(S.project.assets.fonts || []).map((f) => f.name)];
    return [
      keyField(d.textKey, (key) => { if (key) d.textKey = key; else delete d.textKey; ctx.save(); ctx.render(); }, d.text ?? ""),
      prop("Текст", d.textKey ? translatedField(d.textKey, d.text ?? "", 2) : textField(d.text, sv("text"), { area: true, rows: 2 })),
      prop("Шрифт", selectField(Object.fromEntries([...new Set([d.font || "sans-serif", ...fonts])].map((f) => [f, f])), d.font || "sans-serif", sv("font")), num({ label: "px", value: d.fontSize ?? 24, min: 1, onCommit: sv("fontSize") })),
      prop("Цвет", colorField(d.color || "#ffffff", sv("color"))),
      prop("Выравнивание", seg({ left: icon("alL", 14), center: icon("alCH", 14), right: icon("alR", 14) }, d.align || "left", svr("align")),
        seg({ top: icon("alT", 14), middle: icon("alCV", 14), bottom: icon("alB", 14) }, d.valign || "top", svr("valign"))),
      prop("Стиль", toggle(!!d.bold, sv("bold"), "жирный"), toggle(!!d.italic, sv("italic"), "курсив")),
      prop("Обводка", num({ label: "px", value: d.outline ?? 0, min: 0, onCommit: sv("outline") }), colorField(d.outlineColor || "#000000", sv("outlineColor"))),
      prop("Интервал", num({ value: d.lineHeight ?? 1.2, step: 0.05, onCommit: sv("lineHeight") })),
    ];
  }
  if (d.kind === "tiled") return [imageRow("Картинка", d.image, svr("image"), () => ({ w: 64, h: 64 }))];
  if (d.kind === "tilemap") {
    const im = img(d.image);
    const out = [
      imageRow("Тайлсет", d.image, svr("image"), () => ({ w: (d.tileWidth || 32) * 8, h: (d.tileHeight || 32) * 4 })),
      prop("Тайл", num({ label: "W", value: d.tileWidth ?? 32, min: 1, onCommit: svr("tileWidth") }), num({ label: "H", value: d.tileHeight ?? 32, min: 1, onCommit: svr("tileHeight") })),
      prop("Изометрия", toggle(!!d.isometric, (v) => { if (v) { d.isometric = true; if ((d.tileWidth ?? 32) === (d.tileHeight ?? 32)) { d.tileWidth = 64; d.tileHeight = 32; } } else delete d.isometric; ctx.save(); ctx.render(); }, "клетки-ромбы")),
      prop("Высота картинки", num({ label: "px", value: d.tileImageHeight || d.tileHeight || 32, min: 1, title: "Высота тайла в тайлсете. Больше H — для стен, деревьев: картинка стоит на клетке и торчит вверх", onCommit: (v) => { if (v === (d.tileHeight ?? 32)) delete d.tileImageHeight; else d.tileImageHeight = v; ctx.save(); ctx.render(); } })),
      d.isometric || d.tileImageHeight ? hint(d.isometric ? "Тайл W×H — ромб клетки (обычно 2:1, например 64×32). Картинка тайла в тайлсете — W × «высота картинки», низ картинки совпадает с низом ромба." : "Картинка тайла выше клетки: она стоит на клетке и торчит вверх.") : null,
    ];
    if (im) {
      const tw = d.tileWidth || 32, th = d.tileImageHeight || d.tileHeight || 32, z = Math.max(1, Math.min(3, Math.floor(300 / im.naturalWidth) || 1));
      const c = h("canvas", { width: im.naturalWidth * z, height: im.naturalHeight * z, title: "Клик — сделать тайл декором (без столкновений)" });
      const g = c.getContext("2d");
      const tcols = Math.max(1, Math.floor(im.naturalWidth / tw));
      const draw = () => {
        g.imageSmoothingEnabled = false;
        g.clearRect(0, 0, c.width, c.height);
        g.drawImage(im, 0, 0, c.width, c.height);
        for (const t of d.nonSolidTiles || []) {
          const x = (t % tcols) * tw * z, y = Math.floor(t / tcols) * th * z;
          g.fillStyle = "rgba(239,107,115,.3)"; g.fillRect(x, y, tw * z, th * z);
          g.strokeStyle = "#ef6b73"; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x + 3, y + 3); g.lineTo(x + tw * z - 3, y + th * z - 3); g.stroke();
        }
      };
      draw();
      c.onclick = (e) => {
        const r = c.getBoundingClientRect();
        const t = Math.floor((e.clientY - r.top) / (th * z)) * tcols + Math.floor((e.clientX - r.left) / (tw * z));
        d.nonSolidTiles ||= [];
        d.nonSolidTiles = d.nonSolidTiles.includes(t) ? d.nonSolidTiles.filter((x) => x !== t) : [...d.nonSolidTiles, t].sort((a, b) => a - b);
        ctx.save(); draw();
      };
      out.push(prop("Декор", h("span", { class: "muted", style: "font-size:11.5px" }, "отмеченные тайлы — без столкновений")), h("div", { class: "palette-img" }, c));
    }
    return out;
  }
  if (d.kind === "skeleton") {
    const assets = S.project.assets.skeletons || [];
    const sel = h("select", { class: "sel" }, h("option", { value: "" }, "— нет —"), assets.map((a) => h("option", { value: a.name, selected: d.skeleton === a.name }, a.name)), h("option", { value: "__import" }, "Импортировать…"));
    sel.onchange = () => { if (sel.value === "__import") { sel.value = d.skeleton || ""; importSkeleton(); return; } d.skeleton = sel.value; d.animation = ""; ctx.save(); ctx.render(); };
    const e = skelAsset(d.skeleton);
    const names = e ? e.data.animationNames : [];
    const out = [prop("Скелет", sel)];
    if (d.skeleton && !e) out.push(prop("", h("span", { class: "muted" }, "загрузка…")));
    if (e) {
      let paused = false;
      const cv = h("canvas", { class: "skel-prev", width: 640, height: 480 });
      setTimeout(() => playPreview(cv, d, { playing: () => !paused }));
      out.push(
        prop("Анимация", selectField(Object.fromEntries(names.map((n) => [n, n])), d.animation || names[0] || "", svr("animation")), toggle(d.loop !== false, sv("loop"), "по кругу")),
        prop("Скорость", num({ value: d.animSpeed ?? 1, step: 0.05, min: 0, suffix: "×", onCommit: sv("animSpeed") })),
        h("div", { class: "skel-wrap" }, cv, h("div", { class: "tool-row" },
          ibtn("play", "Пауза / воспроизведение", (ev) => { paused = !paused; ev.currentTarget.classList.toggle("on", paused); }, { size: 14 }),
          btn("Хитбокс по позе", () => {
            const b = skeletonBounds(d);
            if (!b) return;
            const w = Math.max(1, Math.round(b[2] - b[0])), hh = Math.max(1, Math.round(b[3] - b[1]));
            d.width = w; d.height = hh;
            d.origin = [+(-b[0] / w).toFixed(4), +(-b[1] / hh).toFixed(4)];
            ctx.save(); ctx.render();
          }, { cls: "ghost", title: "Размер объекта и опора по габаритам первой позы" }),
          h("span", { class: "muted mono", style: "font-size:11px" }, names.length + " анимаций"))));
    }
    return out;
  }
  if (d.kind === "particles") {
    const P = d.particles || {};
    return [
      preview?.element,
      imageRow("Картинка", d.image, svr("image"), () => ({ w: 16, h: 16 })),
      ...Object.entries(PARTICLE_PARAMS).map(([k, p]) => {
        const set = (v) => { (d.particles ||= {})[k] = v; ctx.save(); preview?.restart(); };
        return prop(p.label, p.type === "bool" ? toggle(P[k] ?? p.def, set) : p.type === "color" ? colorField(P[k] ?? p.def, set) : num({ value: P[k] ?? p.def, step: Math.abs(p.def) >= 50 ? 5 : 0.1, precision: 3, onCommit: set }));
      }),
    ];
  }
  return [];
}
const KIND_PANE = { text: "Текст", tiled: "Картинка", tilemap: "Тайлсет", particles: "Частицы", skeleton: "Скелет" };

// ------------------------------------------------------------------ sections for the scene inspector
export function commonSection(d, ctx) { return section("Объект", { key: ctx.key + "-common" }, propsRows(d, ctx), hitboxRows(d, ctx)); }
export function behaviorsSection(d, ctx) {
  const items = behaviorsContent(d, ctx);
  return section("Поведения", { key: ctx.key + "-beh", badge: items.length || "", actions: [addBehaviorBtn(d, ctx, false)] }, items);
}
export function varsSection(d, ctx) { const rows = varsContent(d, ctx); return section("Переменные", { key: ctx.key + "-vars", badge: rows.length || "", actions: [addVarBtn(d, ctx, false)] }, rows); }
export function kindSection(d, ctx) { const c = kindContent(d, ctx); return c.length ? section(KIND_PANE[d.kind] || "Вид", { key: ctx.key + "-kind" }, c) : null; }

// ------------------------------------------------------------------ hitbox & points (interactive preview)
function hitboxPane(d, ctx) {
  const W = 460, H = 360;
  const cv = h("canvas", { class: "hitbox-cv", width: W * 2, height: H * 2, style: `width:${W}px;height:${H}px` });
  const g = cv.getContext("2d");
  const ow = () => Math.max(1, d.width || 64), oh = () => Math.max(1, d.height || 64);
  const geo = () => {
    let k = Math.min((W - 80) / ow(), (H - 80) / oh());
    if (S.project.settings.pixelArt && k >= 1) k = Math.floor(k);
    const x0 = W / 2 - (ow() * k) / 2, y0 = H / 2 - (oh() * k) / 2;
    const og = d.origin || [0.5, 0.5];
    return { k, x0, y0, ox: x0 + og[0] * ow() * k, oy: y0 + og[1] * oh() * k };
  };
  let dragging = null, hover = null;
  function paint() {
    const G = geo();
    g.setTransform(2, 0, 0, 2, 0, 0);
    g.clearRect(0, 0, W, H);
    for (let y = 0; y < H; y += 12) for (let x = 0; x < W; x += 12) { g.fillStyle = ((x + y) / 12) % 2 ? "#1d1e22" : "#18191c"; g.fillRect(x, y, 12, 12); }
    const f = objFrame(d);
    g.imageSmoothingEnabled = !S.project.settings.pixelArt;
    if (d.kind === "skeleton") { g.save(); g.translate(G.ox, G.oy); g.scale(G.k, G.k); drawSkeletonPose(g, d); g.restore(); }
    else if (f) { try { g.drawImage(f.img, f.sx, f.sy, f.sw, f.sh, G.x0, G.y0, ow() * G.k, oh() * G.k); } catch {} }
    else { g.fillStyle = "#3a404c"; g.fillRect(G.x0, G.y0, ow() * G.k, oh() * G.k); }
    g.setLineDash([4, 3]); g.strokeStyle = "rgba(255,255,255,.3)"; g.lineWidth = 1;
    g.strokeRect(Math.round(G.x0) + 0.5, Math.round(G.y0) + 0.5, Math.round(ow() * G.k), Math.round(oh() * G.k)); g.setLineDash([]);
    const coll = d.collision || (d.kind === "text" || d.kind === "particles" ? "none" : "box");
    if (coll !== "none") {
      const hb = Array.isArray(d.hitbox) ? d.hitbox : [0, 0, 1, 1], W0 = ow() * G.k, H0 = oh() * G.k;
      const cs = d.collisionScale ?? 1, cx = G.x0 + W0 * (hb[0] + hb[2]) / 2, cy = G.y0 + H0 * (hb[1] + hb[3]) / 2, hw = (W0 * (hb[2] - hb[0]) * cs) / 2, hh = (H0 * (hb[3] - hb[1]) * cs) / 2;
      g.fillStyle = "rgba(124,196,137,.16)"; g.strokeStyle = "#7cc489"; g.lineWidth = 1.5;
      g.beginPath();
      if (coll === "circle") g.arc(cx, cy, Math.min(hw, hh), 0, Math.PI * 2); else g.rect(cx - hw, cy - hh, hw * 2, hh * 2);
      g.fill(); g.stroke();
    }
    for (const [n, p] of Object.entries(d.points || {})) {
      const x = G.ox + p[0] * G.k, y = G.oy + p[1] * G.k;
      g.fillStyle = hover === "p:" + n || dragging?.id === "p:" + n ? "#ffb072" : "#ff8a3d";
      g.beginPath(); g.arc(x, y, 4.5, 0, Math.PI * 2); g.fill();
      g.font = "11px sans-serif"; g.fillStyle = "#ffb072"; g.fillText(n, x + 7, y - 6);
    }
    g.strokeStyle = hover === "o" || dragging?.id === "o" ? "#9cc2ff" : "#6ea6ff"; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(G.ox - 9, G.oy); g.lineTo(G.ox + 9, G.oy); g.moveTo(G.ox, G.oy - 9); g.lineTo(G.ox, G.oy + 9); g.stroke();
    g.beginPath(); g.arc(G.ox, G.oy, 3.5, 0, Math.PI * 2); g.stroke();
  }
  const pos = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const hitTest = (p) => {
    const G = geo();
    for (const [n, q] of Object.entries(d.points || {})) if (Math.hypot(G.ox + q[0] * G.k - p.x, G.oy + q[1] * G.k - p.y) < 8) return "p:" + n;
    if (Math.hypot(G.ox - p.x, G.oy - p.y) < 10) return "o";
    return null;
  };
  cv.addEventListener("mousemove", (e) => { if (dragging) return; const t = hitTest(pos(e)); if (t !== hover) { hover = t; cv.style.cursor = t ? "move" : ""; paint(); } });
  cv.addEventListener("mousedown", (e) => {
    const id = hitTest(pos(e));
    if (!id) return;
    e.preventDefault();
    dragging = { id };
    const mv = (ev) => {
      const G = geo(), p = pos(ev);
      const lx = Math.round((p.x - G.x0) / G.k), ly = Math.round((p.y - G.y0) / G.k); // image px (0..w)
      if (dragging.id === "o") {
        const og = d.origin || [0.5, 0.5];
        const nx = Math.max(0, Math.min(ow(), lx)), ny = Math.max(0, Math.min(oh(), ly));
        const dx = nx - og[0] * ow(), dy = ny - og[1] * oh();
        // keep image points fixed in image space
        for (const q of Object.values(d.points || {})) { q[0] = Math.round(q[0] - dx); q[1] = Math.round(q[1] - dy); }
        d.origin = [+(nx / ow()).toFixed(4), +(ny / oh()).toFixed(4)];
      } else {
        const og = d.origin || [0.5, 0.5];
        d.points[dragging.id.slice(2)] = [lx - Math.round(og[0] * ow()), ly - Math.round(og[1] * oh())];
      }
      paint();
    };
    const up = () => { removeEventListener("mousemove", mv); removeEventListener("mouseup", up); dragging = null; ctx.save(); ctx.render(); };
    addEventListener("mousemove", mv); addEventListener("mouseup", up);
  });
  setTimeout(paint);
  d.points ||= {};
  const pts = Object.entries(d.points).map(([n, p]) => {
    const upd = (nn, x, y) => { d.points = Object.fromEntries(Object.entries(d.points).map(([k, v]) => (k === n ? [nn || n, [x, y]] : [k, v]))); ctx.save(); paint(); };
    return h("div", { class: "pts-row" }, textField(n, (v) => { upd(v.trim(), p[0], p[1]); ctx.render(); }),
      num({ label: "x", value: p[0], onInput: (v) => { p[0] = v; paint(); }, onCommit: (v) => upd(n, v, p[1]) }), num({ label: "y", value: p[1], onInput: (v) => { p[1] = v; paint(); }, onCommit: (v) => upd(n, p[0], v) }),
      ibtn("x", "Удалить", () => { delete d.points[n]; ctx.save(); ctx.render(); }, { size: 14 }));
  });
  const addPt = btn("Точка", () => { let i = 1; while (d.points["point" + i]) i++; const og = d.origin || [0.5, 0.5]; d.points["point" + i] = [Math.round(ow() / 2 - og[0] * ow()), Math.round(-og[1] * oh())]; ctx.save(); ctx.render(); }, { icon: "plus", cls: "ghost" });
  return h("div", { class: "hitbox" }, h("div", {}, cv, h("div", { class: "legend" },
    h("span", { style: "color:#7cc489" }, "■ хитбокс"), h("span", { style: "color:#6ea6ff" }, "+ опора"), h("span", { style: "color:#ff8a3d" }, "● точки"), h("span", { class: "muted" }, "тяните мышью"))),
  h("div", {}, ...hitboxRows(d, ctx),
    h("div", { class: "pane-sub" }, h("span", {}, "Точки изображения"), h("span", { class: "grow" }), addPt),
    pts.length ? pts : h("div", { class: "empty", style: "padding:4px 0" }, "нет точек")));
}

// ------------------------------------------------------------------ animations
function animationsPane(d, ctx, state) {
  d.animations ||= [];
  if (!d.animations.length) d.animations.push({ name: "default", image: "", frameWidth: 0, frameHeight: 0, frames: [0], speed: 8, loop: true });
  state.anim = Math.min(state.anim, d.animations.length - 1);
  const a = d.animations[state.anim];
  const im = img(a.image);
  const list = h("div", { class: "anim-list" }, d.animations.map((x, i) => h("div", { class: "tree-row" + (i === state.anim ? " active" : ""), onclick: () => { state.anim = i; ctx.render(); } },
    h("span", { class: "name" }, x.name), i === 0 ? h("span", { class: "meta", title: "по умолчанию" }, "★") : h("span", { class: "meta" }, (x.frames || []).length))));
  const frames = h("input", { class: "txt mono", value: fmtFrames(a.frames || []), placeholder: "0-3, 5" });
  const sheetCanvas = h("canvas", { title: "Клик — добавить/убрать кадр, Shift+клик — повторить кадр" });
  const preview = h("canvas", { class: "preview", width: 180, height: 180 });
  const grid = () => { const W = im.naturalWidth, H = im.naturalHeight, fw = a.frameWidth || W, fh = a.frameHeight || H; return { fw, fh, cols: Math.max(1, Math.floor(W / fw)), rows: Math.max(1, Math.floor(H / fh)) }; };
  const drawSheet = () => {
    if (!im) return;
    const { fw, fh, cols, rows } = grid();
    const z = Math.max(1, Math.min(8, Math.floor(520 / im.naturalWidth) || 1));
    sheetCanvas.width = im.naturalWidth * z; sheetCanvas.height = im.naturalHeight * z;
    const g = sheetCanvas.getContext("2d");
    g.imageSmoothingEnabled = false;
    g.drawImage(im, 0, 0, sheetCanvas.width, sheetCanvas.height);
    g.strokeStyle = "rgba(255,255,255,.18)"; g.lineWidth = 1;
    for (let c = 0; c <= cols; c++) { g.beginPath(); g.moveTo(c * fw * z + 0.5, 0); g.lineTo(c * fw * z + 0.5, rows * fh * z); g.stroke(); }
    for (let r = 0; r <= rows; r++) { g.beginPath(); g.moveTo(0, r * fh * z + 0.5); g.lineTo(cols * fw * z, r * fh * z + 0.5); g.stroke(); }
    g.font = "bold 10px monospace"; g.textBaseline = "top";
    (a.frames || []).forEach((f, k) => {
      if (typeof f !== "number") return;
      const x = (f % cols) * fw * z, y = Math.floor(f / cols) * fh * z;
      g.strokeStyle = "#6ea6ff"; g.lineWidth = 2; g.strokeRect(x + 1, y + 1, fw * z - 2, fh * z - 2);
      g.fillStyle = "#6ea6ff"; g.fillRect(x + 1, y + 1, 14, 12); g.fillStyle = "#0d1626"; g.fillText(String(k), x + 3, y + 2);
    });
    sheetCanvas.onclick = (e) => {
      const r = sheetCanvas.getBoundingClientRect();
      const c = Math.floor((e.clientX - r.left) / (fw * z)), rr = Math.floor((e.clientY - r.top) / (fh * z));
      if (c >= cols || rr >= rows) return;
      const f = rr * cols + c;
      a.frames ||= [];
      if (e.shiftKey || !a.frames.includes(f)) a.frames.push(f); else a.frames = a.frames.filter((x) => x !== f);
      frames.value = fmtFrames(a.frames);
      ctx.save(); drawSheet();
    };
  };
  let pf = 0;
  const tick = () => {
    const g = preview.getContext("2d");
    g.clearRect(0, 0, 180, 180);
    if (!im || !(a.frames || []).length) return;
    const { fw, fh, cols } = grid();
    pf = (pf + 1) % a.frames.length;
    const f = a.frames[pf];
    if (typeof f !== "number") return;
    const k = Math.min(160 / fw, 160 / fh);
    g.imageSmoothingEnabled = !S.project.settings.pixelArt;
    g.drawImage(im, (f % cols) * fw, Math.floor(f / cols) * fh, fw, fh, 90 - (fw * k) / 2, 90 - (fh * k) / 2, fw * k, fh * k);
  };
  clearInterval(state.timer);
  state.timer = setInterval(() => { if (preview.isConnected && preview.offsetParent) tick(); }, 1000 / Math.max(1, Math.min(30, a.speed || 1)));
  setTimeout(() => { drawSheet(); tick(); });
  frames.onchange = () => { a.frames = parseFrames(frames.value); ctx.save(); drawSheet(); };
  const sv = (k, rerender) => (v) => { a[k] = v; ctx.save(); if (rerender) ctx.render(); };
  const drawSize = () => ({ w: a.frameWidth || d.width || 32, h: a.frameHeight || d.height || 32 });
  return h("div", { class: "anim-grid" },
    h("div", { class: "anim-selector" }, list,
      h("div", { class: "tool-row", style: "margin-top:4px" },
        ibtn("plus", "Новая анимация", () => { const n = d.animations.length; d.animations.push({ name: "anim" + n, image: a.image, frameWidth: a.frameWidth, frameHeight: a.frameHeight, frames: [0], speed: 8, loop: true }); state.anim = n; ctx.save(); ctx.render(); }, { size: 14 }),
        ibtn("up", "Сделать анимацией по умолчанию", () => { d.animations.unshift(d.animations.splice(state.anim, 1)[0]); state.anim = 0; ctx.save(); ctx.render(); }, { size: 14 }),
        ibtn("trash", "Удалить анимацию", () => { if (d.animations.length <= 1) return toast("Нужна хотя бы одна анимация", true); d.animations.splice(state.anim, 1); state.anim = 0; ctx.save(); ctx.render(); }, { size: 14 })),
      preview),
    h("div", {},
      prop("Имя", textField(a.name, sv("name", true))),
      imageRow("Картинка", a.image, sv("image", true), drawSize),
      prop("Кадр", num({ label: "W", value: a.frameWidth || 0, min: 0, onCommit: sv("frameWidth", true) }), num({ label: "H", value: a.frameHeight || 0, min: 0, onCommit: sv("frameHeight", true) }), im ? h("span", { class: "muted mono", style: "font-size:11px;white-space:nowrap" }, `${im.naturalWidth}×${im.naturalHeight}`) : null),
      prop("Кадры", frames),
      prop("Скорость", num({ value: a.speed ?? 8, min: 0, suffix: "к/с", onCommit: sv("speed", true) }), toggle(a.loop !== false, sv("loop"), "по кругу")),
      h("div", { class: "tool-row", style: "margin-top:6px" },
        btn("Рисовать кадры", () => openAnimation(d, a), { icon: "brush" }),
        im ? [
          btn("Все кадры", () => { const { cols, rows } = grid(); a.frames = [...Array(cols * rows).keys()]; frames.value = fmtFrames(a.frames); ctx.save(); drawSheet(); }, { cls: "ghost" }),
          btn("Очистить", () => { a.frames = []; frames.value = ""; ctx.save(); drawSheet(); }, { cls: "ghost" }),
          btn("Размер объекта = кадр", () => { d.width = a.frameWidth || im.naturalWidth; d.height = a.frameHeight || im.naturalHeight; ctx.save(); ctx.render(); }, { cls: "ghost" }),
        ] : null),
      im ? h("div", { class: "sheet" }, sheetCanvas) : null));
}

// ------------------------------------------------------------------ page
export function create(el, tab) {
  const def = () => objDef(tab.key.slice(7));
  const root = h("div", { class: "objed" });
  el.append(root);
  const state = { anim: 0, timer: null, pane: null };
  const ctx = { key: "obj", save: () => { changed(); emit("objectchange", def()?.name); }, render: () => render() };

  function panes(d) {
    const p = [];
    if (d.kind === "sprite") p.push({ id: "anim", label: "Анимации", icon: "image", badge: (d.animations || []).length });
    if (KIND_PANE[d.kind]) p.push({ id: "kind", label: KIND_PANE[d.kind], icon: KIND_ICON[d.kind] });
    if (d.kind === "sprite" || d.kind === "tiled" || d.kind === "skeleton") p.push({ id: "hitbox", label: "Хитбокс и точки", icon: "target", badge: Object.keys(d.points || {}).length || "" });
    p.push({ id: "beh", label: "Поведения", icon: "bolt", badge: (d.behaviors || []).length || "" });
    p.push({ id: "vars", label: "Переменные", icon: "list", badge: Object.keys(d.vars || {}).length || "" });
    p.push({ id: "props", label: "Свойства", icon: "gear" });
    return p;
  }
  let particlePreview;
  function closePreview() {
    particlePreview?.dispose();
    particlePreview = null;
  }
  function paneContent(d, id) {
    switch (id) {
      case "anim": return [animationsPane(d, ctx, state)];
      case "kind":
        if (d.kind === "particles" && el.classList.contains("active")) particlePreview = createParticlePreview(d);
        return kindContent(d, ctx, particlePreview);
      case "hitbox": return [hitboxPane(d, ctx)];
      case "beh": { const items = behaviorsContent(d, ctx); return [h("div", { class: "pane-sub" }, h("span", { class: "grow" }), addBehaviorBtn(d, ctx)), ...(items.length ? items : [h("div", { class: "empty", style: "padding:6px 0" }, "Нет поведений")])]; }
      case "vars": { const rows = varsContent(d, ctx); return [refSlotsSection(d, ctx), h("div", { class: "pane-sub" }, h("span", { class: "grow" }), addVarBtn(d, ctx)), ...(rows.length ? rows : [h("div", { class: "empty", style: "padding:6px 0" }, "Нет переменных")])]; }
      case "props": return [...propsRows(d, ctx), ...(d.kind === "sprite" || d.kind === "tiled" || d.kind === "skeleton" ? [] : hitboxRows(d, ctx))];
    }
    return [];
  }

  function render() {
    closePreview();
    const d = def();
    if (!d) { root.innerHTML = ""; root.append(h("div", { class: "empty" }, "Объект удалён")); return; }
    const list = panes(d);
    if (!state.pane || !list.some((p) => p.id === state.pane)) state.pane = store.get("objPane:" + d.kind, list[0].id);
    if (!list.some((p) => p.id === state.pane)) state.pane = list[0].id;
    const cur = list.find((p) => p.id === state.pane);
    const paneEl = root.querySelector(".objed-pane");
    const scroll = paneEl ? paneEl.scrollTop : 0;
    root.innerHTML = "";
    const nameIn = h("input", { class: "name-in", value: d.name, spellcheck: "false" });
    nameIn.onchange = async () => { if (!(await renameObject(d, nameIn.value.trim()))) nameIn.value = d.name; };
    nameIn.onkeydown = (e) => { if (e.key === "Enter") nameIn.blur(); };
    const sc = activeScene() || [...S.tabs].reverse().find((t) => t.key.startsWith("scene:"));
    root.append(
      h("div", { class: "objed-head" }, h("span", { class: "ico" }, thumb(d, 20)), nameIn, h("span", { class: "kind" }, KIND_TITLES[d.kind]), h("span", { class: "grow" }),
        sc ? btn("На сцену", () => { activate(sc); sc.ctl.startStamp?.(d.name); }, { icon: "addBox", cls: "ghost", title: `Поставить на «${sc.title}»` }) : null,
        btn(d.script ? "Скрипт" : "Создать скрипт", () => ensureObjectScript(d), { icon: "code", cls: d.script ? "ghost" : "primary", title: d.script || "" }),
        ibtn("dots", "Ещё", (e) => menuAt(e.currentTarget, [
          ...duplicateMenu(d, S.project.objects, (copy) => openObject(copy.name)),
          { label: "Удалить", icon: "trash", danger: true, fn: () => deleteObject(d) },
        ]))),
      h("div", { class: "objed-body" },
        h("nav", { class: "objed-nav" }, list.map((p) => h("div", { class: "tree-row" + (p.id === state.pane ? " active" : ""), onclick: () => { state.pane = p.id; store.set("objPane:" + d.kind, p.id); render(); } },
          h("span", { class: "ico" }, icon(p.icon, 14)), h("span", { class: "name" }, p.label), p.badge ? h("span", { class: "meta" }, p.badge) : null))),
        h("div", { class: "objed-pane" }, h("div", { class: "pane-in" }, h("h3", { class: "pane-t" }, cur.label), paneContent(d, state.pane)))));
    const np = root.querySelector(".objed-pane");
    if (np && scroll) np.scrollTop = scroll;
  }
  render();
  const offSkeleton = on("skeletonloaded", () => { if (root.isConnected && def()?.kind === "skeleton") render(); });
  const offBehavior = on("behaviormeta", () => { if (root.isConnected && root.offsetParent && state.pane === "beh") render(); });
  return {
    onShow: render,
    onHide: closePreview,
    showPane(pane, anim = 0) { state.pane = pane; state.anim = anim; render(); },
    props: () => null,
    dispose() { offSkeleton(); offBehavior(); closePreview(); clearInterval(state.timer); },
  };
}
