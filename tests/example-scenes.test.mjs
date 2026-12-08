import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

for (const [example, level] of [["racing", "Race"], ["shooter", "Patrol"]]) {
  test(example + " starts in the menu and offers retry and menu after a round", () => {
    const file = new URL("../examples/" + example + "/project.json", import.meta.url);
    const project = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(project.settings.startScene, "Menu");
    assert.ok(project.scenes.some(scene => scene.name === level));

    function links(sceneName) {
      return project.scenes.find(scene => scene.name === sceneName).instances
        .filter(instance => instance.type === "SceneLink")
        .map(instance => [instance.vars.shortcut, instance.vars.destination]);
    }

    assert.deepEqual(links("Menu"), [["enter", level]]);
    assert.deepEqual(links("Result"), [["r", level], ["escape", "Menu"]]);
  });
}

test("each authored racing row has three lanes and an open passage", () => {
  const project = JSON.parse(readFileSync(new URL("../examples/racing/project.json", import.meta.url), "utf8"));
  const race = project.scenes.find(scene => scene.name === "Race");
  const sectors = race.instances.filter(instance => instance.type === "Sector");
  assert.deepEqual(sectors.map(sector => sector.vars.order).sort(), [1, 2, 3]);
  for (const sector of sectors) {
    for (const row of sector.vars.rows.trim().split(/\s+/)) {
      assert.match(row, /^[X.]{3}$/);
      assert.ok(row.includes("."), "Нет проезда в ряду " + row);
    }
  }
});

test("slingshot jobs contain targets, with a support puzzle and a barrel chain", () => {
  const project = JSON.parse(readFileSync(new URL("../examples/slingshot/project.json", import.meta.url), "utf8"));
  assert.equal(project.settings.startScene, "Menu");
  const jobs = project.scenes.filter(scene => scene.script === "scripts/Yard.js");
  assert.deepEqual(jobs.map(scene => scene.name), ["Yard", "Supports", "Foundry"]);
  for (const job of jobs) assert.ok(job.instances.some(instance => instance.type === "Target"));
  assert.ok(jobs[1].instances.some(instance => instance.type === "Beam"));
  const barrels = jobs[2].instances.filter(instance => instance.type === "Barrel");
  assert.ok(barrels.some((a, i) => barrels.slice(i + 1).some(b => Math.hypot(a.x - b.x, a.y - b.y) < 150)));
});
