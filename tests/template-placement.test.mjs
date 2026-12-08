import test from "node:test";
import assert from "node:assert/strict";
import { prepareTemplate } from "../runtime/template-placement.js";

test("two template copies have independent references, names, layers and world anchors", () => {
  const template = {
    instances: [
      { name: "lever", layer: "UI", x: 0, y: 0, refs: { door: "d", outside: "other" } },
      { name: "door", layer: "Missing", x: 4, y: 5, refId: "d" },
    ],
    joints: [{ kind: "rope", a: "d", b: null, from: { x: 1, y: 2 }, to: { x: 8, y: 9 } }],
  };
  const saved = structuredClone(template), names = new Set(["door"]), layers = new Set(["UI", "Main"]);
  const copy = (x, y) => prepareTemplate(template, layers, names, "Main", x, y, () => Symbol());
  const a = copy(30, 100), b = copy(70, 120);
  assert.deepEqual(template, saved);
  assert.equal(a.instances[0].refs.door, a.instances[1].refId);
  assert.equal(b.instances[0].refs.door, b.instances[1].refId);
  assert.notEqual(a.instances[1].refId, b.instances[1].refId);
  assert.equal(b.joints[0].a, b.instances[1].refId);
  assert.equal(b.instances[0].refs.outside, undefined);
  assert.deepEqual(a.instances.map(i => [i.name, i.layer, i.x, i.y]), [
    ["lever", "UI", 30, 100], ["door2", "Main", 34, 105],
  ]);
  assert.deepEqual(b.instances.map(i => i.name), ["lever2", "door3"]);
  assert.deepEqual(b.joints[0].to, { x: 78, y: 129 });
  assert.deepEqual(b.joints[0].from, { x: 1, y: 2 });
});
