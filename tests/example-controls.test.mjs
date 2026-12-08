import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { draw, game } from "../runtime/iskra.js";
import Race from "../examples/racing/scripts/Race.js";
import Patrol from "../examples/shooter/scripts/Patrol.js";
import Flagship from "../examples/shooter/scripts/Flagship.js";

function project(example) {
  return JSON.parse(readFileSync(new URL(`../examples/${example}/project.json`, import.meta.url), "utf8"));
}

test("racing controls connect each pad to its keyboard and gamepad action", t => {
  const racing = project("racing");
  const race = racing.scenes.find(scene => scene.name === "Race");
  const named = new Map();
  for (const placement of race.instances.filter(instance => instance.name)) {
    const type = racing.objects.find(object => object.name === placement.type);
    const config = type.behaviors?.find(behavior => behavior.type === "button");
    named.set(placement.name, { ...placement, button: config && { ...config } });
  }
  t.mock.method(game, "find", name => named.get(name));
  t.mock.method(game, "all", () => []);
  new Race().onStart();
  const bindings = name => racing.settings.inputActions.find(action => action.name === named.get(name).button.inputAction);
  assert.deepEqual(bindings("leftPad"), { name: "laneLeft", keys: ["left", "a"], buttons: ["left"] });
  assert.deepEqual(bindings("rightPad"), { name: "laneRight", keys: ["right", "d"], buttons: ["right"] });
  assert.deepEqual(bindings("boostPad"), { name: "boost", keys: ["space"], buttons: ["a"] });
});

test("shooter keeps the impulse pad separate from fire", () => {
  const shooter = project("shooter");
  const patrol = shooter.scenes.find(scene => scene.name === "Patrol");
  const pad = patrol.instances.find(instance => instance.name === "impulsePad");
  const type = shooter.objects.find(object => object.name === pad.type);
  assert.equal(type.behaviors.find(behavior => behavior.type === "button").inputAction, "impulse");
  assert.deepEqual(shooter.settings.inputActions, [
    { name: "fire", keys: ["space"], buttons: ["a"] },
    { name: "impulse", keys: ["x"], buttons: ["b"] },
  ]);
});

test("paused gameplay redraws the race guide and impulse without advancing either scene", t => {
  t.mock.getter(game, "paused", () => true);
  t.mock.method(game, "all", () => [{ guide: true, y: 40, gapX: 120 }]);
  const lines = t.mock.method(draw, "line", () => {});
  const circles = t.mock.method(draw, "circle", () => {});
  const race = new Race();
  race.car = { y: 320 };
  race.onUpdate(0);
  const patrol = new Patrol();
  patrol.ship = { x: 400, y: 200 };
  patrol.ripple = 0.2;
  patrol.onUpdate(0);
  assert.equal(lines.mock.callCount(), 2);
  assert.equal(circles.mock.callCount(), 1);
  assert.equal(patrol.ripple, 0.2);
});

test("flagship locks its target, fires on schedule and takes damage only through the open core", t => {
  const definition = project("shooter").objects.find(object => object.name === "Flagship");
  assert.equal(definition.script, "scripts/Flagship.js");
  let now = 0;
  const player = { x: 420 };
  t.mock.getter(game, "time", () => now);
  t.mock.method(game, "find", () => player);
  const shots = t.mock.method(globalThis, "spawn", () => {});
  const timers = [];
  const boss = Object.create(Flagship.prototype);
  Object.defineProperty(boss, "x", { value: 510 });
  boss.after = (delay, run) => timers.push({ at: now + delay, run });
  boss.flash = () => {};
  boss.onCreate();
  assert.equal(boss.hitAt(510), false);
  player.x = 560;
  now = 1.15; // A frame crosses the first volley's deadline.
  boss.update_aim();
  assert.equal(boss.state, "fire");
  assert.deepEqual(timers.map(timer => +timer.at.toFixed(2)), [1.4, 1.7, 2]);
  for (const timer of timers) { now = timer.at; timer.run(); }
  assert.deepEqual(shots.mock.calls.map(call => call.arguments[1]), [380, 420, 460, 380, 420, 460, 380, 420, 460]);
  assert.equal(boss.state, "vulnerable");
  assert.equal(boss.hitAt(532), false);
  assert.equal(boss.hitAt(531), true);
  assert.equal(boss.hull, 11);
  now = 4.6;
  boss.update_vulnerable();
  assert.equal(boss.state, "aim");
  assert.equal(boss.targetX, 560);
});
