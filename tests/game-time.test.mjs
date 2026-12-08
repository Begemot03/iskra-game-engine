import test from "node:test";
import assert from "node:assert/strict";
import { cooldown, game, tween } from "../runtime/iskra.js";

test("each cooldown uses its own deadline on the game clock", t => {
  let now = 0;
  t.mock.getter(game, "time", () => now);
  const shot = cooldown(0.25);
  const dash = cooldown(2);
  assert.equal(shot.tryUse(), true);
  assert.equal(dash.tryUse(), true);
  assert.equal(shot.tryUse(), false);
  now = 0.24;
  assert.equal(shot.tryUse(), false);
  now = 0.25;
  assert.equal(shot.tryUse(), true);
  assert.equal(dash.tryUse(), false);
  now = 2;
  assert.equal(dash.tryUse(), true);
});

test("explicit cancellation releases an awaiting script exactly once", async () => {
  const title = { opacity: 1 };
  const animation = tween(title, { opacity: 0 }, 2);
  animation.cancel();
  animation.cancel();
  assert.equal(await animation, false);
  assert.equal(title.opacity, 1);
});
