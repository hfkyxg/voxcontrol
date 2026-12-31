(() => {
  "use strict";

  let audioCtx = null;
  let dsp = null;
  const hookedElements = new WeakSet();
  let hookedCount = 0;

  let params = {
    voiceGain: 1.0,
    musicGain: 1.0,
    clarityDb: 0,
    compressorRatio: 1,
    masterGain: 1.0,
    bypass: false
  };

  function ensureDsp() {
    if (audioCtx) {
      if (audioCtx.state === "suspended") audioCtx.resume();
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    audioCtx = new AudioCtx({ latencyHint: "interactive" });
    const input = audioCtx.createGain();
    const dryGain = audioCtx.createGain();
    const wetGain = audioCtx.createGain();
    dryGain.gain.value = params.bypass ? 1 : 0;
    wetGain.gain.value = params.bypass ? 0 : 1;

    const splitter = audioCtx.createChannelSplitter(2);
    const merger = audioCtx.createChannelMerger(2);

    const midL = audioCtx.createGain();
    const midR = audioCtx.createGain();
    midL.gain.value = 0.5;
    midR.gain.value = 0.5;
    const midSum = audioCtx.createGain();

    const sideL = audioCtx.createGain();
    const sideR = audioCtx.createGain();
    sideL.gain.value = 0.5;
    sideR.gain.value = -0.5;
    const sideSum = audioCtx.createGain();

    const highpass = audioCtx.createBiquadFilter();
    highpass.type = "highpass";
    highpass.frequency.value = 80;

    const clarityFilter = audioCtx.createBiquadFilter();
    clarityFilter.type = "peaking";
    clarityFilter.frequency.value = 3000;
    clarityFilter.Q.value = 1.2;

    const voiceGainNode = audioCtx.createGain();
    const musicGainNode = audioCtx.createGain();

    const outL = audioCtx.createGain();
    const outR = audioCtx.createGain();
    const sideInvert = audioCtx.createGain();
    sideInvert.gain.value = -1;

    const compressor = audioCtx.createDynamicsCompressor();
    compressor.knee.value = 18;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.15;

    const limiter = audioCtx.createDynamicsCompressor();
    limiter.threshold.value = -1;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.05;

    const masterGainNode = audioCtx.createGain();

    input.connect(dryGain);
    dryGain.connect(audioCtx.destination);

    input.connect(splitter);
    splitter.connect(midL, 0);
    splitter.connect(midR, 1);
    midL.connect(midSum);
    midR.connect(midSum);

    splitter.connect(sideL, 0);
    splitter.connect(sideR, 1);
    sideL.connect(sideSum);
    sideR.connect(sideSum);

    midSum.connect(voiceGainNode);
    sideSum.connect(musicGainNode);

    voiceGainNode.connect(outL);
    musicGainNode.connect(outL);

    voiceGainNode.connect(outR);
    musicGainNode.connect(sideInvert);
    sideInvert.connect(outR);

    outL.connect(merger, 0, 0);
    outR.connect(merger, 0, 1);
    merger.connect(clarityFilter);
    clarityFilter.connect(compressor);
    compressor.connect(limiter);
    limiter.connect(masterGainNode);
    masterGainNode.connect(wetGain);
    wetGain.connect(audioCtx.destination);

    dsp = { input, dryGain, wetGain, clarityFilter, voiceGainNode, musicGainNode, compressor, masterGainNode };
    applyParams();
  }

  function applyParams() {
    if (!audioCtx || !dsp) return;
    const now = audioCtx.currentTime;
    const tc = 0.02;

    dsp.voiceGainNode.gain.setTargetAtTime(params.voiceGain, now, tc);
    dsp.musicGainNode.gain.setTargetAtTime(params.musicGain, now, tc);
    dsp.clarityFilter.gain.setTargetAtTime(params.clarityDb, now, tc);

    const ratio = Math.max(1, params.compressorRatio);
    dsp.compressor.ratio.setTargetAtTime(ratio, now, tc);
    dsp.compressor.threshold.setTargetAtTime(ratio > 1.2 ? -24 : 0, now, tc);
    dsp.masterGainNode.gain.setTargetAtTime(params.masterGain ?? 1.0, now, tc);

    dsp.dryGain.gain.setTargetAtTime(params.bypass ? 1 : 0, now, tc);
    dsp.wetGain.gain.setTargetAtTime(params.bypass ? 0 : 1, now, tc);
  }

  function hookMediaElements() {
    const mediaEls = document.querySelectorAll("video, audio");
    mediaEls.forEach((el) => {
      if (hookedElements.has(el)) return;
      try {
        ensureDsp();
        if (!audioCtx || !dsp) return;
        const src = audioCtx.createMediaElementSource(el);
        src.connect(dsp.input);
        hookedElements.add(el);
        hookedCount += 1;
      } catch (_) {}
    });
  }

  // Auto-hook dynamically loaded streaming players
  document.addEventListener("play", hookMediaElements, true);
  if (typeof MutationObserver !== "undefined" && document.body) {
    const observer = new MutationObserver(() => hookMediaElements());
    observer.observe(document.body, { childList: true, subtree: true });
  }

  function findActiveVideo() {
    const videos = Array.from(document.querySelectorAll("video"));
    if (videos.length === 0) return null;
    const playing = videos.find((v) => !v.paused && v.readyState > 0);
    if (playing) return playing;
    const ready = videos.filter((v) => v.readyState > 0);
    if (ready.length > 0) {
      return ready.sort((a, b) => (b.clientWidth * b.clientHeight) - (a.clientWidth * a.clientHeight))[0];
    }
    return videos[0];
  }

  function triggerNextEpisode() {
    const nextBtn = Array.from(document.querySelectorAll("button, a, [role='button']")).find((el) => {
      const txt = `${el.textContent || ""} ${el.getAttribute("aria-label") || ""} ${el.getAttribute("title") || ""}`;
      return /pr[oó]ximo epis[oó]dio|next episode|pr[oó]ximo ep|next ep|ep\.?\s*seguinte|pr[oó]ximo/i.test(txt);
    });
    if (nextBtn) {
      nextBtn.click();
      return true;
    }
    return false;
  }

  // Auto-advance to next episode when video ends
  document.addEventListener("ended", (e) => {
    if (e.target && e.target.tagName === "VIDEO") {
      setTimeout(() => triggerNextEpisode(), 3000);
    }
  }, true);

  // Sync real video time & duration every 1s to VoxControl
  setInterval(() => {
    const vid = findActiveVideo();
    if (!vid || vid.readyState <= 0) return;
    try {
      chrome.runtime.sendMessage({
        type: "MEDIA_PROGRESS",
        currentTime: vid.currentTime || 0,
        duration: Number.isFinite(vid.duration) ? vid.duration : 0,
        paused: Boolean(vid.paused),
        title: document.title || ""
      }).catch(() => {});
    } catch (_) {}
  }, 1000);

  if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg && msg.type === "VOX_SET_PARAMS" && msg.payload) {
        params = { ...params, ...msg.payload };
        hookMediaElements();
        applyParams();
        sendResponse({ ok: true, hookedCount });
      } else if (msg && msg.type === "VOX_GET_STATUS") {
        hookMediaElements();
        sendResponse({ ok: true, hookedCount });
      } else if (msg && msg.type === "MEDIA_CONTROL") {
        if (msg.action === "nextEpisode") {
          triggerNextEpisode();
          return;
        }
        const vid = findActiveVideo();
        if (!vid) return;
        if (msg.action === "togglePlay") {
          if (vid.paused) vid.play().catch(() => {});
          else vid.pause();
        } else if (msg.action === "pause") {
          vid.pause();
        } else if (msg.action === "play") {
          vid.play().catch(() => {});
        } else if (msg.action === "seek") {
          const next = vid.currentTime + (Number(msg.value) || 0);
          vid.currentTime = Number.isFinite(vid.duration) ? Math.max(0, Math.min(vid.duration, next)) : Math.max(0, next);
        } else if (msg.action === "seekTo") {
          const target = Number(msg.value) || 0;
          vid.currentTime = Number.isFinite(vid.duration) ? Math.max(0, Math.min(vid.duration, target)) : Math.max(0, target);
        } else if (msg.action === "skipIntro") {
          const skipBtn = Array.from(document.querySelectorAll("button, a, [role='button']")).find((el) =>
            /pular abertura|skip intro|pular intro|skip recap|pular/i.test(el.textContent || "")
          );
          if (skipBtn) {
            skipBtn.click();
          } else {
            const next = vid.currentTime + (Number(msg.value) || 85);
            vid.currentTime = Number.isFinite(vid.duration) ? Math.min(vid.duration, next) : next;
          }
        }
      } else if (msg && msg.type === "STATE_SYNC" && msg.payload) {
        const vid = findActiveVideo();
        if (vid && msg.payload.playbackRate) vid.playbackRate = msg.payload.playbackRate;
      }
    });
  }

  if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
    chrome.storage.local.get(["voxParams"], (res) => {
      if (res && res.voxParams) {
        params = { ...params, ...res.voxParams };
      }
    });
  }
})();
