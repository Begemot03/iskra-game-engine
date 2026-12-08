import test from "node:test";
import assert from "node:assert/strict";
import rules from "../examples/duel/server/rules.mjs";

test("карты остаются личными, ход проверяется сервером, восстановление сохраняет руку", () => {
  const publicState = new Map(), hands = new Map();
  const game = rules({
    set: (key, data) => publicState.set(key, structuredClone(data)),
    sendTo: (id, event, cards) => { assert.equal(event, "hand"); hands.set(id, [...cards]); },
  });
  game.join("one");
  game.join("two");
  const first = hands.get("one"), second = hands.get("two");
  assert.deepEqual([...publicState.keys()], ["table"]);
  game.command("two", "play", 0);
  game.command("one", "play", 9);
  assert.deepEqual(publicState.get("table"), { turn: "one", total: 0, winner: "" });
  game.command("one", "play", 0);
  assert.deepEqual(publicState.get("table"), { turn: "two", total: first[0], winner: "" });
  hands.delete("two");
  game.resume("two");
  assert.deepEqual(hands.get("two"), second);
  game.leave("one");
  assert.equal(publicState.get("table").turn, "");
});
