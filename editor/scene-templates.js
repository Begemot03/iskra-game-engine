import { pruneJoints } from "./instance-refs.js";
import { pruneExternalRefs, translateGroup, prepareTemplate } from "../runtime/template-placement.js";

export function pruneTemplateLinks(template) {
  pruneJoints(template);
  pruneExternalRefs(template.instances);
}

export function captureTemplate(name, scene, selection) {
  const instances = structuredClone(scene.instances.filter(inst => selection.has(inst)));
  const layers = scene.layers?.length ? scene.layers : [{ name: "Main" }];
  const defaultLayer = layers.find(l => l.name === "Main") || layers.find(l =>
    !l.parallax || (l.parallax[0] === 1 && l.parallax[1] === 1)) || layers[0];
  for (const inst of instances) {
    const requested = inst.props?.layer ?? inst.layer;
    const resolved = typeof requested === "number" ? layers[requested] : layers.find(l => l.name === requested);
    inst.layer = (resolved || defaultLayer).name;
    inst.x = inst.props?.x ?? inst.x ?? 0;
    inst.y = inst.props?.y ?? inst.y ?? 0;
    if (inst.props) {
      inst.name ??= inst.props.name;
      delete inst.props.layer;
      delete inst.props.x;
      delete inst.props.y;
      delete inst.props.name;
    }
  }
  const template = { name, instances, joints: structuredClone(scene.joints || []) };
  pruneTemplateLinks(template);
  // The first selected instance in draw order anchors each placement on the grid.
  translateGroup(instances, template.joints, -instances[0].x, -instances[0].y);
  return template;
}

export function copyTemplate(template, scene, layer, x, y) {
  const layers = new Set(scene.layers.map(item => item.name));
  const names = new Set(scene.instances.map(i => i.name ?? i.props?.name));
  return prepareTemplate(template, layers, names, layer, x, y);
}
