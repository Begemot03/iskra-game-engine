import { S, changed, openTab, prompt, confirm, toast } from "./app.js";
import { h, btn, ibtn, prop, selectField, toggle } from "./ui.js";
import { pluralRule, translate } from "/runtime/localization.js";

export function previewLocale() {
  const catalog = S.project.localization;
  return catalog?.translations && Object.hasOwn(catalog.translations, S.previewLocale) ? S.previewLocale : catalog?.defaultLocale;
}

const categories = ["zero", "one", "two", "few", "many", "other"];
const examples = [1, 2, 5, 0, 3, 11, 21, 22, 25, 100, 1.5, 2.5, 1000000];
const dictionaries = () => S.project.localization?.translations || {};

function pluralParent(key) {
  const dot = key.lastIndexOf(".");
  return dot > 0 && categories.includes(key.slice(dot + 1)) ? key.slice(0, dot) : undefined;
}

function translationRecords(catalog) {
  const raw = new Set(Object.values(catalog?.translations || {}).flatMap(Object.keys));
  const groups = new Set(Object.keys(catalog?.pluralKeys || {}));
  const seen = new Set();
  for (const key of raw) {
    const parent = pluralParent(key);
    if (!parent) continue;
    // Keep an isolated literal such as "chapter.one" selectable in old projects.
    if (raw.has(parent) || seen.has(parent)) groups.add(parent);
    seen.add(parent);
  }
  const keys = new Set(groups);
  for (const key of raw) if (!groups.has(pluralParent(key))) keys.add(key);
  return { keys: [...keys].sort(), groups };
}

export const translationKeys = (catalog) => translationRecords(catalog).keys;

export function displayText(key, literal) {
  return key ? translate(S.project.localization, previewLocale(), key, undefined, literal || key) : literal;
}

export function translatedField(key, literal, rows) {
  return h("textarea", { class: "txt translated-text", readonly: true, rows,
    value: displayText(key, literal), "aria-label": "Текст перевода", title: "Текст редактируется в записи перевода" });
}

async function newKey(literal = "") {
  const key = await prompt("Новый ключ перевода", "", "Ключ, например menu.play");
  if (!key) return;
  const { keys, groups } = translationRecords(S.project.localization);
  const owner = pluralParent(key);
  if (groups.has(owner)) { toast(`Эта форма редактируется в записи «${owner}»`, true); return; }
  if (key === "*" || key === "__proto__" || keys.includes(key)) {
    toast("Выберите другой ключ", true);
    return;
  }
  const catalog = S.project.localization ||= { defaultLocale: "ru", translations: { ru: {} } };
  catalog.translations[catalog.defaultLocale][key] = literal;
  changed();
  return key;
}

export function keyField(value, onChange, literal, inherited) {
  const { keys, groups } = translationRecords(S.project.localization);
  const current = value ?? inherited;
  const hasRecord = keys.includes(current) || (current && groups.has(pluralParent(current)));
  if (value && !keys.includes(value)) keys.unshift(value);
  const options = inherited === undefined ? {} : { "*": inherited ? "От объекта · " + inherited : "От объекта" };
  options[""] = "Обычный текст";
  return prop("Ключ перевода",
    selectField({ ...options, ...Object.fromEntries(keys.map((k) => [k, k])) }, value ?? (inherited === undefined ? "" : "*"), onChange),
    ibtn("plus", "Создать перевод из текста и привязать", async () => {
      const source = current ? translate(S.project.localization, S.project.localization?.defaultLocale, current, undefined, literal || current) : literal;
      const key = await newKey(source);
      if (key) { onChange(key); openTranslations(key); }
    }),
    hasRecord ? ibtn("edit", "Открыть запись перевода", () => openTranslations(current)) : null);
}

export function openTranslations(key) {
  const tab = openTab("translations:", "Переводы", createTranslationEditor);
  if (typeof key === "string") tab.ctl.selectKey(key);
}

const languageNames = new Intl.DisplayNames(["ru"], { type: "language" });
function languageName(tag) {
  try {
    const name = languageNames.of(tag);
    if (name && name !== tag) return name + " (" + tag + ")";
  } catch { /* Keep labels for manually edited projects. */ }
  return tag;
}

