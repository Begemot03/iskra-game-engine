import assert from "node:assert/strict";
import test from "node:test";
import { createYandex } from "../runtime/yandex.js";

async function openGame(t, sdk) {
  const values = new Map();
  const globals = {
    window: { YaGames: { init: async () => sdk } },
    localStorage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
  };
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  const game = createYandex({}, { projectName: "sample" });
  await game.init();
  return game;
}

const guest = {
  getUniqueID: () => "guest", getData: async () => ({}), isAuthorized: () => false,
};

test("rewarded ads require onRewarded and finish on close or error", async t => {
  let callbacks;
  const game = await openGame(t, {
    on() {}, getPlayer: async () => guest,
    adv: { showRewardedVideo(request) { callbacks = request.callbacks; } },
  });
  const skipped = game.rewarded();
  callbacks.onClose(true);
  assert.equal(await skipped, false);

  const watched = game.rewarded();
  callbacks.onRewarded();
  callbacks.onClose(true);
  assert.equal(await watched, true);

  const failed = game.rewarded();
  callbacks.onError(new Error("unavailable"));
  callbacks.onClose(true);
  assert.equal(await failed, false);
});

test("guests can read the leaderboard, and must sign in to submit a score", async t => {
  const owner = {
    ...guest, getUniqueID: () => "owner", isAuthorized: () => true,
    getName: () => "Анна", getPhoto: () => "avatar.png",
  };
  let player = guest;
  const writes = [];
  const entries = { entries: [], userRank: 0 };
  const game = await openGame(t, {
    on() {}, getPlayer: async () => player,
    auth: { async openAuthDialog() { player = owner; } },
    isAvailableMethod: async () => player.isAuthorized(),
    leaderboards: {
      async getEntries(name) { assert.equal(name, "best"); return entries; },
      async setScore(...args) { writes.push(args); },
    },
  });
  assert.equal(await game.leaderboards.getEntries("best"), entries);
  assert.equal(await game.leaderboards.getPlayerEntry("best"), null);
  assert.equal(await game.leaderboards.setScore("best", 10), false);
  assert.deepEqual(writes, []);
  assert.deepEqual(await game.login(), { name: "Анна", avatar: "avatar.png" });
  assert.equal(await game.leaderboards.setScore("best", 11, "уровень 2"), true);
  assert.deepEqual(writes, [["best", 11, "уровень 2"]]);
});
