import test from "node:test";
import assert from "node:assert/strict";
import { createCollisionContacts } from "../runtime/collision-contacts.js";

test("a plate loses each occupant once, including an occupant destroyed inside it", () => {
  const plate = { alive: true }, first = { alive: true }, second = { alive: true };
  const inside = new Set([first, second]), exits = [];
  const contacts = createCollisionContacts((listener, other) => {
    assert.equal(listener, plate);
    assert.ok(inside.delete(other));
    exits.push(other);
  });
  contacts.enter(plate, first);
  contacts.enter(plate, second);
  contacts.leave(plate, first);
  assert.equal(inside.size, 1);
  second.alive = false;
  contacts.remove(second);
  contacts.leave(plate, second);
  assert.equal(inside.size, 0);
  assert.deepEqual(exits, [first, second]);
  contacts.enter(plate, first);
  contacts.clear();
  contacts.remove(first);
  assert.equal(exits.length, 2);
});

test("destroying another participant in an exit handler leaves no duplicate exits", () => {
  const first = { alive: true }, second = { alive: true };
  let exits = 0;
  const contacts = createCollisionContacts((listener, other) => {
    exits++;
    listener.alive = false;
    contacts.remove(listener);
    contacts.remove(other);
  });
  contacts.enter(first, second);
  contacts.enter(second, first);
  first.alive = false;
  contacts.remove(first);
  assert.equal(exits, 1);
});
