// Game portals: one API for Poki, CrazyGames, Yandex Games and a plain web build.
// The target is chosen at build time (Settings → Build → Platform, or `iskra build --platform poki`);
// the build adds the portal's SDK <script> to index.html and the runtime picks the matching adapter.
// In the editor preview ads are simulated with an overlay, so the whole flow can be tested offline.

export const PLATFORMS = { web: "Веб (без SDK)", poki: "Poki", crazygames: "CrazyGames", yandex: "Яндекс Игры" };
export const SDK_URLS = {
  poki: "https://game-cdn.poki.com/scripts/v2/poki-sdk.js",
  crazygames: "https://sdk.crazygames.com/crazygames-sdk-v3.js",
  yandex: "/sdk.js",
};

let H = null; // hooks from the runtime: { pause(bool), mute(bool), log(msg), emit(name, ...args) }
let A = null; // active adapter
let gameplay = false, adPlaying = false, loaded = false;
let readyResolve;
const ready = new Promise((r) => (readyResolve = r));

const log = (...a) => { if (H && H.dev) H.log("[" + platform.name + "] " + a.join(" ")); };
const safe = (fn, fallback) => { try { return fn(); } catch (e) { console.warn("[platform]", e); return fallback; } };
const navLang = () => (navigator.language || "en").slice(0, 2).toLowerCase();
const navDevice = () => (/iPad|Tablet/i.test(navigator.userAgent) ? "tablet" : /Mobi|Android|iPhone/i.test(navigator.userAgent) ? "mobile" : "desktop");
async function paymentsUnavailable() { throw new Error("Покупки недоступны на этой площадке"); }

// ------------------------------------------------------------------ adapters
/** Plain web build: no ads, local storage. */
const web = {
  name: "web",
  async init() {},
  loadingStart() {}, loadingFinished() {},
  gameplayStart() {}, gameplayStop() {}, happyTime() {},
  async interstitial() { return false; },
  async rewarded() { return false; },
  async hasAdblock() { return false; },
  language: navLang, device: navDevice,
  async user() { return null; },
  async login() { return null; },
  async shareURL(params) { const u = new URL(location.href); for (const [k, v] of Object.entries(params || {})) u.searchParams.set(k, v); return u.href; },
  urlParam: (k) => new URLSearchParams(location.search).get(k),
  storage: null,
  payments: { getCatalog: paymentsUnavailable, purchase: paymentsUnavailable, getPurchases: paymentsUnavailable, consumePurchase: paymentsUnavailable },
  leaderboards: {
    async getEntries() { throw new Error("Лидерборды недоступны на этой площадке"); },
    async getPlayerEntry() { return null; },
    async setScore() { return false; },
  },
};

/** Simulator used in the editor preview: logs every call and shows fake ads. */
function simulator(target) {
  return {
    ...web,
    name: target,
    simulated: true,
    loadingFinished() { log("loadingFinished"); },
    gameplayStart() { log("gameplayStart"); },
    gameplayStop() { log("gameplayStop"); },
    happyTime() { log("happyTime"); },
    async interstitial() { if (target === "web") return false; log("реклама (межстраничная)"); return fakeAd(false); },
    async rewarded() { if (target === "web") return false; log("реклама за награду"); return fakeAd(true); },
  };
}
function fakeAd(rewarded) {
  return new Promise((resolve) => {
    const box = document.createElement("div");
    box.style.cssText = "position:fixed;inset:0;z-index:1000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:rgba(10,10,14,.94);color:#eee;font:15px/1.4 system-ui,sans-serif;text-align:center";
    const title = document.createElement("div");
    title.innerHTML = `<b style="font-size:20px">${rewarded ? "Реклама за награду" : "Реклама"}</b><br><span style="opacity:.6">симуляция в превью — в сборке здесь будет реклама ${PLATFORMS[platform.name] || ""}</span>`;
    box.append(title);
    const row = document.createElement("div");
    row.style.cssText = "display:flex;gap:10px";
    const button = (label, ok) => {
      const b = document.createElement("button");
      b.textContent = label;
      b.style.cssText = "font:inherit;padding:8px 16px;border-radius:6px;border:1px solid #555;background:#26262e;color:#eee;cursor:pointer";
      b.onclick = () => { box.remove(); resolve(ok); };
      row.append(b);
    };
    if (rewarded) { button("Досмотреть (награда)", true); button("Закрыть раньше", false); }
    else { const t = document.createElement("div"); t.style.opacity = ".6"; t.textContent = "закроется через 1.5 сек"; box.append(t); setTimeout(() => { box.remove(); resolve(true); }, 1500); }
    box.append(row);
    document.body.append(box);
  });
}

