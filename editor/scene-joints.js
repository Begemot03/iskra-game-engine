import { defaultObject } from "../runtime/schema.js";
import { localAnchor } from "../runtime/joint-anchors.js";

export const jointNames = { revolute: "Шарнир", distance: "Стержень", rope: "Верёвка" };

export function addJoint(scene, kind, a, b, start, end) {
  const joint = {
    kind, a: a.refId ||= crypto.randomUUID(), b: b ? (b.refId ||= crypto.randomUUID()) : null,
    from: localAnchor(a, start), to: localAnchor(b, end),
  };
  if (kind !== "revolute") joint.length = Math.hypot(end.x - start.x, end.y - start.y);
  (scene.joints ||= []).push(joint);
  return joint;
}

export function addRagdoll(project, scene, layer, x, y) {
  const parts = [];
  function part(role, width, height, dx, dy, color) {
    let def = project.objects.find((o) => o.ragdollPart === role);
    if (!def) {
      const base = "Ragdoll" + role;
      let name = base, n = 2;
      while (project.objects.some((o) => o.name === name)) name = base + n++;
      def = Object.assign(defaultObject("sprite", name), {
        ragdollPart: role, width, height, color, folder: "Ragdoll", behaviors: [{ type: "physics" }],
      });
      project.objects.push(def);
    }
    const inst = { type: def.name, layer, x: x + dx, y: y + dy };
    scene.instances.push(inst);
    parts.push(inst);
    return inst;
  }
  function hinge(a, b, dx, dy) {
    const point = { x: x + dx, y: y + dy };
    addJoint(scene, "revolute", a, b, point, point);
  }
  const torso = part("Torso", 24, 36, 0, 0, "#467692");
  const head = part("Head", 18, 18, 0, -29, "#dba476");
  hinge(torso, head, 0, -19);
  for (const side of [-1, 1]) {
    const arm = part("UpperArm", 9, 18, side * 18, -8, "#6896ae");
    const hand = part("Forearm", 8, 16, side * 18, 11, "#dba476");
    const thigh = part("Thigh", 10, 20, side * 7, 30, "#435677");
    const shin = part("Shin", 9, 20, side * 7, 52, "#687c9a");
    hinge(torso, arm, side * 13, -15);
    hinge(arm, hand, side * 18, 2);
    hinge(torso, thigh, side * 7, 19);
    hinge(thigh, shin, side * 7, 41);
  }
  return parts;
}
