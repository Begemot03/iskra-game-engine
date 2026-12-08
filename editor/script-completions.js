// Add project context to string suggestions, including callbacks in unannotated JS.
import { BEHAVIORS, UI_COMPONENTS, KIND_TITLES } from "/runtime/schema.js";
import { suggestSignals } from "./signal-completions.js";
import { behaviorProperty, componentProperty, loadBehaviorMeta } from "./scriptmeta.js";
import { behaviorSuggestions } from "./behavior-completions.js";

export async function projectSuggestions(project, path, before, files, precedingCode) {
  const match = /(?:\b(game|audio|input)\s*\.\s*(all|first|count|find|goto|play|spawn|spawnTemplate|actionDown|actionPressed|actionReleased)|\.\s*(is|has|spawn|on|once|off|emit)|\b(spawn|on|once|off|emit))\s*\(\s*(["'])([^"'\\]*)$/.exec(before);
  if (!match) return behaviorSuggestions(project, path, before, precedingCode);
  const [, receiver, method, instanceMethod, globalMethod, quote, prefix] = match;
  const call = method || instanceMethod || globalMethod;
  const names = new Map();
  function add(label, detail, priority = 1) {
    if (!label) return;
    const existing = names.get(label);
    if (existing && existing.priority < priority) return;
    if (existing && existing.priority === priority) { existing.details.add(detail); return; }
    names.set(label, { details: new Set([detail]), priority });
  }
  if (["on", "once", "off", "emit"].includes(call)) {
    const target = before.slice(0, match.index).trimEnd().replace(/\?$/, "");
    if (instanceMethod && call === "off") return null;
    if (instanceMethod && /\binput\s*\??\.\s*mouse$/.test(target)) return null;
    const receiverName = instanceMethod ? target.match(/[\w$]+$/)?.[0] || "object" : null;
    await suggestSignals(project, files, path, receiverName, add);
  } else if (call === "has") {
    if (/\bstorage\s*\??$/.test(before.slice(0, match.index))) return null;
    for (const [key, behavior] of Object.entries(BEHAVIORS)) add(key, behavior.title);
    for (const ui of Object.values(UI_COMPONENTS)) add(ui.prop, ui.title);
    const scripts = new Set(files.filter((file) => file.startsWith("scripts/behaviors/") && file.endsWith(".js")));
    const attached = [];
    for (const object of project.objects) {
      for (const behavior of object.behaviors || []) {
        if (behavior.type !== "script" || !behavior.script) continue;
        scripts.delete(behavior.script);
        attached.push(loadBehaviorMeta(behavior.script).then(meta => add(componentProperty(object, behavior, meta), behavior.script)));
      }
    }
    await Promise.all([...attached, ...[...scripts].map(async file => add(await behaviorProperty(file), file))]);
  } else if (receiver === "input" && call.startsWith("action")) {
    for (const action of project.settings.inputActions || []) add(action.name, "действие ввода");
  } else if (call === "find" && receiver === "game") {
    const kinds = new Map(project.objects.map((o) => [o.name, KIND_TITLES[o.kind] || o.kind]));
    for (const scene of project.scenes) {
      for (const i of scene.instances) add(i.name, scene.name + " · " + (kinds.get(i.type) || i.type), scene.script === path ? 0 : 1);
    }
  } else if (call === "goto" && receiver === "game") {
    for (const scene of project.scenes) add(scene.name, "сцена");
  } else if (call === "spawnTemplate" && receiver === "game") {
    for (const template of project.templates || []) add(template.name, "шаблон");
  } else if (call === "play" && receiver === "audio") {
    for (const asset of project.assets.sounds) add(asset.name, "звук");
  } else if (call === "spawn" || call === "is" || (receiver === "game" && ["all", "first", "count"].includes(call))) {
    for (const object of project.objects) {
      add(object.name, "объект");
      if (call !== "spawn") for (const tag of object.tags || []) add(tag, "тег");
    }
  } else return null;
  const suggestions = [...names].map(([label, { priority, details }]) => {
    const escaped = JSON.stringify(label).slice(1, -1);
    return { label, detail: [...details].join(" · "),
      sortText: priority + label, insertText: quote === '"' ? escaped : escaped.replaceAll("'", "\\'") };
  });
  return { prefix, suggestions };
}
