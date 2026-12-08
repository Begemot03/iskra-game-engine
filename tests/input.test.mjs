import test from "node:test";
import assert from "node:assert/strict";
import { input } from "../runtime/iskra.js";

test("idle keyboard queries return false on the first frame", () => {
  for (const key of ["left", "right", "space", "r", "shift"]) {
    assert.equal(input.down(key), false);
    assert.equal(input.pressed(key), false);
    assert.equal(input.released(key), false);
  }
});
