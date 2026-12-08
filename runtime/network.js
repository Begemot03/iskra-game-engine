// Scene bindings are local to a scene. Session state and event listeners live until leave().
import { Client } from "./colyseus-sdk.js";

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const encoder = new TextEncoder();
const defaultFields = ["x", "y", "angle"];
const visual = new Set([...defaultFields, "color", "width", "height", "opacity", "visible", "flipX", "flipY", "text", "textColor", "frame"]);
const keyPattern = /^[\w./:-]{1,128}$/;
function checkKey(key) {
  if (typeof key !== "string" || !keyPattern.test(key) || (key in Object.prototype || key === "prototype")) throw new Error("Недопустимый ключ комнаты");
  return key;
}
function entityKey(collection, id) {
  if (!collection || collection.includes("/") || !id || id.includes("/")) throw new Error("Укажите коллекцию и ID без /");
  return checkKey(collection + "/" + id);
}
function fieldsFor(type, fields) {
  for (const field of fields) {
    if (!visual.has(field) && (!Object.hasOwn(type.def.vars || {}, field) || field.startsWith("_") || field in Object.prototype))
      throw new Error("Поле объекта недоступно для синхронизации: " + field);
  }
  return [...fields];
}

// Transport stays live in a paused preview. Apply incoming game data on the next
// single step or resume. Consecutive world snapshots supersede each other.
export function createPreviewNetwork() {
  let paused = false;
  const pending = [];
  function flush() {
    for (const entry of pending.splice(0)) entry.apply();
  }
  return {
    get paused() { return paused; },
    pause() { paused = true; },
    flush,
    resume() { paused = false; flush(); },
    defer(apply, snapshotOf) {
      const last = pending[pending.length - 1];
      if (snapshotOf && last?.snapshotOf === snapshotOf) last.apply = apply;
      else pending.push({ apply, snapshotOf });
    },
  };
}

export function createNetwork(settings, endpoint, engine) {
  let active = null, opening = false;
  async function connect(method, arg) {
    if (active || opening) throw new Error("Сначала выйдите из текущей комнаты");
    opening = true;
    try {
      const url = await endpoint();
      if (!url) throw new Error("Укажите адрес сервера в настройках проекта");
      const client = new Client(url);
      const raw = await client[method](arg);
      const room = new Session(client, engine, () => { active = null; });
      active = room;
      try { await room.attach(raw); } catch (error) { room.leave(); throw error; }
      return room;
    } finally { opening = false; }
  }
  const net = {
    lobby: () => chooseRoom(net),
    get room() { return active; },
    mode: settings.networkMode,
    create: () => connect("create", "game"),
    join: code => connect("joinById", code.trim()),
    match: () => connect("joinOrCreate", "game"),
    tick: dt => active?.tick(dt),
    clearScene: () => active?.clearScene(),
  };
  return net;
}

class Session {
  constructor(client, engine, closed) {
    Object.assign(this, { client, engine, closed, status: "connecting", isHost: false, players: [], state: Object.create(null) });
    this.events = new Map();
    this.published = new Map();
    this.bindings = new Set();
    this.pending = new Map();
    this.encoded = new Map();
    this.authority = new Map();
    this.initialMessages = [];
    this.elapsed = 0;
  }

  on(event, fn) {
    return this.addListener(event, fn);
  }
  onCommand(name, fn) {
    checkKey(name);
    return this.on("command", (id, command, data) => {
      if (command === name) fn(id, data);
    });
  }
  onMessage(name, fn) {
    if (typeof name !== "string") throw new Error("Имя сообщения должно быть строкой");
    return this.addListener("message", (message, data) => {
      if (message === name) fn(data);
    }, name);
  }
  addListener(event, fn, messageName) {
    if (!this.events.has(event)) this.events.set(event, new Set());
    const listeners = this.events.get(event);
    listeners.add(fn);
    if (event === "message" && this.initialMessages.length) {
      const messages = this.initialMessages;
      this.initialMessages = messageName === undefined ? [] : messages.filter(msg => msg.name !== messageName);
      for (const msg of messages) {
        if (this.status === "closed") break;
        if (messageName === undefined || msg.name === messageName) this.notify(event, fn, msg.name, msg.data);
      }
    }
    return () => listeners.delete(fn);
  }
  emit(event, ...args) {
    for (const fn of this.events.get(event) || []) this.notify(event, fn, ...args);
  }
  notify(event, fn, ...args) {
    try { fn(...args); } catch (error) { this.engine.report(error, "net." + event); }
  }
  receive(apply, snapshotOf) {
    if (this.engine.previewNetwork?.paused) this.engine.previewNetwork.defer(apply, snapshotOf);
    else apply();
  }

