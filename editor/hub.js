// Project hub: recent projects, create, open.
import { h, icon, ibtn, btn, prop, kbd } from "./ui.js";

const root = document.getElementById("root");
let state = { projects: [], defaultDir: "" };
let filter = "", sel = 0;

const api = async (route, params = {}, method = "POST") => {
  const qs = Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  const r = await fetch(`/api/hub/${route}${qs ? "?" + qs : ""}`, { method });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
};
function toast(msg, err) {
  const t = h("div", { class: "toast" + (err ? " err" : "") }, msg);
  document.getElementById("toasts").append(t);
  setTimeout(() => t.remove(), err ? 6000 : 2500);
}
const COLORS = ["#ff8a3d", "#6ea6ff", "#7cc489", "#e5c07b", "#c77dff", "#ff6fa8", "#4fd1c5"];
const colorOf = (s) => COLORS[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
const initials = (s) => (s.match(/[A-Za-zА-Яа-яЁё0-9]+/g) || ["?"]).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
function ago(ms) {
  if (!ms) return "";
  const d = (Date.now() - ms) / 1000;
  if (d < 60) return "только что";
  if (d < 3600) return Math.floor(d / 60) + " мин назад";
  if (d < 86400) return Math.floor(d / 3600) + " ч назад";
  if (d < 86400 * 30) return Math.floor(d / 86400) + " дн назад";
  return new Date(ms).toLocaleDateString("ru");
}

async function load() {
  state = await api("state", {}, "GET");
  document.getElementById("ver").textContent = "v" + state.version;
  render();
}

async function open(path) {
  try { await api("open", { path }); location.href = "/"; }
  catch (e) { toast(e.message, true); }
}
async function openFolder() {
  const r = await api("pick", { title: "Папка проекта Искры (с project.json)" });
  if (r.path) open(r.path);
}

function newProject() {
  let tpl = "demo", dir = state.defaultDir;
  const name = h("input", { class: "txt", value: suggestName(), spellcheck: "false" });
  const final = h("div", { class: "final" });
  const where = h("span", { class: "mono", style: "flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px" });
  const upd = () => { where.textContent = dir; final.textContent = (dir.replace(/[\\/]+$/, "") + (dir.includes("\\") ? "\\" : "/") + name.value.trim()); };
  const tplEl = h("div", { class: "tpl-groups" });
  for (const [group, templates] of [
    ["Для старта", [
      ["demo", "Платформер", "Прыжки по платформам и сбор монет"],
      ["empty", "Пустой проект", "Одна сцена и главный скрипт"],
    ]],
    ["Одиночные игры", [
      ["slingshot", "На слом", "Стрельба из рогатки по опорам и мишеням"],
      ["racing", "Ночная смена", "Гонка по полосам с обгонами и турбо"],
      ["shooter", "Последний патруль", "Космический шутер с волнами врагов"],
      ["blackout", "Аварийный свет", "Поиск батарей в обход патрульных дронов"],
      ["rescue", "Точно на борт", "Сброс манекена с крана на баржу"],
    ]],
    ["Сетевые игры", [
      ["arena", "Сбор искр", "Арена для 2–4 игроков с общим счётом"],
      ["duel", "Карточная дуэль", "Пошаговая карточная игра на двоих"],
    ]],
  ]) {
    const grid = h("div", { class: "tpl" });
    for (const [id, title, description] of templates) {
      const radio = h("input", { type: "radio", name: "template", value: id,
        checked: tpl === id, onchange: () => { tpl = id; } });
      grid.append(h("label", {}, radio, h("span", { class: "tpl-card" },
        h("b", {}, title, icon("check", 14)), h("small", {}, description))));
    }
    tplEl.append(h("section", {}, h("h3", {}, group), grid));
  }
  const create = async () => {
    const n = name.value.trim();
    if (!n) return;
    try { await api("new", { name: n, dir, template: tpl }); location.href = "/"; }
    catch (e) { toast(e.message, true); }
  };
  const close = () => ov.remove();
  const ov = h("div", { class: "overlay dim", onmousedown: (e) => { if (e.target === ov) close(); } },
    h("div", { class: "modal", style: "width:min(520px,92vw)" }, h("div", { class: "modal-h" }, "Новый проект"),
      h("div", { class: "modal-b" },
        prop("Название", name),
        tplEl,
        prop("Папка", where, btn("Изменить…", async () => { const r = await api("pick", { title: "Где создать проект" }); if (r.path) { dir = r.path; upd(); } }, { cls: "ghost" })),
        final),
      h("div", { class: "modal-f" }, btn("Отмена", close, { cls: "ghost" }), btn("Создать", create, { cls: "primary" }))));
  name.addEventListener("input", upd);
  ov.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target === name) create(); if (e.key === "Escape") close(); });
  upd();
  document.body.append(ov);
  setTimeout(() => { name.focus(); name.select(); }, 20);
}
function suggestName() {
  const used = new Set(state.projects.map((p) => p.folder));
  let i = 1;
  while (used.has(i === 1 ? "МояИгра" : "МояИгра" + i)) i++;
  return i === 1 ? "МояИгра" : "МояИгра" + i;
}

