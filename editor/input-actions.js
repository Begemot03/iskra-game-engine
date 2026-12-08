import { GAMEPAD_BUTTONS } from "/runtime/schema.js";
import { S, changed, confirm, openTab, prompt, toast } from "./app.js";
import { btn, h, ibtn, prop, selectField } from "./ui.js";

function captureKey(add) {
  const button = btn("+ Клавиша", () => {
    button.focus();
    button.textContent = "Нажмите клавишу…";
    button.onkeydown = event => {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat && event.code && event.code !== "Unidentified") {
        button.blur();
        add(event.code);
      }
    };
  });
  button.onblur = () => { button.onkeydown = null; button.textContent = "+ Клавиша"; };
  return button;
}

export function openInputActions(name) {
  const tab = openTab("controls:", "Управление", createInputEditor);
  if (name) tab.ctl.selectAction(name);
}

function createInputEditor(el) {
  const { settings } = S.project;
  let selected;
  const save = () => { changed(); render(); };
  function selectAction(name) { selected = name; render(); }
  async function addAction() {
    const name = await prompt("Новое действие ввода", "", "Имя в скрипте");
    if (!name) return;
    if (settings.inputActions?.some(action => action.name === name)) return toast("Действие с таким именем уже есть", true);
    (settings.inputActions ||= []).push({ name, keys: [], buttons: [] });
    selected = name;
    save();
  }
  async function removeAction(action) {
    if (!await confirm("Удалить действие ввода?", "Действие «" + action.name + "» будет снято с экранных кнопок. Проверьте обращения к нему в скриптах.")) return;
    settings.inputActions = settings.inputActions.filter(item => item !== action);
    for (const object of S.project.objects) for (const b of object.behaviors || []) {
      if (b.type === "button" && b.inputAction === action.name) delete b.inputAction;
    }
    save();
  }
  function bindings(action, key, picker) {
    const values = action[key] || [];
    const chips = values.map(value => btn(value + " ×", () => {
      action[key] = values.filter(v => v !== value);
      save();
    }, { title: "Убрать привязку " + value }));
    return h("div", { style: "display:flex;align-items:center;gap:4px;flex-wrap:wrap" }, chips, picker(value => {
      if (value && !values.includes(value)) { action[key] = [...values, value]; save(); }
    }));
  }
  function render() {
    const actions = settings.inputActions || [];
    const action = actions.find(a => a.name === selected) || actions[0];
    selected = action?.name;
    const nav = h("nav", { class: "objed-nav", "aria-label": "Действия ввода" },
      btn("Новое действие", addAction, { icon: "plus" }),
      actions.map(a => h("button", { class: "tree-row" + (a === action ? " active" : ""), title: a.name,
        onclick: () => selectAction(a.name) }, a.name)));
    const pane = h("div", { class: "pane-in" });
    if (action) {
      pane.append(h("div", { class: "input-action-heading" }, h("h3", {}, action.name),
        ibtn("trash", "Удалить действие", () => removeAction(action))),
        prop("Клавиатура", bindings(action, "keys", captureKey)),
        prop("Геймпад 1", bindings(action, "buttons", add => {
          const available = Object.keys(GAMEPAD_BUTTONS).filter(b => b !== "select" && !action.buttons?.includes(b));
          return selectField({ "": "+ Кнопка", ...Object.fromEntries(available.map(b => [b, b.toUpperCase()])) }, "", add);
        })));
    } else pane.append(h("p", { class: "muted" }, "Создайте действие, например jump, и назначьте ему клавиши или кнопки геймпада."));
    el.replaceChildren(h("div", { class: "objed-head" }, h("strong", {}, "Управление")),
      h("div", { class: "objed-body input-editor" }, nav, h("div", { class: "objed-pane" }, pane)));
  }
  return { onShow: render, selectAction };
}