  attach(raw) {
    this.raw = raw;
    this.code = raw.roomId;
    this.id = raw.sessionId;
    return new Promise((resolve, reject) => {
      let ready = false, disconnected = false;
      const timeout = setTimeout(() => reject(new Error("Сервер не прислал состояние комнаты")), 10000);
      raw.onMessage("command", msg => {
        if (this.raw === raw) this.receive(() => { if (this.status !== "closed") this.emit("command", msg.id, msg.name, msg.data); });
      });
      raw.onMessage("event", msg => {
        if (this.raw !== raw) return;
        this.receive(() => {
          if (this.status === "closed") return;
          if (this.events.has("message")) this.emit("message", msg.name, msg.data);
          else if (this.initialMessages.length < 64) this.initialMessages.push(msg);
        });
      });
      const applyWorld = (world, first, reconnecting) => {
        if (this.status === "closed") { if (first) reject(new Error("Соединение закрыто")); return; }
        this.isHost = world.host === this.id;
        const previous = new Map(this.players.map(p => [p.id, p.connected]));
        this.players = Array.from(world.players, ([id, connected]) => ({ id, connected }));
        for (const key of this.encoded.keys()) if (!world.values.has(key)) {
          this.encoded.delete(key);
          if (!this.isHost) delete this.state[key];
        }
        for (const [key, value] of world.values) if (this.encoded.get(key) !== value) {
          if (!this.isHost) this.state[key] = JSON.parse(value);
          this.encoded.set(key, value);
        }
        for (const p of this.players) {
          if (!previous.has(p.id)) this.emit("join", p.id);
          else if (previous.get(p.id) !== p.connected) this.emit("presence", p.id, p.connected);
          previous.delete(p.id);
        }
        for (const id of previous.keys()) this.emit("leave", id);
        if (first && reconnecting && this.isHost) {
          // A drop can occur between sending a patch and receiving its echo.
          for (const key of new Set([...this.encoded.keys(), ...this.authority.keys()])) {
            if (this.encoded.get(key) !== this.authority.get(key)) this.pending.set(key, this.authority.get(key));
          }
        }
        if (first) {
          if (!disconnected) this.status = "connected";
          resolve();
          this.emit("status", "connected");
        }
        this.emit("state", this.state);
        for (const binding of this.bindings) this.refresh(binding);
      };
      raw.onStateChange(world => {
        if (this.raw !== raw) return;
        const first = !ready, reconnecting = this.status === "reconnecting";
        if (first) { ready = true; clearTimeout(timeout); }
        if (this.engine.previewNetwork?.paused) {
          // Colyseus mutates the same schema instance for successive patches.
          const snapshot = { host: world.host, players: new Map(world.players), values: new Map(world.values) };
          this.receive(() => applyWorld(snapshot, first, reconnecting), first ? null : raw);
        } else applyWorld(world, first, reconnecting);
      });
      raw.onLeave(code => {
        clearTimeout(timeout);
        if (this.raw !== raw || this.status === "closed") return;
        disconnected = true;
        if (!ready) reject(new Error("Соединение закрыто до получения состояния"));
        else if ([1001, 1005, 1006, 1011, 1012, 1013].includes(code)) void this.reconnect(raw.reconnectionToken);
        else this.receive(() => this.finish());
      });
    });
  }
  async reconnect(token) {
    this.status = "reconnecting";
    this.receive(() => { if (this.status !== "closed") this.emit("status", "reconnecting"); });
    const until = Date.now() + 15000;
    while (this.status === "reconnecting" && Date.now() < until) {
      await delay(500);
      if (this.status !== "reconnecting") return;
      let raw;
      try { raw = await this.client.reconnect(token); } catch { continue; }
      if (this.status !== "reconnecting") { raw.leave(); return; }
      try { await this.attach(raw); return; } catch { this.raw = null; raw.leave(); break; }
    }
    if (this.status === "reconnecting") this.receive(() => this.finish());
  }
  finish() {
    if (this.status === "closed") return;
    this.status = "closed";
    this.clearScene();
    this.pending.clear();
    this.initialMessages = [];
    this.authority.clear();
    this.raw = null;
    this.closed();
    this.emit("status", this.status);
    this.events.clear();
  }
  leave() {
    const raw = this.raw;
    this.finish();
    if (raw?.connection.isOpen) void raw.leave();
  }

  send(name, data) {
    if (this.status !== "connected") return false;
    this.raw.send("cmd", { name: checkKey(name), data });
    return true;
  }
  requireHost() {
    if (!this.isHost || this.status === "closed") throw new Error("Только ведущий может изменять мир");
  }
  sendTo(id, name, data) {
    this.requireHost();
    if (this.status === "connected") this.raw.send("private", { id, name: checkKey(name), data });
  }
  set(key, value) {
    this.requireHost();
    checkKey(key);
    const json = JSON.stringify(value);
    if (json !== undefined && encoder.encode(json).length + key.length > 16384) throw new Error("Сетевое поле больше 16 КиБ");
    if (json === undefined) {
      this.authority.delete(key);
      delete this.state[key];
    } else {
      this.authority.set(key, json);
      this.state[key] = JSON.parse(json);
    }
    this.pending.set(key, json);
  }
  remove(key) { this.set(key, undefined); }

