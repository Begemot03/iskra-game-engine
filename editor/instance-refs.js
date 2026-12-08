export { remapCopiedRefs } from "../runtime/template-placement.js";

export function pruneJoints(scene) {
  if (!scene.joints) return;
  const ids = new Set(scene.instances.map((i) => i.refId).filter(Boolean));
  scene.joints = scene.joints.filter((j) => ids.has(j.a) && (j.b === null || ids.has(j.b)));
}