function createTranslationEditor(el) {
  let selected, manageLanguages = false;

  function selectKey(key) {
    selected = key;
    manageLanguages = false;
    render();
  }

  async function addLocale() {
    const raw = await prompt("Добавить язык", "", "Код языка (ru, en, pt-BR)");
    if (!raw) return;
    let tag;
    try { [tag] = Intl.getCanonicalLocales(raw); } catch { return toast("Некорректный код языка", true); }
    const dicts = dictionaries();
    if (Object.hasOwn(dicts, tag)) return toast("Язык уже добавлен", true);
    dicts[tag] = {};
    S.project.localization ||= { defaultLocale: tag, translations: dicts };
    changed(); render();
  }

  async function removeLocale(tag) {
    if (!await confirm("Удалить язык?", `Все переводы для «${tag}» будут удалены.`)) return;
    const catalog = S.project.localization, dicts = catalog.translations;
    const { keys, groups } = translationRecords(catalog);
    if (groups.size) catalog.pluralKeys = { ...Object.fromEntries([...groups].map((key) => [key, true])), ...catalog.pluralKeys };
    delete dicts[tag];
    if (catalog.defaultLocale === tag) catalog.defaultLocale = Object.keys(dicts)[0];
    const base = dicts[catalog.defaultLocale];
    for (const key of keys) if (!Object.hasOwn(base, key)) base[key] = "";
    changed(); render();
  }

  async function removeKey(key) {
    if (!await confirm("Удалить ключ?", `«${key}» и его переводы будут удалены. Привязанные надписи покажут запасной текст.`)) return;
    const catalog = S.project.localization;
    const managed = translationRecords(catalog).groups.has(key);
    for (const dict of Object.values(dictionaries())) {
      delete dict[key];
      if (managed) for (const category of categories) delete dict[key + "." + category];
    }
    if (catalog.pluralKeys) delete catalog.pluralKeys[key];
    changed(); selectKey(undefined);
  }

  function render() {
    const catalog = S.project.localization, dicts = dictionaries();
    const locales = Object.keys(dicts);
    const { keys, groups } = translationRecords(catalog);
    if (!keys.includes(selected)) {
      const parent = selected && pluralParent(selected);
      selected = groups.has(parent) ? parent : keys[0];
    }

    const nav = h("nav", { class: "objed-nav", "aria-label": "Ключи перевода" },
      btn("Новый ключ", async () => { const key = await newKey(); if (key) selectKey(key); }, { icon: "plus" }),
      keys.map((key) => h("button", { class: "tree-row" + (!manageLanguages && key === selected ? " active" : ""), title: key,
        onclick: () => selectKey(key) }, key)));
    const pane = h("div", { class: "pane-in" });
    if (manageLanguages) {
      pane.append(h("div", { class: "translation-heading" }, h("h3", {}, "Языки проекта"), btn("Добавить язык", addLocale, { icon: "plus" })));
      if (locales.length) pane.append(prop("Основной язык", selectField(Object.fromEntries(locales.map((l) => [l, languageName(l)])), catalog.defaultLocale,
        (tag) => { catalog.defaultLocale = tag; changed(); render(); })));
      for (const tag of locales) pane.append(h("div", { class: "translation-language" }, languageName(tag),
        locales.length > 1 ? ibtn("trash", "Удалить язык " + tag, () => removeLocale(tag)) : null));
    } else if (selected !== undefined) {
      const key = selected;
      pane.append(h("div", { class: "translation-heading" }, h("h3", {}, key), ibtn("trash", "Удалить ключ", () => removeKey(key))));
      const enabled = groups.has(key) && catalog.pluralKeys?.[key] !== false;
      pane.append(toggle(enabled, (value) => {
        catalog.pluralKeys = { ...catalog.pluralKeys, [key]: value };
        changed(); render();
      }, "Склонения"));
      if (enabled) pane.append(h("p", { class: "hint" }, "Форма выбирается по числовому параметру count. В тексте {count} подставляет само число."));
      for (const tag of locales) {
        const dict = dicts[tag];
        const field = (label, id, placeholder) => h("label", { class: "translation-value" }, label,
          h("textarea", { class: "txt", rows: 2, lang: tag, value: Object.hasOwn(dict, id) ? dict[id] : "", placeholder,
            oninput: (e) => { dict[id] = e.target.value; changed(); } }));
        const placeholder = tag === catalog.defaultLocale ? "Введите перевод" : "Перевод основного языка";
        if (!enabled) {
          pane.append(field(languageName(tag), key, placeholder));
          continue;
        }
        const group = h("fieldset", { class: "translation-forms" }, h("legend", {}, languageName(tag)),
          field("Основной текст", key, placeholder));
        const rule = pluralRule(tag);
        const available = rule.resolvedOptions().pluralCategories;
        for (const category of categories) {
          if (!available.includes(category)) continue;
          const numbers = examples.filter((n) => rule.select(n) === category).slice(0, 3).map((n) => n.toLocaleString(tag));
          const label = numbers.length ? category + " · " + numbers.join(", ") : category;
          group.append(field(label, key + "." + category, "Текст для этой формы"));
        }
        pane.append(group);
      }
    } else {
      pane.append(h("p", { class: "muted" }, "Создайте ключ, например menu.play. Его можно будет выбрать у текстового объекта."));
    }
    el.replaceChildren(h("div", { class: "objed-head" }, h("strong", {}, "Переводы"), h("span", { class: "grow" }),
      btn("Языки проекта", () => { manageLanguages = true; render(); }, { icon: "gear" })),
      h("div", { class: "objed-body translation-editor" }, nav, h("div", { class: "objed-pane" }, pane)));
  }
  return { onShow: render, selectKey };
}
