(() => {
  "use strict";

  const PRESETS = {
    default: { voiceGain: 1.0, musicGain: 1.0, clarityDb: 0, compressorRatio: 1, bypass: false },
    voice: { voiceGain: 1.45, musicGain: 0.45, clarityDb: 6, compressorRatio: 4, bypass: false },
    night: { voiceGain: 1.25, musicGain: 0.55, clarityDb: 4, compressorRatio: 8, bypass: false }
  };

  let state = { ...PRESETS.default };

  const voiceGain = document.getElementById("voiceGain");
  const musicGain = document.getElementById("musicGain");
  const clarityDb = document.getElementById("clarityDb");
  const compressorRatio = document.getElementById("compressorRatio");
  const bypassBtn = document.getElementById("bypassBtn");

  function render() {
    voiceGain.value = state.voiceGain;
    musicGain.value = state.musicGain;
    clarityDb.value = state.clarityDb;
    compressorRatio.value = state.compressorRatio;

    document.getElementById("voiceOut").textContent = `${Math.round(state.voiceGain * 100)}%`;
    document.getElementById("musicOut").textContent = `${Math.round(state.musicGain * 100)}%`;
    document.getElementById("clarityOut").textContent = `${state.clarityDb} dB`;
    document.getElementById("compOut").textContent = `${state.compressorRatio}:1`;
    bypassBtn.setAttribute("aria-pressed", String(state.bypass));
  }

  function syncToTab() {
    render();
    if (typeof chrome !== "undefined" && chrome.storage) {
      chrome.storage.local.set({ voxParams: state });
    }
    if (typeof chrome !== "undefined" && chrome.tabs) {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs[0]) {
          chrome.tabs
            .sendMessage(tabs[0].id, { type: "VOX_SET_PARAMS", payload: state })
            .then((res) => updateMediaStatus(res && res.hookedCount))
            .catch(() => {});
        }
      });
    }
  }

  function updateMediaStatus(count) {
    const el = document.getElementById("mediaStatus");
    if (!el) return;
    el.textContent = count > 0 ? `🟢 Conectado a ${count} mídia(s)` : "⚪ Dê play no vídeo para conectar";
  }

  voiceGain.addEventListener("input", (e) => { state.voiceGain = parseFloat(e.target.value); syncToTab(); });
  musicGain.addEventListener("input", (e) => { state.musicGain = parseFloat(e.target.value); syncToTab(); });
  clarityDb.addEventListener("input", (e) => { state.clarityDb = parseFloat(e.target.value); syncToTab(); });
  compressorRatio.addEventListener("input", (e) => { state.compressorRatio = parseFloat(e.target.value); syncToTab(); });
  bypassBtn.addEventListener("click", () => { state.bypass = !state.bypass; syncToTab(); });

  document.querySelectorAll(".preset-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = PRESETS[btn.dataset.preset];
      if (p) {
        state = { ...p };
        syncToTab();
      }
    });
  });

  if (typeof chrome !== "undefined" && chrome.storage) {
    chrome.storage.local.get(["voxParams"], (res) => {
      if (res && res.voxParams) state = { ...state, ...res.voxParams };
      render();
    });
  } else {
    render();
  }

  if (typeof chrome !== "undefined" && chrome.tabs) {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0]) {
        chrome.tabs
          .sendMessage(tabs[0].id, { type: "VOX_GET_STATUS" })
          .then((res) => updateMediaStatus(res && res.hookedCount))
          .catch(() => {});
      }
    });
  }
})();
