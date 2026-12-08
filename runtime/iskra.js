import { worldAnchor } from "./joint-anchors.js";
import { prepareTemplate } from "./template-placement.js";
import { createCollisionContacts } from "./collision-contacts.js";
// Iskra runtime: boots the Rust/WASM engine, loads a project and exposes the scripting API.
import init, { Engine } from "./iskra_engine.js";
import { KINDS, BEHAVIORS, PARTICLE_PARAMS, applyParticleParams, parseColor, SCALE_MODES, BLEND, UI_COMPONENTS, GAMEPAD_BUTTONS } from "./schema.js";
import { platform, initPlatform, platformLoaded, platformStorage } from "./platform.js";
import { matchLocale, translate } from "./localization.js";
import { createUI } from "./ui.js";
export let net = null;
let Spine = null; // spine-animator.js is loaded only when the project has skeletons

// ---------------------------------------------------------------- constants
const P = { X: 0, Y: 1, W: 2, H: 3, ANGLE: 4, OPACITY: 5, VISIBLE: 6, LAYER: 7, Z: 8, R: 9, G: 10, B: 11, BLEND: 12, FLIPX: 13, FLIPY: 14, COLLIDE: 15, ANIM: 16, FRAME: 17, ANIMSPEED: 18, PLAYING: 19, FRAMES: 20, IMGW: 21, IMGH: 22, OX: 23, OY: 24, BBL: 25, BBT: 26, BBR: 27, BBB: 28, TSIZE: 29, TALIGN: 30, TVALIGN: 31, TBOLD: 32, TITALIC: 33, TOUTLINE: 34, TLINEH: 35, TW: 36, TH: 37, OFFX: 38, OFFY: 39, TCOLS: 40, TROWS: 41, TILEW: 42, TILEH: 43, NPART: 44, EMITTING: 45, COLL: 46, CSCALE: 47, OCCLUDER: 48, XRAY: 49, TISO: 50, TIMGH: 51, SORTOFF: 52 };
const ANY = 0xffffffff, SOLIDS = 0xfffffffe, TAG_BIT = 0x80000000;
const DEG = Math.PI / 180;
const ALIGN = { left: 0, center: 1, right: 2, top: 0, middle: 1, bottom: 2 };
const C_LEFT = 1, C_RIGHT = 2, C_UP = 4, C_DOWN = 8, C_JUMP = 16;

let E = null; // engine
const types = new Map(); // name -> TypeInfo
const typeById = [];
const tags = new Map(); // tag name -> index
const byId = new Map(); // engine id -> Instance
const placed = new Map(); // persistent editor refId -> live instance in the current scene
const named = new Map(); // instance name -> Instance
const updaters = new Set();
const clickables = new Set(); // type ids with onClick
const contacts = createCollisionContacts((inst, other) => fire(inst, "onCollisionExit", other));
let project = null, base = "./", dev = false;
let scene = null; // { name, def, obj, layers: Map }
let mainObj = null;
let pendingScene = null;
let currentOwner = null;
const images = new Map(); // name -> { tex, w, h, img }
const sounds = new Map(); // name -> AudioBuffer
const skeletons = new Map(); // name -> { data, tex }
const skelInsts = new Set();
const GLOBAL_OWNER = { name: "global" };

// ---------------------------------------------------------------- helpers
export { parseColor };
const hex = (n) => "#" + (n >>> 0).toString(16).padStart(6, "0");
const cssColor = (c) => (typeof c === "number" ? hex(c) : String(c));

function report(err, where) {
  const msg = (where ? `[${where}] ` : "") + (err && err.stack ? err.stack : String(err));
  console.error(msg);
  devPost({ type: "error", msg });
  if (dev) showError(msg);
}

function call(obj, name, ...args) {
  const f = obj && obj[name];
  if (typeof f !== "function") return;
  const prev = currentOwner;
  currentOwner = obj instanceof Instance || obj instanceof Scene ? obj : obj instanceof Behavior ? obj.object : GLOBAL_OWNER;
  try {
    const r = f.apply(obj, args);
    if (r && typeof r.catch === "function") r.catch((e) => report(e, `${label(obj)}.${name}`));
  } catch (e) {
    report(e, `${label(obj)}.${name}`);
  } finally {
    currentOwner = prev;
  }
}
const label = (o) => (o instanceof Instance ? o.type.name : o instanceof Behavior ? `${o.object.type.name}.${o.constructor.name}` : o instanceof Scene ? "Scene " + (scene && scene.name) : "main");
/** Call a hook on an instance and all of its script behaviors (components first). */
function fire(inst, name, ...args) {
  if (inst._comps) for (const c of inst._comps) { if (!inst._alive && name !== "onDestroy") return; call(c, name, ...args); }
  if (inst._alive || name === "onDestroy") call(inst, name, ...args);
}

function typeOf(t) {
  if (t instanceof TypeInfo) return t;
  if (typeof t === "string") {
    const ti = types.get(t);
    if (!ti) throw new Error(`Нет объекта с именем "${t}"`);
    return ti;
  }
  if (typeof t === "function") {
    for (const ti of types.values()) if (ti.cls === t) return ti;
  }
  throw new Error("Неизвестный тип объекта: " + t);
}

/** Converts a filter (type name / tag / class / undefined) to the engine filter code. */
function filterOf(f) {
  if (f === undefined || f === null || f === "*") return ANY;
  if (f === "solid" && !types.has("solid")) return SOLIDS;
  if (typeof f === "string") {
    if (types.has(f)) return types.get(f).id;
    if (tags.has(f)) return (TAG_BIT | tags.get(f)) >>> 0;
    throw new Error(`Нет объекта или тега "${f}"`);
  }
  if (typeof f === "function" || f instanceof TypeInfo) return typeOf(f).id;
  return ANY;
}
const wrap = (ids) => { const out = []; for (const id of ids) { const w = byId.get(id); if (w && w._alive) out.push(w); } return out; };

class TypeInfo {
  constructor(def, id) {
    this.def = def; this.id = id; this.name = def.name; this.kind = def.kind;
    this.instances = new Set(); this.animIndex = new Map(); this.animNames = [];
    this.cls = null; this.tagNames = def.tags || []; this.comps = []; this.updates = false;
    this.points = def.points || {};
  }
}

// ---------------------------------------------------------------- timers & tweens
const timers = [];
let stateCtx = null; // host whose state method is running (timers started there die with the state)
function addTimer(delay, fn, repeat, owner, stateHost) {
  const sh = stateHost !== undefined ? stateHost : stateCtx;
  const t = { t: Math.max(0, delay), delay: Math.max(0.0001, delay), fn, repeat, owner: owner || currentOwner || GLOBAL_OWNER, dead: false, cancel() { this.dead = true; },
    stateHost: sh && sh._state ? sh : null, stateName: sh ? sh._state : null };
  timers.push(t);
  return t;
}
function updateTimers(dt) {
  for (let i = 0; i < timers.length; i++) {
    const t = timers[i];
    if (t.dead) continue;
    t.t -= dt;
    if (t.t <= 0) {
      const prev = currentOwner; currentOwner = t.owner;
      try { t.fn(); } catch (e) { report(e, "timer"); }
      currentOwner = prev;
      if (t.repeat && !t.dead) t.t += t.delay; else t.dead = true;
    }
  }
  if (timers.some((t) => t.dead)) { const alive = timers.filter((t) => !t.dead); timers.length = 0; timers.push(...alive); }
}
const cancelOwned = (owner) => {
  for (const t of timers) if (t.owner === owner) t.dead = true;
  for (const t of tweens) if (t.owner === owner) t.dead = true;
  const ls = ownedListeners.get(owner);
  if (ls) { for (const l of ls) l.dead = true; ownedListeners.delete(owner); }
};

// ---------------------------------------------------------------- signals
// Listeners are owned by whoever subscribed (instance / scene / main) and die with it automatically.
const globalSignals = new Map(); // name -> [listener]
const ownedListeners = new Map(); // owner -> [listener]
let signalDepth = 0;
function listen(map, name, fn, once) {
  if (typeof fn !== "function") throw new Error(`on("${name}", …): нужна функция`);
  const owner = currentOwner || GLOBAL_OWNER;
  const l = { fn, once, owner, dead: false, off() { this.dead = true; } };
  if (!map.has(name)) map.set(name, []);
  map.get(name).push(l);
  if (!ownedListeners.has(owner)) ownedListeners.set(owner, []);
  ownedListeners.get(owner).push(l);
  return l;
}
function dispatch(map, name, args) {
  const list = map.get(name);
  if (!list || !list.length) return 0;
  if (signalDepth > 50) { report(new Error(`Сигнал "${name}" вызывает сам себя по кругу (больше 50 вложенных вызовов)`), "сигналы"); return 0; }
  signalDepth++;
  let n = 0;
  try {
    for (const l of list.slice()) { // copy: listeners may subscribe/unsubscribe/destroy while we iterate
      if (l.dead || (l.owner instanceof Instance && !l.owner._alive)) { l.dead = true; continue; }
      if (l.once) l.dead = true;
      const prev = currentOwner;
      currentOwner = l.owner;
      try { const r = l.fn(...args); if (r && typeof r.catch === "function") r.catch((e) => report(e, `сигнал "${name}"`)); n++; }
      catch (e) { report(e, `сигнал "${name}"`); }
      finally { currentOwner = prev; }
    }
  } finally { signalDepth--; }
  const alive = list.filter((l) => !l.dead);
  if (alive.length) map.set(name, alive); else map.delete(name);
  return n;
}
/** Subscribe to a global signal. Returns a handle with .off(). Unsubscribes automatically when the subscriber dies. */
export function on(name, fn) { return listen(globalSignals, name, fn, false); }
export function once(name, fn) { return listen(globalSignals, name, fn, true); }
/** Send a global signal to every subscriber: emit("bossDefeated", boss) */
export function emit(name, ...args) { return dispatch(globalSignals, name, args); }
export function off(name, fn) { const l = globalSignals.get(name); if (l) for (const x of l) if (!fn || x.fn === fn) x.dead = true; }

// ---------------------------------------------------------------- states (finite state machine by naming convention)
// this.state = "chase" → exit_<old>(), enter_chase(); every frame update_chase(dt). Works on objects and script behaviors.
function setState(host, v) {
  v = v == null ? "" : String(v);
  const prev = host._state || "";
  if (prev === v) return;
  if (prev) runState(host, "exit_" + prev, v);
  for (const t of timers) if (t.stateHost === host) t.dead = true; // timers started inside the old state
  host._state = v;
  host._stateT = 0;
  if (v) runState(host, "enter_" + v, prev);
  call(host, "onStateChange", prev, v);
}
function runState(host, method, ...args) {
  if (typeof host[method] !== "function") return;
  const prev = stateCtx;
  stateCtx = host;
  try { call(host, method, ...args); } finally { stateCtx = prev; }
}
function tickState(host, dt) {
  if (!host._state) return;
  host._stateT = (host._stateT || 0) + dt;
  runState(host, "update_" + host._state, dt);
}
function defineStateProps(proto) {
  Object.defineProperty(proto, "state", { get() { return this._state || ""; }, set(v) { setState(this, v); }, configurable: true });
  Object.defineProperty(proto, "stateTime", { get() { return this._stateT || 0; }, configurable: true });
}

export const Ease = {
  linear: (t) => t,
  inQuad: (t) => t * t, outQuad: (t) => t * (2 - t), inOutQuad: (t) => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t),
  inCubic: (t) => t * t * t, outCubic: (t) => --t * t * t + 1, inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : (t - 1) * (2 * t - 2) * (2 * t - 2) + 1),
  inSine: (t) => 1 - Math.cos((t * Math.PI) / 2), outSine: (t) => Math.sin((t * Math.PI) / 2), inOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
  inBack: (t) => 2.70158 * t * t * t - 1.70158 * t * t, outBack: (t) => 1 + 2.70158 * Math.pow(t - 1, 3) + 1.70158 * Math.pow(t - 1, 2),
  outElastic: (t) => (t === 0 || t === 1 ? t : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1),
  outBounce: (t) => { const n = 7.5625, d = 2.75; if (t < 1 / d) return n * t * t; if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75; if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375; return n * (t -= 2.625 / d) * t + 0.984375; },
};
const tweens = [];
/** Animate numeric properties of any object. Returns a promise (with .cancel()). */
export function tween(target, props, duration = 1, opts = {}) {
  if (typeof opts === "string") opts = { ease: opts };
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  const tw = { target, props, dur: Math.max(0.0001, duration), t: -(opts.delay || 0), ease: typeof opts.ease === "function" ? opts.ease : Ease[opts.ease || "outQuad"] || Ease.linear, from: null, yoyo: !!opts.yoyo, repeat: opts.repeat ?? 0, onUpdate: opts.onUpdate, owner: opts.owner || (target instanceof Instance ? target : currentOwner || GLOBAL_OWNER), dead: false, resolve, dir: 1 };
  tweens.push(tw);
  promise.cancel = () => {
    if (tw.dead) return;
    tw.dead = true;
    resolve(false);
  };
  return promise;
}
function updateTweens(dt) {
  for (const tw of tweens) {
    if (tw.dead) continue;
    if (tw.target instanceof Instance && !tw.target._alive) { tw.dead = true; continue; }
    tw.t += dt;
    if (tw.t < 0) continue;
    if (!tw.from) { tw.from = {}; for (const k in tw.props) tw.from[k] = +tw.target[k]; }
    let k = Math.min(1, tw.t / tw.dur);
    const e = tw.ease(tw.dir > 0 ? k : 1 - k);
    try {
      for (const key in tw.props) tw.target[key] = tw.from[key] + (tw.props[key] - tw.from[key]) * e;
      if (tw.onUpdate) tw.onUpdate(k);
    } catch (err) { report(err, "tween"); tw.dead = true; continue; }
    if (!tw.dead && k >= 1) {
      if (tw.yoyo && tw.dir > 0) { tw.dir = -1; tw.t = 0; continue; }
      if (tw.repeat === -1 || tw.repeat > 0) { if (tw.repeat > 0) tw.repeat--; tw.dir = 1; tw.t = 0; continue; }
      tw.dead = true;
      tw.resolve(true);
    }
  }
  if (tweens.some((t) => t.dead)) { const alive = tweens.filter((t) => !t.dead); tweens.length = 0; tweens.push(...alive); }
}

