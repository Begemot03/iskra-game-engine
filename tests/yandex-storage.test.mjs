import test from "node:test";
import assert from "node:assert/strict";
import { createYandexStorage } from "../runtime/yandex-storage.js";

function installLocalStorage(t) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const items = new Map();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: (key) => items.get(key) ?? null, setItem: (key, value) => items.set(key, value) },
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else delete globalThis.localStorage;
  });
}

function player(id, initial = {}) {
  return {
    data: initial,
    getUniqueID: () => id,
    async getData() { return this.data; },
    async setData(data, flush) {
      assert.equal(flush, true);
      this.data = data;
    },
  };
}

test("flush confirms overlapping saves in order and keeps other player data", async (t) => {
  installLocalStorage(t);
  const owner = player("alice", { extra: 1, iskra: { stage: "3" } });
  const store = createYandexStorage();
  await store.connect(() => owner);
  let started, release;
  const firstStarted = new Promise((resolve) => { started = resolve; });
  const finishFirst = new Promise((resolve) => { release = resolve; });
  const writes = [];
  const save = owner.setData.bind(owner);
  owner.setData = async (data, flush) => {
    writes.push(data.iskra.coins);
    if (writes.length === 1) { started(); await finishFirst; }
    await save(data, flush);
  };

  store.set("coins", "5");
  assert.equal(store.get("coins"), "5");
  assert.deepEqual(writes, []);
  const first = store.flush();
  await firstStarted;
  store.set("coins", "9");
  store.remove("stage");
  const second = store.flush();
  release();
  await Promise.all([first, second]);
  assert.deepEqual(writes, ["5", "9"]);
  assert.deepEqual(owner.data, { extra: 1, iskra: { coins: "9" } });
});

test("a failed write stays pending across reload and merges with other cloud updates", async (t) => {
  installLocalStorage(t);
  const owner = player("alice", { iskra: { level: "1", bonus: "5" } });
  const store = createYandexStorage();
  await store.connect(() => owner);
  store.set("level", "2");
  store.remove("bonus");
  const save = owner.setData;
  owner.setData = async () => { throw new Error("offline"); };
  await assert.rejects(store.flush(), /offline/);
  owner.setData = save;
  owner.data.iskra.music = "true";

  const reopened = createYandexStorage();
  await reopened.connect(() => owner);
  assert.equal(reopened.get("level"), "2");
  assert.equal(reopened.get("bonus"), null);
  await reopened.flush();
  assert.deepEqual(owner.data.iskra, { level: "2", music: "true" });
});

test("switching player isolates pending changes and confirmed saves", async (t) => {
  installLocalStorage(t);
  const guest = player("guest");
  const account = player("alice", { iskra: { level: "20" } });
  const store = createYandexStorage();
  await store.connect(() => guest);
  store.set("level", "4");
  await store.connect(() => account);
  assert.equal(store.get("level"), "20");
  store.set("coins", "100");
  await store.flush();
  assert.deepEqual(account.data.iskra, { level: "20", coins: "100" });

  await store.connect(() => guest);
  assert.equal(store.get("coins"), null);
  assert.equal(store.get("level"), "4");
  await store.flush();
  assert.deepEqual(guest.data.iskra, { level: "4" });
});

test("an unavailable cloud read cannot overwrite progress with a partial save", async (t) => {
  installLocalStorage(t);
  const owner = player("alice", { iskra: { old: "1" } });
  const read = owner.getData;
  owner.getData = async () => { throw new Error("cloud offline"); };
  const store = createYandexStorage();
  await store.connect(() => owner);
  store.set("new", "2");
  await assert.rejects(store.ready(), /cloud offline/);
  await assert.rejects(store.flush(), /cloud offline/);
  assert.equal(store.get("new"), "2");
  owner.getData = read;
  await store.ready();
  assert.equal(store.get("old"), "1");
  await store.flush();
  assert.deepEqual(owner.data.iskra, { old: "1", new: "2" });
});
