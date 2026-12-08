// Signal names are discovered from source text, without importing game scripts.
import { S, api } from "./app.js";

const globalSignals = ["adStart", "adEnd", "localeChanged"];
const uiSignals = {
  scroll: ["scroll"], button: ["down", "up", "click", "change"], slider: ["change", "release"],
  joystick: ["start", "end"], textinput: ["input", "change", "submit"],
};
const calls = new Set(["on", "once", "off", "emit"]);
const diskReads = new Map();

function scan(source) {
  // Keep strings intact and discard comments so examples inside them aren't indexed.
  const tokens = source.match(/\/\/[^\n\r]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\\n\r])*"|'(?:\\[\s\S]|[^'\\\n\r])*'|`(?:\\[\s\S]|[^`\\])*`|[\w$\p{L}]+|\?\.|[^\s]/gu) || [];
  const code = tokens.filter((t) => !t.startsWith("//") && !t.startsWith("/*"));
  const found = [];
  for (let i = 0; i < code.length; i++) {
    if (!calls.has(code[i]) || code[i + 1] !== "(") continue;
    const literal = code[i + 2];
    if (!literal || !["'", '"', "`"].includes(literal[0]) || ![",", ")"].includes(code[i + 3])) continue;
    const name = literal.slice(1, -1);
    if (!name || name.includes("\\") || (literal[0] === "`" && name.includes("${"))) continue;
    const member = code[i - 1] === "." || code[i - 1] === "?.";
    const owner = member ? code[i - 2] : null;
    if (owner === "mouse" && code[i - 4] === "input") continue;
    const self = owner === "this" || (owner === "object" && code[i - 4] === "this");
    found.push({ name, member, self });
  }
  return found;
}

function signalsIn(path) {
  const open = S.tabs.find((tab) => tab.key === "script:" + path)?.ctl.text?.();
  if (open !== undefined) {
    diskReads.delete(path);
    return scan(open);
  }
  // Share pending reads and reuse closed scripts while filtering the same popup.
  const now = Date.now(), cached = diskReads.get(path);
  if (cached && now < cached.until) return cached.result;
  const result = api.text(path).then(scan).catch((e) => {
    console.warn("Подсказки сигналов:", path, e.message);
    return [];
  });
  diskReads.set(path, { until: now + 2000, result });
  return result;
}

export async function suggestSignals(project, files, path, receiver, add) {
  const scenes = new Set(project.scenes.map((s) => s.script).filter(Boolean));
  const globalCall = !receiver || (receiver === "this" && scenes.has(path));
  const prefixes = new Set(project.objects.flatMap((o) => [o.name, ...(o.tags || [])]));
  const owners = new Map();
  function addLocal(name, origin, objects = []) {
    if (!globalCall) { add(name, origin); return; }
    for (const object of objects) {
      for (const prefix of [object.name, ...(object.tags || [])]) add(prefix + "/" + name, origin);
    }
  }
  if (globalCall) for (const name of globalSignals) add(name, "сигнал движка", 2);
  else for (const names of Object.values(uiSignals)) for (const name of names) add(name, "сигнал UI", 2);

  for (const object of project.objects) {
    const scripts = new Set([object.script]);
    for (const b of object.behaviors || []) {
      if (b.type === "script") scripts.add(b.script);
      if (globalCall && b.enabled !== false && Object.hasOwn(uiSignals, b.type)) {
        for (const name of uiSignals[b.type]) addLocal(name, "сигнал UI", [object]);
      }
    }
    for (const script of scripts) {
      if (!script) continue;
      if (!owners.has(script)) owners.set(script, []);
      owners.get(script).push(object);
    }
  }
  const scripts = new Set(files.filter((f) => f.startsWith("scripts/") && /\.m?js$/i.test(f)));
  for (const file of [path, project.settings.mainScript, ...owners.keys(), ...scenes]) if (file) scripts.add(file);
  for (const old of diskReads.keys()) if (!scripts.has(old)) diskReads.delete(old);
  await Promise.all([...scripts].map(async (file) => {
    for (const { name, member, self } of await signalsIn(file)) {
      if (!member || (self && scenes.has(file))) {
        if (globalCall) add(name, file);
        else {
          const slash = name.indexOf("/");
          if (slash > 0 && prefixes.has(name.slice(0, slash))) add(name.slice(slash + 1), file);
        }
      }
      if (member && !(self && scenes.has(file) && !owners.has(file))) {
        addLocal(name, file, self ? owners.get(file) : []);
      }
    }
  }));
}