/** Promise that resolves after `sec` seconds of game time. */
export function wait(sec) { return new Promise((r) => addTimer(sec, r, false)); }
/** Promise that never resolves if the owner dies or (when started inside a state) the state changes. */
function ownedWait(host, owner, sec) { return new Promise((r) => addTimer(sec, r, false, owner, host._state ? host : null)); }
/** Calls fn once after `sec` seconds. Returns a handle with .cancel(). */
export function after(sec, fn) { return addTimer(sec, fn, false); }
/** Calls fn every `sec` seconds. Returns a handle with .cancel(). */
export function every(sec, fn) { return addTimer(sec, fn, true); }

/** Independent, initially ready cooldown measured in game time. */
export function cooldown(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError("cooldown: укажите конечное число секунд от нуля");
  let readyAt = 0;
  return {
    tryUse() {
      const now = game.time;
      if (now < readyAt) return false;
      readyAt = now + seconds;
      return true;
    },
  };
}

// ---------------------------------------------------------------- behaviors (proxies)
const behClasses = {};
for (const [key, def] of Object.entries(BEHAVIORS)) {
  if (def.id === undefined) continue;
  class B { constructor(id) { this._id = id; } }
  const kind = def.id;
  const defineNum = (name, p) => {
    Object.defineProperty(B.prototype, name, {
      get() { const v = E.beh_get(this._id, kind, p.i); return p.type === "bool" ? v !== 0 : p.deg ? v / DEG : v; },
      set(v) { if (p.ro) return; E.beh_set(this._id, kind, p.i, p.type === "bool" ? (v ? 1 : 0) : p.deg ? v * DEG : +v); },
    });
  };
  for (const [n, p] of Object.entries(def.params)) defineNum(n, p);
  for (const [n, p] of Object.entries(def.state)) defineNum(n, p);
  Object.defineProperty(B.prototype, "enabled", { get() { return E.beh_get(this._id, kind, 100) !== 0; }, set(v) { E.beh_set(this._id, kind, 100, v ? 1 : 0); } });
  for (const [n, a] of Object.entries(def.actions)) if (n[0] !== "_") B.prototype[n] = function () { E.beh_call(this._id, kind, a, 0, 0); };
  behClasses[key] = B;
}
Object.assign(behClasses.physics.prototype, {
  applyImpulse(x, y) { E.beh_call(this._id, 12, 0, x, y); },
  applyForce(x, y) { E.beh_call(this._id, 12, 1, x, y); },
  setVelocity(x, y) { E.beh_call(this._id, 12, 2, x, y); },
  applyTorque(t) { E.beh_call(this._id, 12, 4, t, 0); },
  applyImpulseAtAngle(angle, power) { E.beh_call(this._id, 12, 0, Math.cos(angle * DEG) * power, Math.sin(angle * DEG) * power); },
});
Object.assign(behClasses.moveto.prototype, {
  moveTo(x, y) { if (typeof x === "object") ({ x, y } = x); E.beh_call(this._id, 13, 0, x, y); },
  addWaypoint(x, y) { E.beh_call(this._id, 13, 1, x, y); },
  followPath(points) { const arr = []; for (const p of points) arr.push(p.x, p.y); E.beh_path(this._id, new Float32Array(arr)); },
});

// ---------------------------------------------------------------- clip rects & masks
/** {left,top,right,bottom} | {x,y,width,height} | null -> {left,top,right,bottom} | null */
function toRect(r) {
  if (!r) return null;
  if (r.left !== undefined) return { left: +r.left, top: +r.top, right: +r.right, bottom: +r.bottom };
  if (r.x !== undefined) return { left: +r.x, top: +r.y, right: +r.x + +(r.width ?? 0), bottom: +r.y + +(r.height ?? 0) };
  throw new Error("clip: нужен { x, y, width, height } или { left, top, right, bottom }");
}
function intersectRect(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  const r = { left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) };
  if (r.right < r.left) r.right = r.left;
  if (r.bottom < r.top) r.bottom = r.top;
  return r;
}
/** Effective clip = own clip (script / progress bar) ∩ clip from the container (scroll view). */
function applyClip(inst) {
  const r = intersectRect(inst._clipBase, inst._clipOwn);
  const e = inst._clipEff;
  if ((!r && !e) || (r && e && r.left === e.left && r.top === e.top && r.right === e.right && r.bottom === e.bottom)) return;
  inst._clipEff = r;
  if (r) E.set_clip(inst._id, r.left, r.top, r.right, r.bottom); else E.set_clip(inst._id, 0, 0, -1, -1);
}
function applyMask(inst) {
  let m = inst._mask && inst._mask._alive ? inst._mask : inst._maskBase && inst._maskBase._alive ? inst._maskBase : null;
  if (m === inst) m = null;
  if (m === inst._maskEff) return;
  inst._maskEff = m;
  E.set_mask(inst._id, m ? m._id : 0);
}

// ---------------------------------------------------------------- instances
let constructing = null;

/** Base class of every object in the game. */
export class Instance {
  constructor() {
    if (!constructing) throw new Error("Не создавайте объекты через new — используйте spawn()");
    this._id = constructing.id;
    this._t = constructing.type;
    this._alive = true;
    this._beh = null;
    if (!("refs" in this)) this.refs = Object.create(null);
    this.name = "";
  }
  get id() { return this._id; }
  get type() { return this._t; }
  get alive() { return this._alive; }
  get x() { return E.get(this._id, P.X); } set x(v) { E.set(this._id, P.X, v); }
  get y() { return E.get(this._id, P.Y); } set y(v) { E.set(this._id, P.Y, v); }
  get width() { return E.get(this._id, P.W); } set width(v) { E.set(this._id, P.W, v); }
  get height() { return E.get(this._id, P.H); } set height(v) { E.set(this._id, P.H, v); }
  get angle() { return E.get(this._id, P.ANGLE) / DEG; } set angle(v) { E.set(this._id, P.ANGLE, v * DEG); }
  get opacity() { return E.get(this._id, P.OPACITY); } set opacity(v) { E.set(this._id, P.OPACITY, v); }
  get visible() { return E.get(this._id, P.VISIBLE) !== 0; } set visible(v) { E.set(this._id, P.VISIBLE, v ? 1 : 0); }
  get zIndex() { return E.get(this._id, P.Z); } set zIndex(v) { E.set(this._id, P.Z, v); }
  /** Y-sorted layers: shifts the point the object is sorted by (pixels, + = drawn as if lower on screen). */
  get sortOffset() { return E.get(this._id, P.SORTOFF); } set sortOffset(v) { E.set(this._id, P.SORTOFF, v); }
  /** Becomes see-through while it covers an x-ray object (walls, roofs, trees). On by default for tilemaps. */
  get occluder() { return E.get(this._id, P.OCCLUDER) !== 0; } set occluder(v) { E.set(this._id, P.OCCLUDER, v ? 1 : 0); }
  /** Walls and roofs drawn over this object become see-through (the player). */
  get xray() { return E.get(this._id, P.XRAY) !== 0; } set xray(v) { E.set(this._id, P.XRAY, v ? 1 : 0); }
  get flipX() { return E.get(this._id, P.FLIPX) !== 0; } set flipX(v) { E.set(this._id, P.FLIPX, v ? 1 : 0); }
  get flipY() { return E.get(this._id, P.FLIPY) !== 0; } set flipY(v) { E.set(this._id, P.FLIPY, v ? 1 : 0); }
  get collisions() { return E.get(this._id, P.COLLIDE) !== 0; } set collisions(v) { E.set(this._id, P.COLLIDE, v ? 1 : 0); }
  get originX() { return E.get(this._id, P.OX); } set originX(v) { E.set(this._id, P.OX, v); }
  get originY() { return E.get(this._id, P.OY); } set originY(v) { E.set(this._id, P.OY, v); }
  get layer() { const i = E.get(this._id, P.LAYER); return scene ? scene.layerNames[i] : i; }
  set layer(v) { E.set(this._id, P.LAYER, layerIndex(v)); }
  get color() { return (Math.round(E.get(this._id, P.R) * 255) << 16) | (Math.round(E.get(this._id, P.G) * 255) << 8) | Math.round(E.get(this._id, P.B) * 255); }
  set color(c) { c = parseColor(c); E.set(this._id, P.R, ((c >> 16) & 255) / 255); E.set(this._id, P.G, ((c >> 8) & 255) / 255); E.set(this._id, P.B, (c & 255) / 255); }
  get blend() { return Object.keys(BLEND)[E.get(this._id, P.BLEND)] || "normal"; } set blend(v) { E.set(this._id, P.BLEND, BLEND[v] ?? 0); }
  get scale() { const d = this._t.def; return this.width / (d.width || 1); }
  set scale(s) { const d = this._t.def; this.width = (d.width || 1) * s; this.height = (d.height || 1) * s; }
  get bbox() { const id = this._id; return { left: E.get(id, P.BBL), top: E.get(id, P.BBT), right: E.get(id, P.BBR), bottom: E.get(id, P.BBB) }; }
  // --- clip rect, mask, nine-slice
  /** Show only the part inside a rectangle (world coords of the object's layer): { x, y, width, height } or null. */
  get clip() { return this._clipOwn ? { ...this._clipOwn } : null; }
  set clip(r) { this._clipOwn = toRect(r); applyClip(this); }
  /** Show only where another object has opaque pixels (circle avatar, window shape). null removes it. */
  get mask() { return this._mask && this._mask._alive ? this._mask : null; }
  set mask(m) { if (m && !(m instanceof Instance)) throw new Error("mask: нужен объект (экземпляр) или null"); this._mask = m || null; applyMask(this); }
  _setClipBase(r) { this._clipBase = r || null; applyClip(this); }
  _setMaskBase(m) { this._maskBase = m || null; applyMask(this); }
  /** Nine-slice borders in image pixels: [left, top, right, bottom] (or one number) — corners don't stretch. null disables. */
  get nineSlice() { const s = E.slice(this._id); return s[0] || s[1] || s[2] || s[3] ? [s[0], s[1], s[2], s[3]] : null; }
  set nineSlice(v) {
    const sc = E.slice(this._id)[4];
    if (!v) { E.set_slice(this._id, 0, 0, 0, 0, sc); return; }
    const a = typeof v === "number" ? [v, v, v, v] : v;
    E.set_slice(this._id, a[0], a[1] ?? a[0], a[2] ?? a[0], a[3] ?? a[1] ?? a[0], sc);
  }
  /** Scale of nine-slice borders (e.g. 4 for pixel art drawn at 4x). */
  get sliceScale() { return E.slice(this._id)[4]; }
  set sliceScale(k) { const s = E.slice(this._id); E.set_slice(this._id, s[0], s[1], s[2], s[3], k); }
  get imageWidth() { return E.get(this._id, P.IMGW); }
  get imageHeight() { return E.get(this._id, P.IMGH); }

  // --- animation
  get animation() { return this._t.animNames[E.get(this._id, P.ANIM)] || ""; }
  set animation(name) { this.play(name); }
  get frame() { return E.get(this._id, P.FRAME); } set frame(v) { E.set(this._id, P.FRAME, v); }
  get frameCount() { return E.get(this._id, P.FRAMES); }
  get animSpeed() { return E.get(this._id, P.ANIMSPEED); } set animSpeed(v) { E.set(this._id, P.ANIMSPEED, v); }
  get playing() { return E.get(this._id, P.PLAYING) !== 0; } set playing(v) { E.set(this._id, P.PLAYING, v ? 1 : 0); }
  /** Play animation by name. restart=true starts from frame 0 even if already playing. */
  play(name, restart = false) {
    if (name === undefined) { this.playing = true; return this; }
    const i = this._t.animIndex.get(name);
    if (i === undefined) { console.warn(`${this._t.name}: нет анимации "${name}"`); return this; }
    E.play(this._id, i, restart ? 0 : -1);
    return this;
  }
  stop() { this.playing = false; return this; }

