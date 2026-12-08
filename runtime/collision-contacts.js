// Remember delivered, directed contacts so a surviving listener also sees its partner destroyed.
export function createCollisionContacts(onExit) {
  const targets = new Map();
  const listeners = new Map();
  function add(map, key, value) {
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(value);
  }
  function drop(map, key, value) {
    const set = map.get(key);
    if (!set?.delete(value)) return false;
    if (!set.size) map.delete(key);
    return true;
  }
  function leave(listener, other) {
    if (!drop(targets, listener, other)) return;
    drop(listeners, other, listener);
    if (listener.alive && !listener._dying) onExit(listener, other);
  }
  return {
    enter(listener, other) {
      add(targets, listener, other);
      add(listeners, other, listener);
    },
    leave,
    remove(object) {
      for (const other of targets.get(object) || []) drop(listeners, other, object);
      targets.delete(object);
      for (const listener of listeners.get(object) || []) leave(listener, object);
    },
    clear() { targets.clear(); listeners.clear(); },
  };
}
