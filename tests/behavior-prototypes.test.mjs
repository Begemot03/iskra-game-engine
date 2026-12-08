import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Instance, Sprite, Text, TiledBackground, Tilemap, Particles, Skeleton } from "../runtime/iskra.js";

test("behavior property names in the editor and external IDE match runtime collisions", () => {
  const reserved = JSON.parse(readFileSync(new URL("../editor/behavior-prototypes.json", import.meta.url), "utf8"));
  const kinds = { base: Instance, sprite: Sprite, text: Text, tiled: TiledBackground, tilemap: Tilemap, particles: Particles, skeleton: Skeleton };
  for (const [kind, cls] of Object.entries(kinds)) {
    const names = new Set(Object.getOwnPropertyNames(cls.prototype));
    if (kind === "base") for (const key of Object.getOwnPropertyNames(Object.prototype)) names.add(key);
    assert.deepEqual(reserved[kind], [...names].sort(), kind);
  }
});
