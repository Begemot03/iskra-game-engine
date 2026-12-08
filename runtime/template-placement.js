// Only instances used as link targets need a persistent, scene-local identifier.
export function remapCopiedRefs(copies, keep = new Set(), joints = [], nextRef = () => crypto.randomUUID()) {
  const ids = new Map();
  for (const inst of copies) {
    if (!inst.refId) continue;
    const next = keep.has(inst.refId) ? inst.refId : nextRef();
    ids.set(inst.refId, next);
    inst.refId = next;
  }
  for (const inst of copies) {
    for (const [slot, id] of Object.entries(inst.refs || {})) {
      if (ids.has(id)) inst.refs[slot] = ids.get(id);
    }
  }
  return joints.filter((j) => ids.has(j.a) && (j.b === null || ids.has(j.b)))
    .map((j) => ({ ...j, a: ids.get(j.a), b: j.b === null ? null : ids.get(j.b), from: { ...j.from }, to: { ...j.to } }));
}

export function pruneExternalRefs(instances) {
  const ids = new Set(instances.map(i => i.refId).filter(Boolean));
  for (const inst of instances) {
    for (const [slot, target] of Object.entries(inst.refs || {})) {
      if (!ids.has(target)) delete inst.refs[slot];
    }
  }
}

export function translateGroup(instances, joints, x, y) {
  for (const inst of instances) {
    inst.x = (inst.x ?? 0) + x;
    inst.y = (inst.y ?? 0) + y;
  }
  for (const joint of joints) {
    if (joint.b !== null) continue;
    joint.to.x += x;
    joint.to.y += y;
  }
}

export function prepareTemplate(template, layers, names, layer, x, y, nextRef) {
  const instances = structuredClone(template.instances);
  pruneExternalRefs(instances);
  const joints = remapCopiedRefs(instances, new Set(), template.joints || [], nextRef);
  translateGroup(instances, joints, x, y);
  for (const inst of instances) {
    if (!layers.has(inst.layer)) inst.layer = layer;
    if (!inst.name) continue;
    const base = inst.name;
    let suffix = 2;
    while (names.has(inst.name)) inst.name = base + suffix++;
    names.add(inst.name);
  }
  return { instances, joints };
}
