import { componentProperty, loadBehaviorMeta } from "./scriptmeta.js";

async function attached(object) {
  const components = new Map();
  const behaviors = (object.behaviors || []).filter(b => b.type === "script" && b.script);
  const metadata = await Promise.all(behaviors.map(b => loadBehaviorMeta(b.script)));
  for (const [i, b] of behaviors.entries()) {
    const meta = metadata[i];
    if (!meta.prop) continue;
    components.set(componentProperty(object, b, meta), meta);
  }
  return components;
}

function ownersFor(project, path, receiver, precedingCode) {
  if (receiver === "this") return project.objects.filter(o => o.script === path);
  if (receiver === "this.object") return project.objects.filter(o => o.behaviors?.some(b => b.type === "script" && b.script === path));
  // The plain-text editor has no JS language service. Recognize the simple
  // named binding while leaving arbitrary JavaScript expressions to Monaco.
  if (!precedingCode) return [];
  const declarations = /\b(?:const|let|var)\s+([\w$]+)\s*=\s*(?:(?:this\s*\.\s*)?spawn|game\s*\.\s*(first|find))\s*\(\s*(["'])([^"'\\\n]+)\3\s*[,)]/g;
  let binding;
  for (const m of precedingCode().matchAll(declarations)) if (m[1] === receiver) binding = m;
  if (!binding) return [];
  const [, , method, , key] = binding;
  if (method === "find") {
    const types = new Set(project.scenes.flatMap(s => s.instances || []).filter(i => i.name === key).map(i => i.type));
    return project.objects.filter(o => types.has(o.name));
  }
  const exact = project.objects.find(o => o.name === key);
  return exact ? [exact] : method === "first" ? project.objects.filter(o => o.tags?.includes(key)) : [];
}

export async function behaviorSuggestions(project, path, before, precedingCode) {
  const tail = /(?:^|[^\w$.])((?:this\s*\.\s*object|[\w$]+)(?:(?:\?\.|\.)[\w$]+)?)(?:\?\.|\.)([\w$]*)$/.exec(before);
  if (!tail) return null;
  const chain = tail[1].replace(/\s+/g, "").split(/\?\.|\./);
  const receiver = chain[0] === "this" && chain[1] === "object" ? chain.splice(0, 2).join(".") : chain.shift();
  const owners = ownersFor(project, path, receiver, precedingCode);
  if (!owners.length || owners.some(o => !o.behaviors?.some(b => b.type === "script"))) return null;
  const maps = await Promise.all(owners.map(attached));
  const members = maps.map(map => chain.length
    ? map.get(chain[0])?.members || new Map()
    : new Map([...map].map(([key, meta]) => [key, "поведение " + meta.name])));
  const suggestions = [...members[0]].filter(([key]) => members.every(m => m.has(key)))
    .map(([label, detail]) => ({ label, insertText: label, detail, sortText: "0" + label }));
  return suggestions.length ? { prefix: tail[2], suggestions } : null;
}
