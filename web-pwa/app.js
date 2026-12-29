(() => {
  "use strict";

  const STORAGE_KEY = "voxcontrol_params_v1";

  const PRESETS = {
    default: { voiceGain: 1.0, musicGain: 1.0, clarityDb: 0, compressorRatio: 1, masterGain: 1.0, bypass: false },
    voice: { voiceGain: 1.45, musicGain: 0.45, clarityDb: 6, compressorRatio: 4, masterGain: 1.0, bypass: false },
    night: { voiceGain: 1.25, musicGain: 0.55, clarityDb: 4, compressorRatio: 8, masterGain: 0.95, bypass: false },
    cinema: { voiceGain: 1.15, musicGain: 1.25, clarityDb: 3, compressorRatio: 2.5, masterGain: 1.0, bypass: false },
    podcast: { voiceGain: 1.5, musicGain: 0.2, clarityDb: 7.5, compressorRatio: 6, masterGain: 1.0, bypass: false }
  };

  let state = loadState();

  // DOM elements
  const els = {
    voiceGain: document.getElementById("voiceGain"),
    musicGain: document.getElementById("musicGain"),
    clarityDb: document.getElementById("clarityDb"),
    compressorRatio: document.getElementById("compressorRatio"),
    masterGain: document.getElementById("masterGain"),
    voiceGainOut: document.getElementById("voiceGainOut"),
    musicGainOut: document.getElementById("musicGainOut"),
    clarityDbOut: document.getElementById("clarityDbOut"),
    compressorRatioOut: document.getElementById("compressorRatioOut"),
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
    reconnectWsBtn: document.getElementById("reconnectWsBtn"),
    canvas: document.getElementById("audioCanvas")
  };

  // Web Audio DSP Graph
  let audioCtx = null;
  let dsp = null;
  let currentSourceNode = null;
  let mediaElementSource = null;
  let demoInterval = null;
  let demoRunning = false;
  let ws = null;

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
    els.latencyBadge.textContent = `⚡ Latência DSP: ~${Math.max(4, totalMs)} ms`;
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

  // Safari Audio Unlock on first user gesture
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

  function buildDspGraph(ctx) {
    const input = ctx.createGain();
    const dryGain = ctx.createGain();
    const wetGain = ctx.createGain();

    const splitter = ctx.createChannelSplitter(2);
    const merger = ctx.createChannelMerger(2);

    // Mid = (L + R) * 0.5
    const midL = ctx.createGain();
    const midR = ctx.createGain();
    midL.gain.value = 0.5;
    midR.gain.value = 0.5;
    const midSum = ctx.createGain();

    // Side = (L - R) * 0.5
    const sideL = ctx.createGain();
    const sideR = ctx.createGain();
    sideL.gain.value = 0.5;
    sideR.gain.value = -0.5;
    const sideSum = ctx.createGain();

    // Voice (Mid) processing: High-pass 80Hz -> Clarity Peaking 3kHz -> Voice Gain
    const highpass = ctx.createBiquadFilter();
    highpass.type = "highpass";
    highpass.frequency.value = 80;

    const clarityFilter = ctx.createBiquadFilter();
    clarityFilter.type = "peaking";
    clarityFilter.frequency.value = 3000;
    clarityFilter.Q.value = 1.2;

    const voiceGainNode = ctx.createGain();
    const musicGainNode = ctx.createGain();

    // Reconstruct L = Mid + Side, R = Mid - Side
    const outL = ctx.createGain();
    const outR = ctx.createGain();
    const sideInvert = ctx.createGain();
    sideInvert.gain.value = -1;

    const compressor = ctx.createDynamicsCompressor();
    compressor.knee.value = 18;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.15;

    // Safety Limiter to prevent clipping/distortion at high voice boosts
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

    // Routing
    input.connect(dryGain);
    dryGain.connect(ctx.destination);

    input.connect(splitter);
    splitter.connect(midL, 0);
    splitter.connect(midR, 1);
    midL.connect(midSum);
    midR.connect(midSum);

    splitter.connect(sideL, 0);
    splitter.connect(sideR, 1);
    sideL.connect(sideSum);
    sideR.connect(sideSum);

    midSum.connect(highpass);
    highpass.connect(clarityFilter);
    clarityFilter.connect(voiceGainNode);
    voiceGainNode.connect(analyserMid);

    sideSum.connect(musicGainNode);
    musicGainNode.connect(analyserSide);

    // L = Mid + Side
    voiceGainNode.connect(outL);
    musicGainNode.connect(outL);

    // R = Mid - Side
    voiceGainNode.connect(outR);
    musicGainNode.connect(sideInvert);
    sideInvert.connect(outR);

    outL.connect(merger, 0, 0);
    outR.connect(merger, 0, 1);

    merger.connect(compressor);
    compressor.connect(limiter);
    limiter.connect(masterGainNode);
    masterGainNode.connect(wetGain);
    wetGain.connect(ctx.destination);

    return {
      input,
      dryGain,
      wetGain,
      clarityFilter,
      voiceGainNode,
      musicGainNode,
      compressor,
      masterGainNode,
      analyserMid,
      analyserSide
    };
  }

  function applyDspParams() {
    if (!audioCtx || !dsp) return;
    const now = audioCtx.currentTime;
    const tc = 0.02;

    dsp.voiceGainNode.gain.setTargetAtTime(state.voiceGain, now, tc);
    dsp.musicGainNode.gain.setTargetAtTime(state.musicGain, now, tc);
    dsp.clarityFilter.gain.setTargetAtTime(state.clarityDb, now, tc);

    const ratio = Math.max(1, state.compressorRatio);
    dsp.compressor.ratio.setTargetAtTime(ratio, now, tc);
    dsp.compressor.threshold.setTargetAtTime(ratio > 1.2 ? -24 : 0, now, tc);

    dsp.masterGainNode.gain.setTargetAtTime(state.masterGain ?? 1.0, now, tc);

    dsp.dryGain.gain.setTargetAtTime(state.bypass ? 1 : 0, now, tc);
    dsp.wetGain.gain.setTargetAtTime(state.bypass ? 0 : 1, now, tc);
  }

  function updateUI() {
    els.voiceGain.value = state.voiceGain;
    els.musicGain.value = state.musicGain;
    els.clarityDb.value = state.clarityDb;
    els.compressorRatio.value = state.compressorRatio;
    if (els.masterGain) els.masterGain.value = state.masterGain ?? 1.0;

    els.voiceGainOut.textContent = `${Math.round(state.voiceGain * 100)}%`;
    els.musicGainOut.textContent = `${Math.round(state.musicGain * 100)}%`;
    els.clarityDbOut.textContent = `${state.clarityDb > 0 ? "+" : ""}${state.clarityDb} dB`;
    els.compressorRatioOut.textContent =
      state.compressorRatio <= 1 ? "1:1 (Off)" : `${state.compressorRatio}:1`;
    if (els.masterGainOut) els.masterGainOut.textContent = `${Math.round((state.masterGain ?? 1.0) * 100)}%`;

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

  // Slider & button bindings
  els.voiceGain.addEventListener("input", (e) => {
    clearActivePreset();
    setState({ voiceGain: parseFloat(e.target.value) });
  });
  els.musicGain.addEventListener("input", (e) => {
    clearActivePreset();
    setState({ musicGain: parseFloat(e.target.value) });
  });
  els.clarityDb.addEventListener("input", (e) => {
    clearActivePreset();
    setState({ clarityDb: parseFloat(e.target.value) });
  });
  els.compressorRatio.addEventListener("input", (e) => {
    clearActivePreset();
    setState({ compressorRatio: parseFloat(e.target.value) });
  });
  if (els.masterGain) {
    els.masterGain.addEventListener("input", (e) => {
      clearActivePreset();
      setState({ masterGain: parseFloat(e.target.value) });
    });
  }
  if (els.muteSfxBtn) {
    els.muteSfxBtn.addEventListener("click", () => {
      ensureAudioContext();
      clearActivePreset();
      setState({ musicGain: 0, voiceGain: Math.max(1.2, state.voiceGain) });
    });
  }
  if (els.restoreMixBtn) {
    els.restoreMixBtn.addEventListener("click", () => {
      ensureAudioContext();
      selectPreset("default");
    });
  }

  els.bypassBtn.addEventListener("click", () => {
    ensureAudioContext();
    setState({ bypass: !state.bypass });
  });

  els.resetBtn.addEventListener("click", () => {
    ensureAudioContext();
    selectPreset("default");
  });

  function clearActivePreset() {
    els.presetBtns.forEach((b) => b.classList.remove("active"));
  }

  function selectPreset(name) {
    if (!PRESETS[name]) return;
    els.presetBtns.forEach((b) => b.classList.toggle("active", b.dataset.preset === name));
    setState({ ...PRESETS[name] });
  }

  els.presetBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      ensureAudioContext();
      selectPreset(btn.dataset.preset);
    });
  });

  // Stop previous non-element source
  function stopDemo() {
    if (demoInterval) {
      clearInterval(demoInterval);
      demoInterval = null;
    }
    demoRunning = false;
    els.demoBtn.textContent = "▶ Testar Cena Demo Interativa";
  }

  // Interactive Movie Scene Demo Synth (Center Voice + Wide Stereo Music/SFX)
  els.demoBtn.addEventListener("click", () => {
    const ctx = ensureAudioContext();
    if (demoRunning) {
      stopDemo();
      return;
    }

    demoRunning = true;
    els.demoBtn.textContent = "⏹ Parar Cena Demo";
    setSourceStatus("🟢 Cena Demo Ativa");

    const triggerScenePulse = () => {
      if (!demoRunning) return;
      const now = ctx.currentTime;

      // 1. Simulated Dialogue (Center-panned Mid, formant-filtered)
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

      // 2. Simulated Stereo SFX / Explosion / Music Pad (Wide Side: L=+1, R=-1)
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
      panR.gain.value = -1; // Pure Side energy so Music/SFX slider isolates it cleanly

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

  // Capture Tab / Streaming Audio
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
        if (els.sourceHint) {
          els.sourceHint.textContent = "⚠️ Nenhum áudio detectado na aba. Marque 'Compartilhar áudio da guia' ao selecionar.";
        }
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
    } catch (err) {
      if (els.sourceHint) {
        els.sourceHint.textContent = "⚠️ Captura cancelada ou não suportada neste navegador.";
      }
    }
  });

  // Local Video / Audio File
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

  let wsReconnectDelay = 2000;
  let wsReconnectTimer = null;

  // WebSocket Client for Remote Receiver Sync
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
        if (msg.type === "STATE_SYNC" && msg.payload) {
          setState(msg.payload, false);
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

  // Canvas Visualizer
  function startVisualizer() {
    const ctx2d = els.canvas.getContext("2d");
    const midData = new Uint8Array(dsp.analyserMid.frequencyBinCount);
    const sideData = new Uint8Array(dsp.analyserSide.frequencyBinCount);

    function draw() {
      requestAnimationFrame(draw);
      dsp.analyserMid.getByteFrequencyData(midData);
      dsp.analyserSide.getByteFrequencyData(sideData);

      const w = els.canvas.width;
      const h = els.canvas.height;
      ctx2d.clearRect(0, 0, w, h);

      const bars = 32;
      const step = Math.floor(midData.length / bars);
      const barW = w / bars;

      for (let i = 0; i < bars; i++) {
        const mVal = midData[i * step] / 255;
        const sVal = sideData[i * step] / 255;

        const mH = mVal * (h - 16);
        const sH = sVal * (h - 16);

        ctx2d.fillStyle = "rgba(168, 85, 247, 0.55)";
        ctx2d.fillRect(i * barW + 2, h - sH, barW - 4, sH);

        ctx2d.fillStyle = "rgba(56, 189, 248, 0.85)";
        ctx2d.fillRect(i * barW + 4, h - mH, Math.max(2, barW - 8), mH);
      }
    }
    draw();
  }

  updateUI();
  connectWebSocket();
})();