  publish(collection, id, object, fields = defaultFields) {
    this.requireHost();
    const key = entityKey(collection, id);
    const entry = { object, fields: fieldsFor(object.type, fields), last: null };
    this.published.set(key, entry);
    return () => {
      if (this.published.get(key) === entry) { this.published.delete(key); this.remove(key); }
    };
  }
  bind(collection, type, { fields = defaultFields, smooth = true, layer } = {}) {
    entityKey(collection, "id");
    const binding = { prefix: collection + "/", type, fields: fieldsFor(this.engine.typeOf(type), fields), smooth, layer, copies: new Map() };
    this.bindings.add(binding);
    this.refresh(binding);
    return () => this.unbind(binding);
  }
  unbind(binding) {
    this.bindings.delete(binding);
    for (const { object } of binding.copies.values()) object.destroy();
    binding.copies.clear();
  }
  clearScene() {
    for (const binding of this.bindings) this.unbind(binding);
    if (this.status !== "closed") for (const key of this.published.keys()) this.remove(key);
    this.published.clear();
  }
  refresh(b) {
    for (const [key, entry] of b.copies) {
      if (!Object.hasOwn(this.state, key)) { entry.object.destroy(); b.copies.delete(key); }
    }
    for (const [key, data] of Object.entries(this.state)) {
      if (!key.startsWith(b.prefix) || !data || typeof data !== "object") continue;
      let copy = b.copies.get(key);
      const fresh = !copy?.object.alive;
      if (!fresh && copy.data === data) continue;
      if (fresh) {
        copy = { object: this.engine.replica(b.type, b.layer), target: {} };
        b.copies.set(key, copy);
      }
      copy.data = data;
      for (const field of b.fields) {
        if (!Object.hasOwn(data, field)) continue;
        if (b.smooth && (field === "x" || field === "y") && Number.isFinite(data[field])) {
          copy.target[field] = data[field];
          if (!fresh) continue;
        }
        copy.object[field] = data[field];
      }
    }
  }
  tick(dt) {
    const alpha = 1 - Math.exp(-20 * dt);
    for (const b of this.bindings) for (const { object, target } of b.copies.values()) {
      for (const k of Object.keys(target)) object[k] += (target[k] - object[k]) * alpha;
    }
    this.elapsed += dt;
    if (!this.isHost || this.status !== "connected" || this.elapsed < 0.05) return;
    this.elapsed = 0;
    for (const [key, entry] of this.published) {
      if (!entry.object.alive) { this.published.delete(key); this.remove(key); continue; }
      const data = Object.fromEntries(entry.fields.map(field => [field, entry.object[field]]));
      const json = JSON.stringify(data);
      if (json !== entry.last) { this.set(key, data); entry.last = json; }
    }
    let rows = [], bytes = 0;
    for (const [key, json] of this.pending) {
      const size = key.length + (json ? encoder.encode(json).length : 0) + 16;
      if (bytes + size > 24000) { this.raw.send("patch", rows); rows = []; bytes = 0; }
      rows.push(json === undefined ? [key] : [key, JSON.parse(json)]);
      bytes += size;
    }
    if (rows.length) this.raw.send("patch", rows);
    this.pending.clear();
  }
}

// Optional built-in lobby. Games can call create/join/match directly for their own UI.
function chooseRoom(net) {
  const dialog = document.createElement("dialog");
  dialog.lang = "ru";
  dialog.setAttribute("aria-label", "Комнаты");
  dialog.style.cssText = "background:#15232b;color:#f3f5ed;border:1px solid #71858c;border-radius:10px;padding:24px;width:min(320px,78vw);font:16px system-ui";
  const title = document.createElement("h2");
  title.textContent = "Комнаты";
  title.style.margin = "0 0 16px";
  const form = document.createElement("form");
  form.style.cssText = "display:grid;gap:10px";
  const label = document.createElement("label");
  label.textContent = "Код комнаты";
  label.htmlFor = "iskra-room-code";
  const code = document.createElement("input");
  code.id = label.htmlFor;
  code.autocomplete = "off";
  code.spellcheck = false;
  const error = document.createElement("output");
  error.setAttribute("role", "status");
  const button = (caption, type) => {
    const b = document.createElement("button");
    b.textContent = caption;
    b.type = type;
    b.style.cssText = "padding:8px;font:inherit;cursor:pointer";
    return b;
  };
  const join = button("Войти по коду", "submit"), create = button("Создать комнату", "button"), match = button("Быстрая игра", "button");
  form.append(label, code, join, create, match, error);
  dialog.append(title, form);
  document.body.append(dialog);
  dialog.showModal();
  dialog.addEventListener("keydown", event => event.stopPropagation());
  dialog.oncancel = event => event.preventDefault();
  return new Promise(resolve => {
    const open = async action => {
      for (const b of [join, create, match]) b.disabled = true;
      error.textContent = "Подключение…";
      try {
        const room = await action();
        dialog.close();
        dialog.remove();
        document.querySelector("canvas")?.focus();
        resolve(room);
      } catch (e) {
        error.textContent = "Не удалось войти. " + e.message;
        for (const b of [join, create, match]) b.disabled = false;
      }
    };
    form.onsubmit = e => { e.preventDefault(); if (code.value.trim()) open(() => net.join(code.value)); else code.focus(); };
    create.onclick = () => open(net.create);
    match.onclick = () => open(net.match);
  });
}