/** Poki: https://developers.poki.com/guide/sdk-html5 */
function poki() {
  const S = () => window.PokiSDK;
  return {
    ...web,
    name: "poki",
    get raw() { return S(); },
    async init() {
      if (!S()) throw new Error("PokiSDK не загрузился (блокировщик рекламы?)");
      await S().init().catch(() => {}); // a rejected init (adblock) still allows the game to run
    },
    loadingFinished() { S().gameLoadingFinished(); },
    gameplayStart() { S().gameplayStart(); },
    gameplayStop() { S().gameplayStop(); },
    async interstitial(onStart) { await S().commercialBreak(onStart); return true; },
    // the callback form works in every SDK v2 version; the { size, onStart } form only in newer ones
    async rewarded(onStart, size) { return !!(await S().rewardedBreak(size ? { size, onStart } : onStart)); },
    async shareURL(params) { return S().shareableURL(params || {}); },
    urlParam: (k) => safe(() => S().getURLParam(k), null),
  };
}

/** CrazyGames: https://docs.crazygames.com/sdk/intro/ */
function crazygames() {
  const S = () => window.CrazyGames && window.CrazyGames.SDK;
  const ad = (type, onStart) => new Promise((resolve) => {
    S().ad.requestAd(type, {
      adStarted: () => onStart && onStart(),
      adFinished: () => resolve(true),
      adError: (e) => { log("реклама не показана:", e && (e.code || e.message)); resolve(false); },
    });
  });
  return {
    ...web,
    name: "crazygames",
    get raw() { return S(); },
    async init() {
      if (!S()) throw new Error("CrazyGames SDK не загрузился (блокировщик рекламы?)");
      await S().init();
      if (S().environment === "disabled") throw new Error("CrazyGames SDK отключён на этом домене (работает на crazygames.com и localhost)");
      const apply = (st) => H.mute("platform", !!(st && st.muteAudio));
      apply(S().game.settings);
      S().game.addSettingsChangeListener(apply);
    },
    loadingStart() { S().game.loadingStart(); },
    loadingFinished() { S().game.loadingStop(); },
    gameplayStart() { S().game.gameplayStart(); },
    gameplayStop() { S().game.gameplayStop(); },
    happyTime() { S().game.happytime(); },
    interstitial: (onStart) => ad("midgame", onStart),
    rewarded: (onStart) => ad("rewarded", onStart),
    hasAdblock: () => S().ad.hasAdblock(),
    language: () => (safe(() => S().user.systemInfo.locale, "") || navigator.language || "en").slice(0, 2).toLowerCase(),
    device: () => safe(() => S().user.systemInfo.device.type, "") || navDevice(),
    async user() { const u = await S().user.getUser(); return u ? { name: u.username, avatar: u.profilePictureUrl } : null; },
    async login() { const u = await S().user.showAuthPrompt().catch(() => null); return u ? { name: u.username, avatar: u.profilePictureUrl } : null; },
    async shareURL(params) { return S().game.inviteLink(params || {}); },
    urlParam: (k) => safe(() => S().game.getInviteParam(k), null) ?? new URLSearchParams(location.search).get(k),
    // cloud save: synced to the player's CrazyGames account (falls back to local storage inside the SDK)
    storage: { get: (k) => S().data.getItem(k), set: (k, v) => S().data.setItem(k, v), remove: (k) => S().data.removeItem(k) },
  };
}

// ------------------------------------------------------------------ public API
async function runAd(kind, size) {
  await ready;
  if (adPlaying) return false;
  adPlaying = true;
  const wasGameplay = gameplay;
  let started = false;
  const onStart = () => { if (started) return; started = true; H.pause(true); H.mute("ad", true); H.emit("adStart", kind); };
  if (wasGameplay) platform.gameplayStop();
  let ok = false;
  try {
    // pause right away: some SDKs call onStart late or not at all
    onStart();
    ok = kind === "rewarded" ? await A.rewarded(onStart, size) : await A.interstitial(onStart);
  } catch (e) {
    console.warn("[platform] реклама:", e);
    ok = false;
  } finally {
    adPlaying = false;
    H.mute("ad", false);
    H.pause(false);
    H.emit("adEnd", kind, ok);
    if (wasGameplay) platform.gameplayStart();
  }
  return ok;
}

/**
 * Game portal API. Same calls work everywhere: on a plain web build
 * ads simply return false.
 */
