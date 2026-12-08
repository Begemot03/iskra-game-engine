// Loaded only by the editor's preview window.
export function createPreviewInspector(canvas, pick, changePause) {
  const panel = document.createElement("aside");
  panel.setAttribute("aria-label", "Отладка превью");
  panel.style.cssText = "position:fixed;right:8px;top:8px;z-index:97;max-width:calc(100vw - 16px);color:white;background:#22252eeb;border-radius:5px;font:13px system-ui";
  const controls = document.createElement("div");
  controls.style.cssText = "display:flex;justify-content:flex-end;gap:5px;padding:4px";
  const pause = document.createElement("button");
  const step = document.createElement("button");
  pause.textContent = "Пауза";
  step.textContent = "Шаг";
  for (const button of [pause, step]) {
    button.type = "button";
    button.style.cssText = "font:inherit;color:inherit;background:#343943;border:1px solid #5c636e;border-radius:3px;padding:3px 8px;cursor:pointer";
  }
  step.title = "Выполнить один кадр (1/60 с)";
  const details = document.createElement("pre");
  details.style.cssText = "white-space:pre-wrap;overflow-wrap:anywhere;max-height:55vh;overflow:auto;max-width:320px;margin:0;padding:8px 12px";
  let paused = false, steps = 0, selected = null;

  function refresh() {
    if (!selected?.alive) {
      details.textContent = selected ? "Экземпляр уничтожен" : "Выберите экземпляр на сцене";
      return;
    }
    const obj = selected;
    const lines = [instanceLabel(obj), `X ${obj.x.toFixed(2)}   Y ${obj.y.toFixed(2)}`, "Состояние: " + (obj.state || "—")];
    for (const key of Object.keys(obj.type.def.vars || {})) {
      lines.push(`${key}: ${formatValue(obj[key])}`);
    }
    for (const key of obj.type.def.refSlots || []) {
      const target = obj.refs[key];
      lines.push(`refs.${key}: ${target ? instanceLabel(target) : "—"}`);
    }
    details.textContent = lines.join("\n");
  }

  pause.onclick = () => {
    paused = !paused;
    changePause(paused);
    selected = null;
    steps = 0;
    pause.textContent = paused ? "Продолжить" : "Пауза";
    step.hidden = details.hidden = !paused;
    refresh();
    if (!paused) canvas.focus();
  };
  step.onclick = () => { if (paused) steps++; };
  step.hidden = details.hidden = true;
  controls.append(pause, step);
  panel.append(controls, details);
  document.body.append(panel);

  for (const event of ["pointerdown", "pointermove", "pointerup", "pointercancel", "wheel", "contextmenu"]) {
    canvas.addEventListener(event, (e) => {
      if (!paused) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      if (event === "pointerdown" && e.button === 0) {
        const rect = canvas.getBoundingClientRect();
        selected = pick(e.clientX - rect.left, e.clientY - rect.top);
        refresh();
      }
    }, { capture: true, passive: false });
  }
  for (const event of ["keydown", "keyup"]) {
    panel.addEventListener(event, e => e.stopPropagation());
    window.addEventListener(event, e => {
      if (paused && !panel.contains(e.target)) e.stopImmediatePropagation();
    }, true);
  }
  return {
    get paused() { return paused; },
    takeStep() { if (!steps) return false; steps--; return true; },
    refresh,
  };
}

function instanceLabel(obj) {
  return [obj.type.name, obj.name, "#" + obj.id].filter(Boolean).join(" · ");
}

function formatValue(value) {
  if (value?.type?.def && value.id !== undefined) return instanceLabel(value);
  try { return (JSON.stringify(value) ?? String(value)).slice(0, 300); }
  catch { return Object.prototype.toString.call(value); }
}
