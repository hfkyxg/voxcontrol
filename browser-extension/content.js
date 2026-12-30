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

  // WebSocket Bridge to VoxControl Server (enables remote Play/Pause, Seek, Speed & Direct Video Stream)
  const extPeers = new Map();

  function connectBridgeWs() {
    try {
      const ws = new WebSocket("ws://127.0.0.1:8080");
      ws.addEventListener("message", async (event) => {
        try {
          const msg = JSON.parse(event.data);
          const vid = Array.from(document.querySelectorAll("video")).find((v) => !v.paused && v.readyState > 0) || document.querySelector("video");
          if (msg.type === "MEDIA_CONTROL" && vid) {
            if (msg.action === "togglePlay") {
              if (vid.paused) vid.play().catch(() => {});
              else vid.pause();
            } else if (msg.action === "pause") {
              vid.pause();
            } else if (msg.action === "play") {
              vid.play().catch(() => {});
            } else if (msg.action === "seek" && !Number.isNaN(vid.duration)) {
              vid.currentTime = Math.max(0, Math.min(vid.duration, vid.currentTime + (msg.value || 0)));
            } else if (msg.action === "seekTo" && !Number.isNaN(vid.duration)) {
              vid.currentTime = Math.max(0, Math.min(vid.duration, msg.value || 0));
            } else if (msg.action === "skipIntro") {
              const skipBtn = Array.from(document.querySelectorAll("button, a")).find((el) =>
                /pular abertura|skip intro|pular intro/i.test(el.textContent || "")
              );
              if (skipBtn) skipBtn.click();
              else if (!Number.isNaN(vid.duration)) vid.currentTime = Math.min(vid.duration, vid.currentTime + (msg.value || 85));
            }
          } else if (msg.type === "STATE_SYNC" && msg.payload) {
            if (vid && msg.payload.playbackRate) vid.playbackRate = msg.payload.playbackRate;
          } else if (msg.type === "WEBRTC_WATCH" && vid && (vid.captureStream || vid.mozCaptureStream)) {
            const cap = vid.captureStream ? vid.captureStream() : vid.mozCaptureStream();
            if (cap && cap.getVideoTracks().length > 0) {
              if (extPeers.has(msg.fromId)) { try { extPeers.get(msg.fromId).close(); } catch (_) {} }
              const pc = new RTCPeerConnection({ iceServers: [] });
              extPeers.set(msg.fromId, pc);
              cap.getTracks().forEach((t) => pc.addTrack(t, cap));
              pc.onicecandidate = (e) => {
                if (e.candidate) ws.send(JSON.stringify({ type: "WEBRTC_ICE", fromId: "ext-video", targetDeviceId: msg.fromId, candidate: e.candidate }));
              };
              const offer = await pc.createOffer();
              offer.sdp = offer.sdp.replace(/(m=video .*\r\n)/, "$1b=AS:8000\r\n");
              await pc.setLocalDescription(offer);
              pc.getSenders().forEach((s) => {
                if (s.track && s.track.kind === "video") {
                  try {
                    const p = s.getParameters();
                    if (!p.encodings || !p.encodings.length) p.encodings = [{}];
                    p.degradationPreference = "maintain-resolution";
                    p.encodings[0].maxBitrate = 8000000;
                    p.encodings[0].scaleResolutionDownBy = 1.0;
                    s.setParameters(p).catch(() => {});
                  } catch (_) {}
                }
              });
              ws.send(JSON.stringify({ type: "WEBRTC_OFFER", fromId: "ext-video", targetDeviceId: msg.fromId, sdp: pc.localDescription }));
            }
          } else if (msg.type === "WEBRTC_ANSWER" && extPeers.has(msg.fromId)) {
            await extPeers.get(msg.fromId).setRemoteDescription(new RTCSessionDescription(msg.sdp));
          } else if (msg.type === "WEBRTC_ICE" && extPeers.has(msg.fromId) && msg.candidate) {
            try { await extPeers.get(msg.fromId).addIceCandidate(new RTCIceCandidate(msg.candidate)); } catch (_) {}
          }
        } catch (_) {}
      });
      ws.addEventListener("close", () => setTimeout(connectBridgeWs, 5000));
    } catch (_) {}
  }
  connectBridgeWs();
})();
