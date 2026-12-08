// Local IDs let a compact edit still find its instance after a full scene restore.
export function sceneHistory(getScene) {
  const undo = [], redo = [];
  const ids = new WeakMap();
  let nextId = 1;
  function id(inst) {
    if (!ids.has(inst)) ids.set(inst, nextId++);
    return ids.get(inst);
  }
  function record(entry) {
    undo.push(entry);
    if (undo.length > 200) undo.shift();
    redo.length = 0;
  }
  function full(scene) {
    return { json: JSON.stringify(scene), ids: scene.instances.map(id) };
  }
  function recordMove(instances) {
    record({ positions: new Map(Array.from(instances, i => [id(i), [i.x, i.y]])) });
  }
  function beginStroke(inst) {
    const cells = new Map();
    return (index, value) => {
      const data = inst.tiles.data;
      if (data[index] === value) return;
      if (!cells.size) record({ tilemap: id(inst), cells });
      if (!cells.has(index)) cells.set(index, data[index]);
      data[index] = value;
    };
  }
  function transfer(from, to) {
    if (!from.length) return false;
    const entry = from.pop(), scene = getScene();
    if (entry.json !== undefined) {
      to.push(full(scene));
      const saved = JSON.parse(entry.json);
      saved.name = scene.name;
      for (const k of Object.keys(scene)) delete scene[k];
      Object.assign(scene, saved);
      scene.instances.forEach((inst, index) => ids.set(inst, entry.ids[index]));
    } else {
      // Swap values in place so the same entry can travel back on redo.
      for (const inst of scene.instances) {
        const key = ids.get(inst);
        if (entry.positions?.has(key)) {
          const previous = entry.positions.get(key);
          entry.positions.set(key, [inst.x, inst.y]);
          [inst.x, inst.y] = previous;
        } else if (entry.cells && key === entry.tilemap) {
          for (const [index, previous] of entry.cells) {
            entry.cells.set(index, inst.tiles.data[index]);
            inst.tiles.data[index] = previous;
          }
        }
      }
      to.push(entry);
    }
    return true;
  }
  function updateInstances(update) {
    for (const entry of [...undo, ...redo]) {
      if (entry.json === undefined) continue;
      const saved = JSON.parse(entry.json);
      saved.instances.forEach(update);
      entry.json = JSON.stringify(saved);
    }
  }
  return {
    snapshot: () => record(full(getScene())), recordMove, beginStroke, updateInstances,
    get canUndo() { return undo.length > 0; }, get canRedo() { return redo.length > 0; },
    undo: () => transfer(undo, redo), redo: () => transfer(redo, undo),
  };
}