  // --- lifecycle
  destroy() {
    if (!this._alive) return;
    if (this._dying || (leavingScene && this._t.def.global)) return;
    this._dying = true;
    fire(this, "onDestroy");
    this._alive = false;
    contacts.remove(this);
    cancelOwned(this);
    this._sig = null;
    this._t.instances.delete(this);
    updaters.delete(this);
    byId.delete(this._id);
    for (const joint of this._placedJoints || []) removePlacedJoint(joint);
    if (this._refId && placed.get(this._refId) === this) placed.delete(this._refId);
    if (this.name && named.get(this.name) === this) named.delete(this.name);
    E.destroy(this._id);
  }
  /** Is this an instance of the given object type or tag? */
  is(what) {
    if (typeof what === "string") return this._t.name === what || this._t.tagNames.includes(what);
    if (typeof what === "function") return this instanceof what || this._t.cls === what;
    return this === what;
  }
  moveToTop() { E.z_top(this._id); return this; }
  moveToBottom() { E.z_bottom(this._id); return this; }
  setPosition(x, y) { this.x = x; this.y = y; return this; }
  setSize(w, h) { this.width = w; this.height = h; return this; }
  moveForward(dist) { const a = this.angle * DEG; this.x += Math.cos(a) * dist; this.y += Math.sin(a) * dist; return this; }
  moveAtAngle(angle, dist) { const a = angle * DEG; this.x += Math.cos(a) * dist; this.y += Math.sin(a) * dist; return this; }
  /** Moves toward a point by at most `step` pixels. Returns true when arrived. */
  moveToward(x, y, step) {
    if (typeof x === "object") { step = y; ({ x, y } = x); }
    const dx = x - this.x, dy = y - this.y, d = Math.hypot(dx, dy);
    if (d <= step || d === 0) { this.x = x; this.y = y; return true; }
    this.x += (dx / d) * step; this.y += (dy / d) * step; return false;
  }
  angleTo(x, y) { if (typeof x === "object") ({ x, y } = x); return Math.atan2(y - this.y, x - this.x) / DEG; }
  distanceTo(x, y) { if (typeof x === "object") ({ x, y } = x); return Math.hypot(x - this.x, y - this.y); }
  lookAt(x, y) { this.angle = this.angleTo(x, y); return this; }
  /** Rotate toward target angle by at most `step` degrees. */
  rotateToward(angle, step) { let d = (((angle - this.angle) % 360) + 540) % 360 - 180; this.angle += Math.abs(d) <= step ? d : Math.sign(d) * step; return this; }

  // --- collisions
  /** First instance (of type/tag) overlapping this one, or null. Pass an instance to test that pair. */
  overlaps(what, dx = 0, dy = 0) {
    if (what instanceof Instance) {
      if (dx || dy) { const ids = E.overlapping(this._id, what._t.id, dx, dy); return ids.includes(what._id); }
      return what._alive && E.overlaps(this._id, what._id);
    }
    const ids = E.overlapping(this._id, filterOf(what), dx, dy);
    for (const id of ids) { const w = byId.get(id); if (w && w._alive) return w; }
    return null;
  }
  /** All instances (of type/tag) overlapping this one. */
  overlapsAll(what, dx = 0, dy = 0) { return wrap(E.overlapping(this._id, filterOf(what), dx, dy)); }
  /** Is a Solid at offset (dx, dy)? */
  solidAt(dx = 0, dy = 0) { return E.overlapping(this._id, SOLIDS, dx, dy).length > 0; }
  containsPoint(x, y) { return E.contains_point(this._id, x, y); }
  get isOnScreen() { const b = this.bbox, v = camera.viewRect(this.layer); return b.right >= v.left && b.left <= v.right && b.bottom >= v.top && b.top <= v.bottom; }
  get isMouseOver() { const m = input.mouse.on(this.layer); return this.containsPoint(m.x, m.y); }

  // --- spawning & helpers
  /** World position of an image point defined in the editor (or the origin). */
  point(name) {
    const p = this._t.points[name];
    if (!p) return { x: this.x, y: this.y };
    const d = this._t.def, sx = this.width / (d.width || 1), sy = this.height / (d.height || 1);
    let px = p[0] * sx * (this.flipX ? -1 : 1), py = p[1] * sy * (this.flipY ? -1 : 1);
    const a = this.angle * DEG, c = Math.cos(a), s = Math.sin(a);
    return { x: this.x + px * c - py * s, y: this.y + px * s + py * c };
  }
  /** Spawn another object at this object's position (or image point), on the same layer. */
  spawn(type, opts = {}) {
    const p = opts.point ? this.point(opts.point) : { x: this.x, y: this.y };
    const o = { layer: this.layer, ...opts };
    delete o.point;
    return spawn(type, p.x + (opts.dx || 0), p.y + (opts.dy || 0), o);
  }
  pinTo(target, opts = {}) { E.pin(this._id, target._id, opts.rotate !== false, !!opts.destroyWithParent); this._pinParent = target; return this; }
  unpin() { E.unpin(this._id); this._pinParent = null; return this; }
  flash(interval = 0.1, duration = 1) { E.flash(this._id, interval, duration); return this; }
  tween(props, duration = 1, opts = {}) { if (typeof opts === "string") opts = { ease: opts }; return tween(this, props, duration, { ...opts, owner: this }); }
  after(sec, fn) { return addTimer(sec, fn, false, this); }
  every(sec, fn) { return addTimer(sec, fn, true, this); }
  /** Wait inside async methods. Never resumes if the object was destroyed (or the state changed). */
  wait(sec) { return ownedWait(this, this, sec); }
  /** Subscribe to this object's signal: enemy.on("died", () => …) */
  on(name, fn) { this._sig ??= new Map(); return listen(this._sig, name, fn, false); }
  once(name, fn) { this._sig ??= new Map(); return listen(this._sig, name, fn, true); }
  /** Send a signal from this object: to its own subscribers and globally as "Type/name" (and "Tag/name"). */
  emit(name, ...args) {
    let n = this._sig ? dispatch(this._sig, name, args) : 0;
    n += dispatch(globalSignals, this._t.name + "/" + name, [this, ...args]);
    for (const tag of this._t.tagNames) n += dispatch(globalSignals, tag + "/" + name, [this, ...args]);
    return n;
  }
  /** Has behavior? e.g. this.has("platform") or this.has("health") for a script behavior */
  has(beh) { if (this._comps && this._comps.some((c) => c._prop === beh)) return true; const def = BEHAVIORS[beh.toLowerCase()]; return def?.id !== undefined && E.beh_has(this._id, def.id); }
  _b(key) {
    const def = BEHAVIORS[key];
    if (!E.beh_has(this._id, def.id)) return undefined;
    this._beh ??= {};
    return (this._beh[key] ??= new behClasses[key](this._id));
  }
  get solid() { return this._b("solid"); }
  get jumpThru() { return this._b("jumpthru"); }
  get platform() { return this._b("platform"); }
  get eightDir() { return this._b("eightdir"); }
  get bullet() { return this._b("bullet"); }
  get sine() { return this._b("sine"); }
  get rotate() { return this._b("rotate"); }
  get fade() { return this._b("fade"); }
  get wrap() { return this._b("wrap"); }
  get boundToLayout() { return this._b("bound"); }
  get destroyOutside() { return this._b("destroyoutside"); }
  get dragDrop() { return this._b("dragdrop"); }
  get physics() { return this._b("physics"); }
  get moveTo() { return this._b("moveto"); }
  toString() { return `${this._t.name}#${this._id}`; }
}

export class Sprite extends Instance {}
export class Text extends Instance {
  // --- text (Text objects)
  get text() { return E.text(this._id); }
  set text(v) { this._translation = null; E.set_text(this._id, String(v)); }
  setLocalizedText(key, params, fallback = key) {
    this._translation = { key, params, fallback };
    refreshTranslation(this);
  }
  get fontSize() { return E.get(this._id, P.TSIZE); } set fontSize(v) { E.set(this._id, P.TSIZE, v); }
  get font() { return E.text_style(this._id, 0); } set font(v) { E.set_text_style(this._id, 0, v); }
  get textColor() { return E.text_style(this._id, 1); } set textColor(v) { E.set_text_style(this._id, 1, cssColor(v)); }
  get outlineColor() { return E.text_style(this._id, 2); } set outlineColor(v) { E.set_text_style(this._id, 2, cssColor(v)); }
  get outline() { return E.get(this._id, P.TOUTLINE); } set outline(v) { E.set(this._id, P.TOUTLINE, v); }
  get align() { return ["left", "center", "right"][E.get(this._id, P.TALIGN)]; } set align(v) { E.set(this._id, P.TALIGN, ALIGN[v] ?? 0); }
  get valign() { return ["top", "middle", "bottom"][E.get(this._id, P.TVALIGN)]; } set valign(v) { E.set(this._id, P.TVALIGN, ALIGN[v] ?? 0); }
  get bold() { return E.get(this._id, P.TBOLD) !== 0; } set bold(v) { E.set(this._id, P.TBOLD, v ? 1 : 0); }
  get italic() { return E.get(this._id, P.TITALIC) !== 0; } set italic(v) { E.set(this._id, P.TITALIC, v ? 1 : 0); }
  get lineHeight() { return E.get(this._id, P.TLINEH); } set lineHeight(v) { E.set(this._id, P.TLINEH, v); }
  get textWidth() { return E.get(this._id, P.TW); }
  get textHeight() { return E.get(this._id, P.TH); }

}
export class TiledBackground extends Instance {
  // --- tiled background
  get offsetX() { return E.get(this._id, P.OFFX); } set offsetX(v) { E.set(this._id, P.OFFX, v); }
  get offsetY() { return E.get(this._id, P.OFFY); } set offsetY(v) { E.set(this._id, P.OFFY, v); }

}
export class Tilemap extends Instance {
  // --- tilemap
  get cols() { return E.get(this._id, P.TCOLS); }
  get rows() { return E.get(this._id, P.TROWS); }
  get tileWidth() { return E.get(this._id, P.TILEW); }
  get tileHeight() { return E.get(this._id, P.TILEH); }
  getTile(col, row) { return E.tile(this._id, col, row); }
  setTile(col, row, tile) { E.set_tile(this._id, col, row, tile); }
  tileAt(x, y) { const c = this.toCell(x, y); return this.getTile(c.col, c.row); }
  setTileAt(x, y, tile) { const c = this.toCell(x, y); this.setTile(c.col, c.row, tile); }
  /** Diamond (isometric) grid. */
  get isIsometric() { return E.get(this._id, P.TISO) !== 0; }
  /** Height of a tile image (taller than tileHeight for walls). */
  get tileImageHeight() { return E.get(this._id, P.TIMGH); }
  /** World point -> cell { col, row } (works for isometric maps too). */
  toCell(x, y) { const c = this._toCell(x, y); return { col: Math.floor(c.col), row: Math.floor(c.row) }; }
  _toCell(x, y) {
    const tw = this.tileWidth, th = this.tileHeight;
    if (!this.isIsometric) return { col: (x - this.x) / tw, row: (y - this.y) / th };
    const a = (x - this.x - this.rows * tw / 2) / tw, b = (y - this.y) / th;
    return { col: a + b, row: b - a };
  }
  /** Centre of a cell in world coordinates (fractional col/row allowed). */
  cellToWorld(col, row) { return this._toWorld(col + 0.5, row + 0.5); }
  _toWorld(c, r) {
    const tw = this.tileWidth, th = this.tileHeight;
    if (!this.isIsometric) return { x: this.x + c * tw, y: this.y + r * th };
    return { x: this.x + this.rows * tw / 2 + (c - r) * tw / 2, y: this.y + (c + r) * th / 2 };
  }
  /** Cell outline in world coordinates: 4 points (a diamond on isometric maps). */
  cellPolygon(col, row) { return [[col, row], [col + 1, row], [col + 1, row + 1], [col, row + 1]].map(([c, r]) => this._toWorld(c, r)); }
  /** Cell under the mouse (or null outside the map). */
  cellAtMouse() { const m = input.mouse.on(this.layer); const c = this.toCell(m.x, m.y); return this.inBounds(c.col, c.row) ? c : null; }
  inBounds(col, row) { return col >= 0 && row >= 0 && col < this.cols && row < this.rows; }
  loadTiles(cols, rows, data) { E.tiles_load(this._id, cols, rows, new Int32Array(data)); }
  getTiles() { return Array.from(E.tiles_data(this._id)); }

}
export class Particles extends Instance {
  // --- particles
  get emitting() { return E.get(this._id, P.EMITTING) !== 0; } set emitting(v) { E.set(this._id, P.EMITTING, v ? 1 : 0); }
  get particleCount() { return E.get(this._id, P.NPART); }
  burst(n = 20) { E.part_burst(this._id, n); }

}
// particle params as properties
for (const [name, p] of Object.entries(PARTICLE_PARAMS)) {
  if (name === "burst") continue;
  Object.defineProperty(Particles.prototype, name, {
    get() {
      if (p.type === "color") { const r = E.part_get(this._id, p.i), g = E.part_get(this._id, p.i + 1), b = E.part_get(this._id, p.i + 2); return (Math.round(r * 255) << 16) | (Math.round(g * 255) << 8) | Math.round(b * 255); }
      const v = E.part_get(this._id, p.i); return p.type === "bool" ? v !== 0 : v;
    },
    set(v) {
      if (p.type === "color") { const c = parseColor(v); E.part_set(this._id, p.i, ((c >> 16) & 255) / 255); E.part_set(this._id, p.i + 1, ((c >> 8) & 255) / 255); E.part_set(this._id, p.i + 2, (c & 255) / 255); return; }
      E.part_set(this._id, p.i, p.type === "bool" ? (v ? 1 : 0) : +v);
    },
  });
}

