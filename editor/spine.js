// Spine Animator skeletons in the editor: loading, cached poses, drawing.
import { SkeletonData, Skeleton, drawCanvas } from "/runtime/spine-animator.js";
import { S, api, emit } from "./app.js";

const cache = new Map(); // asset name -> { file, ok, data, atlas, sk, poses }

/** Loaded skeleton asset { data, atlas, sk } or null while loading / missing. */
export function skelAsset(name) {
  const a = (S.project.assets.skeletons || []).find((x) => x.name === name);
  if (!a) return null;
  let e = cache.get(name);
  if (!e || e.file !== a.file) {
    e = { file: a.file, ok: false, poses: new Map() };
    cache.set(name, e);
    (async () => {
      const base = new URL(api.url(a.file), location.href);
      const json = await (await fetch(base.href + "?t=" + Date.now())).json();
      e.data = new SkeletonData(json);
      const im = new Image();
      im.src = new URL(json.atlas.image, base).href + "?t=" + Date.now();
      await im.decode();
      e.atlas = im;
      e.sk = new Skeleton(e.data);
      e.ok = true;
      emit("redraw");
      emit("skeletonloaded", name);
    })().catch((err) => { e.err = err.message; console.warn("skeleton", name, err); });
  }
  return e.ok ? e : null;
}
export function invalidateSkeleton(name) { cache.delete(name); }

/** Draw a static pose of an object's skeleton at the current ctx transform (skeleton origin = 0,0). */
export function drawSkeletonPose(g, def, frame = 0) {
  const e = skelAsset(def.skeleton);
  if (!e) return false;
  const anim = def.animation && e.data.animations.has(def.animation) ? def.animation : e.data.animationNames[0];
  const key = (anim || "") + ":" + frame;
  let pose = e.poses.get(key);
  if (!pose) {
    try { pose = anim ? e.sk.poseAt(anim, frame) : e.sk.setup; } catch { pose = e.sk.setup; }
    e.poses.set(key, pose);
  }
  drawCanvas(g, e.sk, e.atlas, e.sk.drawList(pose));
  return true;
}

/** Bounds of the default pose [minX, minY, maxX, maxY] (skeleton space) or null. */
export function skeletonBounds(def) {
  const e = skelAsset(def.skeleton);
  if (!e) return null;
  const anim = def.animation && e.data.animations.has(def.animation) ? def.animation : e.data.animationNames[0];
  try { return e.sk.bounds(anim ? e.sk.poseAt(anim, 0) : e.sk.setup); } catch { return e.sk.bounds(e.sk.setup); }
}

/** Live animated preview into a canvas. Returns stop(). */
export function playPreview(canvas, def, opts = {}) {
  let raf = 0, last = performance.now(), sk = null, cur = null;
  const g = canvas.getContext("2d");
  const loop = (now) => {
    raf = requestAnimationFrame(loop);
    if (!canvas.isConnected) { cancelAnimationFrame(raf); return; }
    const e = skelAsset(def.skeleton);
    const dpr = 2, W = canvas.width / dpr, H = canvas.height / dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    if (!e) return;
    const anim = def.animation && e.data.animations.has(def.animation) ? def.animation : e.data.animationNames[0];
    if (!sk || sk.data !== e.data) { sk = new Skeleton(e.data); cur = null; }
    if (anim && (anim !== cur || sk.loop !== (def.loop !== false))) { sk.setAnimation(anim, def.loop !== false); cur = anim; }
    sk.timeScale = def.animSpeed ?? 1;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (opts.playing ? opts.playing() : true) sk.update(dt);
    if (sk.finished && def.loop === false && opts.restart !== false) { sk.setAnimation(anim, false); }
    const b = sk.bounds(sk.setup);
    const bw = Math.max(1, b[2] - b[0]), bh = Math.max(1, b[3] - b[1]);
    const k = Math.min((W - 30) / bw, (H - 30) / bh) * (opts.zoom || 1);
    g.translate(W / 2 - ((b[0] + b[2]) / 2) * k, H / 2 - ((b[1] + b[3]) / 2) * k);
    g.scale(k, k);
    drawCanvas(g, sk, e.atlas);
    opts.after?.(g, k);
  };
  raf = requestAnimationFrame(loop);
  return () => cancelAnimationFrame(raf);
}
