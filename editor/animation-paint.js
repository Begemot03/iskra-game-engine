// Frame canvases are shared with history until the next brush stroke.
import { h, btn, ibtn, num, toggle } from "./ui.js";
import { S, api, uniqueName, changed, saveProject } from "./app.js";
import { assetUses } from "./asset-uses.js";

function canvas(w, height) {
  if (![w, height].every((v) => Number.isSafeInteger(v) && v > 0)) throw new Error("Некорректный размер кадра");
  return h("canvas", { width: w, height });
}
function copy(source) {
  const result = canvas(source.width, source.height);
  result.getContext("2d").drawImage(source, 0, 0);
  return result;
}
const pendingNames = new Set();

export function frameEditor({ object, animation }, previewCanvas, hooks) {
  const controls = h("div", { class: "frame-controls" });
  const strip = h("div", { class: "frame-strip", role: "group", "aria-label": "Кадры анимации" });
  const element = h("div", { class: "frame-panel" },
    h("div", { class: "frame-preview paint-prev-box", title: "Предпросмотр анимации" }, previewCanvas),
    controls, strip);
  let sourcePixelsChanged = false;
  let frames = [], index = 0, speed = animation.speed ?? 8, loop = animation.loop !== false;
  let onion = false, playing = false, playIndex = null, timer, sourceState;
  const signature = () => JSON.stringify([animation.image, animation.frameWidth, animation.frameHeight, animation.frames, animation.speed, animation.loop]);
  const current = () => frames[index];
  function checkTarget() {
    if (!S.project.objects.includes(object) || !object.animations.includes(animation)) throw new Error("Анимация удалена из проекта");
    if (sourceState !== signature()) throw new Error("Настройки анимации изменились. Откройте рисование кадров заново.");
  }

  async function load() {
    stop(); controls.replaceChildren(); strip.replaceChildren();
    sourcePixelsChanged = false;
    sourceState = signature();
    speed = animation.speed ?? 8; loop = animation.loop !== false;
    const images = new Map();
    function image(name) {
      if (!images.has(name)) images.set(name, (async () => {
        const asset = S.project.assets.images.find((a) => a.name === name);
        if (!asset) throw new Error("Картинка не найдена: " + name);
        const im = new Image();
        im.src = api.url(asset.file) + "?t=" + Date.now();
        await im.decode();
        return im;
      })());
      return images.get(name);
    }
    if (!animation.image) {
      frames = [canvas(Math.max(1, Math.round(object.width || 32)), Math.max(1, Math.round(object.height || 32)))];
    } else {
      const im = await image(animation.image);
      const fw = animation.frameWidth || im.width, fh = animation.frameHeight || im.height;
      const cols = Math.max(1, Math.floor(im.width / fw));
      const sequence = animation.frames?.length ? animation.frames : [0];
      frames = await Promise.all(sequence.map(async (f) => {
        const grid = typeof f === "number";
        const src = grid || !f.image ? im : await image(f.image);
        const w = grid ? fw : f.w || src.width, height = grid ? fh : f.h || src.height;
        const x = grid ? (f % cols) * fw : f.x || 0, y = grid ? Math.floor(f / cols) * fh : f.y || 0;
        if (x < 0 || y < 0 || x + w > src.width || y + height > src.height) throw new Error("Кадр выходит за границы картинки");
        const frame = canvas(w, height);
        frame.getContext("2d").drawImage(src, x, y, w, height, 0, 0, w, height);
        return frame;
      }));
    }
    checkTarget();
    select(0);
  }

  function stop() {
    clearInterval(timer);
    playing = false;
  }
  function play() {
    if (playing) stop();
    else if (speed > 0) {
      playing = true;
      if (playIndex === null || playIndex === frames.length - 1) playIndex = 0;
      timer = setInterval(() => {
        if (!loop && playIndex === frames.length - 1) { stop(); renderControls(); }
        else playIndex = (playIndex + 1) % frames.length;
        hooks.preview();
      }, 1000 / speed);
    }
    renderControls();
    hooks.preview();
  }

  function thumbnail(tile, source) {
    const g = tile.getContext("2d");
    const scale = Math.min(tile.width / source.width, tile.height / source.height);
    const w = source.width * scale, height = source.height * scale;
    g.clearRect(0, 0, tile.width, tile.height);
    g.imageSmoothingEnabled = false;
    g.drawImage(source, (tile.width - w) / 2, (tile.height - height) / 2, w, height);
  }
  function select(i) {
    stop();
    playIndex = null;
    index = i;
    hooks.select(current());
    strip.replaceChildren(...frames.map((frame, n) => {
      const tile = canvas(40, 40);
      thumbnail(tile, frame);
      return h("button", { class: "frame-tile", title: "Кадр " + (n + 1), "aria-pressed": String(n === i),
        onclick: () => select(n) }, tile, String(n + 1));
    }));
    strip.children[i].scrollIntoView({ block: "nearest", inline: "nearest" });
    renderControls();
  }
  function insert(duplicate) {
    hooks.push();
    frames.splice(index + 1, 0, duplicate ? current() : canvas(current().width, current().height));
    select(index + 1);
    hooks.touch();
  }
  function move(offset) {
    hooks.push();
    frames.splice(index + offset, 0, frames.splice(index, 1)[0]);
    select(index + offset);
    hooks.touch();
  }
  function remove() {
    hooks.push();
    frames.splice(index, 1);
    select(Math.min(index, frames.length - 1));
    hooks.touch();
  }
  function renderControls() {
    const left = btn("←", () => move(-1), { title: "Сдвинуть кадр влево" });
    const right = btn("→", () => move(1), { title: "Сдвинуть кадр вправо" });
    const playback = btn(playing ? "Пауза" : "▶ Просмотр", play);
    left.disabled = index === 0;
    right.disabled = index === frames.length - 1;
    playback.disabled = speed === 0;
    controls.replaceChildren(
      ibtn("plus", "Добавить пустой кадр", () => insert(false)),
      ibtn("copy", "Дублировать кадр", () => insert(true)),
      left, right,
      ibtn("trash", "Удалить кадр", remove, { attrs: { disabled: frames.length < 2 } }),
      ibtn("eye", "Показать предыдущий кадр на холсте", () => { onion = !onion; renderControls(); hooks.draw(); }, { on: onion }),
      playback,
      num({ value: speed, min: 0, suffix: "к/с", title: "Кадров в секунду", onCommit(v) {
        if (v === speed) return;
        hooks.push(); stop(); speed = v; renderControls(); hooks.touch();
      } }),
      toggle(loop, (v) => { hooks.push(); loop = v; hooks.touch(); }, "По кругу"));
  }

  async function save() {
    checkTarget();
    const w = Math.max(...frames.map((f) => f.width)), height = Math.max(...frames.map((f) => f.height));
    const cols = Math.min(frames.length, Math.max(1, Math.floor(4096 / w)));
    const rows = Math.ceil(frames.length / cols);
    if (rows > 1 && rows * height > 4096) throw new Error("Кадры не помещаются в лист 4096×4096");
    const sheet = canvas(cols * w, rows * height);
    const g = sheet.getContext("2d");
    const sequence = frames.map((frame, n) => {
      const x = (n % cols) * w, y = Math.floor(n / cols) * height;
      g.drawImage(frame, x, y);
      return frame.width === w && frame.height === height ? n : { x, y, w: frame.width, h: frame.height };
    });
    const settings = { frames: sequence, frameWidth: w, frameHeight: height, speed, loop };
    const blob = await new Promise((resolve) => sheet.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("Не удалось создать PNG");
    checkTarget();
    const images = S.project.assets.images;
    let dest = images.find((a) => a.name === animation.image);
    const reuse = !sourcePixelsChanged && dest?.animationSheet && assetUses(S.project, "images", dest.name).every((use) => use.owner === animation)
      && !S.tabs.some((t) => t.key === "image:" + dest.name) && !images.some((a) => a !== dest && a.file === dest.file);
    if (!reuse) {
      const base = (object.name + "_" + animation.name).replace(/[^\wА-Яа-яЁё-]/g, "_");
      const name = uniqueName(base, [...images.map((a) => a.name), ...pendingNames,
        ...S.files.filter((f) => f.startsWith("assets/") && f.endsWith(".png")).map((f) => f.slice(7, -4))]);
      dest = { name, file: "assets/" + name + ".png", animationSheet: true };
      pendingNames.add(name);
    }
    try {
      await api.put(dest.file, blob);
      checkTarget();
      if (!reuse) { images.push(dest); S.files.push(dest.file); }
      Object.assign(animation, settings, { image: dest.name });
      sourceState = signature();
      sourcePixelsChanged = false;
      S.images.delete(dest.name);
      changed();
      await saveProject();
    } finally {
      if (!reuse) pendingNames.delete(dest.name);
    }
  }

  return {
    element, load, save,
    previous: () => onion && index > 0 ? frames[index - 1] : null,
    preview: () => frames[playIndex ?? index],
    stale: () => sourcePixelsChanged || sourceState !== signature(),
    imageWritten(name) {
      if (animation.image === name || animation.frames?.some((f) => f.image === name)) sourcePixelsChanged = true;
    },
    updateTile() { if (strip.children[index]) thumbnail(strip.children[index].firstChild, current()); },
    snapshot: () => ({ frames: frames.slice(), index, speed, loop }),
    restore(s) { frames = s.frames.slice(); speed = s.speed; loop = s.loop; select(s.index); },
    writable() { if (!playing) playIndex = null; frames[index] = copy(current()); return current(); },
    hide() { stop(); if (frames.length) renderControls(); },
  };
}