/** Skeletal animation object (Spine Animator export). */
export class Skeleton extends Instance {
  /** The underlying spine-animator Skeleton (advanced use). */
  get skeleton() { return this._sk; }
  /** Names of all animations of this skeleton. */
  get animations() { return this._sk ? this._sk.data.animationNames : []; }
  get animation() { return this._sk?.animation?.name || ""; }
  set animation(name) { this.play(name); }
  /** Play an animation by name. Does nothing if it is already playing (unless restart). */
  play(name, loop = true, restart = false) {
    const sk = this._sk;
    if (!sk) return this;
    if (name === undefined) { this._paused = false; return this; }
    if (!restart && sk.animation?.name === name && sk.loop === loop && !sk.finished) { this._paused = false; return this; }
    if (!sk.data.animations.has(name)) { console.warn(`${this._t.name}: нет анимации "${name}". Есть: ${this.animations.join(", ")}`); return this; }
    sk.setAnimation(name, loop);
    this._ended = false;
    this._paused = false;
    return this;
  }
  stop() { this._paused = true; return this; }
  get playing() { return !!this._sk && !this._paused && !this._sk.finished; }
  set playing(v) { this._paused = !v; }
  get animSpeed() { return this._sk ? this._sk.timeScale : 1; }
  set animSpeed(v) { if (this._sk) this._sk.timeScale = v; }
  get frame() { return this._sk ? this._sk.frame : 0; }
  get animationTime() { return this._sk ? this._sk.time : 0; }
}
let meshBuf = new Float32Array(4096);
function updateSkeletons(dt) {
  for (const inst of skelInsts) {
    if (!inst._alive) { skelInsts.delete(inst); continue; }
    const sk = inst._sk;
    if (!inst._paused && dt > 0) sk.update(dt);
    if (sk.finished && !inst._ended && sk.animation) { inst._ended = true; fire(inst, "onAnimationEnd", sk.animation.name); }
    if (!inst.visible) continue;
    const items = sk.drawList();
    let n = 0;
    for (const it of items) n += it.indices.length * 4;
    if (meshBuf.length < n) meshBuf = new Float32Array(n * 2);
    let k = 0;
    for (const it of items) {
      const v = it.vertices, uv = it.uvs, idx = it.indices;
      for (let t = 0; t < idx.length; t++) {
        const i = idx[t] * 2;
        meshBuf[k++] = v[i]; meshBuf[k++] = v[i + 1]; meshBuf[k++] = uv[i]; meshBuf[k++] = uv[i + 1];
      }
    }
    E.set_mesh(inst._id, inst._skTex, meshBuf.subarray(0, k));
  }
}

defineStateProps(Instance.prototype);

let constructingBeh = null;
/**
 * Script behavior (component): reusable logic attached to objects in the editor.
 * export default class Health extends Behavior { static params = { max: 3 }; … }
 */
export class Behavior {
  constructor() {
    const c = constructingBeh;
    if (!c) throw new Error("Свои поведения добавляются объекту в редакторе (раздел «Поведения»)");
    /** The object this behavior is attached to */
    this.object = c.inst;
    this._prop = c.prop;
  }
  get alive() { return this.object._alive; }
  emit(name, ...args) { return this.object.emit(name, ...args); }
  on(name, fn) { return this.object.on(name, fn); }
  once(name, fn) { return this.object.once(name, fn); }
  after(sec, fn) { return addTimer(sec, fn, false, this.object); }
  every(sec, fn) { return addTimer(sec, fn, true, this.object); }
  wait(sec) { return ownedWait(this, this.object, sec); }
  tween(props, duration, opts = {}) { if (typeof opts === "string") opts = { ease: opts }; return tween(this, props, duration, { ...opts, owner: this.object }); }
}
defineStateProps(Behavior.prototype);

class Npc extends Behavior {
  static params = { enabled: true, ...Object.fromEntries(Object.entries(BEHAVIORS.npc.params).map(([k, p]) => [k, p.def])) };

  onCreate() {
    this.home = { x: this.object.x, y: this.object.y };
    this.outbound = true;
    this.path = [];
    this.retry = 0;
  }

  onUpdate(dt) {
    if (!this.enabled || !this.home) return;
    const obj = this.object;
    let target = null, best = Math.max(0, this.radius) ** 2;
    if (this.target) {
      for (const other of game.all(this.target)) {
        const d = (other.x - obj.x) ** 2 + (other.y - obj.y) ** 2;
        if (other !== obj && d <= best) { best = d; target = other; }
      }
    }
    const x = target ? target.x : this.home.x + (this.outbound ? this.patrolX : 0);
    const y = target ? target.y : this.home.y + (this.outbound ? this.patrolY : 0);
    const cellX = Math.floor(x / 32), cellY = Math.floor(y / 32);
    const changed = this.focus !== target || this.cellX !== cellX || this.cellY !== cellY;
    this.focus = target;
    this.cellX = cellX;
    this.cellY = cellY;
    if (Math.hypot(x - obj.x, y - obj.y) < 0.01) {
      if (!target) this.outbound = !this.outbound;
      this.path = [];
      this.retry = 0;
      return;
    }
    this.retry -= dt;
    if (changed || (!this.path.length && this.retry <= 0)) {
      if (this.blocked) E.path_refresh();
      this.path = pathPoints(E.find_path_for(obj._id, x, y, 32));
      this.retry = 0.5;
      this.blocked = !this.path.length;
    }
    let budget = Math.max(0, this.speed) * dt;
    while (budget > 0 && this.path.length) {
      const point = this.path[0], dx = point.x - obj.x, dy = point.y - obj.y;
      const distance = Math.hypot(dx, dy);
      if (distance < 0.001) { this.path.shift(); continue; }
      const step = Math.min(distance, budget, 8);
      const mx = dx * step / distance, my = dy * step / distance;
      if (obj.solidAt(mx, my)) {
        this.path = [];
        this.blocked = true;
        this.retry = 0.5;
        return;
      }
      obj.x += mx;
      obj.y += my;
      budget -= step;
      if (step === distance) this.path.shift();
    }
  }
}

const KIND_CLASS = { sprite: Sprite, text: Text, tiled: TiledBackground, tilemap: Tilemap, particles: Particles, skeleton: Skeleton };
export const GameObject = Instance;

/** Base class for scene scripts. */
export class Scene {
  get name() { return scene ? scene.name : ""; }
  after(sec, fn) { return addTimer(sec, fn, false, this); }
  every(sec, fn) { return addTimer(sec, fn, true, this); }
  wait(sec) { return ownedWait(this, this, sec); }
  on(name, fn) { return on(name, fn); }
  emit(name, ...args) { return emit(name, ...args); }
}
defineStateProps(Scene.prototype);

function layerIndex(v) {
  if (typeof v === "number") return v;
  if (!scene) return 0;
  const i = scene.layerMap.get(v);
  if (i === undefined) { console.warn(`Нет слоя "${v}"`); return scene.defaultLayer; }
  return i;
}

function applyProps(inst, props) {
  for (const k in props) {
    if (k === "layer" || k === "vars" || k === "tiles" || k === "type" || (inst instanceof Text && k === "textKey")) continue;
    try { inst[k] = props[k]; } catch (e) { report(e, `${inst.type.name}.${k}`); }
  }
}

function bindSceneRefs(inst, placement) {
  if (placement?.refId) {
    inst._refId = placement.refId;
    placed.set(placement.refId, inst);
  }
  for (const slot of inst._t.def.refSlots || []) {
    const id = placement?.refs?.[slot];
    Object.defineProperty(inst.refs, slot, {
      enumerable: true, configurable: true,
      get() { const target = placed.get(id); return target?._alive ? target : null; },
    });
  }
}

function createInstance(T, x, y, opts = {}, placement = null, replica = false) {
  const layer = layerIndex(opts.layer ?? (scene ? scene.defaultLayer : 0));
  if (replica && !T.replica) {
    T.replica = registerType({ ...T.def, collision: "none", behaviors: [] }, true);
  }
  const id = E.spawn(replica ? T.replica.id : T.id, x, y, layer);
  if (!id) throw new Error(`Не удалось создать объект «${T.name}»`);
  constructing = { id, type: T };
  let inst;
  try { inst = new ((replica ? null : T.cls) || KIND_CLASS[T.kind])(); }
  catch (e) { E.destroy(id); throw e; }
  finally { constructing = null; }
  byId.set(id, inst);
  T.instances.add(inst);
  try { return initializeInstance(inst, T, opts, placement, replica); }
  catch (err) { Instance.prototype.destroy.call(inst); throw err; }
}

function initializeInstance(inst, T, opts, placement, replica) {
  const d = T.def;
  if (T.kind !== "text" && d.color !== undefined && d.color !== "#ffffff") inst.color = d.color;
  if (T.kind === "text") {
    for (const k of ["text", "font", "fontSize", "align", "valign", "bold", "italic", "outline", "outlineColor", "lineHeight"]) if (d[k] !== undefined) inst[k] = d[k];
    if (d.color !== undefined) inst.textColor = d.color;
  }
  if (d.blend) inst.blend = d.blend;
  if (d.occluder !== undefined) inst.occluder = d.occluder;
  if (d.xray) inst.xray = true;
  if (d.sortOffset) inst.sortOffset = d.sortOffset;
  if (T.kind === "skeleton") {
    const sd = skeletons.get(d.skeleton);
    if (sd) {
      inst._sk = new Spine.Skeleton(sd.data);
      inst._skTex = sd.tex;
      const first = d.animation || sd.data.animationNames[0];
      if (first) inst._sk.setAnimation(first, d.loop !== false);
      inst._sk.timeScale = d.animSpeed ?? 1;
      skelInsts.add(inst);
    } else if (d.skeleton) console.warn(`${T.name}: скелет "${d.skeleton}" не загружен`);
  }
  if (d.vars) for (const [k, v] of Object.entries(d.vars)) inst[k] = typeof v === "object" && v !== null ? JSON.parse(JSON.stringify(v)) : v;
  if (opts.vars) Object.assign(inst, opts.vars);
  if (opts.tiles) inst.loadTiles(opts.tiles.cols, opts.tiles.rows, opts.tiles.data);
  applyProps(inst, opts);
  const textKey = opts.textKey ?? d.textKey;
  if (inst instanceof Text && textKey) inst.setLocalizedText(textKey, undefined, inst.text || textKey);
  if (inst.name) named.set(inst.name, inst);
  if (replica) return inst;
  if (T.comps.length) {
    inst._comps = [];
    for (const c of T.comps) {
      constructingBeh = { inst, prop: c.prop };
      let b;
      try { b = new c.cls(); } catch (e) { report(e, `${T.name}: поведение ${c.cls.name}`); continue; } finally { constructingBeh = null; }
      Object.assign(b, JSON.parse(JSON.stringify({ ...(c.cls.params || {}), ...c.params })));
      inst._comps.push(b);
      inst[c.prop] = b;
    }
  }
  if (T.updates) updaters.add(inst);
  bindSceneRefs(inst, placement);
  if (!placement) fire(inst, "onCreate");
  return inst;
}
function tickInstance(inst, dt) {
  if (inst._comps) for (const c of inst._comps) { if (!inst._alive) return; tickState(c, dt); call(c, "onUpdate", dt); }
  if (!inst._alive) return;
  tickState(inst, dt);
  if (inst._alive) call(inst, "onUpdate", dt);
}

/** Create an object: spawn("Enemy", x, y, { layer: "Main", angle: 90, ... }) */
export function spawn(type, x = 0, y = 0, opts = {}) {
  return createInstance(typeOf(type), x, y, opts);
}

// ---------------------------------------------------------------- input
const KEY_ALIASES = { left: "ArrowLeft", right: "ArrowRight", up: "ArrowUp", down: "ArrowDown", space: "Space", enter: "Enter", escape: "Escape", esc: "Escape", shift: "ShiftLeft", ctrl: "ControlLeft", control: "ControlLeft", alt: "AltLeft", tab: "Tab", backspace: "Backspace", delete: "Delete" };
const keyCache = new Map();
function keyCode(k) {
  let c = keyCache.get(k);
  if (c) return c;
  const l = k.toLowerCase();
  if (KEY_ALIASES[l]) c = KEY_ALIASES[l];
  else if (/^[a-z]$/.test(l)) c = "Key" + l.toUpperCase();
  else if (/^[0-9]$/.test(l)) c = "Digit" + l;
  else c = k;
  keyCache.set(k, c);
  return c;
}
const keys = new Set(), keysPressed = new Set(), keysReleased = new Set();
const PAIRS = { ShiftLeft: "ShiftRight", ControlLeft: "ControlRight", AltLeft: "AltRight" };
const hasKey = (state, code) => state.has(code) || state.has(PAIRS[code]);
const isDown = (c) => hasKey(keys, c) || hasKey(virtKeys, c);
const GP_AXES = { leftx: 0, lefty: 1, rightx: 2, righty: 3 };
let gpState = [], gpPrev = [];
const mouseState = { css: { x: 0, y: 0 }, down: new Set(), pressed: new Set(), released: new Set(), wheel: 0, cache: null };
const touches = new Map();
// all pointers (mouse left button, fingers, pen) for UI: id -> { id, cx, cy, down, pressed, released, mouse }
const ptrs = new Map();
let lastPointerMouse = true;
const virtKeys = new Map(); // key code -> number of holders (on-screen buttons)
// on-screen buttons press keys from inside onUpdate; "pressed"/"released" become visible next frame for every script
const virtPressed = new Set(), virtReleased = new Set();
function pressKey(k) {
  const c = keyCode(k);
  if (!isDown(c)) virtPressed.add(c);
  virtKeys.set(c, (virtKeys.get(c) || 0) + 1);
  updateActionSources();
}
function releaseKey(k) {
  const c = keyCode(k), count = virtKeys.get(c);
  if (!count) return;
  if (count > 1) { virtKeys.set(c, count - 1); return; }
  virtKeys.delete(c);
  if (!isDown(c)) virtReleased.add(c);
  updateActionSources();
}

function makeGamepad(i) {
  return {
    get connected() { return !!gpState[i]; },
    down(b) { const s = gpState[i]; return !!s && !!s.buttons[GAMEPAD_BUTTONS[String(b).toLowerCase()] ?? b]; },
    pressed(b) { const k = GAMEPAD_BUTTONS[String(b).toLowerCase()] ?? b; return !!gpState[i]?.buttons[k] && !gpPrev[i]?.buttons[k]; },
    released(b) { const k = GAMEPAD_BUTTONS[String(b).toLowerCase()] ?? b; return !gpState[i]?.buttons[k] && !!gpPrev[i]?.buttons[k]; },
    axis(a) { const s = gpState[i]; if (!s) return 0; const v = s.axes[GP_AXES[String(a).toLowerCase()] ?? a] || 0; return Math.abs(v) < 0.15 ? 0 : v; },
  };
}
const gamepads = [0, 1, 2, 3].map(makeGamepad);

