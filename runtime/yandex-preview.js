// Local fixtures for F5. Receipts and scores survive reloading the preview.
const catalog = [
  { id: "coins100", title: "100 монет", priceValue: "10" },
  { id: "no_ads", title: "Отключить рекламу", priceValue: "50" },
];
const currencyImage = "data:image/svg+xml," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="14" fill="gold"/><text x="16" y="22" text-anchor="middle" font-size="18">¤</text></svg>'
);
const playerID = "preview-player";
const playerName = "Игрок превью";

export function createYandexPreview({ projectName, pause, mute }) {
  const prefix = "iskra-preview:yandex:" + JSON.stringify([location.pathname, projectName]) + ":";
  const read = (key, fallback) => JSON.parse(localStorage.getItem(prefix + key)) ?? fallback;
  const write = (key, value) => localStorage.setItem(prefix + key, JSON.stringify(value));
  const signedIn = () => sessionStorage.getItem(prefix + "login") === "1";
  function confirmDialog(message) {
    pause(true);
    mute("platform", true);
    try { return window.confirm(message); }
    finally { mute("platform", false); pause(false); }
  }
  function rows(name) {
    const scores = [
      { publicName: "Маша", uniqueID: "demo-1", score: 200 },
      { publicName: "Саша", uniqueID: "demo-2", score: 100 },
    ];
    const own = read("board:" + name, null);
    if (own) scores.push({ publicName: playerName, uniqueID: playerID, ...own });
    return scores.sort((a, b) => b.score - a.score).map((row, i) => ({
      rank: i + 1, score: row.score, extraData: row.extraData || "",
      player: { publicName: row.publicName, uniqueID: row.uniqueID, getAvatarSrc: () => "", getAvatarSrcSet: () => "" },
    }));
  }
  return {
    async user() { return signedIn() ? { name: playerName, avatar: "" } : null; },
    async login() {
      if (!signedIn() && !confirmDialog("Войти как «Игрок превью»?")) return null;
      sessionStorage.setItem(prefix + "login", "1");
      return { name: playerName, avatar: "" };
    },
    payments: {
      async getCatalog() {
        return catalog.map(product => ({
          ...product, description: "Тестовый товар", imageURI: currencyImage, priceCurrencyCode: "TEST",
          price: product.priceValue + " TEST", getPriceCurrencyImage: () => currencyImage,
        }));
      },
      async purchase(id) {
        if (typeof id !== "string" || !id.trim()) throw new Error("Укажите ID товара");
        if (!confirmDialog("Подтвердить тестовую покупку «" + id + "»?")) throw new Error("Покупка отменена");
        const purchase = { productID: id, purchaseToken: crypto.randomUUID(), developerPayload: "" };
        write("purchases", [...read("purchases", []), purchase]);
        return purchase;
      },
      async getPurchases() { return read("purchases", []); },
      async consumePurchase(token) {
        const pending = read("purchases", []);
        const next = pending.filter(item => item.purchaseToken !== token);
        if (next.length === pending.length) throw new Error("Покупка не найдена");
        write("purchases", next);
      },
    },
    leaderboards: {
      async setScore(name, score, extraData = "") {
        if (!signedIn()) return false;
        write("board:" + name, { score, extraData });
        return true;
      },
      async getPlayerEntry(name) {
        return signedIn() ? rows(name).find(row => row.player.uniqueID === playerID) || null : null;
      },
      async getEntries(name, { includeUser = false, quantityTop = 5, quantityAround = 5 } = {}) {
        const all = rows(name);
        const rank = includeUser && signedIn() ? all.find(row => row.player.uniqueID === playerID)?.rank || 0 : 0;
        const entries = all.filter(row => row.rank <= quantityTop || (rank && Math.abs(row.rank - rank) <= quantityAround));
        const ranges = [];
        for (const { rank } of entries) {
          const last = ranges[ranges.length - 1];
          if (last && last.start + last.size === rank - 1) last.size++;
          else ranges.push({ start: rank - 1, size: 1 });
        }
        return {
          entries, userRank: rank, ranges,
          leaderboard: {
            name, appID: "preview", default: false, title: { ru: name },
            description: { invert_sort_order: false, sort_order: "DESC", score_format: { type: "numeric", options: { decimal_offset: 0 } } },
          },
        };
      },
    },
  };
}