function render() {
  root.innerHTML = "";
  const list = state.projects.filter((p) => !filter || (p.title + " " + p.path).toLowerCase().includes(filter));
  sel = Math.min(sel, Math.max(0, list.length - 1));
  const search = h("input", { placeholder: "Поиск проекта…", value: filter, spellcheck: "false" });
  search.addEventListener("input", () => { filter = search.value.toLowerCase(); sel = 0; render(); document.querySelector(".filter input")?.focus(); });
  search.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { sel = Math.min(list.length - 1, sel + 1); render(); document.querySelector(".filter input").focus(); e.preventDefault(); }
    if (e.key === "ArrowUp") { sel = Math.max(0, sel - 1); render(); document.querySelector(".filter input").focus(); e.preventDefault(); }
    if (e.key === "Enter" && list[sel]?.exists) open(list[sel].path);
  });
  root.append(h("div", { class: "hub-head" }, h("h1", {}, "Проекты"),
    btn("Открыть папку…", openFolder, { icon: "folder", cls: "ghost" }),
    btn("Новый проект", newProject, { icon: "plus", cls: "primary" })));
  if (!state.projects.length) {
    root.append(h("div", { class: "hub-empty" },
      h("div", { style: "font-size:16px;color:var(--text);margin-bottom:8px" }, "Здесь появятся ваши проекты"),
      h("div", { style: "margin-bottom:16px" }, "Начните с готового платформера или пустой сцены."),
      btn("Новый проект", newProject, { icon: "plus", cls: "primary" })));
  } else {
    root.append(h("div", { class: "hub-list" },
      h("div", { class: "filter", style: "border-bottom:1px solid var(--line)" }, icon("search", 14), search),
      list.length ? list.map((p, i) => h("div", { class: "proj" + (i === sel ? " on" : "") + (p.exists ? "" : " missing"), title: p.path, onclick: () => (p.exists ? open(p.path) : toast("Папка не найдена — возможно, проект перемещён или удалён", true)), onmousemove: () => { if (sel !== i) { sel = i; root.querySelectorAll(".proj").forEach((el, k) => el.classList.toggle("on", k === i)); } } },
        h("div", { class: "badge2", style: `background:${colorOf(p.title || p.folder)}` }, initials(p.title || p.folder)),
        h("div", { class: "t" }, h("b", {}, p.title || p.folder), h("small", {}, p.path)),
        h("span", { class: "when" }, p.exists ? ago(p.modified) : "не найден"),
        h("span", { class: "acts" },
          ibtn("folder", "Показать в проводнике", (e) => { e.stopPropagation(); api("reveal", { path: p.path }); }),
          ibtn("x", "Убрать из списка (файлы не удаляются)", async (e) => { e.stopPropagation(); await api("forget", { path: p.path }); load(); }))))
        : h("div", { class: "empty" }, "Ничего не найдено")));
  }
  root.append(h("div", { class: "hub-foot" }, h("span", {}, kbd("↑↓"), " выбор  ", kbd("Enter"), " открыть"), h("span", {}, "Проекты по умолчанию: ", h("span", { class: "mono" }, state.defaultDir))));
  if (state.projects.length) setTimeout(() => { const s = document.querySelector(".filter input"); if (s && document.activeElement === document.body) s.focus(); });
}

load().catch((e) => toast(e.message, true));
// app window: no browser context menu (except in text fields)
addEventListener("contextmenu", (e) => { if (!e.target.closest?.("input, textarea")) e.preventDefault(); });
