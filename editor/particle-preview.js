import { KINDS, applyParticleParams } from "/runtime/schema.js";
import { S, img } from "./app.js";
import { btn, h } from "./ui.js";

export function createParticlePreview(def) {
  const width = 360, height = 240;
  const canvas = h("canvas", { class: "particle-preview", width, height, "aria-label": "Превью частиц" });
  const element = h("div", {}, canvas, btn("Повторить", restart, { cls: "ghost", icon: "play" }));
  let engine, type, frame, last, disposed = false;

  function restart() {
    if (!engine) return;
    engine.clear();
    applyParticleParams(engine, type, def.particles);
    engine.spawn(type, width / 2, height / 2, 0);
    last = performance.now();
  }

  function dispose() {
    disposed = true;
    cancelAnimationFrame(frame);
    if (engine) {
      engine.free();
      engine = null;
      canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
    }
  }

  function fail(error) {
    if (disposed) return;
    dispose();
    console.warn("Превью частиц", error);
    element.replaceChildren(h("p", { class: "muted" }, "Не удалось открыть превью частиц. Для просмотра нужен WebGL2."));
  }

  function tick(now) {
    try {
      engine.update(Math.max(0, Math.min((now - last) / 1000, 0.1)));
      engine.render();
      last = now;
      frame = requestAnimationFrame(tick);
    } catch (error) { fail(error); }
  }

  async function start() {
    const { default: init, Engine } = await import("/runtime/iskra_engine.js");
    await init();
    if (disposed) return;
    let image = img(def.image);
    if (!image && def.image) {
      const pending = S.images.get(def.image)?.img;
      if (pending) {
        try { await pending.decode(); image = pending; }
        catch (error) { console.warn("Не удалось загрузить картинку частиц", def.image, error); }
      }
    }
    if (disposed) return;
    engine = new Engine(canvas, !!S.project.settings?.pixelArt);
    engine.set_scale_mode(0, width, height);
    engine.resize(width, height, Math.min(devicePixelRatio || 1, 2));
    engine.cam_set(0, width / 2);
    engine.cam_set(1, height / 2);
    engine.set_bg(0x202125);
    type = engine.type_new(KINDS.particles);
    if (image) engine.type_set(type, 6, engine.load_texture(image));
    restart();
    frame = requestAnimationFrame(tick);
  }
  start().catch(fail);
  return { element, restart, dispose };
}
