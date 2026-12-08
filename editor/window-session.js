// One connection per origin keeps the desktop server alive for all of its windows.
// Other windows inherit the lock when the owner closes or navigates.
(() => {
  function trackWindow() {
    const page = new AbortController();
    window.addEventListener("pagehide", () => page.abort(), { once: true });

    function connect() {
      return new Promise(resolve => {
        const session = new EventSource("/api/hub/window");
        function close() {
          session.close();
          page.signal.removeEventListener("abort", close);
          resolve();
        }
        page.signal.addEventListener("abort", close, { once: true });
        session.onerror = () => { if (session.readyState === EventSource.CLOSED) close(); };
      });
    }

    if (navigator.locks) {
      navigator.locks.request("iskra-desktop-window", { signal: page.signal }, connect)
        .catch(error => { if (error.name !== "AbortError") console.warn(error); });
    } else connect();
  }
  trackWindow();
  window.addEventListener("pageshow", event => { if (event.persisted) trackWindow(); });
})();
