// Check the structured links used by the runtime against the current project.
export async function projectProblems(project, files, readFile) {
  const issues = [];
  const paths = new Set(files);
  const types = new Map(project.objects.map((o) => [o.name, o]));
  const scenes = new Set(project.scenes.map((s) => s.name));
  const placedTypes = new Set();
  const actions = new Set((project.settings.inputActions || []).map((a) => a.name));
  const report = (owner, message) => issues.push({ ...owner, message });

  function checkFile(path, owner, required = false, relativeTo = "") {
    if (!path) {
      if (required) report(owner, "Не указан файл");
      return;
    }
    // Absolute URLs are not files in the project. Resolve local paths as the player does.
    if (/^(?:[a-z][a-z\d+.-]*:|\/)/i.test(path)) return;
    try {
      const resolved = new URL(path, new URL(relativeTo, "https://project.invalid/"));
      const file = decodeURIComponent(resolved.pathname.slice(1));
      if (paths.has(file)) return file;
    } catch { /* Report the original path so it can be corrected in the editor. */ }
    report(owner, `Нет файла «${path}»`);
  }
  function checkScene(name, owner) {
    if (!scenes.has(name)) report(owner, name ? `Нет сцены «${name}»` : "Не выбрана сцена назначения");
  }
  const settings = { label: "Настройки проекта" };
  if (project.settings.startScene) checkScene(project.settings.startScene, settings);
  checkFile(project.settings.mainScript, settings);
  const skeletons = [];
  for (const kind of ["images", "sounds", "fonts", "skeletons"]) {
    for (const asset of project.assets?.[kind] || []) {
      const owner = { label: asset.name, asset, kind };
      const file = checkFile(asset.file, owner, true);
      if (file && kind === "skeletons") skeletons.push({ file, owner });
    }
  }

  function checkInstances(container, owner, layers) {
    for (const [index, inst] of (container.instances || []).entries()) {
      const target = { ...owner, inst, label: owner.label + " → " + (inst.name || `${inst.type} №${index + 1}`) };
      const object = types.get(inst.type);
      placedTypes.add(inst.type);
      if (!object) report(target, `Нет типа объекта «${inst.type}»`);
      const layer = inst.props?.layer ?? inst.layer;
      if (layers && layer != null && !layers.includes(layer) && !(Number.isInteger(layer) && layer >= 0 && layer < layers.length)) {
        report(target, `Нет слоя «${layer}»`);
      }
      const button = object?.behaviors?.find((b) => b.type === "button" && b.enabled !== false);
      if (button?.clickAction === "gotoScene") {
        const override = inst.props?.buttonTargetScene;
        if (override || !button.targetScene) checkScene(override || button.targetScene, target);
      }
    }
  }
  for (const scene of project.scenes) {
    const owner = { label: "Сцена " + scene.name, scene };
    checkFile(scene.script, owner);
    checkInstances(scene, owner, scene.layers?.length ? scene.layers.map((l) => l.name) : ["Main"]);
  }
  for (const template of project.templates || []) {
    checkInstances(template, { label: "Шаблон " + template.name, template }, null);
  }
  for (const object of project.objects) {
    const owner = { label: object.name, object };
    checkFile(object.script, owner);
    for (const b of object.behaviors || []) {
      const behavior = { ...owner, pane: "beh" };
      if (b.type === "script") checkFile(b.script, behavior, true);
      if (b.type !== "button" || b.enabled === false) continue;
      if (b.clickAction === "gotoScene" && (b.targetScene || !placedTypes.has(object.name))) checkScene(b.targetScene, behavior);
      if (b.inputAction && !actions.has(b.inputAction)) report(behavior, `Нет действия ввода «${b.inputAction}»`);
    }
  }
  await Promise.all(skeletons.map(async ({ file, owner }) => {
    try {
      const data = JSON.parse(await readFile(file));
      if (!data?.atlas?.image) report(owner, "Не указан файл атласа");
      else checkFile(data.atlas.image, owner, true, owner.asset.file);
    } catch (error) {
      report(owner, `Не удалось прочитать скелет «${file}»: ${error.message}`);
    }
  }));
  return issues;
}
