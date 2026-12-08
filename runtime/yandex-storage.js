// Game scripts read storage synchronously. Keep acknowledged values and pending changes
// separately so a failed or overlapping cloud write can be retried without rolling back play.
const warn = (error) => console.warn("[Яндекс Игры] Сохранения:", error);
const SAVE_INTERVAL = 4000;

function applyChanges(values, changes) {
  const result = { ...values };
  for (const [key, value] of changes) {
    if (value === null) delete result[key];
    else result[key] = value;
  }
  return result;
}

export function createYandexStorage(projectName = "") {
  let active = null;

  function restore(session, playerID) {
    const key = "iskra-yandex:" + JSON.stringify([projectName, playerID]);
    if (key === session.cacheKey) return;
    session.cacheKey = key;
    try {
      const cached = JSON.parse(localStorage.getItem(key)) || {};
      // An unidentified device save is available offline, but its previous user's journal
      // must never be uploaded when we discover who is playing.
      if (playerID === null) session.values = applyChanges(cached.values, cached.pending || []);
      else {
        session.values = cached.values || {};
        session.pending = new Map([...(cached.pending || []), ...session.pending]);
      }
    } catch (error) { warn(error); }
  }

  function persist(session) {
    if (!session.cacheKey) return;
    try {
      localStorage.setItem(session.cacheKey, JSON.stringify({ values: session.values, pending: [...session.pending] }));
    } catch (error) { warn(error); } // The cloud may still be writable.
  }

  function load(session) {
    if (!session.loading) {
      session.loading = (async () => {
        session.player ??= await session.getPlayer();
        if (session !== active) throw new Error("Игровой аккаунт сменился");
        const id = session.player.getUniqueID();
        if (!id) throw new Error("Не удалось определить игрока");
        restore(session, id);
        const data = await session.player.getData();
        if (session !== active) throw new Error("Игровой аккаунт сменился");
        session.values = data.iskra || {};
        persist(session);
      })().catch((error) => {
        session.loading = null;
        if (!session.cacheKey) restore(session, null);
        throw error;
      });
    }
    return session.loading;
  }

  function flush(session) {
    clearTimeout(session.timer);
    session.timer = null;
    // Each caller waits for writes queued before it, including when an earlier write failed.
    session.writing = session.writing.catch(() => {}).then(async () => {
      await load(session);
      if (session !== active) throw new Error("Игровой аккаунт сменился");
      if (!session.pending.size) return;
      const latest = await session.player.getData();
      if (session !== active) throw new Error("Игровой аккаунт сменился");
      const batch = new Map(session.pending);
      const values = applyChanges(latest.iskra, batch);
      await session.player.setData({ ...latest, iskra: values }, true);
      session.values = values;
      for (const [key, value] of batch) {
        if (session.pending.get(key) === value) session.pending.delete(key);
      }
      persist(session);
      if (session !== active) throw new Error("Игровой аккаунт сменился");
    });
    return session.writing;
  }

  function schedule(session) {
    if (session.timer === null) session.timer = setTimeout(() => flush(session).catch(warn), SAVE_INTERVAL);
  }

  function change(key, value) {
    active.pending.set(key, value);
    persist(active);
    schedule(active);
  }

  return {
    async connect(getPlayer) {
      const previous = active;
      if (previous) clearTimeout(previous.timer);
      const session = { getPlayer, cacheKey: null, values: {}, pending: new Map(), timer: null, writing: Promise.resolve() };
      active = session;
      if (previous) await previous.writing.catch(() => {});
      try {
        await load(session);
        if (session === active && session.pending.size) schedule(session);
      } catch (error) { warn(error); }
    },
    // Purchases must see the confirmed wallet before deciding whether a token was delivered.
    async ready() {
      const session = active;
      await load(session);
      if (session !== active) throw new Error("Игровой аккаунт сменился");
    },
    get(key) { return active.pending.has(key) ? active.pending.get(key) : active.values[key] ?? null; },
    set: change,
    remove(key) { change(key, null); },
    flush() { return flush(active); },
  };
}
