import { createYandexStorage } from "./yandex-storage.js";

/** https://yandex.ru/dev/games/doc/ru/sdk */
export function createYandex(web, hooks) {
  let sdk, playerRequest;
  let pausedBySDK = false, wantsGameplay = false, reportedGameplay = false;
  let paymentOpen = false;
  const storage = createYandexStorage(hooks.projectName);

  function getPlayer() {
    if (!playerRequest) {
      playerRequest = sdk.getPlayer().catch((error) => { playerRequest = null; throw error; });
    }
    return playerRequest;
  }

  function updateGameplay() {
    if (pausedBySDK || wantsGameplay === reportedGameplay) return;
    if (wantsGameplay) sdk.features.GameplayAPI?.start();
    else sdk.features.GameplayAPI?.stop();
    reportedGameplay = wantsGameplay;
  }

  function pauseFromSDK(on) {
    if (pausedBySDK === on) return;
    pausedBySDK = on;
    hooks.pause(on);
    hooks.mute("platform", on);
    // The SDK itself stops and resumes the reported gameplay during its overlays.
    if (!on) updateGameplay();
  }

  function showAd(rewarded, onStart) {
    return new Promise((resolve) => {
      let earned = false;
      const callbacks = {
        onOpen: onStart,
        onClose: (wasShown) => resolve(rewarded ? earned : !!wasShown),
        onError: (error) => { console.warn("[yandex] Реклама недоступна", error); resolve(false); },
      };
      if (rewarded) {
        callbacks.onRewarded = () => { earned = true; };
        sdk.adv.showRewardedVideo({ callbacks });
      } else {
        sdk.adv.showFullscreenAdv({ callbacks });
      }
    });
  }

  async function user() {
    const player = await getPlayer();
    return player.isAuthorized() ? { name: player.getName(), avatar: player.getPhoto("small") } : null;
  }

  return {
    ...web,
    name: "yandex",
    get raw() { return sdk; },
    storage,
    async init() {
      if (!window.YaGames) throw new Error("SDK Яндекс Игр не загрузился");
      sdk = await window.YaGames.init();
      sdk.on("game_api_pause", () => pauseFromSDK(true));
      sdk.on("game_api_resume", () => pauseFromSDK(false));
      // The player selected a different save. Reboot game scripts with that player's data.
      if (sdk.EVENTS?.ACCOUNT_SELECTION_DIALOG_CLOSED) {
        sdk.on(sdk.EVENTS.ACCOUNT_SELECTION_DIALOG_CLOSED, () => location.reload());
      }
      await storage.connect(getPlayer);
    },
    loadingFinished() { sdk.features.LoadingAPI?.ready(); },
    gameplayStart() { wantsGameplay = true; updateGameplay(); },
    gameplayStop() { wantsGameplay = false; updateGameplay(); },
    interstitial: (onStart) => showAd(false, onStart),
    rewarded: (onStart) => showAd(true, onStart),
    language: () => sdk.environment.i18n.lang || web.language(),
    device: () => sdk.deviceInfo?.type || web.device(),
    user,
    async login() {
      if (!(await getPlayer()).isAuthorized()) {
        // Save guest progress before Yandex offers a choice between the two profiles.
        await storage.flush().catch((error) => console.warn("[yandex] Сохранение перед входом:", error));
        await sdk.auth.openAuthDialog();
        playerRequest = null;
        await storage.connect(getPlayer);
      }
      return user();
    },
    async shareURL(params) {
      const id = sdk.environment.app.id;
      const info = await sdk.features.GamesAPI?.getGameByID?.(Number(id));
      const url = new URL(info?.game?.url || "https://yandex.ru/games/app/" + encodeURIComponent(id));
      const payload = new URLSearchParams(params).toString();
      if (payload) url.searchParams.set("payload", payload);
      return url.href;
    },
    urlParam: (key) => new URLSearchParams(sdk.environment.payload).get(key) ?? web.urlParam(key),
    payments: {
      getCatalog() { return (sdk.payments || web.payments).getCatalog(); },
      async purchase(id) {
        if (paymentOpen) throw new Error("Окно оплаты уже открыто");
        paymentOpen = true;
        try {
          await storage.ready();
          return await (sdk.payments || web.payments).purchase({ id });
        }
        finally { paymentOpen = false; }
      },
      async getPurchases() {
        await storage.ready();
        return (sdk.payments || web.payments).getPurchases();
      },
      async consumePurchase(token) {
        await storage.flush();
        return (sdk.payments || web.payments).consumePurchase(token);
      },
    },
    leaderboards: {
      async setScore(name, score, extraData) {
        if (!await sdk.isAvailableMethod("leaderboards.setScore")) return false;
        await sdk.leaderboards.setScore(name, score, extraData);
        return true;
      },
      getEntries(name, options = {}) { return (sdk.leaderboards || web.leaderboards).getEntries(name, options); },
      async getPlayerEntry(name) {
        if (!await sdk.isAvailableMethod("leaderboards.getPlayerEntry")) return null;
        try { return await sdk.leaderboards.getPlayerEntry(name); }
        catch (error) {
          if (error?.code === "LEADERBOARD_PLAYER_NOT_PRESENT") return null;
          throw error;
        }
      },
    },
  };
}
