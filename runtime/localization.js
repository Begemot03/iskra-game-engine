// Shared by the runtime and the scene preview.
export function matchLocale(locales, requested) {
  if (typeof requested !== "string") return;
  let tag = requested.toLowerCase();
  while (tag) {
    const exact = locales.find((locale) => locale.toLowerCase() === tag);
    if (exact) return exact;
    const cut = tag.lastIndexOf("-");
    if (cut < 0) return locales.find((locale) => locale.toLowerCase().startsWith(tag + "-"));
    tag = tag.slice(0, cut);
  }
}

const pluralRules = new Map();
export function pluralRule(locale) {
  let rule = pluralRules.get(locale);
  if (!rule) {
    rule = new Intl.PluralRules(locale);
    pluralRules.set(locale, rule);
  }
  return rule;
}

function message(dict, key) {
  return Object.hasOwn(dict, key) && typeof dict[key] === "string" && dict[key] !== "" ? dict[key] : undefined;
}

function lookup(dicts, locale, key, count) {
  let tag = locale;
  while (tag) {
    const dict = dicts?.[tag];
    if (dict) {
      if (Number.isFinite(count)) {
        const form = message(dict, key + "." + pluralRule(tag).select(count)) ?? message(dict, key + ".other");
        if (form !== undefined) return form;
      }
      const value = message(dict, key);
      if (value !== undefined) return value;
    }
    const cut = tag.lastIndexOf("-");
    if (cut < 0) break;
    tag = tag.slice(0, cut);
  }
}

export function translate(catalog, locale, key, params, fallback = key) {
  const dicts = catalog?.translations;
  const count = catalog?.pluralKeys?.[key] === false ? undefined : params?.count;
  const text = lookup(dicts, locale, key, count)
    ?? (catalog?.defaultLocale !== locale ? lookup(dicts, catalog?.defaultLocale, key, count) : undefined)
    ?? fallback;
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (token, name) => Object.hasOwn(params, name) ? String(params[name]) : token);
}
