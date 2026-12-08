// Reads metadata (class name, static params) of script behaviors by importing them in the editor.
import { api, emit } from "./app.js";

const cache = new Map(); // path -> { ok, name, params, error }
globalThis.Behavior ??= class Behavior {};

// Shared with the desktop generator. Keys on a built-in prototype acquire "_".
let prototypeNames;
function reservedNames() {
  prototypeNames ??= fetch("/editor/behavior-prototypes.json").then(r => {
    if (!r.ok) throw new Error("Не удалось загрузить свойства движка");
    return r.json();
  }).catch(error => { prototypeNames = null; throw error; });
  return prototypeNames;
}

export function componentProperty(object, behavior, meta) {
  const key = behavior.prop || meta?.prop;
  if (!key) return;
  return meta?.reserved?.base.includes(key) || meta?.reserved?.[object.kind]?.includes(key) ? key + "_" : key;
}

function metaEntry(path) {
  let e = cache.get(path);
  if (!e) {
    e = { ok: false };
    cache.set(path, e);
    e.ready = Promise.all([import(api.url(path) + "?meta=" + Date.now()), reservedNames()])
      .then(([m, reserved]) => {
        const C = m.default;
        if (typeof C !== "function") throw new Error("нет export default class … extends Behavior");
        const members = new Map(Object.keys(C.params || {}).map(key => [key, "параметр"]));
        for (let p = C.prototype; p && p !== Behavior.prototype && p !== Object.prototype; p = Object.getPrototypeOf(p)) {
          for (const [key, d] of Object.entries(Object.getOwnPropertyDescriptors(p))) {
            if (key !== "constructor" && !members.has(key)) members.set(key, typeof d.value === "function" ? "метод" : "свойство");
          }
        }
        Object.assign(e, { ok: true, prop: propName(C.name) || "behavior", name: C.name || path.split("/").pop().replace(/\.js$/, ""), params: C.params || {}, desc: C.description || "", members, reserved });
      })
      .catch((err) => Object.assign(e, { ok: true, error: err.message, name: path.split("/").pop().replace(/\.js$/, ""), params: {} }))
      .finally(() => emit("behaviormeta", path));
  }
  return e;
}
export function behaviorMeta(path) {
  const meta = metaEntry(path);
  return meta.ok ? meta : null;
}
/** Wait for the same metadata used by the inspector, including on the first completion. */
export async function behaviorProperty(path) {
  return (await loadBehaviorMeta(path)).prop;
}
export async function loadBehaviorMeta(path) {
  const meta = metaEntry(path);
  await meta.ready;
  return meta;
}
export function invalidateMeta(path) { cache.delete(path); }
export const propName = (name) => name.charAt(0).toLowerCase() + name.slice(1);

export function behaviorTemplate(name) {
  return `// Своё поведение ${name}: его можно добавить любому объекту (Поведения → «Добавить»).
// В скрипте объекта оно доступно как this.${propName(name)}
export default class ${name} extends Behavior {
  // Параметры по умолчанию. Их можно менять в редакторе у каждого объекта.
  static params = {
    speed: 100,
  };

  onCreate() {
    // this.object — объект, к которому прикреплено поведение
  }

  onUpdate(dt) {
  }
}
`;
}
