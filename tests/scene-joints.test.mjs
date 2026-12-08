import test from "node:test";
import assert from "node:assert/strict";
import { addRagdoll } from "../editor/scene-joints.js";
import { remapCopiedRefs, pruneJoints } from "../editor/instance-refs.js";
import { worldAnchor } from "../runtime/joint-anchors.js";

test("a copied ragdoll has independent bodies and coincident hinge anchors", () => {
  const project = { objects: [] }, scene = { instances: [] };
  const parts = addRagdoll(project, scene, "Main", 160, 240);
  assert.equal(parts.length, 10);
  assert.equal(scene.joints.length, 9);
  const copies = structuredClone(parts);
  for (const inst of copies) inst.x += 100;
  const joints = remapCopiedRefs(copies, new Set(), scene.joints);
  assert.equal(joints.length, 9);
  const bodies = new Map(copies.map((i) => [i.refId, i]));
  assert.ok(parts.every((i) => !bodies.has(i.refId)));
  for (const j of joints) {
    assert.ok(bodies.has(j.a) && bodies.has(j.b));
    assert.deepEqual(worldAnchor(bodies.get(j.a), j.from), worldAnchor(bodies.get(j.b), j.to));
  }
  const count = project.objects.length;
  addRagdoll(project, scene, "Main", 400, 240);
  assert.equal(project.objects.length, count);
  scene.instances = scene.instances.filter((i) => !parts.includes(i));
  pruneJoints(scene);
  assert.equal(scene.joints.length, 9);
});
