// Isolated world. Only passes "sleep" requests to the service worker, because timers
// inside background tabs are slowed down by Chrome and service worker timers are not.
if (!self.__tidyBridge) {
  self.__tidyBridge = true;
  window.addEventListener('message', async e => {
    if (e.source !== window || !e.data || typeof e.data.tidySleep !== 'number') return;
    try {
      if (await chrome.runtime.sendMessage({ type: 'sleep', ms: e.data.ms })) window.postMessage({ tidyWake: e.data.tidySleep }, location.origin);
    } catch (err) { /* page.js falls back to its own timer */ }
  });
}
