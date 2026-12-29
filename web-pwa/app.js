(() => {
  "use strict";

  const STORAGE_KEY = "voxcontrol_studio_v2";

  const PRESETS = {
    default: { voiceGain: 1.0, musicGain: 1.0, bassDb: 0, clarityDb: 0, trebleDb: 0, compressorRatio: 1, pan: 0, masterGain: 1.0, bypass: false },
    voice: { voiceGain: 1.5, musicGain: 0.4, bassDb: -2, clarityDb: 6, trebleDb: 2, compressorRatio: 4, pan: 0, masterGain: 1.0, bypass: false },
    night: { voiceGain: 1.3, musicGain: 0.5, bassDb: -4, clarityDb: 4, trebleDb: 1, compressorRatio: 8, pan: 0, masterGain: 0.95, bypass: false },
    cinema: { voiceGain: 1.15, musicGain: 1.25, bassDb: 4, clarityDb: 3, trebleDb: 2, compressorRatio: 2.5, pan: 0, masterGain: 1.0, bypass: false },
    sports: { voiceGain: 1.4, musicGain: 0.7, bassDb: 1, clarityDb: 5, trebleDb: 3, compressorRatio: 3, pan: 0, masterGain: 1.0, bypass: false },
    podcast: { voiceGain: 1.55, musicGain: 0.15, bassDb: -3, clarityDb: 7.5, trebleDb: 2, compressorRatio: 6, pan: 0, masterGain: 1.0, bypass: false }
  };

  let state = loadState();

  const els = {
    voiceGain: document.getElementById("voiceGain"),
    musicGain: document.getElementById("musicGain"),
    bassDb: document.getElementById("bassDb"),
    clarityDb: document.getElementById("clarityDb"),
    trebleDb: document.getElementById("trebleDb"),
    compressorRatio: document.getElementById("compressorRatio"),
    pan: document.getElementById("pan"),
    masterGain: document.getElementById("masterGain"),
    voiceGainOut: document.getElementById("voiceGainOut"),
    musicGainOut: document.getElementById("musicGainOut"),
    bassDbOut: document.getElementById("bassDbOut"),
    clarityDbOut: document.getElementById("clarityDbOut"),
    trebleDbOut: document.getElementById("trebleDbOut"),
    compressorRatioOut: document.getElementById("compressorRatioOut"),
    panOut: document.getElementById("panOut"),
    masterGainOut: document.getElementById("masterGainOut"),
    muteSfxBtn: document.getElementById("muteSfxBtn"),
    restoreMixBtn: document.getElementById("restoreMixBtn"),
    activeSourceBadge: document.getElementById("activeSourceBadge"),
    latencyBadge: document.getElementById("latencyBadge"),
    sourceHint: document.getElementById("sourceHint"),
    bypassBtn: document.getElementById("bypassBtn"),
    resetBtn: document.getElementById("resetBtn"),
    presetBtns: document.querySelectorAll(".preset-btn"),
    demoBtn: document.getElementById("demoBtn"),
    captureTabBtn: document.getElementById("captureTabBtn"),
    localFileInput: document.getElementById("localFileInput"),
    videoContainer: document.getElementById("videoContainer"),
    localVideo: document.getElementById("localVideo"),
    wsStatus: document.getElementById("wsStatus"),
    wsUrlText: document.getElementById("wsUrlText"),
    lanUrlText: document.getElementById("lanUrlText"),
    copyLanBtn: document.getElementById("copyLanBtn"),
    qrImg: document.getElementById("qrImg"),
    clientsBadge: document.getElementById("clientsBadge"),
    reconnectWsBtn: document.getElementById("reconnectWsBtn"),
    vuMid: document.getElementById("vuMid"),
    vuSide: document.getElementById("vuSide"),
    canvas: document.getElementById("audioCanvas")
  };

  let audioCtx = null;
  let dsp = null;
  let currentSourceNode = null;
  let mediaElementSource = null;
  let demoInterval = null;
  let demoRunning = false;
  let ws = null;
  let wsReconnectDelay = 2000;
  let wsReconnectTimer = null;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return { ...PRESETS.default, ...JSON.parse(raw) };
    } catch (_) {}
    return { ...PRESETS.default };
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}
  }

  function setSourceStatus(label) {
    if (els.activeSourceBadge) els.activeSourceBadge.textContent = label;
  }

  function updateLatencyBadge() {
    if (!audioCtx || !els.latencyBadge) return;
    const totalMs = Math.round(((audioCtx.baseLatency || 0.005) + (audioCtx.outputLatency || 0.005)) * 1000);
    els.latencyBadge.textContent = `⚡ Latência: ~${Math.max(4, totalMs)} ms`;
  }

  function ensureAudioContext() {
    if (!audioCtx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AudioCtx({ latencyHint: "interactive" });
      dsp = buildDspGraph(audioCtx);
      startVisualizer();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume();
    }
    updateLatencyBadge();
    return audioCtx;
  }

  ["touchstart", "click"].forEach((evt) => {
    window.addEventListener(
      evt,
      () => {
        if (audioCtx && audioCtx.state === "suspended") {
          audioCtx.resume();
        }
      },
      { passive: true }
    );
  });

  // Zero-doubling phase-aligned DSP graph:
  // Pure linear Mid-Side -> Stereo Recombination -> 3-Band EQ -> Pan -> Compressor -> Limiter -> Master
  function buildDspGraph(ctx) {
    const input = ctx.createGain();
    const dryGain = ctx.createGain();
    const wetGain = ctx.createGain();

    const splitter = ctx.createChannelSplitter(2);
    const merger = ctx.createChannelMerger(2);

    const midL = ctx.createGain();
    const midR = ctx.createGain();
    midL.gain.value = 0.5;
    midR.gain.value = 0.5;
    const midSum = ctx.createGain();

    const sideL = ctx.createGain();
    const sideR = ctx.createGain();
    sideL.gain.value = 0.5;
    sideR.gain.value = -0.5;
    const sideSum = ctx.createGain();

    const voiceGainNode = ctx.createGain();
    const musicGainNode = ctx.createGain();

    const outL = ctx.createGain();
    const outR = ctx.createGain();
    const sideInvert = ctx.createGain();
    sideInvert.gain.value = -1;

    // 3-Band Studio EQ (applied post-recombination to avoid phase comb-filtering / doubling)
    const bassFilter = ctx.createBiquadFilter();
    bassFilter.type = "lowshelf";
    bassFilter.frequency.value = 100;

    const clarityFilter = ctx.createBiquadFilter();
    clarityFilter.type = "peaking";
    clarityFilter.frequency.value = 2800;
    clarityFilter.Q.value = 1.1;

    const trebleFilter = ctx.createBiquadFilter();
    trebleFilter.type = "highshelf";
    trebleFilter.frequency.value = 8000;

    const panner = ctx.createStereoPanner();

    const compressor = ctx.createDynamicsCompressor();
    compressor.knee.value = 18;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.15;

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -1;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.05;

    const masterGainNode = ctx.createGain();

    const analyserMid = ctx.createAnalyser();
    const analyserSide = ctx.createAnalyser();
    analyserMid.fftSize = 256;
    analyserSide.fftSize = 256;

    // Dry path (Bypass)
    input.connect(dryGain);
    dryGain.connect(ctx.destination);

    // Wet path: Linear Mid-Side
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
    voiceGainNode.connect(analyserMid);

    sideSum.connect(musicGainNode);
    musicGainNode.connect(analyserSide);

    // Reconstruct L = Mid + Side, R = Mid - Side
    voiceGainNode.connect(outL);
    musicGainNode.connect(outL);

    voiceGainNode.connect(outR);
    musicGainNode.connect(sideInvert);
    sideInvert.connect(outR);

    outL.connect(merger, 0, 0);
    outR.connect(merger, 0, 1);

    merger.connect(bassFilter);
    bassFilter.connect(clarityFilter);
    clarityFilter.connect(trebleFilter);
    trebleFilter.connect(panner);
    panner.connect(compressor);
    compressor.connect(limiter);
    limiter.connect(masterGainNode);
    masterGainNode.connect(wetGain);
    wetGain.connect(ctx.destination);

    return {
      input,
      dryGain,
      wetGain,
      voiceGainNode,
      musicGainNode,
      bassFilter,
      clarityFilter,
      trebleFilter,
      panner,
      compressor,
      masterGainNode,
      analyserMid,
      analyserSide
    };
  }

  function applyDspParams() {
    if (!audioCtx || !dsp) return;
    const now = audioCtx.currentTime;
    const tc = 0.015;

    dsp.voiceGainNode.gain.setTargetAtTime(state.voiceGain, now, tc);
    dsp.musicGainNode.gain.setTargetAtTime(state.musicGain, now, tc);
    dsp.bassFilter.gain.setTargetAtTime(state.bassDb ?? 0, now, tc);
    dsp.clarityFilter.gain.setTargetAtTime(state.clarityDb ?? 0, now, tc);
    dsp.trebleFilter.gain.setTargetAtTime(state.trebleDb ?? 0, now, tc);
    dsp.panner.pan.setTargetAtTime(state.pan ?? 0, now, tc);

    const ratio = Math.max(1, state.compressorRatio);
    dsp.compressor.ratio.setTargetAtTime(ratio, now, tc);
    dsp.compressor.threshold.setTargetAtTime(ratio > 1.2 ? -24 : 0, now, tc);

    dsp.masterGainNode.gain.setTargetAtTime(state.masterGain ?? 1.0, now, tc);

    // Mutually exclusive bypass crossfade (never both audible)
    dsp.dryGain.gain.setTargetAtTime(state.bypass ? 1 : 0, now, 0.01);
    dsp.wetGain.gain.setTargetAtTime(state.bypass ? 0 : 1, now, 0.01);
  }

  function formatDb(val) {
    return `${val > 0 ? "+" : ""}${val} dB`;
  }

  function formatPan(val) {
    if (Math.abs(val) < 0.04) return "Centro";
    return val < 0 ? `Esq ${Math.round(Math.abs(val) * 100)}%` : `Dir ${Math.round(val * 100)}%`;
  }

  function updateUI() {
    els.voiceGain.value = state.voiceGain;
    els.musicGain.value = state.musicGain;
    els.bassDb.value = state.bassDb ?? 0;
    els.clarityDb.value = state.clarityDb ?? 0;
    els.trebleDb.value = state.trebleDb ?? 0;
    els.compressorRatio.value = state.compressorRatio;
    els.pan.value = state.pan ?? 0;
    els.masterGain.value = state.masterGain ?? 1.0;

    els.voiceGainOut.textContent = `${Math.round(state.voiceGain * 100)}%`;
    els.musicGainOut.textContent = `${Math.round(state.musicGain * 100)}%`;
    els.bassDbOut.textContent = formatDb(state.bassDb ?? 0);
    els.clarityDbOut.textContent = formatDb(state.clarityDb ?? 0);
    els.trebleDbOut.textContent = formatDb(state.trebleDb ?? 0);
    els.compressorRatioOut.textContent = state.compressorRatio <= 1 ? "1:1 (Off)" : `${state.compressorRatio}:1`;
    els.panOut.textContent = formatPan(state.pan ?? 0);
    els.masterGainOut.textContent = `${Math.round((state.masterGain ?? 1.0) * 100)}%`;

    els.bypassBtn.setAttribute("aria-pressed", String(state.bypass));
    applyDspParams();
    saveState();
  }

  function sendWsParams() {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "SET_PARAMS", payload: state }));
    }
  }

  function setState(patch, broadcast = true) {
    state = { ...state, ...patch };
    updateUI();
    if (broadcast) sendWsParams();
  }

  function clearActivePreset() {
    els.presetBtns.forEach((b) => b.classList.remove("active"));
  }

  function selectPreset(name) {
    if (!PRESETS[name]) return;
    els.presetBtns.forEach((b) => b.classList.toggle("active", b.dataset.preset === name));
    setState({ ...PRESETS[name] });
  }

  // Slider bindings
  [
    ["voiceGain", "voiceGain"],
    ["musicGain", "musicGain"],
    ["bassDb", "bassDb"],
    ["clarityDb", "clarityDb"],
    ["trebleDb", "trebleDb"],
    ["compressorRatio", "compressorRatio"],
    ["pan", "pan"],
    ["masterGain", "masterGain"]
  ].forEach(([elKey, stateKey]) => {
    els[elKey].addEventListener("input", (e) => {
      clearActivePreset();
      setState({ [stateKey]: parseFloat(e.target.value) });
    });
  });

  els.bypassBtn.addEventListener("click", () => {
    ensureAudioContext();
    setState({ bypass: !state.bypass });
  });

  els.resetBtn.addEventListener("click", () => {
    ensureAudioContext();
    selectPreset("default");
  });

  els.muteSfxBtn.addEventListener("click", () => {
    ensureAudioContext();
    clearActivePreset();
    setState({ musicGain: 0, voiceGain: Math.max(1.25, state.voiceGain) });
  });

  els.restoreMixBtn.addEventListener("click", () => {
    ensureAudioContext();
    selectPreset("default");
  });

  els.presetBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      ensureAudioContext();
      selectPreset(btn.dataset.preset);
    });
  });

  function stopDemo() {
    if (demoInterval) {
      clearInterval(demoInterval);
      demoInterval = null;
    }
    demoRunning = false;
    els.demoBtn.textContent = "▶ Testar Cena Demo";
  }

  els.demoBtn.addEventListener("click", () => {
    const ctx = ensureAudioContext();
    if (demoRunning) {
      stopDemo();
      setSourceStatus("⚪ Aguardando mídia");
      return;
    }

    demoRunning = true;
    els.demoBtn.textContent = "⏹ Parar Cena Demo";
    setSourceStatus("🟢 Cena Demo Ativa");

    const triggerScenePulse = () => {
      if (!demoRunning) return;
      const now = ctx.currentTime;

      const voiceOsc = ctx.createOscillator();
      const voiceFilter = ctx.createBiquadFilter();
      const voiceEnv = ctx.createGain();
      voiceOsc.type = "sawtooth";
      voiceOsc.frequency.setValueAtTime(145 + Math.random() * 45, now);
      voiceFilter.type = "bandpass";
      voiceFilter.frequency.setValueAtTime(1100, now);
      voiceFilter.Q.value = 3.5;

      voiceEnv.gain.setValueAtTime(0.001, now);
      voiceEnv.gain.exponentialRampToValueAtTime(0.32, now + 0.05);
      voiceEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.55);

      voiceOsc.connect(voiceFilter);
      voiceFilter.connect(voiceEnv);
      voiceEnv.connect(dsp.input);
      voiceOsc.start(now);
      voiceOsc.stop(now + 0.6);

      const sfxOsc = ctx.createOscillator();
      const sfxEnv = ctx.createGain();
      const panL = ctx.createGain();
      const panR = ctx.createGain();
      const sfxMerger = ctx.createChannelMerger(2);

      sfxOsc.type = "triangle";
      sfxOsc.frequency.setValueAtTime(95, now);
      sfxOsc.frequency.exponentialRampToValueAtTime(42, now + 0.7);

      sfxEnv.gain.setValueAtTime(0.001, now);
      sfxEnv.gain.exponentialRampToValueAtTime(0.35, now + 0.04);
      sfxEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.85);

      panL.gain.value = 1;
      panR.gain.value = -1;

      sfxOsc.connect(sfxEnv);
      sfxEnv.connect(panL);
      sfxEnv.connect(panR);
      panL.connect(sfxMerger, 0, 0);
      panR.connect(sfxMerger, 0, 1);
      sfxMerger.connect(dsp.input);

      sfxOsc.start(now);
      sfxOsc.stop(now + 0.9);
    };

    triggerScenePulse();
    demoInterval = setInterval(triggerScenePulse, 1100);
  });

  els.captureTabBtn.addEventListener("click", async () => {
    const ctx = ensureAudioContext();
    stopDemo();
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
      });
      if (stream.getAudioTracks().length === 0) {
        stream.getTracks().forEach((t) => t.stop());
        els.sourceHint.textContent = "⚠️ Nenhum áudio detectado. Marque 'Compartilhar áudio da guia' ao selecionar.";
        return;
      }
      if (currentSourceNode) {
        try { currentSourceNode.disconnect(); } catch (_) {}
      }
      currentSourceNode = ctx.createMediaStreamSource(stream);
      currentSourceNode.connect(dsp.input);
      setSourceStatus("🟢 Streaming / Aba Conectada");
      stream.getAudioTracks()[0].addEventListener("ended", () => {
        setSourceStatus("⚪ Aguardando mídia");
      });
    } catch (_) {
      els.sourceHint.textContent = "⚠️ Captura cancelada ou não suportada neste navegador.";
    }
  });

  els.localFileInput.addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const ctx = ensureAudioContext();
    stopDemo();

    const url = URL.createObjectURL(file);
    els.localVideo.src = url;
    els.videoContainer.classList.remove("hidden");

    if (!mediaElementSource) {
      mediaElementSource = ctx.createMediaElementSource(els.localVideo);
      mediaElementSource.connect(dsp.input);
    }
    setSourceStatus(`🟢 Arquivo: ${file.name}`);
    els.localVideo.play().catch(() => {});
  });

  // Network & QR Code pairing
  async function loadNetworkInfo() {
    try {
      const res = await fetch("/api/network");
      if (!res.ok) return;
      const info = await res.json();
      if (els.lanUrlText) els.lanUrlText.textContent = info.lanUrl;
      if (els.qrImg) {
        els.qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(info.lanUrl)}`;
      }
      if (els.clientsBadge && typeof info.clients === "number") {
        els.clientsBadge.textContent = `${info.clients} dispositivo(s)`;
      }
    } catch (_) {}
  }

  if (els.copyLanBtn) {
    els.copyLanBtn.addEventListener("click", () => {
      const text = els.lanUrlText.textContent;
      navigator.clipboard?.writeText(text).then(() => {
        els.copyLanBtn.textContent = "Copiado!";
        setTimeout(() => { els.copyLanBtn.textContent = "Copiar"; }, 1500);
      }).catch(() => {});
    });
  }

  function connectWebSocket() {
    if (wsReconnectTimer) {
      clearTimeout(wsReconnectTimer);
      wsReconnectTimer = null;
    }
    const host = location.hostname || "localhost";
    const url = `ws://${host}:8765`;
    els.wsUrlText.textContent = url;

    try {
      ws = new WebSocket(url);
    } catch (_) {
      return;
    }

    ws.addEventListener("open", () => {
      wsReconnectDelay = 2000;
      els.wsStatus.classList.remove("status-offline");
      els.wsStatus.classList.add("status-online");
      els.wsStatus.innerHTML = `<i class="dot"></i> Conectado`;
    });

    ws.addEventListener("message", (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === "STATE_SYNC") {
          if (msg.clients && els.clientsBadge) {
            els.clientsBadge.textContent = `${msg.clients} dispositivo(s)`;
          }
          if (msg.payload) setState(msg.payload, false);
        }
      } catch (_) {}
    });

    ws.addEventListener("close", () => {
      els.wsStatus.classList.remove("status-online");
      els.wsStatus.classList.add("status-offline");
      els.wsStatus.innerHTML = `<i class="dot"></i> Local DSP`;
      wsReconnectTimer = setTimeout(connectWebSocket, wsReconnectDelay);
      wsReconnectDelay = Math.min(5000, Math.round(wsReconnectDelay * 1.5));
    });
  }

  els.reconnectWsBtn.addEventListener("click", connectWebSocket);

  function startVisualizer() {
    const ctx2d = els.canvas.getContext("2d");
    const midData = new Uint8Array(dsp.analyserMid.frequencyBinCount);
    const sideData = new Uint8Array(dsp.analyserSide.frequencyBinCount);

    function draw() {
      requestAnimationFrame(draw);
      dsp.analyserMid.getByteFrequencyData(midData);
      dsp.analyserSide.getByteFrequencyData(sideData);

      let midSum = 0;
      let sideSum = 0;
      for (let i = 0; i < midData.length; i++) {
        midSum += midData[i];
        sideSum += sideData[i];
      }
      const midPct = Math.min(100, Math.round((midSum / (midData.length * 140)) * 100));
      const sidePct = Math.min(100, Math.round((sideSum / (sideData.length * 140)) * 100));
      if (els.vuMid) els.vuMid.style.width = `${midPct}%`;
      if (els.vuSide) els.vuSide.style.width = `${sidePct}%`;

      const w = els.canvas.width;
      const h = els.canvas.height;
      ctx2d.clearRect(0, 0, w, h);

      const bars = 36;
      const step = Math.floor(midData.length / bars);
      const barW = w / bars;

      for (let i = 0; i < bars; i++) {
        const mVal = midData[i * step] / 255;
        const sVal = sideData[i * step] / 255;

        const mH = mVal * (h - 14);
        const sH = sVal * (h - 14);

        ctx2d.fillStyle = "rgba(168, 85, 247, 0.52)";
        ctx2d.fillRect(i * barW + 2, h - sH, barW - 4, sH);

        ctx2d.fillStyle = "rgba(34, 211, 238, 0.88)";
        ctx2d.fillRect(i * barW + 4, h - mH, Math.max(2, barW - 8), mH);
      }
    }
    draw();
  }

  updateUI();
  loadNetworkInfo();
  connectWebSocket();
})();
