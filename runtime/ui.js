// UI components: ScrollView, Layout, Mask, Button, Slider, ProgressBar, Joystick, TextInput.
// They are script behaviors (components) built into the runtime: added to objects in the editor
// (Behaviors → Add → "UI: …") and available in scripts as this.scroll, this.button, …
// Built on engine features: per-instance clip rect, shape masks (stencil) and pointer tracking.
import { UI_COMPONENTS } from "./schema.js";

/**
 * H — runtime internals: { Behavior, E (getter), input, draw, audio, game, spawn, fire, report, layerIndex,
 *   pointers(), mouseCss(), pressKey(k), releaseKey(k), time() }
 */
export function createUI(H) {
  const { Behavior } = H;
  const containers = new Set();
  const scrolls = new Set();
  const tracking = new Map(); // pointer id -> Set(ScrollView) that saw the press
  const claims = new Map(); // pointer id -> ScrollView that is dragging with it
  const joysticks = new Set();
  const uiObjects = new WeakSet(); // instances that carry a UI component

  // ---------------------------------------------------------------- helpers
  const alive = (i) => i && i._alive;
  const sizeOf = (b) => ({ w: b.right - b.left, h: b.bottom - b.top });
  /** Logical parent for UI purposes: pin target, owner control (slider handle) or container. */
  const parentOf = (w) => w._pinParent || w._uiParent || (w._container && w._container.object) || null;
  /** Is w the object itself or (transitively) inside it? */
  function within(w, obj) {
    for (let k = 0; w && k < 24; k++, w = parentOf(w)) if (w === obj) return true;
    return false;
  }
  /** Scroll view that contains an instance (directly or through parents). */
  function scrollOf(w) {
    for (let k = 0; w && k < 24; k++, w = parentOf(w)) if (w._container && w._container instanceof ScrollView) return w._container;
    return null;
  }
  /** Snapshot of "how many drags happened" in the scroll views around an object; compare later with dragSince(). */
  function dragToken(w) { const sv = scrollOf(w); return sv ? sv._dragGen + (sv.isDragging ? 0.5 : 0) : 0; }
  /** Did a surrounding scroll view start dragging since the token was taken? */
  function dragSince(w, token) { const sv = scrollOf(w); return !!sv && (sv._dragGen + (sv.isDragging ? 0.5 : 0)) !== token; }
  /** Instances under a css point, top-most first (respects clip rects and masks). */
  const pickCss = (cx, cy) => { const out = []; for (const id of H.E.pick(cx, cy)) { const w = H.byId(id); if (w && w._alive) out.push(w); } return out; };
  /** Is `obj` (or something inside it) the first thing hit at the point? Objects without collision (texts) let the pointer through. */
  function hits(cx, cy, obj) {
    for (const w of pickCss(cx, cy)) {
      if (within(w, obj)) return true;
      if (w._t.hit) return false;
    }
    return false;
  }
  const toWorld = (cx, cy, layer) => { const s = H.E.css_to_screen(cx, cy); const r = H.E.screen_to_world(s[0], s[1], H.layerIndex(layer)); return { x: r[0], y: r[1] }; };
  const inRect = (p, b) => p.x >= b.left && p.x <= b.right && p.y >= b.top && p.y <= b.bottom;
  const sameRect = (a, b) => (!a && !b) || (a && b && a.left === b.left && a.top === b.top && a.right === b.right && a.bottom === b.bottom);
  const typeName = (t) => (typeof t === "string" ? t.trim() : t);
  function spawnPart(type, owner, at) {
    if (!type) return null;
    try { const p = H.spawn(type, at ? at.x : owner.x, at ? at.y : owner.y, { layer: owner.layer }); p._uiParent = owner; return p; }
    catch (e) { H.report(e, `${owner.type.name}: UI`); return null; }
  }
  /** Copy clip & mask of a control to its parts (handle, fill, knob). */
  function inheritClip(part, owner) {
    if (!alive(part)) return;
    const r = owner._clipEff || null;
    if (!sameRect(part._clipBase, r)) part._setClipBase(r);
    const m = owner._maskEff || null;
    if (part._maskBase !== m) part._setMaskBase(m);
  }
  /** Move an instance so its bounding box' top-left lands at (x, y). */
  function placeBox(inst, x, y) {
    const b = inst.bbox;
    inst.x += x - b.left;
    inst.y += y - b.top;
  }
  const params = (key) => Object.fromEntries(Object.entries(UI_COMPONENTS[key].params).map(([k, p]) => [k, p.def]));

  // ---------------------------------------------------------------- container base
  /** Holds child objects: they move with the container, get its clip/mask and are destroyed with it. */
  class Container extends Behavior {
    constructor() {
      super();
      this.items = [];
      this._last = null;
      this._dirty = true;
      containers.add(this);
      uiObjects.add(this.object);
    }
    /** Box of the container object (axis-aligned). */
    get rect() { return this.object.bbox; }
    /** Collect placed children from the scene or from this particular template copy. */
    _collect() {
      const batch = H.templateBatch();
      if (!this.collect || !(batch ? batch.has(this.object) : H.sceneLoading())) return;
      const me = this.object, b = this.rect, layer = me.layer;
      const area = (c) => { const r = c.rect; return (r.right - r.left) * (r.bottom - r.top); };
      const myArea = area(this);
      for (const w of batch || H.game.all()) {
        if (!alive(w) || w === me || w._container || w._pinParent || w._uiParent || w.layer !== layer || w.type.def.global) continue;
        if (!inRect(w, b)) continue;
        // never take a container that is as big as this one (it is rather our parent)
        if (w._comps && w._comps.some((c) => c instanceof Container && c !== this && area(c) >= myArea)) continue;
        // the smallest container that contains the object takes it (nested lists)
        let best = null;
        for (const c of containers) {
          if (batch && !batch.has(c.object)) continue;
          if (!c.collect || !alive(c.object) || c.object === w || c.object.layer !== layer || !inRect(w, c.rect)) continue;
          if (!best || area(c) < area(best)) best = c;
        }
        if (best === this) this.add(w);
      }
    }
    /** Add objects to the container. Returns the first one. */
    add(...insts) {
      for (const inst of insts.flat()) {
        if (!alive(inst) || inst === this.object || inst._container === this) continue;
        if (within(this.object, inst)) { console.warn(`${this.object.type.name}: нельзя добавить ${inst.type.name} — он сам содержит этот контейнер`); continue; }
        if (inst._container) inst._container.remove(inst);
        inst._container = this;
        this.items.push(inst);
        this._adopt(inst);
      }
      this._dirty = true;
      return insts.flat()[0];
    }
    /** Take an object out (it stays in the scene). */
    remove(inst) {
      const i = this.items.indexOf(inst);
      if (i < 0) return;
      this.items.splice(i, 1);
      inst._container = null;
      if (alive(inst)) { inst._setClipBase(null); inst._setMaskBase(null); }
      this._dirty = true;
    }
    /** Remove all objects (destroying them by default). */
    clear(destroy = true) {
      for (const it of this.items.slice()) { this.remove(it); if (destroy && alive(it)) it.destroy(); }
      this.items.length = 0;
      this._dirty = true;
    }
    /** Re-run layout and measure content (after changing item sizes). */
    refresh() { this._dirty = true; }
    get count() { return this.items.length; }
    _adopt(inst) { inst._setClipBase(this._childClip()); inst._setMaskBase(this._childMask()); }
    _childClip() { return this.object._clipEff || null; }
    _childMask() { return this.object._maskEff || null; }
    _prune() { if (this.items.some((i) => !i._alive)) this.items = this.items.filter((i) => i._alive); }
    /** Items follow the container when it moves. */
    _follow() {
      const o = this.object;
      if (this._last) {
        const dx = o.x - this._last.x, dy = o.y - this._last.y;
        if (dx || dy) for (const it of this.items) if (!it._virtual) { it.x += dx; it.y += dy; }
      }
      this._last = { x: o.x, y: o.y };
    }
    _syncClip() {
      const c = this._childClip(), m = this._childMask();
      if (sameRect(c, this._clipSent) && m === this._maskSent) return;
      this._clipSent = c; this._maskSent = m;
      for (const it of this.items) { it._setClipBase(c); it._setMaskBase(m); }
    }
    /** Arrange items (column / row / grid) inside rect r shifted by scroll (sx, sy). */
    _arrange(kind, r, sx = 0, sy = 0) {
      const pad = +this.padding || 0, gap = +this.spacing || 0, W = r.right - r.left, H_ = r.bottom - r.top;
      const al = this.align || "start";
      const pos = (free) => (al === "center" ? free / 2 : al === "end" ? free : 0);
      if (kind === "grid") {
        const cols = Math.max(1, Math.round(+this.columns || 1));
        let cw = 0, ch = 0;
        const boxes = this.items.map((it) => { const s = sizeOf(it.bbox); cw = Math.max(cw, s.w); ch = Math.max(ch, s.h); return s; });
        const gridW = cols * cw + (cols - 1) * gap;
        const x0 = r.left + pad + pos(W - 2 * pad - gridW);
        this.items.forEach((it, i) => {
          const s = boxes[i], c = i % cols, row = Math.floor(i / cols);
          placeBox(it, x0 + c * (cw + gap) + (cw - s.w) / 2 - sx, r.top + pad + row * (ch + gap) + (ch - s.h) / 2 - sy);
        });
        return;
      }
      let t = pad;
      for (const it of this.items) {
        const s = sizeOf(it.bbox);
        if (kind === "row") { placeBox(it, r.left + t - sx, r.top + pad + pos(H_ - 2 * pad - s.h) - sy); t += s.w + gap; }
        else { placeBox(it, r.left + pad + pos(W - 2 * pad - s.w) - sx, r.top + t - sy); t += s.h + gap; }
      }
    }
    onDestroy() {
      containers.delete(this);
      for (const it of this.items) if (alive(it)) it.destroy();
      this.items = [];
    }
  }

  // ---------------------------------------------------------------- Layout
  class Layout extends Container {
    static params = params("layout");
    onCreate() { this._collect(); }
    onUpdate() {
      this._prune();
      this._follow();
      this._syncClip();
      if (this._dirty) { this._dirty = false; this._arrange(this.layout, this.rect); this._last = { x: this.object.x, y: this.object.y }; }
    }
  }

  // ---------------------------------------------------------------- Mask group
  class MaskGroup extends Container {
    static params = params("maskgroup");
    onCreate() {
      if (this.hide) this.object.visible = false;
      this._collect();
    }
    _childMask() { return this.object; }
    onUpdate() { this._prune(); this._follow(); this._syncClip(); }
  }

  // ---------------------------------------------------------------- ScrollView
  const DRAG_THRESHOLD = 8; // logical px
  class ScrollView extends Container {
    static params = params("scroll");
    constructor() {
      super();
      this._sx = 0; this._sy = 0; // scroll offset
      this._ax = 0; this._ay = 0; // offset already applied to items
      this._vx = 0; this._vy = 0; // velocity
      this._content = { w: 0, h: 0 };
      this._ptr = null;
      this._anim = null;
      this._barT = 0;
      this._virt = null;
      this.isDragging = false;
      this._dragGen = 0; // increments every time a drag starts (clicks pressed before a drag are cancelled)
      scrolls.add(this);
    }
    onCreate() { this._collect(); this._measure(); }
    get _h() { return this.direction !== "vertical"; }
    get _v() { return this.direction !== "horizontal"; }
    _childClip() {
      const r = this.rect, c = this.object._clipEff;
      if (!c) return r;
      const out = { left: Math.max(r.left, c.left), top: Math.max(r.top, c.top), right: Math.min(r.right, c.right), bottom: Math.min(r.bottom, c.bottom) };
      if (out.right < out.left) out.right = out.left;
      if (out.bottom < out.top) out.bottom = out.top;
      return out;
    }
    // --- public state
    get scrollX() { return this._sx; } set scrollX(v) { this._anim = null; this._vx = 0; this._sx = this._clampX(+v || 0); }
    get scrollY() { return this._sy; } set scrollY(v) { this._anim = null; this._vy = 0; this._sy = this._clampY(+v || 0); }
    get contentWidth() { return this._content.w; }
    get contentHeight() { return this._content.h; }
    get maxScrollX() { return this._h ? Math.max(0, this._content.w - sizeOf(this.rect).w) : 0; }
    get maxScrollY() { return this._v ? Math.max(0, this._content.h - sizeOf(this.rect).h) : 0; }
    /** 0..1 how far it is scrolled (by the main axis). */
    get progress() { const m = this._v ? this.maxScrollY : this.maxScrollX; return m ? (this._v ? this._sy : this._sx) / m : 0; }
    /** Current page (paging mode) by the main axis. */
    get page() { const s = sizeOf(this.rect); return Math.round(this._v && !this._h ? this._sy / (s.h || 1) : this._sx / (s.w || 1)); }
    get pageCount() { const s = sizeOf(this.rect); return Math.max(1, Math.ceil(this._v && !this._h ? this._content.h / (s.h || 1) : this._content.w / (s.w || 1))); }
    _clampX(v) { return Math.max(0, Math.min(this.maxScrollX, v)); }
    _clampY(v) { return Math.max(0, Math.min(this.maxScrollY, v)); }
    /** Smoothly scroll to an offset. */
    scrollTo(x, y, sec = 0.3) {
      if (typeof x === "object" && x) { sec = y ?? 0.3; ({ x, y } = x); }
      const tx = this._clampX(x ?? this._sx), ty = this._clampY(y ?? this._sy);
      this._vx = this._vy = 0;
      if (sec <= 0) { this._sx = tx; this._sy = ty; this._anim = null; return; }
      this._anim = { fx: this._sx, fy: this._sy, tx, ty, t: 0, d: sec };
    }
    scrollToTop(sec = 0.3) { this.scrollTo(this._sx, 0, sec); }
    scrollToBottom(sec = 0.3) { this.scrollTo(this._sx, this.maxScrollY, sec); }
    /** Scroll so that an item (or virtual list index) becomes visible. */
    scrollToItem(item, sec = 0.3) {
      const r = this.rect, V = sizeOf(r), pad = +this.padding || 0;
      if (typeof item === "number" && this._virt) {
        const p = this._virtPos(item);
        return this.scrollTo(this._h && !this._v ? p.x - pad : this._sx, this._v ? p.y - pad : this._sy, sec);
      }
      if (!alive(item)) return;
      const b = item.bbox;
      const cx = b.left - r.left + this._sx, cy = b.top - r.top + this._sy, s = sizeOf(b);
      let x = this._sx, y = this._sy;
      if (cx < this._sx + pad) x = cx - pad; else if (cx + s.w > this._sx + V.w - pad) x = cx + s.w - V.w + pad;
      if (cy < this._sy + pad) y = cy - pad; else if (cy + s.h > this._sy + V.h - pad) y = cy + s.h - V.h + pad;
      this.scrollTo(x, y, sec);
    }
    goToPage(n, sec = 0.35) {
      const s = sizeOf(this.rect);
      if (this._v && !this._h) this.scrollTo(this._sx, n * s.h, sec); else this.scrollTo(n * s.w, this._sy, sec);
    }
    nextPage(sec) { this.goToPage(this.page + 1, sec); }
    prevPage(sec) { this.goToPage(this.page - 1, sec); }

    // --- virtual list
    /**
     * Virtual list: only visible rows exist, they are reused while scrolling.
     * list("Row", data, (row, item, index) => { … }, { size }) — data: array or count.
     */
    list(type, data, render, opts = {}) {
      this.clear(true);
      const def = H.typeOf(typeName(type)).def;
      const horiz = this._h && !this._v;
      this._virt = { type: typeName(type), data, render, rows: new Map(), free: [], size: opts.size ?? (horiz ? def.width : def.height) ?? 64, cross: horiz ? def.height : def.width, force: true };
      this._sx = this._sy = 0;
      this._dirty = true;
      return this;
    }
    /** Replace the data of the virtual list (keeps the scroll position). */
    setData(data) { if (!this._virt) return; this._virt.data = data; this._virt.force = true; this._dirty = true; }
    /** Visible rows of the virtual list: [{ row, index }] */
    get rows() { return this._virt ? [...this._virt.rows].map(([index, row]) => ({ row, index })) : []; }
    get _vcount() { const d = this._virt.data; return Array.isArray(d) ? d.length : Math.max(0, d | 0); }
    _virtPos(i) {
      const v = this._virt, pad = +this.padding || 0, gap = +this.spacing || 0, step = v.size + gap;
      const cols = this.layout === "grid" ? Math.max(1, Math.round(+this.columns || 1)) : 1;
      const horiz = this._h && !this._v;
      const line = Math.floor(i / cols), k = i % cols;
      const crossStep = (v.cross || 0) + gap;
      return horiz ? { x: pad + line * step, y: pad + k * crossStep } : { x: pad + k * crossStep, y: pad + line * step };
    }
    _virtUpdate() {
      const v = this._virt, r = this.rect, V = sizeOf(r), n = this._vcount;
      const pad = +this.padding || 0, gap = +this.spacing || 0, step = v.size + gap;
      const cols = this.layout === "grid" ? Math.max(1, Math.round(+this.columns || 1)) : 1;
      const horiz = this._h && !this._v;
      const off = horiz ? this._sx : this._sy, len = horiz ? V.w : V.h;
      const lines = Math.ceil(n / cols);
      this._content = horiz ? { w: pad * 2 + lines * step - gap, h: V.h } : { w: V.w, h: pad * 2 + lines * step - gap };
      const first = Math.max(0, Math.floor((off - pad) / step) * cols);
      const last = Math.min(n - 1, (Math.floor((off + len - pad) / step) + 1) * cols - 1);
      for (const [i, row] of v.rows) {
        if (!row._alive) { v.rows.delete(i); continue; }
        if (i < first || i > last || v.force) { v.rows.delete(i); row.visible = false; v.free.push(row); }
      }
      v.force = false;
      const data = v.data;
      for (let i = first; i <= last; i++) {
        let row = v.rows.get(i);
        if (!row) {
          while (v.free.length && !(row = v.free.pop())._alive) row = null;
          if (!row) {
            row = H.spawn(v.type, r.left, r.top, { layer: this.object.layer });
            row._virtual = true;
            this.add(row);
          }
          row.visible = true;
          v.rows.set(i, row);
          try { v.render(row, Array.isArray(data) ? data[i] : i, i); } catch (e) { H.report(e, "scroll.list"); }
        }
        const p = this._virtPos(i), s = sizeOf(row.bbox);
        const al = this.align || "start", free = horiz ? V.h - 2 * pad - s.h : V.w - 2 * pad - s.w;
        const shift = cols > 1 ? 0 : al === "center" ? free / 2 : al === "end" ? free : 0;
        placeBox(row, r.left + p.x - this._sx + (horiz ? 0 : shift), r.top + p.y - this._sy + (horiz ? shift : 0));
      }
      // parked rows: hidden and moved out of the view (pinned labels follow and get clipped away)
      for (const row of v.free) if (row._alive && row.visible !== false) { row.visible = false; placeBox(row, r.left, r.top - 1e5); }
    }

    // --- measuring & layout
    _measure() {
      const r = this.rect, pad = +this.padding || 0;
      let w = 0, h = 0;
      for (const it of this.items) {
        if (!it.visible && it._virtual) continue;
        const b = it.bbox;
        w = Math.max(w, b.right - r.left + this._ax);
        h = Math.max(h, b.bottom - r.top + this._ay);
      }
      this._content = { w: w + pad, h: h + pad };
    }

    // --- input
    _input(dt) {
      const o = this.object, r = this.rect, layer = o.layer;
      const viewClip = this._childClip();
      for (const p of H.pointers()) {
        if (p.pressed && !this._ptr) {
          const w = toWorld(p.cx, p.cy, layer);
          if (inRect(w, viewClip) && (hits(p.cx, p.cy, o) || pickCss(p.cx, p.cy).every((x) => !x._t.hit || within(x, o)))) {
            this._ptr = { id: p.id, start: w, s0: { x: this._sx, y: this._sy }, last: w, lt: H.time() };
            this._anim = null;
            this._vx = this._vy = 0;
            if (!tracking.has(p.id)) tracking.set(p.id, new Set());
            tracking.get(p.id).add(this);
          }
        }
        if (!this._ptr || this._ptr.id !== p.id) continue;
        const P = this._ptr, w = toWorld(p.cx, p.cy, layer);
        const dx = w.x - P.start.x, dy = w.y - P.start.y;
        if (!this.isDragging && p.down) {
          const ax = this._h ? Math.abs(dx) : 0, ay = this._v ? Math.abs(dy) : 0;
          if (Math.max(ax, ay) > DRAG_THRESHOLD) {
            const owner = claims.get(p.id);
            // a smaller (inner) scroll view that moves along this axis wins
            const inner = [...(tracking.get(p.id) || [])].find((s) => s !== this && s._ptr && within(s.object, o) && (ax > ay ? s._h : s._v));
            if (owner && owner !== this) { this._ptr = null; continue; }
            if (!inner && (ax > ay ? this._h : this._v) || (!inner && this.direction === "both")) {
              claims.set(p.id, this);
              this.isDragging = true;
              this._dragGen++;
              P.start = w; P.s0 = { x: this._sx, y: this._sy };
            }
          }
        }
        if (this.isDragging) {
          const ddx = w.x - P.start.x, ddy = w.y - P.start.y;
          const rub = (v, max) => (!this.elastic ? Math.max(0, Math.min(max, v)) : v < 0 ? v * 0.4 : v > max ? max + (v - max) * 0.4 : v);
          const nx = this._h ? rub(P.s0.x - ddx, this.maxScrollX) : this._sx;
          const ny = this._v ? rub(P.s0.y - ddy, this.maxScrollY) : this._sy;
          if (dt > 0) { const k = Math.min(1, dt * 18); this._vx += ((nx - this._sx) / dt - this._vx) * k; this._vy += ((ny - this._sy) / dt - this._vy) * k; }
          this._sx = nx; this._sy = ny;
          this._barT = 1.2;
        }
        if (p.released || !p.down) {
          if (this.isDragging && !this.inertia) this._vx = this._vy = 0;
          if (this.isDragging && this.paging) this._snapPage();
          this.isDragging = false;
          this._ptr = null;
          if (claims.get(p.id) === this) claims.delete(p.id);
          tracking.get(p.id)?.delete(this);
          if (tracking.get(p.id)?.size === 0) tracking.delete(p.id);
        }
      }
      if (this._ptr && !H.pointers().some((p) => p.id === this._ptr.id)) { this._ptr = null; this.isDragging = false; }
      // mouse wheel
      const wheel = H.input.mouse.wheel;
      if (wheel && !this.isDragging) {
        const mc = H.mouseCss(), w = toWorld(mc.x, mc.y, layer);
        if (inRect(w, viewClip) && pickCss(mc.x, mc.y).every((x) => !x._t.hit || within(x, o) || !scrollOf(x) || scrollOf(x) === this || within(this.object, x))) {
          const inner = [...scrolls].find((s) => s !== this && alive(s.object) && within(s.object, o) && inRect(toWorld(mc.x, mc.y, s.object.layer), s._childClip()));
          if (!inner) {
            const d = wheel * (+this.wheelSpeed || 80);
            const base = this._anim ? { x: this._anim.tx, y: this._anim.ty } : { x: this._sx, y: this._sy };
            if (this.paging) { if (wheel > 0) this.nextPage(); else this.prevPage(); }
            else if (this._v) this.scrollTo(base.x, base.y + d, 0.15); else this.scrollTo(base.x + d, base.y, 0.15);
            this._barT = 1.2;
          }
        }
      }
    }
    _snapPage() {
      const s = sizeOf(this.rect), vert = this._v && !this._h;
      const size = vert ? s.h : s.w, cur = vert ? this._sy : this._sx, v = vert ? this._vy : this._vx;
      const start = Math.round((vert ? this._ptr.s0.y : this._ptr.s0.x) / (size || 1));
      let page = Math.round(cur / (size || 1));
      if (Math.abs(v) > 300) page = start + Math.sign(v);
      page = Math.max(0, Math.min(this.pageCount - 1, page));
      this.goToPage(page, 0.3);
    }
    _physics(dt) {
      if (this._anim) {
        const a = this._anim;
        a.t += dt;
        const k = Math.min(1, a.t / a.d), e = 1 - Math.pow(1 - k, 3);
        this._sx = a.fx + (a.tx - a.fx) * e; this._sy = a.fy + (a.ty - a.fy) * e;
        if (k >= 1) this._anim = null;
        this._barT = Math.max(this._barT, 0.6);
        return;
      }
      if (this.isDragging) return;
      const step = (s, v, max) => {
        if (this.inertia) { s += v * dt; v *= Math.pow(0.04, dt); if (Math.abs(v) < 8) v = 0; }
        if (s < 0 || s > max) {
          const edge = s < 0 ? 0 : max;
          if (this.elastic) { v *= Math.pow(0.0001, dt); s += (edge - s) * Math.min(1, dt * 12); if (Math.abs(edge - s) < 0.5) { s = edge; v = 0; } }
          else { s = edge; v = 0; }
        }
        return [s, v];
      };
      if (this._h) [this._sx, this._vx] = step(this._sx, this._vx, this.maxScrollX); else { this._sx = 0; this._vx = 0; }
      if (this._v) [this._sy, this._vy] = step(this._sy, this._vy, this.maxScrollY); else { this._sy = 0; this._vy = 0; }
      if (this._vx || this._vy) this._barT = 1.2;
    }
    _drawBar(dt) {
      this._barT = Math.max(0, this._barT - dt);
      if (!this.scrollbar || this._barT <= 0) return;
      const r = this.rect, V = sizeOf(r), a = Math.min(1, this._barT / 0.4) * 0.5, col = this.scrollbarColor || "#ffffff", o = { layer: this.object.layer, alpha: a };
      if (this._v && this.maxScrollY > 0) {
        const len = Math.max(24, V.h * V.h / this._content.h), k = Math.max(0, Math.min(1, this._sy / this.maxScrollY));
        H.draw.rect(r.right - 6, r.top + 2 + (V.h - 4 - len) * k, 4, len, col, o);
      }
      if (this._h && this.maxScrollX > 0) {
        const len = Math.max(24, V.w * V.w / this._content.w), k = Math.max(0, Math.min(1, this._sx / this.maxScrollX));
        H.draw.rect(r.left + 2 + (V.w - 4 - len) * k, r.bottom - 6, len, 4, col, o);
      }
    }
    onUpdate(dt) {
      this._prune();
      this._follow();
      if (this._dirty && !this._virt) {
        this._dirty = false;
        if (this.layout && this.layout !== "none") this._arrange(this.layout, this.rect, this._ax, this._ay);
        this._measure();
      }
      this._input(dt);
      this._physics(dt);
      if (this._virt) this._virtUpdate();
      else {
        const dx = this._sx - this._ax, dy = this._sy - this._ay;
        if (dx || dy) for (const it of this.items) { it.x -= dx; it.y -= dy; }
      }
      const moved = this._sx !== this._ax || this._sy !== this._ay;
      this._ax = this._sx; this._ay = this._sy;
      if (moved) this.emit("scroll", this._sx, this._sy);
      this._syncClip();
      this._drawBar(dt);
    }
    onDestroy() { scrolls.delete(this); super.onDestroy(); }
  }

  // ---------------------------------------------------------------- Button
  class Button extends Behavior {
    static params = params("button");
    constructor() { super(); this._ptr = null; this._k = 1; this.isDown = false; this.isHover = false; this.checked = false; this._enabled = true; uiObjects.add(this.object); }
    onCreate() {
      const o = this.object;
      this._w = o.width; this._h = o.height; this._color = o.color;
      this._anims = new Set(o.type.animNames);
      this._state = "";
      if (this.clickAction === "toggleMute") this._syncMute();
    }
    _syncMute() {
      this._shownMute = H.audio.muted;
      this.checked = this._shownMute;
      if (this.object.type.kind === "text") this.object.text = this.checked ? this.soundOffText : this.soundOnText;
    }
    get enabled() { return this._enabled; }
    set enabled(v) { this._enabled = !!v; this.object._uiDisabled = !v; if (!v) this._cancel(); }
    /** Change the size the press animation scales from (after resizing the button). */
    resize(w, h) { this._w = w; this._h = h; }
    _cancel() {
      if (this._ptr?.key) H.releaseKey(this._ptr.key);
      if (this._ptr?.action) H.holdInputAction(this._ptr.action, this, false);
      this._ptr = null; this.isDown = false;
    }
    _click() {
      if (this.sound) H.audio.play(this.sound);
      if (this.clickAction === "toggleMute") {
        H.audio.muted = !H.audio.muted;
        H.storage.save("ui.muted", H.audio.muted);
        this._syncMute();
        this.emit("change", this.checked);
      } else if (this.toggle) { this.checked = !this.checked; this.emit("change", this.checked); }
      if (this.clickAction === "gotoScene") {
        const scene = this.object.buttonTargetScene || this.targetScene;
        if (scene) {
          try { H.game.goto(scene); }
          catch (error) { H.report(error, this.object.type.name + ".button"); }
        }
      }
      H.fire(this.object, "onClick");
      this.emit("click");
    }
    onUpdate(dt) {
      const o = this.object;
      let over = false;
      if (this.clickAction === "toggleMute" && this._shownMute !== H.audio.muted) this._syncMute();
      for (const p of H.pointers()) {
        if (p.pressed && !this._ptr && this._enabled && o.visible && hits(p.cx, p.cy, o)) {
          this._ptr = { id: p.id, tok: dragToken(o), key: this.key, action: this.inputAction };
          this.isDown = true;
          if (this.key) H.pressKey(this.key);
          if (this.inputAction) H.holdInputAction(this.inputAction, this, true);
          this.emit("down");
        }
        if (!this._ptr || this._ptr.id !== p.id) continue;
        const inside = hits(p.cx, p.cy, o);
        const controlsInput = !!(this._ptr.key || this._ptr.action);
        if (!controlsInput && dragSince(o, this._ptr.tok)) { this._cancel(); continue; }
        this.isDown = controlsInput || inside;
        if (p.released || !p.down) {
          const ok = !p.cancelled && (this.clickAction ? inside && !dragSince(o, this._ptr.tok) : controlsInput || inside);
          this._cancel();
          this.emit("up");
          if (ok && this._enabled) this._click();
        }
      }
      if (this._ptr && !H.pointers().some((p) => p.id === this._ptr.id)) this._cancel();
      if (H.hasMouse()) { const m = H.mouseCss(); over = this._enabled && o.visible && hits(m.x, m.y, o); }
      this.isHover = over;
      // visuals
      const target = !this._enabled ? 1 : this.isDown ? +this.pressScale || 1 : over ? +this.hoverScale || 1 : 1;
      if (this._k !== target || this._kSet !== target) {
        this._k += (target - this._k) * Math.min(1, dt * 22 || 1);
        if (Math.abs(this._k - target) < 0.002) { this._k = target; this._kSet = target; }
        if (this._w) { o.width = this._w * this._k; o.height = this._h * this._k; }
      }
      // tint and opacity only change on transitions, so scripts can still animate them
      const down = this.isDown && !!this.pressedColor;
      if (down !== this._tinted) { if (down) { this._color = o.color; o.color = this.pressedColor; } else if (this._tinted !== undefined) o.color = this._color; this._tinted = down; }
      if (!this._enabled !== !!this._dimmed) { if (!this._enabled) { this._op = o.opacity; o.opacity = +this.disabledOpacity; } else o.opacity = this._op ?? 1; this._dimmed = !this._enabled; }
      const checked = this.checked && (this.toggle || this.clickAction === "toggleMute");
      const st = !this._enabled ? "disabled" : checked ? (this.isDown ? "pressed" : "checked") : this.isDown ? "pressed" : over ? "hover" : "normal";
      if (st !== this._state) {
        this._state = st;
        const anim = this._anims.has(st) ? st : st === "checked" && this._anims.has("pressed") ? "pressed" : this._anims.has("normal") ? "normal" : null;
        if (anim) o.play(anim);
      }
    }
    onDestroy() { this._cancel(); }
  }

  // ---------------------------------------------------------------- Slider
  class Slider extends Behavior {
    static params = params("slider");
    constructor() { super(); this._ptr = null; this.isDragging = false; uiObjects.add(this.object); }
    onCreate() {
      const o = this.object;
      this.fillObject = spawnPart(this.fill, o);
      this.handleObject = spawnPart(this.handle, o);
      if (this.fillObject) { const b = o.bbox; this.fillObject.width = b.right - b.left; this.fillObject.height = b.bottom - b.top; }
      this.value = this._snap(this.value);
      this._place();
    }
    get t() { const span = this.max - this.min; return span ? (this.value - this.min) / span : 0; }
    set t(k) { this.value = this._snap(this.min + Math.max(0, Math.min(1, k)) * (this.max - this.min)); }
    _snap(v) {
      v = Math.max(Math.min(this.min, this.max), Math.min(Math.max(this.min, this.max), +v || 0));
      if (this.step > 0) v = this.min + Math.round((v - this.min) / this.step) * this.step;
      return +v.toFixed(6);
    }
    /** Set the value from code (emits "change" if it differs). */
    set(v) { const n = this._snap(v); if (n !== this.value) { this.value = n; this.emit("change", n); } }
    _place() {
      const o = this.object, b = o.bbox, t = this.t;
      if (this.fillObject && this.fillObject._alive) {
        placeBox(this.fillObject, b.left, b.top);
        const f = this.fillObject.bbox;
        this.fillObject.clip = this.vertical ? { left: f.left, top: f.bottom - (f.bottom - f.top) * t, right: f.right, bottom: f.bottom } : { left: f.left, top: f.top, right: f.left + (f.right - f.left) * t, bottom: f.bottom };
        inheritClip(this.fillObject, o);
      }
      if (this.handleObject && this.handleObject._alive) {
        const h = this.handleObject, hb = h.bbox, hs = sizeOf(hb);
        const cx = this.vertical ? (b.left + b.right) / 2 : b.left + (b.right - b.left) * t;
        const cy = this.vertical ? b.bottom - (b.bottom - b.top) * t : (b.top + b.bottom) / 2;
        placeBox(h, cx - hs.w / 2, cy - hs.h / 2);
        inheritClip(h, o);
      }
    }
    onUpdate() {
      const o = this.object;
      for (const p of H.pointers()) {
        if (p.pressed && !this._ptr && !o._uiDisabled && o.visible && hits(p.cx, p.cy, o)) { this._ptr = { id: p.id, tok: dragToken(o) }; }
        if (!this._ptr || this._ptr.id !== p.id) continue;
        if (dragSince(o, this._ptr.tok)) { this._ptr = null; this.isDragging = false; continue; }
        this.isDragging = true;
        const w = toWorld(p.cx, p.cy, o.layer), b = o.bbox;
        const k = this.vertical ? (b.bottom - w.y) / (b.bottom - b.top || 1) : (w.x - b.left) / (b.right - b.left || 1);
        const before = this.value;
        this.t = k;
        if (this.value !== before) this.emit("change", this.value);
        if (p.released || !p.down) { this._ptr = null; this.isDragging = false; this.emit("release", this.value); }
      }
      if (this._ptr && !H.pointers().some((p) => p.id === this._ptr.id)) { this._ptr = null; this.isDragging = false; }
      this._place();
    }
    onDestroy() { for (const p of [this.fillObject, this.handleObject]) if (alive(p)) p.destroy(); }
  }

  // ---------------------------------------------------------------- Progress bar
  class ProgressBar extends Behavior {
    static params = params("progress");
    constructor() { super(); this._shown = null; uiObjects.add(this.object); }
    /** 0..1 */
    get ratio() { return this.max ? Math.max(0, Math.min(1, this.value / this.max)) : 0; }
    /** What is currently displayed (animated toward ratio). */
    get shown() { return this._shown ?? this.ratio; }
    onUpdate(dt) {
      const target = this.ratio;
      if (this._shown === null || !(this.smooth > 0)) this._shown = target;
      else { this._shown += (target - this._shown) * Math.min(1, dt / this.smooth * 4); if (Math.abs(this._shown - target) < 0.0005) this._shown = target; }
      const o = this.object, ang = o.angle;
      if (ang) o.angle = 0;
      const b = o.bbox, k = this._shown, W = b.right - b.left, Hh = b.bottom - b.top;
      if (ang) o.angle = ang;
      const r = this.direction === "left" ? { left: b.right - W * k, top: b.top, right: b.right, bottom: b.bottom }
        : this.direction === "up" ? { left: b.left, top: b.bottom - Hh * k, right: b.right, bottom: b.bottom }
        : this.direction === "down" ? { left: b.left, top: b.top, right: b.right, bottom: b.top + Hh * k }
        : { left: b.left, top: b.top, right: b.left + W * k, bottom: b.bottom };
      if (!sameRect(r, o._clipOwn)) o.clip = r;
    }
  }

  // ---------------------------------------------------------------- Joystick
  const isTouchDevice = () => (navigator.maxTouchPoints || 0) > 0 || "ontouchstart" in globalThis;
  class Joystick extends Behavior {
    static params = params("joystick");
    constructor() { super(); this.x = 0; this.y = 0; this._ptr = null; joysticks.add(this); uiObjects.add(this.object); }
    onCreate() {
      const o = this.object;
      this._home = { x: o.x, y: o.y };
      this.knobObject = spawnPart(this.knob, o);
      this._off = !!this.mobileOnly && !isTouchDevice();
      if (this._off) { o.visible = false; if (this.knobObject) this.knobObject.visible = false; }
      if (this.floating && !this._off) o.opacity = o.opacity * 0.5;
      this._baseOpacity = o.opacity;
    }
    get active() { return !!this._ptr; }
    /** Direction in degrees (0 = right, 90 = down). */
    get angle() { return Math.atan2(this.y, this.x) / H.DEG; }
    /** 0..1 how far the stick is pushed. */
    get strength() { return Math.min(1, Math.hypot(this.x, this.y)); }
    get _radius() { return +this.radius > 0 ? +this.radius : this.object.width / 2; }
    _inZone(p) {
      const s = H.E.css_to_screen(p.cx, p.cy), half = H.game.width / 2;
      return this.zone === "right" ? s[0] >= half : this.zone === "all" ? true : s[0] < half;
    }
    onUpdate() {
      if (this._off) return;
      const o = this.object;
      for (const p of H.pointers()) {
        if (p.pressed && !this._ptr && o._alive) {
          const free = !pickCss(p.cx, p.cy).some((w) => w._t.hit && uiObjects.has(w) && w !== o && !within(w, o));
          if (this.floating ? this._inZone(p) && free : hits(p.cx, p.cy, o)) {
            this._ptr = { id: p.id };
            if (this.floating) { const w = toWorld(p.cx, p.cy, o.layer); o.x = w.x; o.y = w.y; o.opacity = 1; }
            this.emit("start");
          }
        }
        if (!this._ptr || this._ptr.id !== p.id) continue;
        const w = toWorld(p.cx, p.cy, o.layer), R = this._radius;
        let dx = (w.x - o.x) / R, dy = (w.y - o.y) / R;
        const d = Math.hypot(dx, dy);
        if (d > 1) { dx /= d; dy /= d; }
        const dz = +this.deadZone || 0;
        if (d < dz) { dx = 0; dy = 0; }
        this.x = dx; this.y = dy;
        if (p.released || !p.down) this._release();
      }
      if (this._ptr && !H.pointers().some((p) => p.id === this._ptr.id)) this._release();
      if (this.knobObject && this.knobObject._alive) {
        const R = this._radius;
        this.knobObject.x = o.x + this.x * R;
        this.knobObject.y = o.y + this.y * R;
        inheritClip(this.knobObject, o);
      }
    }
    _release() {
      this._ptr = null; this.x = 0; this.y = 0;
      if (this.floating) { this.object.x = this._home.x; this.object.y = this._home.y; this.object.opacity = this._baseOpacity; }
      this.emit("end");
    }
    onDestroy() { joysticks.delete(this); if (alive(this.knobObject)) this.knobObject.destroy(); }
  }

  // ---------------------------------------------------------------- Text input
  let activeInput = null;
  const textInputs = new Set();
  let pendingFocus = null; // { input, id } — focus on pointerup inside the DOM event (mobile keyboards need a user gesture)
  class TextInput extends Behavior {
    static params = params("textinput");
    constructor() { super(); this._ptr = null; this._el = null; uiObjects.add(this.object); textInputs.add(this); }
    onCreate() {
      const o = this.object;
      this._value = o.text === this.placeholder ? "" : String(o.text ?? "");
      this._color = o.textColor;
      this._show();
    }
    /** Current text (without the placeholder). */
    get value() { return this._value; }
    set value(v) { this._value = String(v ?? ""); if (this._el) this._el.value = this._value; this._show(); }
    get focused() { return !!this._el; }
    _show() {
      const o = this.object;
      if (!o._alive) return;
      const empty = !this._value;
      // while editing the DOM field draws the text; the object stays opaque so it can still be tapped
      o.text = this._el ? "" : empty ? this.placeholder || "" : this.type === "password" ? "•".repeat(this._value.length) : this._value;
      o.opacity = !this._el && empty ? 0.5 : 1;
    }
    /** Open the keyboard / start editing. */
    focus() {
      if (this._el) return;
      if (activeInput && activeInput !== this) activeInput.blur();
      activeInput = this;
      const o = this.object, el = document.createElement("input");
      el.type = this.type === "number" ? "number" : this.type === "password" ? "password" : "text";
      if (this.maxLength > 0) el.maxLength = this.maxLength;
      el.value = this._value;
      el.placeholder = this.placeholder || "";
      el.autocomplete = "off";
      el.spellcheck = false;
      this._el = el;
      this._layoutEl();
      el.addEventListener("input", () => { this._value = el.value; this.emit("input", el.value); });
      el.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") { this.emit("submit", this._value); this.blur(); } else if (e.key === "Escape") this.blur(); });
      el.addEventListener("blur", () => this.blur());
      document.body.append(el);
      this._show();
      // focus must happen inside the user gesture for mobile keyboards; pointerup handler calls us synchronously when possible
      el.focus();
      void o;
    }
    blur() {
      const el = this._el;
      if (!el) return;
      this._el = null;
      if (activeInput === this) activeInput = null;
      this._value = el.value;
      el.remove();
      this._show();
      this.emit("change", this._value);
      document.querySelector("canvas")?.focus();
    }
    _layoutEl() {
      const el = this._el, o = this.object;
      if (!el || !o._alive) return;
      const b = o.bbox, li = H.layerIndex(o.layer);
      const a = H.E.world_to_screen(b.left, b.top, li), c = H.E.world_to_screen(b.right, b.bottom, li);
      const p0 = H.E.screen_to_css(a[0], a[1]), p1 = H.E.screen_to_css(c[0], c[1]);
      const cr = document.querySelector("canvas").getBoundingClientRect();
      const k = (p1[0] - p0[0]) / Math.max(1, b.right - b.left);
      el.style.cssText = `position:fixed;z-index:50;left:${cr.left + p0[0]}px;top:${cr.top + p0[1]}px;width:${p1[0] - p0[0]}px;height:${p1[1] - p0[1]}px;` +
        `box-sizing:border-box;margin:0;padding:0 2px;border:0;outline:none;background:transparent;color:${this._color};` +
        `font:${o.italic ? "italic " : ""}${o.bold ? "bold " : ""}${Math.max(8, o.fontSize * k)}px ${o.font};text-align:${o.align};caret-color:${this._color}`;
    }
    onUpdate() {
      const o = this.object;
      if (this._el) this._layoutEl();
      for (const p of H.pointers()) {
        if (!p.pressed) continue;
        const hit = o.visible && hits(p.cx, p.cy, o);
        if (hit && !this._el) pendingFocus = { input: this, id: p.id, tok: dragToken(o) };
        else if (!hit && this._el) this.blur();
      }
    }
    onDestroy() { textInputs.delete(this); if (this._el) { this._el.remove(); this._el = null; } if (activeInput === this) activeInput = null; }
  }

  /** Called from the DOM pointerup handler (inside the user gesture). fresh: pressed and released between two frames. */
  function pointerUp(id, cx, cy, fresh) {
    const pf = pendingFocus;
    if (pf && pf.id === id) {
      pendingFocus = null;
      const o = pf.input.object;
      if (o._alive && hits(cx, cy, o) && !dragSince(o, pf.tok)) pf.input.focus();
      return;
    }
    // a very quick tap: no frame saw the press, find the field under the finger now
    if (fresh) for (const t of textInputs) if (t.object._alive && t.object.visible && !t._el && hits(cx, cy, t.object)) { t.focus(); return; }
  }

  // ---------------------------------------------------------------- public helpers
  const ui = {
    /** Is the pointer (mouse or any finger) over a UI control? Use it to ignore game input on UI taps. */
    isPointerOverUI() {
      const pts = H.pointers().map((p) => [p.cx, p.cy]);
      if (H.hasMouse()) { const m = H.mouseCss(); pts.push([m.x, m.y]); }
      for (const [x, y] of pts) for (const w of pickCss(x, y)) { for (let v = w, k = 0; v && k < 24; k++, v = parentOf(v)) if (uiObjects.has(v)) return true; if (w._t.hit) break; }
      return false;
    },
    /** Scroll view that contains the object (or null). */
    scrollOf,
    /** Is a text field being edited (keyboard input goes to it). */
    get typing() { return !!activeInput; },
  };

  /** Joystick contribution to arrow controls: { x, y } or null. */
  function joystickAxes() {
    let x = 0, y = 0, any = false;
    for (const j of joysticks) if (j.controls && j._ptr && j.object._alive) { x += j.x; y += j.y; any = true; }
    return any ? { x: Math.max(-1, Math.min(1, x)), y: Math.max(-1, Math.min(1, y)) } : null;
  }

  return {
    ui,
    classes: { scroll: ScrollView, layout: Layout, maskgroup: MaskGroup, button: Button, slider: Slider, progress: ProgressBar, joystick: Joystick, textinput: TextInput },
    scrollOf,
    dragToken,
    dragSince,
    joystickAxes,
    pointerUp,
    uiObjects,
    /** Forget pointers that no longer exist. */
    endFrame(liveIds) {
      for (const id of [...tracking.keys()]) if (!liveIds.has(id)) tracking.delete(id);
      for (const id of [...claims.keys()]) if (!liveIds.has(id)) claims.delete(id);
    },
    reset() {
      tracking.clear(); claims.clear(); pendingFocus = null;
      for (const set of [containers, scrolls, joysticks, textInputs]) for (const c of set) if (!c.object._alive) set.delete(c);
    },
  };
}
