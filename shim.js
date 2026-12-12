// Runs the Chrome extension's GMAT engine (coach-engine.js) in a normal web page.
// It stands in for the few chrome.* APIs the engine uses: storage goes to this browser's
// localStorage, messages are handled in the page, and site-blocking calls do nothing.
(() => {
  const area = (store, prefix) => ({
    async get(keys) {
      const list = keys == null ? Object.keys(store).filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length))
        : typeof keys === "string" ? [keys]
        : Array.isArray(keys) ? keys
        : Object.keys(keys);
      const out = {};
      for (const k of list) {
        const raw = store.getItem(prefix + k);
        if (raw != null) out[k] = JSON.parse(raw);
        else if (keys && typeof keys === "object" && !Array.isArray(keys)) out[k] = keys[k];
      }
      return out;
    },
    async set(items) {
      for (const [k, v] of Object.entries(items)) store.setItem(prefix + k, JSON.stringify(v));
    },
    async remove(keys) {
      for (const k of [].concat(keys)) store.removeItem(prefix + k);
    },
  });

  async function download({ url, filename }) {
    const blob = await (await fetch(url)).blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename.split("/").pop();
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
    return 1;
  }

  async function sendMessage(message) {
    const response = await handleCoachMessage(message);
    if (message.type === "coachExport" && response.ok) {
      response.path = "Files › Downloads › gmat-data.json (send it to your Mac with AirDrop or iCloud Drive)";
    }
    return response;
  }

  window.chrome = {
    runtime: { getURL: (path) => path, sendMessage },
    storage: { local: area(localStorage, "gmat:"), session: area(sessionStorage, "gmat:") },
    downloads: { download },
    declarativeNetRequest: { updateDynamicRules: async () => {} },
    alarms: { create() {}, clear: async () => true },
    tabs: { query: async () => [], update: async () => {} },
  };
})();

// The extension's study mode lives in gmat-mode.js, which the phone app doesn't have.
const BLOCKED_DOMAINS = [];
async function loadGmat() { return {}; }
function studyState() { return { running: false, active: false }; }
function effectiveAllowlist() { return []; }

// Works offline after the first visit, and always picks up new questions when online.
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
