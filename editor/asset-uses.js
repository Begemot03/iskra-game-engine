// Structured project links; script mentions are reported separately by the editor.
import { UI_COMPONENTS } from "/runtime/schema.js";

export function assetUses(project, kind, name) {
  const matches = [];
  for (const object of project.objects) {
    function field(owner, key, label, pane, animation) {
      if (owner?.[key] === name) matches.push({ owner, key, object, label, pane, animation });
    }
    if (kind === "images") {
      field(object, "image", "Картинка", "kind");
      for (const [i, anim] of (object.animations || []).entries()) {
        const label = "Анимация " + anim.name;
        field(anim, "image", label, "anim", i);
        for (const [j, frame] of (anim.frames || []).entries()) {
          field(frame, "image", label + " · кадр " + (j + 1), "anim", i);
        }
      }
    } else if (kind === "skeletons") field(object, "skeleton", "Скелет", "kind");
    else if (kind === "fonts") field(object, "font", "Шрифт", "kind");
    else if (kind === "sounds") {
      for (const behavior of object.behaviors || []) {
        const schema = UI_COMPONENTS[behavior.type];
        for (const [key, param] of Object.entries(schema?.params || {})) {
          if (param.type === "sound") field(behavior, key, schema.title + " · " + param.label, "beh");
        }
      }
    }
  }
  if (kind === "fonts") {
    for (const scene of project.scenes) {
      for (const inst of scene.instances) {
        if (inst.props?.font === name) matches.push({ owner: inst.props, key: "font", scene, inst, label: inst.name || inst.type });
      }
    }
    for (const template of project.templates || []) {
      for (const inst of template.instances) {
        if (inst.props?.font === name) matches.push({ owner: inst.props, key: "font", template, inst, label: inst.name || inst.type });
      }
    }
  }
  return matches;
}
