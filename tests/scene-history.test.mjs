import test from "node:test";
import assert from "node:assert/strict";
import { sceneHistory } from "../editor/scene-history.js";

test("moves and brush strokes survive structural undo, rename and redo", () => {
  const actor = { type: "Player", x: 4, y: 8 };
  const map = { type: "Map", tiles: { data: [-1, 2] } };
  const scene = { name: "Level", instances: [actor, map] };
  const history = sceneHistory(() => scene);
  history.recordMove([actor]);
  actor.x = 12;
  const paint = history.beginStroke(map);
  paint(0, 1); paint(0, 3); paint(1, 4);
  history.snapshot();
  scene.instances.shift();
  history.updateInstances(i => { if (i.type === "Player") i.type = "Hero"; });
  scene.name = "New level";

  history.undo();
  history.undo();
  history.undo();
  assert.deepEqual(scene.instances[0], { type: "Hero", x: 4, y: 8 });
  assert.deepEqual(scene.instances[1].tiles.data, [-1, 2]);
  history.redo();
  history.redo();
  assert.equal(scene.instances[0].x, 12);
  assert.deepEqual(scene.instances[1].tiles.data, [3, 4]);
  history.redo();
  assert.equal(scene.instances.length, 1);
  assert.equal(scene.name, "New level");
});
