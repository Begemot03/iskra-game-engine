import assert from "node:assert/strict";
import test from "node:test";
import { Client } from "../runtime/colyseus-sdk.js";
import { createNetwork } from "../runtime/network.js";

async function openRoom(t, initialMessages = []) {
  const incoming = new Map();
  const raw = {
    roomId: "arena",
    sessionId: "player",
    connection: { isOpen: false },
    onMessage(type, listener) { incoming.set(type, listener); },
    onStateChange(listener) {
      for (const msg of initialMessages) incoming.get("event")(msg);
      listener({ host: "player", players: new Map(), values: new Map() });
    },
    onLeave() {},
  };
  t.mock.method(Client.prototype, "create", async () => raw);
  const net = createNetwork({ networkMode: "host" }, () => "ws://localhost", {
    report(error) { throw error; },
  });
  const room = await net.create();
  t.after(() => room.leave());
  return { room, incoming };
}

test("named commands filter by name and unsubscribe independently of the general listener", async t => {
  const { room, incoming } = await openRoom(t);
  const moves = [], commands = [];
  const stop = room.onCommand("move", (...args) => moves.push(args));
  room.on("command", (...args) => commands.push(args));
  const command = incoming.get("command");
  command({ id: "a", name: "jump", data: 1 });
  command({ id: "b", name: "move", data: 2 });
  stop();
  command({ id: "a", name: "move", data: 3 });
  assert.deepEqual(moves, [["b", 2]]);
  assert.deepEqual(commands, [["a", "jump", 1], ["b", "move", 2], ["a", "move", 3]]);
});

test("named message subscriptions replay their own early messages in order, once", async t => {
  const { room, incoming } = await openRoom(t, [
    { name: "turn", data: 1 }, { name: "hand", data: 2 },
    { name: "turn", data: 3 }, { name: "score", data: 4 },
  ]);
  const turns = [], hands = [], all = [];
  room.onMessage("turn", turn => turns.push(turn));
  const stop = room.onMessage("hand", hand => hands.push(hand));
  room.on("message", (...args) => all.push(args));
  incoming.get("event")({ name: "hand", data: 5 });
  stop();
  incoming.get("event")({ name: "hand", data: 6 });
  assert.deepEqual(turns, [1, 3]);
  assert.deepEqual(hands, [2, 5]);
  assert.deepEqual(all, [["score", 4], ["hand", 5], ["hand", 6]]);
});

test("a general message subscription still receives the first 64 buffered messages", async t => {
  const initial = Array.from({ length: 65 }, (_, data) => ({ name: "score", data }));
  const { room } = await openRoom(t, initial);
  const all = [], scores = [];
  room.on("message", (name, data) => all.push({ name, data }));
  room.onMessage("score", score => scores.push(score));
  assert.deepEqual(all, initial.slice(0, 64));
  assert.deepEqual(scores, []);
});
