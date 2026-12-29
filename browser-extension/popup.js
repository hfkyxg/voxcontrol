(() => {
  "use strict";

  const PRESETS = {
    default: { voiceGain: 1.0, sfxGain: 1.0, musicGain: 1.0, nightMode: false, bypass: false },
    voice: { voiceGain: 1.65, sfxGain: 0.15, musicGain: 0.25, nightMode: false, bypass: false },
    night: { voiceGain: 1.35, sfxGain: 0.3, musicGain: 0.5, nightMode: true, bypass: false },
    cinema: { voiceGain: 1.2, sfxGain: 1.35, musicGain: 1.15, nightMode: false, bypass: false }
  };

  let state = { ...PRESETS.default };

  const voiceGain = document.getElementById("voiceGain");
  const sfxGain = document.getElementById("sfxGain");
  const musicGain = document.getElementById("musicGain");
  const bypassBtn = document.getElementById("bypassBtn");

  function render() {
    voiceGain.value = state.voiceGain;
    sfxGain.value = state.sfxGain;
    musicGain.value = state.musicGain;

    document.getElementById("voiceOut").textContent = `${Math.round(state.voiceGain * 100)}%`;
    document.getElementById("sfxOut").textContent = `${Math.round(state.sfxGain * 100)}%`;
    document.getElementById("musicOut").textContent = `${Math.round(state.musicGain * 100)}%`;
    bypassBtn.setAttribute("aria-pressed", String(state.bypass));
  }

  function updateMediaStatus(count) {
    const el = document.getElementById("mediaStatus");
    if (!el) return;
    el.textContent = count > 0 ? `Conectado a ${count} mídia(s)` : "Dê play no vídeo para conectar";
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

  voiceGain.addEventListener("input", (e) => { state.voiceGain = parseFloat(e.target.value); syncToTab(); });
  sfxGain.addEventListener("input", (e) => { state.sfxGain = parseFloat(e.target.value); syncToTab(); });
  musicGain.addEventListener("input", (e) => { state.musicGain = parseFloat(e.target.value); syncToTab(); });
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