// Track transitions as they happen, then give all scripts one consistent snapshot per frame.
// A down/up pair between frames (including a quick tap on a UI button) retains both edges.
const inputActions = new Map();
function configureInputActions(bindings) {
  inputActions.clear();
  for (const binding of Array.isArray(bindings) ? bindings : []) {
    if (typeof binding?.name !== "string" || !binding.name) continue;
    const keys = Array.isArray(binding.keys) ? binding.keys.filter(k => typeof k === "string").map(keyCode) : [];
    const buttons = Array.isArray(binding.buttons) ? binding.buttons : [];
    inputActions.set(binding.name, { keys, buttons, holders: new Set() });
  }
  resetActionInput();
}
function resetActionInput() {
  for (const a of inputActions.values()) {
    a.holders.clear();
    a.held = a.down = a.pressed = a.released = a.pendingPress = a.pendingRelease = false;
  }
}
function updateActionSources() {
  for (const a of inputActions.values()) {
    const held = a.holders.size > 0 || a.keys.some(isDown) || a.buttons.some(b => gamepads[0].down(b));
    if (held === a.held) continue;
    a.held = held;
    if (held) a.pendingPress = true;
    else a.pendingRelease = true;
  }
}
function holdInputAction(name, holder, active) {
  const a = inputActions.get(name);
  if (!a) return;
  if (active) a.holders.add(holder);
  else a.holders.delete(holder);
  updateActionSources();
}

export const input = {
  /** Key is held. Accepts "left", "a", "space", "Enter" or KeyboardEvent.code like "KeyA". */
  down: (k) => isDown(keyCode(k)),
  pressed: (k) => hasKey(keysPressed, keyCode(k)),
  released: (k) => hasKey(keysReleased, keyCode(k)),
  actionDown: (name) => inputActions.get(name)?.down ?? false,
  actionPressed: (name) => inputActions.get(name)?.pressed ?? false,
  actionReleased: (name) => inputActions.get(name)?.released ?? false,
  get anyPressed() { return keysPressed.size > 0 || mouseState.pressed.size > 0; },
  /** Horizontal axis -1..1 from arrows/WASD/gamepad */
  get axisX() { const g = gamepads[0].axis("leftX") || UI.joystickAxes()?.x; return g || (isDown("ArrowRight") || isDown("KeyD") ? 1 : 0) - (isDown("ArrowLeft") || isDown("KeyA") ? 1 : 0); },
  get axisY() { const g = gamepads[0].axis("leftY") || UI.joystickAxes()?.y; return g || (isDown("ArrowDown") || isDown("KeyS") ? 1 : 0) - (isDown("ArrowUp") || isDown("KeyW") ? 1 : 0); },
  /** Every finger / mouse button held this frame: [{ id, screenX, screenY, x, y, pressed, released }] (x, y — world on the main layer) */
  get pointers() {
    return [...ptrs.values()].map((p) => { const s = E.css_to_screen(p.cx, p.cy); const w = E.screen_to_world(s[0], s[1], scene ? scene.defaultLayer : 0); return { id: p.id, screenX: s[0], screenY: s[1], x: w[0], y: w[1], pressed: p.pressed, released: p.released, mouse: p.mouse }; });
  },
  mouse: {
    get x() { return mouseWorld().x; },
    get y() { return mouseWorld().y; },
    get screenX() { return mouseScreen().x; },
    get screenY() { return mouseScreen().y; },
    /** Mouse position on a given layer (accounts for parallax). */
    on(layer) { const s = mouseScreen(); const r = E.screen_to_world(s.x, s.y, layerIndex(layer ?? (scene ? scene.defaultLayer : 0))); return { x: r[0], y: r[1] }; },
    down: (b = 0) => mouseState.down.has(b),
    pressed: (b = 0) => mouseState.pressed.has(b),
    released: (b = 0) => mouseState.released.has(b),
    get wheel() { return mouseState.wheel; },
    /** Top-most instance under the mouse (optionally filtered by type/tag). */
    over(filter) { const ids = E.pick(mouseState.css.x, mouseState.css.y); for (const id of ids) { const w = byId.get(id); if (w && w._alive && (filter === undefined || w.is(filter))) return w; } return null; },
  },
  get touches() { return [...touches.values()].map((t) => { const s = E.css_to_screen(t.x, t.y); const w = E.screen_to_world(s[0], s[1], scene ? scene.defaultLayer : 0); return { id: t.id, x: w[0], y: w[1], screenX: s[0], screenY: s[1] }; }); },
  gamepad: gamepads[0],
  gamepads,
};
function mouseScreen() { const s = E.mouse_screen(); return { x: s[0], y: s[1] }; }
function mouseWorld() {
  if (!mouseState.cache) { const s = E.mouse_screen(); const r = E.screen_to_world(s[0], s[1], scene ? scene.defaultLayer : 0); mouseState.cache = { x: r[0], y: r[1] }; }
  return mouseState.cache;
}

function controlBits() {
  const g = gamepads[0];
  let b = 0;
  const j = UI.joystickAxes();
  if (j) { if (j.x < -0.4) b |= C_LEFT; if (j.x > 0.4) b |= C_RIGHT; if (j.y < -0.4) b |= C_UP; if (j.y > 0.4) b |= C_DOWN; }
  if (isDown("ArrowLeft") || isDown("KeyA") || g.down("left") || g.axis("leftX") < -0.4) b |= C_LEFT;
  if (isDown("ArrowRight") || isDown("KeyD") || g.down("right") || g.axis("leftX") > 0.4) b |= C_RIGHT;
  if (isDown("ArrowUp") || isDown("KeyW") || g.down("up") || g.axis("leftY") < -0.4) b |= C_UP;
  if (isDown("ArrowDown") || isDown("KeyS") || g.down("down") || g.axis("leftY") > 0.4) b |= C_DOWN;
  if (isDown("Space") || g.down("a")) b |= C_JUMP;
  return b;
}

