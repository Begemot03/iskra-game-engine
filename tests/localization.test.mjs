import test from "node:test";
import assert from "node:assert/strict";
import { matchLocale, translate } from "../runtime/localization.js";

test("regional fallback uses the plural rules of the translated message", () => {
  const catalog = {
    defaultLocale: "ru",
    translations: {
      ru: { "coins.one": "{count} монета", "coins.few": "{count} монеты" },
      en: { play: "Play" },
      "en-GB": { play: "" },
    },
  };
  const locale = matchLocale(Object.keys(catalog.translations), "EN-gb");
  assert.equal(locale, "en-GB");
  assert.equal(translate(catalog, locale, "play"), "Play");
  assert.equal(translate(catalog, locale, "coins", { count: 22 }), "22 монеты");
  assert.equal(translate(catalog, locale, "missing"), "missing");
  assert.equal(translate(undefined, "", "missing", {}, "Играть"), "Играть");
});

test("turning plural forms off keeps placeholders and restores forms when re-enabled", () => {
  const catalog = {
    defaultLocale: "ru",
    translations: { ru: { score: "Очки {score}", "score.few": "{count} очка" } },
    pluralKeys: { score: false },
  };
  const params = { count: 22, score: 22 };
  assert.equal(translate(catalog, "ru", "score", params), "Очки 22");
  catalog.pluralKeys.score = true;
  assert.equal(translate(catalog, "ru", "score", params), "22 очка");
  assert.equal(translate(catalog, "ru", "score", { score: 4 }), "Очки 4");
});