export const platform = {
  /** "poki" | "crazygames" | "yandex" | "web" */
  get name() { return A ? A.name : "web"; },
  get isPoki() { return this.name === "poki"; },
  get isCrazyGames() { return this.name === "crazygames"; },
  get isYandex() { return this.name === "yandex"; },
  /** true in the editor preview (ads are simulated) */
  get simulated() { return !!(A && A.simulated); },
  /** Resolves when the SDK is initialised. */
  ready,
  /** Is an ad on screen right now (the game is paused and muted automatically). */
  get adPlaying() { return adPlaying; },
  get gameplayActive() { return gameplay; },
  /** The player is actually playing (level started, resumed after pause/menu, revived). */
  gameplayStart() { if (gameplay) return; gameplay = true; if (loaded) safe(() => A.gameplayStart()); },
  /** Gameplay stopped: pause, menu, level end, death screen. */
  gameplayStop() { if (!gameplay) return; gameplay = false; if (loaded) safe(() => A.gameplayStop()); },
  /** A moment of joy (CrazyGames: level complete, record). Does nothing elsewhere. */
  happyTime() { safe(() => A.happyTime()); },
  /** Interstitial ad at a natural break (between levels, after death). The portal decides if it is actually shown. → true if shown */
  showAd() { return runAd("interstitial"); },
  /** Rewarded ad. → true if the player watched it to the end (give the reward). size (Poki): "small" | "medium" | "large" */
  showRewardedAd(size) { return runAd("rewarded", size); },
  /** Is an ad blocker detected (CrazyGames). */
  async hasAdblock() { await ready; return safe(() => A.hasAdblock(), Promise.resolve(false)); },
  /** Player language, two letters: "ru", "en", … */
  get language() { return safe(() => A.language(), navLang()); },
  /** "desktop" | "mobile" | "tablet" | "tv" */
  get device() { return safe(() => A.device(), navDevice()); },
  get isMobile() { const device = this.device; return device === "mobile" || device === "tablet"; },
  /** Logged-in portal user { name, avatar } or null. */
  async getUser() { await ready; return Promise.resolve(safe(() => A.user(), null)).catch(() => null); },
  /** Ask the player to log in. → user or null */
  async login() { await ready; return Promise.resolve(safe(() => A.login(), null)).catch(() => null); },
  /** Link to the game with parameters. */
  async shareURL(params = {}) { await ready; return A.shareURL(params); },
  /** Parameter from the share link the game was opened with. */
  urlParam(name) { return safe(() => A.urlParam(name), null); },
  payments: {
    async getCatalog() { await ready; return A.payments.getCatalog(); },
    async purchase(id) { await ready; return A.payments.purchase(id); },
    async getPurchases() { await ready; return A.payments.getPurchases(); },
    async consumePurchase(token) { await ready; return A.payments.consumePurchase(token); },
  },
  leaderboards: {
    async setScore(name, score, extraData) {
      if (!Number.isFinite(score) || score < 0) throw new RangeError("Результат должен быть неотрицательным числом");
      await ready;
      return A.leaderboards.setScore(name, score, extraData);
    },
    async getEntries(name, options) { await ready; return A.leaderboards.getEntries(name, options); },
    async getPlayerEntry(name) { await ready; return A.leaderboards.getPlayerEntry(name); },
  },
  /** The underlying SDK instance for anything not wrapped here. */
  get sdk() { return A ? A.raw || null : null; },
};

/** Called by the runtime at boot. simulate: editor preview. */
export async function initPlatform(target, simulate, hooks) {
  H = hooks;
  target = PLATFORMS[target] ? target : "web";
  try {
    if (simulate) {
      A = simulator(target);
      if (target === "yandex") {
        const { createYandexPreview } = await import("./yandex-preview.js");
        Object.assign(A, createYandexPreview(hooks));
      }
    } else if (target === "yandex") {
      const { createYandex } = await import("./yandex.js");
      A = createYandex(web, hooks);
    } else {
      A = target === "poki" ? poki() : target === "crazygames" ? crazygames() : web;
    }
    await A.init();
  } catch (e) {
    console.warn("[platform]", e.message || e, "— игра работает без SDK");
    A = { ...web, name: target, failed: true };
  }
  safe(() => A.loadingStart());
  readyResolve();
  return A;
}
/** Loading finished: tell the portal, then send a gameplayStart requested during loading (portals want this order). */
export function platformLoaded() {
  if (loaded) return;
  loaded = true;
  safe(() => A.loadingFinished());
  if (gameplay) safe(() => A.gameplayStart());
}
/** Storage backend of the active portal (or null for localStorage). */
export function platformStorage() { return A && !A.failed ? A.storage : null; }