function setupInput(canvas) {
  const prevent = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space", "Tab"]);
  addEventListener("keydown", (e) => {
    if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;
    if (prevent.has(e.code)) e.preventDefault();
    if (dev && e.code === "F2") { debug.colliders = !debug.colliders; e.preventDefault(); }
    if (dev && e.code === "F3") { debug.stats = !debug.stats; e.preventDefault(); }
    if (!e.repeat) {
      if (!isDown(e.code)) keysPressed.add(e.code);
      keys.add(e.code);
      updateActionSources();
    }
    resumeAudio();
  });
  addEventListener("keyup", (e) => {
    keys.delete(e.code);
    if (!isDown(e.code)) keysReleased.add(e.code);
    updateActionSources();
  });
  addEventListener("blur", () => {
    keys.clear(); virtKeys.clear(); mouseState.down.clear();
    for (const q of ptrs.values()) if (q.down) { q.down = false; q.released = q.cancelled = true; }
    for (const a of inputActions.values()) a.holders.clear();
    updateActionSources();
  });
  const pos = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  canvas.addEventListener("pointerdown", (e) => {
    const p = pos(e);
    canvas.setPointerCapture?.(e.pointerId);
    lastPointerMouse = e.pointerType === "mouse";
    if (e.pointerType !== "mouse" || e.button === 0) ptrs.set(e.pointerId, { id: e.pointerId, cx: p.x, cy: p.y, down: true, pressed: true, released: false, mouse: e.pointerType === "mouse" });
    if (e.pointerType === "touch") touches.set(e.pointerId, { id: e.pointerId, ...p });
    if (e.isPrimary || e.pointerType === "mouse") {
      mouseState.css = p; E.set_mouse(p.x, p.y); mouseState.cache = null;
      mouseState.down.add(e.button); mouseState.pressed.add(e.button); E.mouse_btn(e.button, true);
    }
    resumeAudio();
    e.preventDefault();
  });
  canvas.addEventListener("pointermove", (e) => {
    const p = pos(e);
    if (touches.has(e.pointerId)) touches.set(e.pointerId, { id: e.pointerId, ...p });
    const q = ptrs.get(e.pointerId);
    if (q) { q.cx = p.x; q.cy = p.y; }
    if (e.pointerType === "mouse") lastPointerMouse = true;
    if (e.isPrimary || e.pointerType === "mouse") { mouseState.css = p; E.set_mouse(p.x, p.y); mouseState.cache = null; }
  });
  const up = (e) => {
    touches.delete(e.pointerId);
    const q = ptrs.get(e.pointerId);
    if (q && q.down) {
      const p = pos(e);
      q.cx = p.x; q.cy = p.y; q.down = false; q.released = true;
      q.cancelled = e.type === "pointercancel";
      if (e.type === "pointerup") { try { UI.pointerUp(e.pointerId, p.x, p.y, q.pressed); } catch (err) { report(err, "ui"); } }
    }
    if (e.isPrimary || e.pointerType === "mouse") { mouseState.down.delete(e.button); mouseState.released.add(e.button); E.mouse_btn(e.button, false); }
  };
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("wheel", (e) => { mouseState.wheel += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  canvas.style.touchAction = "none";
}

function pollGamepads() {
  gpPrev = gpState;
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  gpState = [0, 1, 2, 3].map((i) => { const p = pads[i]; return p ? { buttons: p.buttons.map((b) => b.pressed), axes: [...p.axes] } : null; });
  updateActionSources();
  for (const a of inputActions.values()) {
    a.down = a.held;
    a.pressed = a.pendingPress;
    a.released = a.pendingRelease;
    a.pendingPress = a.pendingRelease = false;
  }
}

// ---------------------------------------------------------------- audio
let actx = null, master = null, musicGain = null, music = null;
function resumeAudio() { if (actx && actx.state === "suspended" && !audio._sys.has("ad") && !audio._sys.has("hidden")) actx.resume(); }
export const audio = {
  /** Play a sound: audio.play("jump", { volume: 0.5, loop: false, rate: 1, pan: 0 }) */
  play(name, opts = {}) {
    const buf = sounds.get(name);
    if (!buf || !actx) { if (!buf) console.warn(`Нет звука "${name}"`); return null; }
    const src = actx.createBufferSource();
    src.buffer = buf;
    src.loop = !!opts.loop;
    src.playbackRate.value = opts.rate ?? 1;
    const g = actx.createGain();
    g.gain.value = opts.volume ?? 1;
    let node = src.connect(g);
    if (opts.pan && actx.createStereoPanner) { const p = actx.createStereoPanner(); p.pan.value = opts.pan; node = g.connect(p); node.connect(opts._music ? musicGain : master); }
    else g.connect(opts._music ? musicGain : master);
    src.start();
    return {
      stop() { try { src.stop(); } catch {} },
      get volume() { return g.gain.value; }, set volume(v) { g.gain.value = v; },
      get rate() { return src.playbackRate.value; }, set rate(v) { src.playbackRate.value = v; },
      fade(to, sec = 1) { g.gain.linearRampToValueAtTime(to, actx.currentTime + sec); },
      _gain: g, _src: src,
    };
  },
  /** Play looping background music (replaces current). */
  music(name, opts = {}) {
    if (music && music._name === name) return music;
    this.stopMusic(opts.fade ?? 0.5);
    music = this.play(name, { loop: true, ...opts, _music: true });
    if (music) music._name = name;
    return music;
  },
  stopMusic(fade = 0) {
    if (!music) return;
    const m = music; music = null;
    if (fade > 0 && actx) { m._gain.gain.setValueAtTime(m._gain.gain.value, actx.currentTime); m._gain.gain.linearRampToValueAtTime(0, actx.currentTime + fade); setTimeout(() => m.stop(), fade * 1000 + 50); } else m.stop();
  },
  stopAll() { if (!actx) return; master.disconnect(); master = actx.createGain(); master.gain.value = this._muted || this._sys.size ? 0 : this._vol; master.connect(actx.destination); musicGain.disconnect(); musicGain = actx.createGain(); musicGain.gain.value = this._mvol; musicGain.connect(master); music = null; },
  _vol: 1, _mvol: 1, _muted: false, _sys: new Set(),
  _apply() { if (master) master.gain.value = this._muted || this._sys.size ? 0 : this._vol; },
  get volume() { return this._vol; }, set volume(v) { this._vol = v; this._apply(); },
  get musicVolume() { return this._mvol; }, set musicVolume(v) { this._mvol = v; if (musicGain) musicGain.gain.value = v; },
  /** Mute by the game (settings button). Ads, portal settings and a hidden tab mute separately and don't touch this flag. */
  get muted() { return this._muted; }, set muted(m) { this._muted = !!m; this._apply(); },
  /** Is the sound silenced right now for any reason (ad, portal settings, hidden tab, muted). */
  get silenced() { return this._muted || this._sys.size > 0; },
};
/** System mute (not the user's audio.muted): reason = "ad" | "platform" | "hidden" */
function sysMute(reason, on) {
  if (on) audio._sys.add(reason); else audio._sys.delete(reason);
  audio._apply();
  if (actx) { if (audio._sys.has("hidden") || audio._sys.has("ad")) actx.suspend?.().catch?.(() => {}); else resumeAudio(); }
}

// ---------------------------------------------------------------- camera
export const camera = {
  get x() { return E.cam_get(0); }, set x(v) { E.cam_set(0, v); },
  get y() { return E.cam_get(1); }, set y(v) { E.cam_set(1, v); },
  get zoom() { return E.cam_get(2); }, set zoom(v) { E.cam_set(2, v); },
  get angle() { return E.cam_get(3) / DEG; }, set angle(v) { E.cam_set(3, v * DEG); },
  /** Keep the camera inside the scene bounds (default true). */
  get clamp() { return E.cam_get(4) !== 0; }, set clamp(v) { E.cam_set(4, v ? 1 : 0); },
  /** Follow an instance. smooth: 0 = instant, ~5 = smooth. */
  follow(inst, smooth = 0) { E.cam_follow(inst ? inst._id : 0, smooth); },
  stopFollow() { E.cam_follow(0, 0); },
  lookAt(x, y) { if (typeof x === "object") ({ x, y } = x); this.x = x; this.y = y; },
  shake(intensity = 8, duration = 0.3) { E.cam_shake(intensity, duration); },
  toWorld(sx, sy, layer) { const r = E.screen_to_world(sx, sy, layerIndex(layer ?? (scene ? scene.defaultLayer : 0))); return { x: r[0], y: r[1] }; },
  toScreen(x, y, layer) { const r = E.world_to_screen(x, y, layerIndex(layer ?? (scene ? scene.defaultLayer : 0))); return { x: r[0], y: r[1] }; },
  viewRect(layer) { const a = this.toWorld(0, 0, layer), b = this.toWorld(E.view_w(), E.view_h(), layer); return { left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), right: Math.max(a.x, b.x), bottom: Math.max(a.y, b.y) }; },
};

// ---------------------------------------------------------------- draw (immediate mode, one frame)
function drawLayer(o) { return o.screen ? -1 : layerIndex(o.layer ?? (scene ? scene.defaultLayer : 0)); }
export const draw = {
  rect(x, y, w, h, color = 0xffffff, o = {}) { E.draw(o.outline ? 1 : 0, drawLayer(o), x, y, w, h, (o.angle || 0) * DEG, parseColor(color), o.alpha ?? 1, o.thickness ?? 2, 0); },
  circle(x, y, r, color = 0xffffff, o = {}) { E.draw(o.outline ? 3 : 2, drawLayer(o), x, y, r, r, 0, parseColor(color), o.alpha ?? 1, o.thickness ?? 2, 0); },
  line(x1, y1, x2, y2, color = 0xffffff, o = {}) { E.draw(4, drawLayer(o), x1, y1, x2, y2, 0, parseColor(color), o.alpha ?? 1, o.thickness ?? 2, 0); },
  image(name, x, y, o = {}) { const im = images.get(name); if (!im) return; E.draw(5, drawLayer(o), x, y, o.width ?? im.w, o.height ?? im.h, (o.angle || 0) * DEG, 0xffffff, o.alpha ?? 1, 0, im.tex); },
};

// ---------------------------------------------------------------- storage
const LS = { get: (k) => localStorage.getItem(k), set: (k, v) => localStorage.setItem(k, v), remove: (k) => localStorage.removeItem(k) };
const storageErrors = new Map();
function changeStorage(key, write) {
  const scopedKey = storage._k(key);
  try {
    write(storage._b, scopedKey);
    storageErrors.delete(scopedKey);
  } catch (error) {
    storageErrors.set(scopedKey, error);
    console.warn("[storage]", error);
  }
}
export const storage = {
  _k: (k) => `iskra:${project ? project.name : ""}:${k}`,
  get _b() { return platformStorage() || LS; },
  save(key, value) {
    changeStorage(key, (backend, k) => {
      const json = JSON.stringify(value);
      if (json === undefined) throw new TypeError("Значение сохранения должно поддерживать JSON");
      backend.set(k, json);
    });
  },
  load(key, fallback = null) { try { const v = this._b.get(this._k(key)); return v === null || v === undefined ? fallback : JSON.parse(v); } catch { return fallback; } },
  remove(key) { changeStorage(key, (backend, k) => backend.remove(k)); },
  has(key) { try { const v = this._b.get(this._k(key)); return v !== null && v !== undefined; } catch { return false; } },
  async flush() {
    const backend = platformStorage();
    if (!backend && platform.name === "yandex" && !platform.simulated) throw new Error("Облачные сохранения Яндекс Игр недоступны");
    await backend?.flush?.();
    if (storageErrors.size) throw storageErrors.values().next().value;
  },
};

let locale = "";
function refreshTranslation(inst) {
  const { key, params, fallback } = inst._translation;
  E.set_text(inst._id, translate(project.localization, locale, key, params, fallback));
}

export const i18n = {
  get locale() { return locale; },
  get locales() { return Object.keys(project?.localization?.translations || {}); },
  t(key, params) { return translate(project?.localization, locale, key, params); },
  setLocale(requested) {
    const next = matchLocale(this.locales, requested);
    if (!next) return false;
    storage.save("i18n.locale", next);
    if (next !== locale) {
      locale = next;
      document.documentElement.lang = locale;
      for (const inst of byId.values()) if (inst instanceof Text && inst._translation) refreshTranslation(inst);
      emit("localeChanged", locale);
    }
    return true;
  },
};

// ---------------------------------------------------------------- physics
export const physics = {
  _g: { x: 0, y: 1000 },
  get gravity() { return this._g.y; }, set gravity(v) { this._g.y = v; E.set_gravity(this._g.x, v); },
  get gravityX() { return this._g.x; }, set gravityX(v) { this._g.x = v; E.set_gravity(v, this._g.y); },
  /** Pin joint: a and b rotate around a world point. b may be null (pinned to world). */
  revolute(a, b, x, y) { const id = E.joint_revolute(a._id, b ? b._id : 0, x ?? a.x, y ?? a.y); return { id, remove: () => E.joint_remove(id) }; },
  /** Rigid rod between anchor points (defaults to object positions). */
  distance(a, b, o = {}) { const ax = o.ax ?? a.x, ay = o.ay ?? a.y, bx = o.bx ?? (b ? b.x : ax), by = o.by ?? (b ? b.y : ay); const id = E.joint_distance(a._id, b ? b._id : 0, ax, ay, bx, by, o.length ?? 0, false); return { id, remove: () => E.joint_remove(id) }; },
  /** Rope: max length constraint. */
  rope(a, b, length, o = {}) { const ax = o.ax ?? a.x, ay = o.ay ?? a.y, bx = o.bx ?? (b ? b.x : ax), by = o.by ?? (b ? b.y : ay); const id = E.joint_distance(a._id, b ? b._id : 0, ax, ay, bx, by, length ?? 0, true); return { id, remove: () => E.joint_remove(id) }; },
};

// ---------------------------------------------------------------- math & queries
export const random = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
export const randomInt = (a, b) => Math.floor(random(a, b + 1));
export const choose = (...xs) => (xs.length === 1 && Array.isArray(xs[0]) ? xs[0][Math.floor(Math.random() * xs[0].length)] : xs[Math.floor(Math.random() * xs.length)]);
export const chance = (p) => Math.random() < p;
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const distance = (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1);
export const angle = (x1, y1, x2, y2) => Math.atan2(y2 - y1, x2 - x1) / DEG;
export const dirX = (angleDeg) => Math.cos(angleDeg * DEG);
export const dirY = (angleDeg) => Math.sin(angleDeg * DEG);
/** Cast a ray against solids (or a type/tag). Returns { hit, x, y, normalX, normalY, instance, distance } */
export function raycast(x1, y1, x2, y2, filter = "solid") {
  const r = E.raycast(x1, y1, x2, y2, filterOf(filter));
  return { hit: r[0] === 1, x: r[1], y: r[2], normalX: r[3], normalY: r[4], instance: r[0] === 1 ? byId.get(r[5]) || null : null, distance: r[6] };
}
/** Grid A* path around solids. Returns [{x,y}, ...] (empty if no path). */
export function findPath(x1, y1, x2, y2, opts = {}) {
  if (opts.refresh) E.path_refresh();
  return pathPoints(E.find_path(x1, y1, x2, y2, opts.cellSize ?? 32));
}
function pathPoints(f) {
  const out = [];
  for (let i = 0; i < f.length; i += 2) out.push({ x: f[i], y: f[i + 1] });
  return out;
}
export const log = (...a) => { console.log(...a); };

// ---------------------------------------------------------------- game
const debug = { colliders: false, stats: false };
let timeScale = 1, paused = false, portalPauseDepth = 0, gameTime = 0, lastDt = 0, fps = 60;
export const game = {
  /** Global variables shared between scenes. */
  vars: {},
  get scene() { return scene ? scene.name : ""; },
  get sceneScript() { return scene ? scene.obj : null; },
  get width() { return E.view_w(); },
  get height() { return E.view_h(); },
  get layoutWidth() { return E.layout_w(); },
  get layoutHeight() { return E.layout_h(); },
  get time() { return gameTime; },
  get dt() { return lastDt; },
  get fps() { return fps; },
  get timeScale() { return timeScale; }, set timeScale(v) { timeScale = Math.max(0, v); },
  get paused() { return paused || portalPauseDepth > 0; }, set paused(v) { paused = !!v; },
  get debug() { return debug.colliders; }, set debug(v) { debug.colliders = !!v; },
  /** Switch scene at the end of this frame. */
  goto(name) { if (!project.scenes.find((s) => s.name === name)) throw new Error(`Нет сцены "${name}"`); pendingScene = name; },
  restart() { pendingScene = scene.name; },
  /** All instances of a type or tag (or every instance when omitted). */
  all(filter) {
    if (filter === undefined) return [...byId.values()].filter((i) => i._alive);
    if (typeof filter === "string" && types.has(filter)) return [...types.get(filter).instances];
    if (typeof filter === "function") { const T = [...types.values()].find((t) => t.cls === filter); if (T) return [...T.instances]; }
    const out = [];
    for (const T of types.values()) if (T.tagNames.includes(filter)) out.push(...T.instances);
    return out;
  },
  first(filter) { if (typeof filter === "string" && types.has(filter)) { for (const i of types.get(filter).instances) return i; return null; } return this.all(filter)[0] || null; },
  count(filter) { if (typeof filter === "string" && types.has(filter)) return types.get(filter).instances.size; return this.all(filter).length; },
  /** Find instance by the name given in the editor. */
  find(name) { return named.get(name) || null; },
  /** Instances at a world point / inside rect / circle (only objects with collisions). */
  at(x, y, filter) { return wrap(E.at_point(x, y, filterOf(filter))); },
  inRect(x1, y1, x2, y2, filter) { return wrap(E.in_rect(x1, y1, x2, y2, filterOf(filter))); },
  inCircle(x, y, r, filter) { return wrap(E.in_circle(x, y, r, filterOf(filter))); },
  nearest(x, y, filter) { let best = null, bd = Infinity; for (const i of this.all(filter)) { const d = (i.x - x) ** 2 + (i.y - y) ** 2; if (d < bd) { bd = d; best = i; } } return best; },
  spawn,
  spawnTemplate,
  setBackground(c) { E.set_bg(parseColor(c)); },
  layer(name) {
    const i = layerIndex(name);
    return {
      get visible() { return E.layer_get(i, 3) !== 0; }, set visible(v) { E.layer_set(i, 3, v ? 1 : 0); },
      get opacity() { return E.layer_get(i, 4); }, set opacity(v) { E.layer_set(i, 4, v); },
      get parallaxX() { return E.layer_get(i, 0); }, set parallaxX(v) { E.layer_set(i, 0, v); },
      get parallaxY() { return E.layer_get(i, 1); }, set parallaxY(v) { E.layer_set(i, 1, v); },
      /** Draw by the bottom edge: lower on screen = in front (isometric / top-down depth). */
      get ySort() { return E.layer_get(i, 5) !== 0; }, set ySort(v) { E.layer_set(i, 5, v ? 1 : 0); },
    };
  },
  get project() { return project; },
  get images() { return [...images.keys()]; },
};

// ---------------------------------------------------------------- scenes
let leavingScene = false;
let sceneLoading = false; // instances placed in the editor are being created (UI containers collect them)
let templateBatch = null;

function createPlaced(T, d) {
  const opts = { layer: d.layer ?? scene.layerNames[scene.defaultLayer], vars: d.vars, tiles: d.tiles, ...d.props };
  for (const k of ["width", "height", "angle", "opacity", "visible", "flipX", "flipY", "name", "color", "text", "textKey"]) {
    if (d[k] !== undefined) opts[k] = d[k];
  }
  return createInstance(T, d.x ?? 0, d.y ?? 0, opts, d);
}

function createJoints(joints) {
  for (const joint of joints) {
    const a = placed.get(joint.a), b = placed.get(joint.b);
    if (!a?.has("physics") || (joint.b !== null && !b?.has("physics")) || a === b) continue;
    if (!joint.from || !joint.to) continue;
    const start = worldAnchor(a, joint.from), end = worldAnchor(b, joint.to);
    const args = [a._id, b?._id || 0, start.x, start.y, end.x, end.y];
    let id;
    if (joint.kind === "revolute") id = E.joint_revolute_anchors(...args);
    else if (joint.kind === "distance" || joint.kind === "rope") {
      id = E.joint_distance(...args, joint.length ?? 0, joint.kind === "rope");
    }
    if (id) {
      const record = { id, a, b };
      scene.joints.add(record);
      (a._placedJoints ??= new Set()).add(record);
      if (b) (b._placedJoints ??= new Set()).add(record);
    }
  }
}

function removePlacedJoint(joint) {
  // A new joint can still be pending when its owner dies before the first physics step.
  E.joint_remove(joint.id);
  scene.joints.delete(joint);
  joint.a._placedJoints.delete(joint);
  joint.b?._placedJoints.delete(joint);
}

function spawnTemplate(name, x, y) {
  if (!scene || leavingScene) throw new Error("Шаблон можно создать только в активной сцене");
  const template = project.templates?.find(t => t.name === name);
  if (!template) throw new Error(`Нет шаблона «${name}»`);
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("Координаты шаблона должны быть числами");
  const { instances, joints } = prepareTemplate(template, scene.layerMap, new Set(named.keys()),
    scene.layerNames[scene.defaultLayer], x, y, () => Symbol());
  const instanceTypes = instances.map(d => typeOf(d.type));
  const created = [];
  try {
    for (const [i, d] of instances.entries()) created.push(createPlaced(instanceTypes[i], d));
    createJoints(joints);
  } catch (err) {
    for (const inst of created.reverse()) Instance.prototype.destroy.call(inst);
    throw err;
  }
  const outer = templateBatch;
  templateBatch = new Set(created);
  try { for (const inst of created) if (inst._alive) fire(inst, "onCreate"); }
  finally { templateBatch = outer; }
  return created;
}
async function loadScene(name) {
  const def = project.scenes.find((s) => s.name === name);
  if (!def) throw new Error(`Нет сцены "${name}"`);
  contacts.clear();
  if (scene) {
    call(scene.obj, "onEnd");
    net?.clearScene();
    for (const joint of scene.joints) removePlacedJoint(joint);
    if (scene.obj) cancelOwned(scene.obj);
  }
  // Snapshot the outgoing scene. Objects created by teardown hooks join the incoming scene.
  leavingScene = true;
  try {
    for (const inst of [...byId.values()]) {
      if (!inst._t.def.global) Instance.prototype.destroy.call(inst);
    }
  } finally { leavingScene = false; }
  const survivors = [...byId.values()].map((inst) => [inst, inst.layer]);
  named.clear();
  placed.clear();
  for (const [inst] of survivors) if (inst.name) named.set(inst.name, inst);
  for (const t of timers) if (t.owner !== GLOBAL_OWNER && !(t.owner instanceof Instance && t.owner._alive)) t.dead = true;
  for (const t of tweens) if (t.owner !== GLOBAL_OWNER && !(t.owner instanceof Instance && t.owner._alive)) t.dead = true;
  UI.reset();
  E.layers_reset();
  const layers = def.layers && def.layers.length ? def.layers : [{ name: "Main" }];
  const layerMap = new Map(), layerNames = [];
  for (const l of layers) {
    const par = l.parallax ?? [1, 1];
    const idx = E.layer_add(par[0], par[1], l.zoomRate ?? (par[0] === 0 && par[1] === 0 ? 0 : 1), l.visible !== false, l.opacity ?? 1);
    if (l.ySort) E.layer_set(idx, 5, 1);
    layerMap.set(l.name, idx); layerNames.push(l.name);
  }
  let defaultLayer = layerMap.get("Main");
  if (defaultLayer === undefined) defaultLayer = Math.max(0, layers.findIndex((l) => !l.parallax || (l.parallax[0] === 1 && l.parallax[1] === 1)));
  scene = { name, def, joints: new Set(), obj: null, layerMap, layerNames, defaultLayer };
  for (const [g, lname] of survivors) g.layer = layerMap.has(lname) ? lname : defaultLayer;
  E.set_layout(def.width ?? project.settings.width, def.height ?? project.settings.height);
  E.set_bg(parseColor(def.background ?? project.settings.background ?? "#000000"));
  E.cam_set(2, 1); E.cam_set(3, 0); E.cam_set(4, 1);
  E.cam_set(0, E.view_w() / 2); E.cam_set(1, E.view_h() / 2);
  // scene script
  let obj = new Scene();
  if (def.script) {
    const mod = await importScript(def.script);
    const S = mod && mod.default;
    if (typeof S === "function") { try { obj = new S(); } catch (e) { report(e, "scene " + name); } }
    else if (S && typeof S === "object") obj = Object.assign(new Scene(), S);
  }
  scene.obj = obj;
  // instances
  sceneLoading = true;
  const created = [];
  const globals = new Map(survivors.filter(([g]) => g._t.def.global).map(([g]) => [g._t.name, g]));
  for (const d of def.instances || []) {
    const T = types.get(d.type);
    if (!T) { console.warn(`Сцена ${name}: неизвестный объект ${d.type}`); continue; }
    const survivor = globals.get(d.type);
    if (survivor) { bindSceneRefs(survivor, d); continue; }
    try { created.push(createPlaced(T, d)); } catch (e) { report(e, "scene " + name); }
  }
  createJoints(def.joints || []);
  try { for (const inst of created) if (inst._alive) fire(inst, "onCreate"); } finally { sceneLoading = false; }
  call(mainObj, "onSceneStart", name);
  call(obj, "onStart");
}

const scriptCache = new Map();
async function importScript(path) {
  if (scriptCache.has(path)) return scriptCache.get(path);
  try {
    const url = new URL(path, new URL(base, location.href)).href + (dev ? `?t=${Date.now()}` : "");
    const mod = await import(url);
    scriptCache.set(path, mod);
    return mod;
  } catch (e) {
    report(e, "загрузка " + path);
    scriptCache.set(path, null);
    return null;
  }
}

// ---------------------------------------------------------------- loading
function loadImage(src) {
  return new Promise((res, rej) => { const img = new Image(); img.crossOrigin = "anonymous"; img.onload = () => res(img); img.onerror = () => rej(new Error("Не удалось загрузить " + src)); img.src = src; });
}

function registerType(def, replica = false) {
  const tid = E.type_new(KINDS[def.kind] ?? 0);
  const T = new TypeInfo(def, tid);
  if (!replica) types.set(def.name, T);
  typeById[tid] = T;
  const origin = def.origin || (def.kind === "sprite" || def.kind === "particles" ? [0.5, 0.5] : def.kind === "skeleton" ? [0.5, 1] : [0, 0]);
  E.type_set(tid, 0, def.width ?? 64);
  E.type_set(tid, 1, def.height ?? 64);
  E.type_set(tid, 2, origin[0]);
  E.type_set(tid, 3, origin[1]);
  const coll = def.collision ?? (def.kind === "text" || def.kind === "particles" ? "none" : "box");
  E.type_set(tid, 4, coll === "circle" ? 2 : coll === "none" ? 0 : 1);
  E.type_set(tid, 5, def.collisionScale ?? 1);
  if (Array.isArray(def.hitbox)) for (let k = 0; k < 4; k++) E.type_set(tid, 19 + k, +def.hitbox[k]);
  T.hit = coll !== "none"; // blocks UI pointer hits (texts and particles let them through)
  if (def.kind === "sprite" && Array.isArray(def.slice)) {
    for (let k = 0; k < 4; k++) E.type_set(tid, 12 + k, +def.slice[k] || 0);
    E.type_set(tid, 16, def.sliceScale ?? 1);
  }
  for (const tag of def.tags || []) {
    if (!tags.has(tag)) tags.set(tag, tags.size);
    E.type_set(tid, 10, tags.get(tag));
  }
  const img = def.image && images.get(def.image);
  if (img) E.type_set(tid, 6, img.tex);
  if (def.kind === "tilemap") {
    E.type_set(tid, 7, def.tileWidth ?? 32);
    E.type_set(tid, 8, def.tileHeight ?? 32);
    E.type_set(tid, 17, def.isometric ? 1 : 0);
    E.type_set(tid, 18, def.tileImageHeight ?? 0);
    for (const t of def.nonSolidTiles || []) E.type_tile_solid(tid, t, false);
  }
  if (def.kind === "particles") applyParticleParams(E, tid, def.particles);
  for (const a of def.animations || []) {
    const aid = E.type_anim(tid, a.speed ?? 8, a.loop !== false);
    T.animIndex.set(a.name, aid);
    T.animNames[aid] = a.name;
    const im = images.get(a.image);
    if (!im) continue;
    const fw = a.frameWidth || im.w, fh = a.frameHeight || im.h;
    const cols = Math.max(1, Math.floor(im.w / fw));
    for (const f of a.frames && a.frames.length ? a.frames : [0]) {
      if (typeof f === "number") E.type_frame(tid, aid, im.tex, (f % cols) * fw, Math.floor(f / cols) * fh, fw, fh);
      else { const fi = images.get(f.image) || im; E.type_frame(tid, aid, fi.tex, f.x || 0, f.y || 0, f.w || fi.w, f.h || fi.h); }
    }
  }
  for (const b of def.behaviors || []) {
    if (b.type === "npc" || b.type === "script" || UI_COMPONENTS[b.type]) continue; // script behaviors and UI components are attached in JS
    const bd = BEHAVIORS[b.type];
    if (!bd) { console.warn(`${def.name}: неизвестное поведение ${b.type}`); continue; }
    const bi = E.type_beh(tid, bd.id);
    for (const [k, p] of Object.entries(bd.params)) if (b[k] !== undefined) E.type_beh_set(tid, bi, p.i, typeof b[k] === "boolean" ? (b[k] ? 1 : 0) : +b[k]);
    if (b.enabled === false) E.type_beh_on(tid, bi, false);
  }
  return T;
}

// ---------------------------------------------------------------- dev tools
let devChannel = null;
function devPost(m) { try { devChannel && devChannel.postMessage(m); } catch {} }
let errBox = null;
function showError(msg) {
  if (!errBox) {
    errBox = document.createElement("pre");
    errBox.style.cssText = "position:fixed;left:8px;right:8px;bottom:8px;max-height:40%;overflow:auto;margin:0;padding:10px 12px;background:rgba(40,0,0,.92);color:#ffb4b4;font:12px/1.4 monospace;border:1px solid #f55;border-radius:6px;z-index:99;white-space:pre-wrap";
    errBox.onclick = () => { errBox.remove(); errBox = null; };
    document.body.appendChild(errBox);
  }
  errBox.textContent = (errBox.textContent ? errBox.textContent + "\n\n" : "") + msg;
}
let statsBox = null;

// ---------------------------------------------------------------- boot
/**
 * Start a game. boot({ canvas, project: "project.json" | object, base: "./", dev: false })
 */
export async function boot(opts = {}) {
  const canvas = opts.canvas || document.querySelector("canvas");
  base = opts.base || "./";
  dev = !!opts.dev;
  if (dev) {
    try { devChannel = new BroadcastChannel("iskra-dev:" + new URL(base, location.href).pathname); devChannel.onmessage = (e) => { if (e.data && e.data.type === "reload") location.reload(); }; } catch {}
    const orig = { log: console.log, warn: console.warn };
    console.log = (...a) => { orig.log(...a); devPost({ type: "log", msg: a.map(String).join(" ") }); };
    console.warn = (...a) => { orig.warn(...a); devPost({ type: "warn", msg: a.map(String).join(" ") }); };
    addEventListener("error", (e) => report(e.error || e.message));
    addEventListener("unhandledrejection", (e) => report(e.reason));
  }
  const loading = document.getElementById("loading");
  const setProgress = (k) => { if (loading) loading.style.setProperty("--p", Math.round(k * 100) + "%"); };

  await init({ module_or_path: opts.wasm || new URL("./iskra_engine_bg.wasm", import.meta.url) });
  project = typeof opts.project === "object" ? opts.project : await (await fetch(new URL(opts.project || "project.json", new URL(base, location.href)).href + (dev ? `?t=${Date.now()}` : ""))).json();
  const S = (project.settings ||= {});
  configureInputActions(S.inputActions);
  let previewNetwork;
  if (S.networkMode === "host" || S.networkMode === "server") {
    const { createNetwork, createPreviewNetwork } = await import("./network.js");
    if (dev) previewNetwork = createPreviewNetwork();
    net = createNetwork(S, async () => {
      if (!dev) return S.networkUrl;
      const response = await fetch(new URL("../api/rooms", new URL(base, location.href)), { method: "POST" });
      if (!response.ok) throw new Error(await response.text());
      return response.json();
    }, { report, typeOf, previewNetwork, replica: (name, layer) => createInstance(typeOf(name), 0, 0, { layer }, null, true) });
    globalThis.net = api.net = net;
  }
  S.width ??= 1280; S.height ??= 720;
  if (S.title) document.title = S.title;

  E = new Engine(canvas, !!S.pixelArt);
  E.set_scale_mode(SCALE_MODES[S.scaleMode || "letterbox"] ?? 0, S.width, S.height);
  const resize = () => { const r = canvas.getBoundingClientRect(); E.resize(r.width, r.height, Math.min(devicePixelRatio || 1, 2)); mouseState.cache = null; };
  resize();
  new ResizeObserver(resize).observe(canvas);
  if (S.pixelArt) canvas.style.imageRendering = "pixelated";
  E.set_gravity(0, S.gravity ?? 1000);
  physics._g.y = S.gravity ?? 1000;

  try { actx = new (window.AudioContext || window.webkitAudioContext)(); master = actx.createGain(); master.connect(actx.destination); musicGain = actx.createGain(); musicGain.connect(master); } catch { actx = null; }
  addEventListener("visibilitychange", () => sysMute("hidden", document.hidden));

  // Game portal SDK; in the editor preview ads are simulated.
  let pendingClick = null;
  function clearFrameInput() {
    pendingClick = null;
    for (const button of mouseState.down) E.mouse_btn(button, false);
    for (const set of [keys, keysPressed, keysReleased, virtKeys, virtPressed, virtReleased,
      touches, ptrs, mouseState.down, mouseState.pressed, mouseState.released]) set.clear();
    mouseState.wheel = 0;
    gpState = gpPrev = [];
    resetActionInput();
    UI.endFrame(new Set());
  }
  await initPlatform(dev ? S.platform || "web" : opts.platform || "web", dev, {
    dev,
    projectName: project.name,
    log: (m) => console.log(m),
    mute: sysMute,
    emit: (name, ...a) => emit(name, ...a),
    pause(on) {
      portalPauseDepth = Math.max(0, portalPauseDepth + (on ? 1 : -1));
      if (platform.name === "yandex") clearFrameInput();
    },
  });

  const locales = i18n.locales;
  const savedMute = storage.load("ui.muted");
  if (typeof savedMute === "boolean") audio.muted = savedMute;
  if (locales.length) {
    const preview = dev && new URLSearchParams(location.search).get("lang");
    const sdkLanguage = platform.name === "yandex" && !platform.simulated ? platform.language : null;
    const preferred = [preview, storage.load("i18n.locale"), sdkLanguage, ...(navigator.languages || [navigator.language])];
    locale = preferred.map((tag) => matchLocale(locales, tag)).find(Boolean)
      || matchLocale(locales, project.localization.defaultLocale) || locales[0];
    document.documentElement.lang = locale;
  }

  // assets
  const A = project.assets || {};
  const jobs = [];
  let done = 0;
  const total = (A.images?.length || 0) + (A.sounds?.length || 0) + (A.fonts?.length || 0) + (A.skeletons?.length || 0);
  const tick = () => setProgress(total ? ++done / total : 1);
  const url = (f) => new URL(f, new URL(base, location.href)).href;
  for (const im of A.images || []) jobs.push(loadImage(url(im.file)).then((img) => { images.set(im.name, { tex: E.load_texture(img), w: img.naturalWidth, h: img.naturalHeight, img }); tick(); }).catch((e) => { report(e); tick(); }));
  for (const s of A.sounds || []) jobs.push(fetch(url(s.file)).then((r) => r.arrayBuffer()).then((b) => (actx ? actx.decodeAudioData(b) : null)).then((buf) => { if (buf) sounds.set(s.name, buf); tick(); }).catch((e) => { report(e, "звук " + s.name); tick(); }));
  if ((A.skeletons || []).length) Spine = await import("./spine-animator.js");
  for (const sk of A.skeletons || []) jobs.push((async () => {
    try {
      const jurl = url(sk.file);
      const json = await (await fetch(jurl)).json();
      const data = new Spine.SkeletonData(json);
      const atlas = await loadImage(new URL(json.atlas.image, jurl).href);
      skeletons.set(sk.name, { data, tex: E.load_texture(atlas) });
    } catch (e) { report(e, "скелет " + sk.name); }
    tick();
  })());
  for (const f of A.fonts || []) jobs.push(new FontFace(f.name, `url(${url(f.file)})`).load().then((ff) => { document.fonts.add(ff); tick(); }).catch((e) => { report(e, "шрифт " + f.name); tick(); }));
  await Promise.all(jobs);

  for (const def of project.objects || []) registerType(def);
  // object scripts
  await Promise.all((project.objects || []).filter((d) => d.script).map(async (d) => {
    const mod = await importScript(d.script);
    const C = mod && mod.default;
    const T = types.get(d.name);
    if (typeof C === "function" && C.prototype instanceof Instance) {
      T.cls = C;
      const K = KIND_CLASS[T.kind];
      if (K !== Sprite && !(C.prototype instanceof K)) console.warn(`${d.script}: объект "${d.name}" — ${K.name}, класс должен быть "extends ${K.name}"`);
    }
    else if (C && typeof C === "object") { T.cls = class extends KIND_CLASS[T.kind] {}; Object.assign(T.cls.prototype, C); }
    else if (mod) console.warn(`${d.script}: нужен "export default class extends ${KIND_CLASS[T.kind].name} { ... }"`);
  }));
  // script behaviors (components)
  const compCache = new Map();
  for (const T of types.values()) {
    T.comps = [];
    for (const b of T.def.behaviors || []) {
      if (b.type === "npc") {
        const { type, ...params } = b;
        T.comps.push({ cls: Npc, prop: "npc", params });
        continue;
      }
      const ud = UI_COMPONENTS[b.type];
      if (ud) {
        if (b.enabled === false) continue;
        const params = {};
        for (const k of Object.keys(ud.params)) if (b[k] !== undefined) params[k] = b[k];
        T.comps.push({ cls: UI.classes[b.type], prop: ud.prop, params });
        continue;
      }
      if (b.type !== "script" || !b.script) continue;
      if (!compCache.has(b.script)) compCache.set(b.script, importScript(b.script));
      const mod = await compCache.get(b.script);
      const C = mod && mod.default;
      if (typeof C !== "function" || !(C.prototype instanceof Behavior)) { if (mod) console.warn(`${b.script}: нужен "export default class extends Behavior { ... }"`); continue; }
      let prop = b.prop || C.name.charAt(0).toLowerCase() + C.name.slice(1) || "behavior";
      if (prop in Instance.prototype || prop in KIND_CLASS[T.kind].prototype) { console.warn(`${T.name}: имя поведения "${prop}" совпадает со встроенным свойством — доступно как this.${prop}_`); prop += "_"; }
      const params = {};
      for (const k of Object.keys(C.params || {})) if (b[k] !== undefined) params[k] = b[k];
      T.comps.push({ cls: C, prop, params });
    }
  }
  const hasFn = (proto, f) => typeof proto[f] === "function";
  const hasState = (proto) => { for (let p = proto; p && p !== Object.prototype; p = Object.getPrototypeOf(p)) if (Object.getOwnPropertyNames(p).some((n) => n.startsWith("update_") || n.startsWith("enter_"))) return true; return false; };
  for (const T of types.values()) {
    const protos = [(T.cls || KIND_CLASS[T.kind]).prototype, ...T.comps.map((c) => c.cls.prototype)];
    T.collisionExit = protos.some((p) => hasFn(p, "onCollisionExit"));
    if (T.collisionExit) E.type_set(T.id, 23, 1);
    if (T.collisionExit || protos.some((p) => hasFn(p, "onCollide"))) E.type_set(T.id, 9, 1);
    if (protos.some((p) => hasFn(p, "onClick"))) clickables.add(T.id);
    T.updates = protos.some((p) => hasFn(p, "onUpdate") || hasState(p));
    // these components call onClick themselves (on release, not on press)
    T.ownClick = T.comps.some((c) => c.cls === UI.classes.button);
  }
  // main script
  if (S.mainScript) {
    const mod = await importScript(S.mainScript);
    const M = mod && mod.default;
    mainObj = typeof M === "function" ? new M() : M || null;
  }
  setupInput(canvas);
  call(mainObj, "onStart");
  const params = new URLSearchParams(location.search);
  const first = (params.get("scene") && project.scenes.find((s) => s.name === params.get("scene")) ? params.get("scene") : null) || S.startScene || (project.scenes[0] && project.scenes[0].name);
  if (!first) throw new Error("В проекте нет сцен");
  await loadScene(first);
  if (loading) loading.remove();
  platformLoaded();

  let last = performance.now(), fpsAcc = 0, fpsN = 0, changing = false;
  const inspector = dev ? (await import("/editor/preview-inspector.js")).createPreviewInspector(
    canvas, (x, y) => byId.get(E.pick(x, y)[0]), (stopped) => {
      if (stopped) previewNetwork?.pause(); else previewNetwork?.resume();
      clearFrameInput();
      last = performance.now();
    }
  ) : null;
  const frame = async (now) => {
    requestAnimationFrame(frame);
    if (portalPauseDepth && platform.name === "yandex") { last = now; lastDt = 0; return; }
    if (changing) return;
    const stepping = inspector?.paused;
    if (stepping && !inspector.takeStep()) { last = now; return; }
    const raw = stepping ? 1 / 60 : Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    fpsAcc += raw; fpsN++;
    if (fpsAcc >= 0.5) { fps = Math.round(fpsN / fpsAcc); fpsAcc = 0; fpsN = 0; }
    const dt = stepping ? raw : game.paused ? 0 : raw * timeScale;
    lastDt = dt;
    gameTime += dt;
    mouseState.cache = null;
    try {
      if (stepping) previewNetwork?.flush();
      if (!stepping) pollGamepads();
      E.set_controls(stepping ? 0 : controlBits());
      E.set_debug(debug.colliders);
      if (dt > 0) E.update(dt);
      processEvents();
      if (mouseState.pressed.has(0) && clickables.size) {
        const ids = E.pick(mouseState.css.x, mouseState.css.y);
        for (const id of ids) {
          const w = byId.get(id);
          if (!w || !w._alive || !clickables.has(w._t.id)) continue;
          if (w._t.ownClick || w._uiDisabled) break;
          // inside a scroll view: click on release, and only if the list was not dragged
          if (UI.scrollOf(w)) pendingClick = { w, tok: UI.dragToken(w) };
          else fire(w, "onClick");
          break;
        }
      }
      if (pendingClick && mouseState.released.has(0)) {
        const { w, tok } = pendingClick;
        pendingClick = null;
        if (w._alive && !UI.dragSince(w, tok) && E.pick(mouseState.css.x, mouseState.css.y).includes(w._id)) fire(w, "onClick");
      }
      updateTimers(dt);
      updateTweens(dt);
      call(mainObj, "onUpdate", dt);
      if (scene) call(scene.obj, "onUpdate", dt);
      if (scene && scene.obj) tickState(scene.obj, dt);
      for (const inst of updaters) if (inst._alive) tickInstance(inst, dt);
      net?.tick(raw);
      updateSkeletons(dt);
      E.cam_update(raw);
      E.sync_pins(); // objects pinned to things that scripts moved this frame
      E.render();
    } catch (e) { report(e, "frame"); }
    if (debug.stats) {
      if (!statsBox) { statsBox = document.createElement("div"); statsBox.style.cssText = "position:fixed;left:6px;top:6px;padding:4px 8px;background:rgba(0,0,0,.6);color:#9f9;font:12px monospace;z-index:98;pointer-events:none"; document.body.appendChild(statsBox); }
      const s = E.stats();
      statsBox.textContent = `FPS ${fps} | объектов ${s[0]} | draw calls ${s[1]} | частиц ${s[2]} | тел ${s[3]}`;
    } else if (statsBox) { statsBox.remove(); statsBox = null; }
    keysPressed.clear(); keysReleased.clear(); mouseState.pressed.clear(); mouseState.released.clear(); mouseState.wheel = 0;
    for (const c of virtPressed) keysPressed.add(c);
    for (const c of virtReleased) keysReleased.add(c);
    virtPressed.clear(); virtReleased.clear();
    for (const [id, q] of ptrs) { if (q.released) ptrs.delete(id); else q.pressed = false; }
    UI.endFrame(new Set(ptrs.keys()));
    if (pendingScene) {
      const n = pendingScene; pendingScene = null; changing = true;
      try { await loadScene(n); } catch (e) { report(e, "сцена " + n); }
      changing = false; last = performance.now();
      if (stepping) E.render();
    }
    if (stepping) inspector.refresh();
  };
  requestAnimationFrame(frame);
  if (dev) devPost({ type: "started", scene: first });
  return game;
}

function processEvents() {
  const ev = E.events();
  for (let i = 0; i < ev.length; i += 3) {
    const k = ev[i], a = byId.get(ev[i + 1]);
    if (!a || !a._alive) continue;
    switch (k) {
      case 1: {
        const b = byId.get(ev[i + 2]);
        if (b && b._alive) {
          if (a._t.collisionExit) contacts.enter(a, b);
          fire(a, "onCollide", b);
        }
        break;
      }
      case 2: fire(a, "onAnimationEnd", a._t.animNames[ev[i + 2]]); break;
      case 3: a.destroy(); break;
      case 4: fire(a, "onArrived"); break;
      case 5: fire(a, "onLanded"); break;
      case 6: fire(a, "onJump"); break;
      case 7: contacts.leave(a, byId.get(ev[i + 2])); break;
    }
  }
}

// ---------------------------------------------------------------- UI components
const UI = createUI({
  Behavior, get E() { return E; },
  input, draw, audio, storage, game, spawn, fire, report, layerIndex, DEG,
  typeOf: (t) => typeOf(t),
  byId: (id) => byId.get(id),
  pointers: () => [...ptrs.values()],
  mouseCss: () => mouseState.css,
  hasMouse: () => lastPointerMouse,
  pressKey, releaseKey, holdInputAction,
  time: () => gameTime,
  sceneLoading: () => sceneLoading,
  templateBatch: () => templateBatch,
});
export const ui = UI.ui;
export { platform };

// ---------------------------------------------------------------- isometric helpers
const DIRS8 = ["E", "SE", "S", "SW", "W", "NW", "N", "NE"];
/**
 * Isometric math without a tilemap. Grid (gx, gy) -> screen: x = (gx - gy) * w/2, y = (gx + gy) * h/2.
 * With a tilemap prefer its own toCell / cellToWorld (they know where the map is).
 */
export const iso = {
  tileWidth: 64,
  tileHeight: 32,
  /** Grid point (or vector) -> screen/world offset. */
  toScreen(gx, gy, w = this.tileWidth, h = this.tileHeight) { return { x: (gx - gy) * w / 2, y: (gx + gy) * h / 2 }; },
  /** Screen/world offset -> fractional grid point. */
  toGrid(x, y, w = this.tileWidth, h = this.tileHeight) { const a = x / w, b = y / h; return { x: a + b, y: b - a }; },
  /** Direction of a screen-space vector as one of 8: "E", "SE", "S", "SW", "W", "NW", "N", "NE" (for picking walk animations). */
  dir8(dx, dy) { if (!dx && !dy) return null; return DIRS8[((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8]; },
  /** Same as dir8, as an index 0..7 starting from E clockwise. */
  dir8Index(dx, dy) { return ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8; },
  /** Opacity of walls / roofs while they cover an object with xray = true (0..1, default 0.35). */
  get fadeAlpha() { return E.xray_alpha(); },
  set fadeAlpha(v) { E.set_xray_alpha(v); },
};

// expose API globally so scripts need no imports
const api = { boot, spawn, wait, after, every, cooldown, tween, Ease, input, audio, camera, draw, storage, i18n, physics, game, platform, ui, random, randomInt, choose, chance, lerp, clamp, distance, angle, dirX, dirY, raycast, findPath, log, parseColor, Instance, GameObject, Sprite, Text, TiledBackground, Tilemap, Particles, Skeleton, Scene, Behavior, iso, on, once, emit, off };
Object.assign(globalThis, api);
globalThis.iskra = api;
