(() => {
  "use strict";

  const STORAGE_KEY = "voxcontrol_3stem_v1";
  const DEVICE_KEY = "voxcontrol_device_identity_v1";

  const PRESETS = {
    default: { voiceGain: 1.0, sfxGain: 1.0, musicGain: 1.0, masterGain: 1.0, nightMode: false, activePreset: "default", bypass: false },
    voice: { voiceGain: 2.8, sfxGain: 0.05, musicGain: 0.1, masterGain: 1.15, nightMode: false, activePreset: "voice", bypass: false },
    night: { voiceGain: 1.8, sfxGain: 0.2, musicGain: 0.4, masterGain: 0.95, nightMode: true, activePreset: "night", bypass: false },
    cinema: { voiceGain: 1.2, sfxGain: 1.65, musicGain: 1.4, masterGain: 1.1, nightMode: false, activePreset: "cinema", bypass: false }
  };

  let state = loadState();
  let deviceIdentity = loadDeviceIdentity();
  let targetDeviceId = "all";

  const els = {
    voiceGain: document.getElementById("voiceGain"),
    sfxGain: document.getElementById("sfxGain"),
    musicGain: document.getElementById("musicGain"),
    masterGain: document.getElementById("masterGain"),
    voiceGainOut: document.getElementById("voiceGainOut"),
    sfxGainOut: document.getElementById("sfxGainOut"),
    musicGainOut: document.getElementById("musicGainOut"),
    masterGainOut: document.getElementById("masterGainOut"),
    bypassBtn: document.getElementById("bypassBtn"),
    presetBtns: document.querySelectorAll(".preset-btn"),
    demoBtn: document.getElementById("demoBtn"),
    watchLiveBtn: document.getElementById("watchLiveBtn"),
    captureTabBtn: document.getElementById("captureTabBtn"),
    localFileInput: document.getElementById("localFileInput"),
    videoContainer: document.getElementById("videoContainer"),
    localVideo: document.getElementById("localVideo"),
    pipBtn: document.getElementById("pipBtn"),
    fullscreenBtn: document.getElementById("fullscreenBtn"),
    fsEnhanceBtn: document.getElementById("fsEnhanceBtn"),
    fsFitBtn: document.getElementById("fsFitBtn"),
    fsExitBtn: document.getElementById("fsExitBtn"),
    fsSeekBackBtn: document.getElementById("fsSeekBackBtn"),
    fsPlayPauseBtn: document.getElementById("fsPlayPauseBtn"),
    fsSeekFwdBtn: document.getElementById("fsSeekFwdBtn"),
    fsSeekBar: document.getElementById("fsSeekBar"),
    fsTimeCur: document.getElementById("fsTimeCur"),
    fsTimeDur: document.getElementById("fsTimeDur"),
    fsBrightness: document.getElementById("fsBrightness"),
    seekBackBtn: document.getElementById("seekBackBtn"),
    playPauseBtn: document.getElementById("playPauseBtn"),
    seekFwdBtn: document.getElementById("seekFwdBtn"),
    speedBtn: document.getElementById("speedBtn"),
    brightnessRange: document.getElementById("brightnessRange"),
    brightnessOut: document.getElementById("brightnessOut"),
    fsVoice: document.getElementById("fsVoice"),
    fsSfx: document.getElementById("fsSfx"),
    fsMusic: document.getElementById("fsMusic"),
    activeSourceBadge: document.getElementById("activeSourceBadge"),
    latencyBadge: document.getElementById("latencyBadge"),
    wsStatus: document.getElementById("wsStatus"),
    clientsBadge: document.getElementById("clientsBadge"),
    deviceNameInput: document.getElementById("deviceNameInput"),
    deviceKindSelect: document.getElementById("deviceKindSelect"),
    saveDeviceBtn: document.getElementById("saveDeviceBtn"),
    devicesList: document.getElementById("devicesList"),
    qrImg: document.getElementById("qrImg"),
    lanUrlText: document.getElementById("lanUrlText"),
    copyLanBtn: document.getElementById("copyLanBtn"),
    castBtn: document.getElementById("castBtn"),
    castModal: document.getElementById("castModal"),
    closeCastBtn: document.getElementById("closeCastBtn"),
    scanLanBtn: document.getElementById("scanLanBtn"),
    nativeCastBtn: document.getElementById("nativeCastBtn"),
    castWebDevices: document.getElementById("castWebDevices"),
    castLanDevices: document.getElementById("castLanDevices"),
    connectBanner: document.getElementById("connectBanner"),
    connectBannerText: document.getElementById("connectBannerText"),
    acceptConnectBtn: document.getElementById("acceptConnectBtn"),
    declineConnectBtn: document.getElementById("declineConnectBtn"),
    connectedBar: document.getElementById("connectedBar"),
    connectedPeerText: document.getElementById("connectedPeerText"),
    disconnectPeerBtn: document.getElementById("disconnectPeerBtn")
  };

  let audioCtx = null;
  let dsp = null;
  let workletNode = null;
  let audioInitPromise = null;
  let currentSourceNode = null;
  let activeStream = null;
  let mediaElementSource = null;
  let demoInterval = null;
  let demoRunning = false;
  let ws = null;
  let wsReconnectDelay = 2000;
  let wsReconnectTimer = null;
  let wsThrottleTimer = null;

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

  function loadDeviceIdentity() {
    try {
      const raw = localStorage.getItem(DEVICE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    const isMobile = /Android|iPhone|iPad/i.test(navigator.userAgent);
    return {
      id: "dev-" + Math.random().toString(36).slice(2, 8),
      name: isMobile ? "Celular" : "Computador",
      kind: isMobile ? "Celular" : "PC"
    };
  }

  function ensureAudioContext() {
    if (!audioCtx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      try {
        audioCtx = new AudioCtx({ latencyHint: "interactive", sampleRate: 48000 });
      } catch (_) {
        audioCtx = new AudioCtx({ latencyHint: "interactive" });
      }
      dsp = build3StemDsp(audioCtx);
      applyDspParams();
    }
    if (audioCtx.state === "suspended") audioCtx.resume();
    const ms = Math.round(((audioCtx.baseLatency || 0.004) + (audioCtx.outputLatency || 0.004)) * 1000);
    els.latencyBadge.textContent = `~${Math.max(3, ms)} ms`;
    return audioCtx;
  }

  ["touchstart", "click"].forEach((evt) => {
    window.addEventListener(evt, () => {
      if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
    }, { passive: true });
  });

  // 3-Stem Complementary Separation Graph (Voz, Efeitos SFX, Música)
  function build3StemDsp(ctx) {
    const input = ctx.createGain();
    const dryGain = ctx.createGain();
    const wetGain = ctx.createGain();
    dryGain.gain.value = state.bypass ? 1 : 0;
    wetGain.gain.value = state.bypass ? 0 : 1;

    const splitter = ctx.createChannelSplitter(2);
    const merger = ctx.createChannelMerger(2);

    // Mid = (L + R) * 0.5, Side = (L - R) * 0.5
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

    // Stem 1: VOZ (Mid band-limited 300 Hz - 3.4 kHz + 2.5 kHz presence)
    const voiceHp = ctx.createBiquadFilter();
    voiceHp.type = "highpass";
    voiceHp.frequency.value = 300;

    const voiceLp = ctx.createBiquadFilter();
    voiceLp.type = "lowpass";
    voiceLp.frequency.value = 3400;

    const voicePresence = ctx.createBiquadFilter();
    voicePresence.type = "peaking";
    voicePresence.frequency.value = 2500;
    voicePresence.Q.value = 1.0;

    const voiceGainNode = ctx.createGain();

    // Stem 2: EFEITOS / SFX (Sub-bass < 200 Hz + High transients > 4.0 kHz)
    const sfxLowLp = ctx.createBiquadFilter();
    sfxLowLp.type = "lowpass";
    sfxLowLp.frequency.value = 200;

    const sfxHighHp = ctx.createBiquadFilter();
    sfxHighHp.type = "highpass";
    sfxHighHp.frequency.value = 4000;

    const sfxLowGain = ctx.createGain();
    const sfxHighGain = ctx.createGain();

    // Stem 3: MÚSICA (Stereo Side 220 Hz - 4.5 kHz)
    const musicHp = ctx.createBiquadFilter();
    musicHp.type = "highpass";
    musicHp.frequency.value = 220;

    const musicLp = ctx.createBiquadFilter();
    musicLp.type = "lowpass";
    musicLp.frequency.value = 4500;

    const musicGainNode = ctx.createGain();

    // Recombine L & R
    const outL = ctx.createGain();
    const outR = ctx.createGain();
    const sideInvert = ctx.createGain();
    sideInvert.gain.value = -1;

    // Night Mode Compressor + Safety Limiter (-1 dB)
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
    const localSpeakerGain = ctx.createGain();
    const streamDest = ctx.createMediaStreamDestination();

    // Dry
    input.connect(dryGain);
    dryGain.connect(localSpeakerGain);
    dryGain.connect(streamDest);

    // Split
    input.connect(splitter);
    splitter.connect(midL, 0);
    splitter.connect(midR, 1);
    midL.connect(midSum);
    midR.connect(midSum);

    splitter.connect(sideL, 0);
    splitter.connect(sideR, 1);
    sideL.connect(sideSum);
    sideR.connect(sideSum);

    // Voice path
    midSum.connect(voiceHp);
    voiceHp.connect(voiceLp);
    voiceLp.connect(voicePresence);
    voicePresence.connect(voiceGainNode);
    voiceGainNode.connect(outL);
    voiceGainNode.connect(outR);

    // Music path (Side)
    sideSum.connect(musicHp);
    musicHp.connect(musicLp);
    musicLp.connect(musicGainNode);
    musicGainNode.connect(outL);
    musicGainNode.connect(sideInvert);
    sideInvert.connect(outR);

    // SFX path (Low + High bands)
    midSum.connect(sfxLowLp);
    sfxLowLp.connect(sfxLowGain);
    sfxLowGain.connect(outL);
    sfxLowGain.connect(outR);

    input.connect(sfxHighHp);
    sfxHighHp.connect(sfxHighGain);
    sfxHighGain.connect(outL);
    sfxHighGain.connect(outR);

    outL.connect(merger, 0, 0);
    outR.connect(merger, 0, 1);

    merger.connect(compressor);
    compressor.connect(limiter);
    limiter.connect(masterGainNode);
    masterGainNode.connect(wetGain);
    wetGain.connect(localSpeakerGain);
    localSpeakerGain.connect(ctx.destination);
    wetGain.connect(streamDest);

    return {
      input,
      dryGain,
      wetGain,
      voicePresence,
      voiceGainNode,
      sfxLowGain,
      sfxHighGain,
      musicGainNode,
      compressor,
      masterGainNode,
      localSpeakerGain,
      streamDest
    };
  }

  function applyDspParams() {
    if (!audioCtx || !dsp) return;
    const now = audioCtx.currentTime;
    const tc = 0.015;

    dsp.voiceGainNode.gain.setTargetAtTime(state.voiceGain, now, tc);
    dsp.voicePresence.gain.setTargetAtTime(state.voiceGain > 1.05 ? 6.0 : 0, now, tc);
    dsp.sfxLowGain.gain.setTargetAtTime(state.sfxGain, now, tc);
    dsp.sfxHighGain.gain.setTargetAtTime(state.sfxGain, now, tc);
    dsp.musicGainNode.gain.setTargetAtTime(state.musicGain, now, tc);
    dsp.masterGainNode.gain.setTargetAtTime(state.masterGain ?? 1.0, now, tc);

    dsp.compressor.ratio.setTargetAtTime(state.nightMode ? 12 : 1, now, tc);
    dsp.compressor.threshold.setTargetAtTime(state.nightMode ? -30 : 0, now, tc);

    dsp.dryGain.gain.cancelScheduledValues(now);
    dsp.wetGain.gain.cancelScheduledValues(now);
    dsp.dryGain.gain.setTargetAtTime(state.bypass ? 1 : 0, now, 0.008);
    dsp.wetGain.gain.setTargetAtTime(state.bypass ? 0 : 1, now, 0.008);

    // 3-way Audio Output Routing (phone / pc / both)
    const mode = state.audioOutputMode || "both";
    if (dsp.localSpeakerGain) {
      dsp.localSpeakerGain.gain.setTargetAtTime(mode === "phone" ? 0 : 1, now, 0.02);
    }
    if (els.localVideo && isViewerMode) {
      els.localVideo.muted = mode === "pc";
    }
  }

  function updateUI() {
    els.voiceGain.value = state.voiceGain;
    els.sfxGain.value = state.sfxGain;
    els.musicGain.value = state.musicGain;
    if (els.masterGain) els.masterGain.value = state.masterGain ?? 1.0;
    if (els.fsVoice) els.fsVoice.value = state.voiceGain;
    if (els.fsSfx) els.fsSfx.value = state.sfxGain;
    if (els.fsMusic) els.fsMusic.value = state.musicGain;
    if (els.brightnessRange) els.brightnessRange.value = state.brightness ?? 1.0;
    if (els.fsBrightness) els.fsBrightness.value = state.brightness ?? 1.0;
    if (els.brightnessOut) els.brightnessOut.textContent = `${Math.round((state.brightness ?? 1.0) * 100)}%`;
    if (els.speedBtn) els.speedBtn.textContent = `${(state.playbackRate ?? 1.0).toFixed(2).replace(/\.00$/, ".0")}x`;

    if (els.localVideo) {
      const b = state.brightness ?? 1.0;
      const enhanced = els.localVideo.classList.contains("video-enhanced");
      els.localVideo.style.filter = enhanced
        ? `brightness(${b}) contrast(1.06) saturate(1.08)`
        : `brightness(${b})`;
      els.localVideo.playbackRate = state.playbackRate ?? 1.0;
    }

    [els.voiceGain, els.sfxGain, els.musicGain, els.masterGain, els.brightnessRange, els.fsVoice, els.fsSfx, els.fsMusic, els.fsBrightness].forEach((inp) => {
      if (!inp) return;
      const min = parseFloat(inp.min || "0");
      const max = parseFloat(inp.max || "1");
      const pct = ((parseFloat(inp.value) - min) / (max - min)) * 100;
      inp.style.setProperty("--pct", `${Math.max(0, Math.min(100, pct))}%`);
    });

    els.voiceGainOut.textContent = `${Math.round(state.voiceGain * 100)}%`;
    els.sfxGainOut.textContent = `${Math.round(state.sfxGain * 100)}%`;
    els.musicGainOut.textContent = `${Math.round(state.musicGain * 100)}%`;
    if (els.masterGainOut) els.masterGainOut.textContent = `${Math.round((state.masterGain ?? 1.0) * 100)}%`;

    els.bypassBtn.setAttribute("aria-pressed", String(state.bypass));
    els.presetBtns.forEach((b) => b.classList.toggle("active", b.dataset.preset === state.activePreset));
    document.querySelectorAll(".out-btn").forEach((b) => b.classList.toggle("active", b.dataset.out === (state.audioOutputMode || "both")));
    applyDspParams();
    saveState();
  }

  function sendWsParams() {
    if (wsThrottleTimer) return;
    wsThrottleTimer = setTimeout(() => {
      wsThrottleTimer = null;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "SET_PARAMS", targetDeviceId, payload: state }));
      } else {
        fetch("/api/state", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(state)
        }).catch(() => {});
      }
    }, 25);
  }

  function setState(patch, broadcast = true) {
    state = { ...state, ...patch };
    let toastEl = null;
  let toastTimer = null;
  function showToast(msg) {
    if (!toastEl) {
      toastEl = document.createElement("div");
      toastEl.className = "toast";
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 1600);
  }

  let isViewerMode = false;
  let wsHeartbeat = null;

  function playNotifyChime(kind = "request") {
    try {
      const ctx = ensureAudioContext();
      const now = ctx.currentTime;
      const notes = kind === "accept" ? [523.25, 659.25] : [659.25, 880];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now + idx * 0.11);
        env.gain.setValueAtTime(0.001, now + idx * 0.11);
        env.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.11 + 0.02);
        env.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.11 + 0.22);
        osc.connect(env).connect(ctx.destination);
        osc.start(now + idx * 0.11);
        osc.stop(now + idx * 0.11 + 0.25);
      });
    } catch (_) {}
  }

  function showConnectedPeer(name) {
    if (els.connectedBar && els.connectedPeerText) {
      els.connectedPeerText.textContent = `Conectado a ${name}`;
      els.connectedBar.classList.remove("hidden");
    }
  }

  document.querySelectorAll(".out-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      ensureAudioContext();
      setState({ audioOutputMode: btn.dataset.out });
      showToast(`Saída: ${btn.textContent}`);
    });
  });

  if (els.disconnectPeerBtn) {
    els.disconnectPeerBtn.addEventListener("click", () => {
      targetDeviceId = "all";
      isViewerMode = false;
      connectedViewers.clear();
      rtcPeers.forEach((pc) => { try { pc.close(); } catch (_) {} });
      rtcPeers.clear();
      if (els.connectedBar) els.connectedBar.classList.add("hidden");
      showToast("Desconectado");
    });
  }

  // WebRTC LAN Broadcaster & Viewer (Zero-Install Live Streaming to Phone/TV)
  const rtcPeers = new Map();
  const connectedViewers = new Set();

  function notifyConnectedViewers() {
    connectedViewers.forEach((viewerId) => handleWebRtcWatch(viewerId));
  }

  function getBroadcastStream() {
    if (!dsp || !dsp.streamDest) return null;
    const outStream = new MediaStream();
    dsp.streamDest.stream.getAudioTracks().forEach((t) => outStream.addTrack(t));
    if (activeStream) {
      activeStream.getVideoTracks().forEach((t) => outStream.addTrack(t));
    } else if (els.localVideo && els.localVideo.src && typeof els.localVideo.captureStream === "function") {
      try {
        els.localVideo.captureStream().getVideoTracks().forEach((t) => outStream.addTrack(t));
      } catch (_) {}
    }
    return outStream.getTracks().length > 0 ? outStream : null;
  }

  function boostSdpBitrate(sdp) {
    if (!sdp) return sdp;
    return sdp.replace(
      /(m=video .*\r\n)/,
      "$1b=AS:8000\r\n"
    ).replace(
      /(a=fmtp:.*\r\n)/g,
      "$1a=fmtp:96 x-google-min-bitrate=3000;x-google-start-bitrate=5000;x-google-max-bitrate=8000\r\n"
    );
  }

  async function handleWebRtcWatch(viewerId) {
    const stream = getBroadcastStream();
    if (!stream || !ws || ws.readyState !== WebSocket.OPEN) return;
    if (rtcPeers.has(viewerId)) {
      try { rtcPeers.get(viewerId).close(); } catch (_) {}
    }
    const pc = new RTCPeerConnection({ iceServers: [] });
    rtcPeers.set(viewerId, pc);
    stream.getTracks().forEach((track) => pc.addTrack(track, stream));

    // Prefer hardware H.264 / VP9 when available
    try {
      const caps = RTCRtpReceiver.getCapabilities && RTCRtpReceiver.getCapabilities("video");
      if (caps && caps.codecs) {
        const preferred = caps.codecs.filter((c) => /H264|VP9/i.test(c.mimeType));
        const others = caps.codecs.filter((c) => !/H264|VP9/i.test(c.mimeType));
        const videoTransceiver = pc.getTransceivers().find((t) => t.sender.track && t.sender.track.kind === "video");
        if (videoTransceiver && videoTransceiver.setCodecPreferences && preferred.length > 0) {
          videoTransceiver.setCodecPreferences([...preferred, ...others]);
        }
      }
    } catch (_) {}

    pc.onicecandidate = (e) => {
      if (e.candidate && ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "WEBRTC_ICE", fromId: deviceIdentity.id, targetDeviceId: viewerId, candidate: e.candidate }));
      }
    };
    const offer = await pc.createOffer();
    offer.sdp = boostSdpBitrate(offer.sdp);
    await pc.setLocalDescription(offer);

    // Apply bitrate & maintain-resolution after setLocalDescription
    pc.getSenders().forEach((sender) => {
      if (!sender.track) return;
      try {
        const params = sender.getParameters();
        if (!params.encodings || params.encodings.length === 0) params.encodings = [{}];
        if (sender.track.kind === "video") {
          params.degradationPreference = "maintain-resolution";
          params.encodings[0].maxBitrate = 8000000;
          params.encodings[0].maxFramerate = 30;
        } else if (sender.track.kind === "audio") {
          params.encodings[0].maxBitrate = 192000;
        }
        sender.setParameters(params).catch(() => {});
      } catch (_) {}
    });

    ws.send(JSON.stringify({ type: "WEBRTC_OFFER", fromId: deviceIdentity.id, targetDeviceId: viewerId, sdp: pc.localDescription }));
  }

  async function handleWebRtcOffer(broadcasterId, sdp) {
    if (rtcPeers.has(broadcasterId)) {
      try { rtcPeers.get(broadcasterId).close(); } catch (_) {}
    }
    const pc = new RTCPeerConnection({ iceServers: [] });
    rtcPeers.set(broadcasterId, pc);
    pc.ontrack = (e) => {
      if (e.receiver && "playoutDelayHint" in e.receiver) {
        e.receiver.playoutDelayHint = 0.04;
      }
      if (e.streams && e.streams[0]) {
        isViewerMode = true;
        els.localVideo.setAttribute("playsinline", "");
        els.localVideo.autoplay = true;
        els.localVideo.srcObject = e.streams[0];
        els.localVideo.muted = (state.audioOutputMode || "both") === "pc";
        els.localVideo.controls = true;
        els.videoContainer.classList.remove("hidden");
        switchTab("media");
        els.localVideo.onloadedmetadata = () => {
          if (els.localVideo.videoWidth > 0) {
            els.activeSourceBadge.textContent = `Espelhamento (${els.localVideo.videoWidth}×${els.localVideo.videoHeight})`;
          }
        };
        els.localVideo.play().catch(() => {
          showToast("Toque no vídeo para iniciar o som");
        });
        els.activeSourceBadge.textContent = "Espelhamento Ao Vivo (Wi-Fi)";
      }
    };
    pc.onicecandidate = (e) => {
      if (e.candidate && ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "WEBRTC_ICE", fromId: deviceIdentity.id, targetDeviceId: broadcasterId, candidate: e.candidate }));
      }
    };
    await pc.setRemoteDescription(new RTCSessionDescription(sdp));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    ws.send(JSON.stringify({ type: "WEBRTC_ANSWER", fromId: deviceIdentity.id, targetDeviceId: broadcasterId, sdp: pc.localDescription }));
  }

  async function handleWebRtcAnswer(peerId, sdp) {
    const pc = rtcPeers.get(peerId);
    if (pc) await pc.setRemoteDescription(new RTCSessionDescription(sdp));
  }

  async function handleWebRtcIce(peerId, candidate) {
    const pc = rtcPeers.get(peerId);
    if (pc && candidate) {
      try { await pc.addIceCandidate(new RTCIceCandidate(candidate)); } catch (_) {}
    }
  }

  if (els.watchLiveBtn) {
    els.watchLiveBtn.addEventListener("click", () => {
      ensureAudioContext();
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "WEBRTC_WATCH", fromId: deviceIdentity.id, targetDeviceId }));
        showToast("Solicitando transmissão ao vivo...");
      }
    });
  }

  // Keyboard shortcuts (1-4 presets, B = Bypass, F = Fullscreen)
  document.addEventListener("keydown", (e) => {
    if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "SELECT")) return;
    const key = e.key.toLowerCase();
    if (key === "1") { ensureAudioContext(); selectPreset("default"); showToast("Modo: Equilibrado"); }
    else if (key === "2") { ensureAudioContext(); selectPreset("voice"); showToast("Modo: Só Voz"); }
    else if (key === "3") { ensureAudioContext(); selectPreset("night"); showToast("Modo: Modo Noturno"); }
    else if (key === "4") { ensureAudioContext(); selectPreset("cinema"); showToast("Modo: Cinema"); }
    else if (key === "b") { ensureAudioContext(); setState({ bypass: !state.bypass }); showToast(!state.bypass ? "Bypass: OFF" : "Bypass: ON"); }
    else if (key === "f" && !els.videoContainer.classList.contains("hidden")) {
      if (els.videoContainer.classList.contains("is-fullscreen")) exitFullscreen();
      else enterFullscreen();
    } else if (e.code === "Space") {
      e.preventDefault();
      sendMediaControl("togglePlay");
    } else if (e.key === "ArrowLeft") {
      sendMediaControl("seek", -10);
    } else if (e.key === "ArrowRight") {
      sendMediaControl("seek", 10);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setState({ masterGain: Math.min(2, Math.round(((state.masterGain ?? 1) + 0.1) * 100) / 100) });
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setState({ masterGain: Math.max(0, Math.round(((state.masterGain ?? 1) - 0.1) * 100) / 100) });
    }
  });

  let pendingConnectFromId = null;

  async function scanNetworkDevices() {
    if (els.castLanDevices) els.castLanDevices.innerHTML = `<div class="muted">Escaneando rede Wi-Fi...</div>`;
    try {
      const res = await fetch("/api/discover");
      if (!res.ok) return;
      const data = await res.json();

      if (els.castWebDevices) {
        els.castWebDevices.innerHTML = "";
        (data.webDevices || []).forEach((d) => {
          const btn = document.createElement("button");
          btn.className = "device-item";
          btn.type = "button";
          const isSelf = d.id === deviceIdentity.id;
          btn.innerHTML = `<span>${d.kind}: ${d.name}${isSelf ? " (Este)" : ""}</span><span>${isSelf ? "Local" : "Solicitar Conexão"}</span>`;
          if (!isSelf) {
            btn.addEventListener("click", () => {
              if (ws && ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({
                  type: "CONNECT_REQUEST",
                  fromId: deviceIdentity.id,
                  fromName: deviceIdentity.name,
                  targetDeviceId: d.id
                }));
                showToast(`Solicitação enviada para ${d.name}`);
              }
            });
          }
          els.castWebDevices.appendChild(btn);
        });
      }

      if (els.castLanDevices) {
        els.castLanDevices.innerHTML = "";
        const list = data.lanDevices || [];
        if (list.length === 0) {
          els.castLanDevices.innerHTML = `<div class="muted">Nenhuma TV UPnP/DLNA respondeu. Use o QR Code ou Transmitir.</div>`;
        } else {
          list.forEach((d) => {
            const row = document.createElement("div");
            row.className = "device-item";
            row.innerHTML = `<span>${d.label} (${d.ip})</span><span>Wi-Fi</span>`;
            els.castLanDevices.appendChild(row);
          });
        }
      }
    } catch (_) {}
  }

  if (els.castBtn) {
    els.castBtn.addEventListener("click", () => {
      els.castModal.classList.remove("hidden");
      scanNetworkDevices();
    });
  }
  if (els.closeCastBtn) {
    els.closeCastBtn.addEventListener("click", () => els.castModal.classList.add("hidden"));
  }
  if (els.scanLanBtn) {
    els.scanLanBtn.addEventListener("click", scanNetworkDevices);
  }
  if (els.nativeCastBtn) {
    els.nativeCastBtn.addEventListener("click", async () => {
      const vid = els.localVideo;
      if (vid && vid.remote && typeof vid.remote.prompt === "function") {
        try {
          await vid.remote.prompt();
          return;
        } catch (_) {}
      }
      if (vid && typeof vid.webkitShowPlaybackTargetPicker === "function") {
        vid.webkitShowPlaybackTargetPicker();
        return;
      }
      showToast("Abra o link LAN no navegador da TV ou use o menu Transmitir do Chrome");
    });
  }
  if (els.acceptConnectBtn) {
    els.acceptConnectBtn.addEventListener("click", () => {
      els.connectBanner.classList.add("hidden");
      if (ws && ws.readyState === WebSocket.OPEN && pendingConnectFromId) {
        connectedViewers.add(pendingConnectFromId);
        ws.send(JSON.stringify({
          type: "CONNECT_ACCEPT",
          fromId: deviceIdentity.id,
          fromName: deviceIdentity.name,
          targetDeviceId: pendingConnectFromId
        }));
        showConnectedPeer(els.connectBannerText.textContent.split(" quer ")[0] || "Dispositivo");
        handleWebRtcWatch(pendingConnectFromId);
        showToast("Conexão aceita");
      }
    });
  }
  if (els.declineConnectBtn) {
    els.declineConnectBtn.addEventListener("click", () => {
      els.connectBanner.classList.add("hidden");
      pendingConnectFromId = null;
    });
  }

  // Living Status Dot: click to test live network ping & reconnect
  if (els.wsStatus) {
    els.wsStatus.addEventListener("click", async () => {
      const t0 = performance.now();
      try {
        const res = await fetch("/api/health");
        const data = await res.json();
        const ms = Math.max(1, Math.round(performance.now() - t0));
        showToast(`Online · Ping ${ms} ms · ${data.clients || 1} aparelho(s)`);
      } catch (_) {
        showToast("Reconectando...");
        connectWebSocket();
      }
    });
  }

  function switchTab(target) {
    document.querySelectorAll(".nav-tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === target));
    document.querySelectorAll(".tab-panel").forEach((panel) => {
      panel.classList.toggle("hidden-tab", panel.dataset.panel !== target);
    });
  }

  // Smooth Tab Navigation (Mixer / Mídia / Rede & TV)
  document.querySelectorAll(".nav-tab").forEach((tabBtn) => {
    tabBtn.addEventListener("click", () => switchTab(tabBtn.dataset.tab));
  });

  updateUI();
    if (broadcast) sendWsParams();
  }

  function clearActivePreset() {
    state.activePreset = null;
    els.presetBtns.forEach((b) => b.classList.remove("active"));
  }

  function selectPreset(name) {
    if (!PRESETS[name]) return;
    els.presetBtns.forEach((b) => b.classList.toggle("active", b.dataset.preset === name));
    setState({ ...PRESETS[name] });
  }

  [
    ["voiceGain", "voiceGain"],
    ["sfxGain", "sfxGain"],
    ["musicGain", "musicGain"],
    ["masterGain", "masterGain"]
  ].forEach(([elKey, stateKey]) => {
    const input = els[elKey];
    if (!input) return;
    input.addEventListener("input", (e) => {
      clearActivePreset();
      setState({ [stateKey]: parseFloat(e.target.value) });
    });
    input.addEventListener("dblclick", () => {
      clearActivePreset();
      setState({ [stateKey]: 1.0 });
    });
  });

  [
    ["fsVoice", "voiceGain"],
    ["fsSfx", "sfxGain"],
    ["fsMusic", "musicGain"],
    ["brightnessRange", "brightness"],
    ["fsBrightness", "brightness"]
  ].forEach(([elKey, stateKey]) => {
    if (!els[elKey]) return;
    els[elKey].addEventListener("input", (e) => {
      clearActivePreset();
      setState({ [stateKey]: parseFloat(e.target.value) });
    });
  });

  // True F11 Edge-to-Edge Fullscreen & Auto-hiding HUD
  let hudTimer = null;
  function showFsHud() {
    els.videoContainer.classList.remove("hud-hidden");
    clearTimeout(hudTimer);
    if (els.videoContainer.classList.contains("is-fullscreen")) {
      hudTimer = setTimeout(() => els.videoContainer.classList.add("hud-hidden"), 2500);
    }
  }
  ["mousemove", "touchstart"].forEach((evt) => {
    els.videoContainer.addEventListener(evt, showFsHud, { passive: true });
  });

  function enterFullscreen() {
    els.videoContainer.classList.add("is-fullscreen");
    if (document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
    showFsHud();
  }

  function exitFullscreen() {
    els.videoContainer.classList.remove("is-fullscreen");
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
  }

  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement) {
      els.videoContainer.classList.remove("is-fullscreen");
    }
    showFsHud();
  });

  if (els.pipBtn) {
    els.pipBtn.addEventListener("click", async () => {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture().catch(() => {});
      } else if (els.localVideo && els.localVideo.requestPictureInPicture) {
        await els.localVideo.requestPictureInPicture().catch(() => {});
      }
    });
  }

  if (els.fullscreenBtn) els.fullscreenBtn.addEventListener("click", enterFullscreen);
  if (els.fsExitBtn) els.fsExitBtn.addEventListener("click", exitFullscreen);
  if (els.localVideo) {
    els.localVideo.addEventListener("dblclick", () => {
      if (els.videoContainer.classList.contains("is-fullscreen")) exitFullscreen();
      else enterFullscreen();
    });
  }
  function sendMediaControl(action, value = 0) {
    applyLocalMediaControl(action, value);
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "MEDIA_CONTROL", action, value, targetDeviceId }));
    }
  }

  function applyLocalMediaControl(action, value = 0) {
    const vid = els.localVideo;
    if (!vid) return;
    if (action === "togglePlay") {
      if (vid.paused) vid.play().catch(() => {});
      else vid.pause();
    } else if (action === "seek") {
      if (!vid.srcObject && !Number.isNaN(vid.duration) && vid.duration > 0) {
        vid.currentTime = Math.max(0, Math.min(vid.duration, vid.currentTime + value));
      }
    }
  }

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return "00:00";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  if (els.localVideo) {
    const syncPlayLabel = () => {
      const paused = els.localVideo.paused;
      if (els.playPauseBtn) els.playPauseBtn.textContent = paused ? "Continuar" : "Pausar";
      if (els.fsPlayPauseBtn) els.fsPlayPauseBtn.textContent = paused ? "▶" : "⏸";
    };
    els.localVideo.addEventListener("play", syncPlayLabel);
    els.localVideo.addEventListener("pause", syncPlayLabel);
    els.localVideo.addEventListener("timeupdate", () => {
      const cur = els.localVideo.currentTime || 0;
      const dur = els.localVideo.duration || 0;
      if (els.fsTimeCur) els.fsTimeCur.textContent = formatTime(cur);
      if (els.fsTimeDur) els.fsTimeDur.textContent = dur > 0 && Number.isFinite(dur) ? formatTime(dur) : "AO VIVO";
      if (els.fsSeekBar && dur > 0 && Number.isFinite(dur)) {
        const pct = (cur / dur) * 100;
        els.fsSeekBar.value = pct;
        els.fsSeekBar.style.setProperty("--pct", `${pct}%`);
      }
    });
  }

  if (els.fsSeekBar) {
    els.fsSeekBar.addEventListener("input", (e) => {
      const pct = parseFloat(e.target.value);
      const dur = els.localVideo ? els.localVideo.duration : 0;
      if (dur > 0 && Number.isFinite(dur)) {
        const targetTime = (pct / 100) * dur;
        els.localVideo.currentTime = targetTime;
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "MEDIA_CONTROL", action: "seekTo", value: targetTime, targetDeviceId }));
        }
      }
    });
  }

  if (els.playPauseBtn) els.playPauseBtn.addEventListener("click", () => sendMediaControl("togglePlay"));
  if (els.fsPlayPauseBtn) els.fsPlayPauseBtn.addEventListener("click", () => sendMediaControl("togglePlay"));
  if (els.seekBackBtn) els.seekBackBtn.addEventListener("click", () => sendMediaControl("seek", -10));
  if (els.fsSeekBackBtn) els.fsSeekBackBtn.addEventListener("click", () => sendMediaControl("seek", -10));
  if (els.seekFwdBtn) els.seekFwdBtn.addEventListener("click", () => sendMediaControl("seek", 10));
  if (els.fsSeekFwdBtn) els.fsSeekFwdBtn.addEventListener("click", () => sendMediaControl("seek", 10));
  if (els.speedBtn) {
    const speeds = [1.0, 1.25, 1.5, 2.0, 0.75];
    els.speedBtn.addEventListener("click", () => {
      const cur = state.playbackRate ?? 1.0;
      const next = speeds[(speeds.indexOf(cur) + 1) % speeds.length];
      setState({ playbackRate: next });
      showToast(`Velocidade: ${next}x`);
    });
  }

  if (els.fsEnhanceBtn) {
    els.fsEnhanceBtn.addEventListener("click", () => {
      const on = els.localVideo.classList.toggle("video-enhanced");
      els.fsEnhanceBtn.setAttribute("aria-pressed", String(on));
      updateUI();
      showToast(on ? "Realce HD: Ligado" : "Realce HD: Desligado");
    });
  }
  if (els.fsFitBtn) {
    let fitMode = 0;
    els.fsFitBtn.addEventListener("click", () => {
      fitMode = (fitMode + 1) % 3;
      els.videoContainer.classList.toggle("fit-cover", fitMode === 1);
      els.videoContainer.classList.toggle("fit-zoom", fitMode === 2);
      els.fsFitBtn.textContent = fitMode === 0 ? "Preencher" : fitMode === 1 ? "Zoom Cinema" : "Ajustar";
    });
  }

  els.bypassBtn.addEventListener("click", () => {
    ensureAudioContext();
    setState({ bypass: !state.bypass });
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
    els.demoBtn.textContent = "Testar Demo";
  }

  function stopActiveMediaSources() {
    stopDemo();
    if (els.localVideo && !els.localVideo.paused) els.localVideo.pause();
    if (activeStream) {
      activeStream.getTracks().forEach((t) => t.stop());
      activeStream = null;
    }
    if (currentSourceNode) {
      try { currentSourceNode.disconnect(); } catch (_) {}
      currentSourceNode = null;
    }
  }

  // 3-Track Demo Synth: Voz (Mid) + Efeitos (Sub-Bass + Crisp) + Música (Wide Stereo Pad)
  els.demoBtn.addEventListener("click", async () => {
    const ctx = await ensureAudioContext();
    if (demoRunning) {
      stopDemo();
      els.activeSourceBadge.textContent = "Aguardando mídia";
      return;
    }
    stopActiveMediaSources();
    demoRunning = true;
    els.demoBtn.textContent = "Parar Demo";
    els.activeSourceBadge.textContent = "Demo 3 Faixas Ativa";

    const triggerPulse = () => {
      if (!demoRunning) return;
      const now = ctx.currentTime;

      // 1. Voz (Center 1100 Hz)
      const vOsc = ctx.createOscillator();
      const vFilt = ctx.createBiquadFilter();
      const vEnv = ctx.createGain();
      vOsc.type = "sawtooth";
      vOsc.frequency.setValueAtTime(150 + Math.random() * 40, now);
      vFilt.type = "bandpass";
      vFilt.frequency.setValueAtTime(1100, now);
      vFilt.Q.value = 3.5;
      vEnv.gain.setValueAtTime(0.001, now);
      vEnv.gain.exponentialRampToValueAtTime(0.3, now + 0.04);
      vEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
      vOsc.connect(vFilt).connect(vEnv).connect(dsp.input);
      vOsc.start(now);
      vOsc.stop(now + 0.55);

      // 2. Efeitos / Explosão (Sub-bass 70 Hz -> 35 Hz)
      const sOsc = ctx.createOscillator();
      const sEnv = ctx.createGain();
      sOsc.type = "sine";
      sOsc.frequency.setValueAtTime(75, now);
      sOsc.frequency.exponentialRampToValueAtTime(35, now + 0.6);
      sEnv.gain.setValueAtTime(0.001, now);
      sEnv.gain.exponentialRampToValueAtTime(0.45, now + 0.02);
      sEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
      sOsc.connect(sEnv).connect(dsp.input);
      sOsc.start(now);
      sOsc.stop(now + 0.75);

      // 3. Música (Wide Stereo Side Pad 440 Hz)
      const mOsc = ctx.createOscillator();
      const mEnv = ctx.createGain();
      const pL = ctx.createGain();
      const pR = ctx.createGain();
      const mMerger = ctx.createChannelMerger(2);
      mOsc.type = "triangle";
      mOsc.frequency.setValueAtTime(440, now);
      mEnv.gain.setValueAtTime(0.001, now);
      mEnv.gain.exponentialRampToValueAtTime(0.22, now + 0.1);
      mEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.9);
      pL.gain.value = 1;
      pR.gain.value = -1;
      mOsc.connect(mEnv);
      mEnv.connect(pL);
      mEnv.connect(pR);
      pL.connect(mMerger, 0, 0);
      pR.connect(mMerger, 0, 1);
      mMerger.connect(dsp.input);
      mOsc.start(now);
      mOsc.stop(now + 0.95);
    };

    triggerPulse();
    demoInterval = setInterval(triggerPulse, 1100);
  });

  els.captureTabBtn.addEventListener("click", async () => {
    const ctx = await ensureAudioContext();
    stopActiveMediaSources();
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          width: { ideal: 1920, max: 1920 },
          height: { ideal: 1080, max: 1080 },
          frameRate: { ideal: 30, max: 60 },
          displaySurface: "browser"
        },
        audio: {
          suppressLocalAudioPlayback: true,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 2,
          sampleRate: 48000
        }
      });
      if (stream.getAudioTracks().length === 0) {
        stream.getTracks().forEach((t) => t.stop());
        els.activeSourceBadge.textContent = "Marque 'Compartilhar áudio da guia'";
        return;
      }
      const vTrack = stream.getVideoTracks()[0];
      if (vTrack && "contentHint" in vTrack) {
        vTrack.contentHint = "motion";
      }
      activeStream = stream;
      // Route audio-only MediaStream into Web Audio so Chrome never stalls
      const audioOnlyStream = new MediaStream(stream.getAudioTracks());
      currentSourceNode = ctx.createMediaStreamSource(audioOnlyStream);
      currentSourceNode.connect(dsp.input);

      // Display captured tab video in player (muted so only AudioWorklet outputs sound)
      els.localVideo.srcObject = stream;
      els.localVideo.muted = true;
      els.localVideo.controls = false;
      els.videoContainer.classList.remove("hidden");
      els.localVideo.play().catch(() => {});

      els.activeSourceBadge.textContent = "Streaming Conectado (use Tela Cheia na aba para só o filme)";
      notifyConnectedViewers();
      stream.getAudioTracks()[0].addEventListener("ended", () => {
        els.activeSourceBadge.textContent = "Aguardando mídia";
        els.localVideo.srcObject = null;
        els.videoContainer.classList.add("hidden");
      });
    } catch (_) {
      els.activeSourceBadge.textContent = "Captura cancelada";
    }
  });

  els.localFileInput.addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const ctx = await ensureAudioContext();
    stopActiveMediaSources();

    els.localVideo.srcObject = null;
    els.localVideo.muted = false;
    els.localVideo.controls = true;
    els.localVideo.src = URL.createObjectURL(file);
    els.videoContainer.classList.remove("hidden");
    if (!mediaElementSource) {
      mediaElementSource = ctx.createMediaElementSource(els.localVideo);
      mediaElementSource.connect(dsp.input);
    }
    els.activeSourceBadge.textContent = file.name;
    els.localVideo.play().catch(() => {});
    setTimeout(notifyConnectedViewers, 300);
  });

  // Network & Device Mapping
  els.deviceNameInput.value = deviceIdentity.name;
  els.deviceKindSelect.value = deviceIdentity.kind;

  els.saveDeviceBtn.addEventListener("click", () => {
    deviceIdentity.name = els.deviceNameInput.value.trim() || "Dispositivo";
    deviceIdentity.kind = els.deviceKindSelect.value;
    localStorage.setItem(DEVICE_KEY, JSON.stringify(deviceIdentity));
    registerDeviceWs();
  });

  function registerDeviceWs() {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "REGISTER_DEVICE", payload: deviceIdentity }));
    }
  }

  function renderDevicesList(devices) {
    els.devicesList.innerHTML = "";
    const allBtn = document.createElement("button");
    allBtn.className = `device-item ${targetDeviceId === "all" ? "active" : ""}`;
    allBtn.type = "button";
    allBtn.innerHTML = `<span>Todos os Dispositivos</span><span>${devices.length} online</span>`;
    allBtn.addEventListener("click", () => {
      targetDeviceId = "all";
      renderDevicesList(devices);
    });
    els.devicesList.appendChild(allBtn);

    devices.forEach((d) => {
      const btn = document.createElement("button");
      btn.className = `device-item ${targetDeviceId === d.id ? "active" : ""}`;
      btn.type = "button";
      btn.innerHTML = `<span>${d.kind}: ${d.name}</span><span>${targetDeviceId === d.id ? "Ativo" : "Conectar"}</span>`;
      btn.addEventListener("click", () => {
        targetDeviceId = d.id;
        renderDevicesList(devices);
      });
      els.devicesList.appendChild(btn);
    });
  }

  async function loadNetworkInfo() {
    try {
      const res = await fetch("/api/network");
      if (!res.ok) return;
      const info = await res.json();
      els.lanUrlText.textContent = info.lanUrl;
      els.qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=140x140&data=${encodeURIComponent(info.lanUrl)}`;
      els.clientsBadge.textContent = `${info.clients} online`;
    } catch (_) {}
  }

  els.copyLanBtn.addEventListener("click", () => {
    navigator.clipboard?.writeText(els.lanUrlText.textContent).then(() => {
      els.copyLanBtn.textContent = "Copiado";
      setTimeout(() => { els.copyLanBtn.textContent = "Copiar link"; }, 1500);
    }).catch(() => {});
  });

  function connectWebSocket() {
    if (wsReconnectTimer) {
      clearTimeout(wsReconnectTimer);
      wsReconnectTimer = null;
    }
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const host = location.host || "localhost:8080";
    try {
      ws = new WebSocket(`${proto}://${host}`);
    } catch (_) {
      return;
    }

    ws.addEventListener("open", () => {
      wsReconnectDelay = 2000;
      els.wsStatus.classList.add("online");
      const lbl = els.wsStatus.querySelector("span");
      if (lbl) lbl.textContent = "Online";
      registerDeviceWs();
      clearInterval(wsHeartbeat);
      wsHeartbeat = setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "PING" }));
      }, 15000);
    });

    ws.addEventListener("message", (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === "STATE_SYNC") {
          if (typeof msg.clients === "number") els.clientsBadge.textContent = `${msg.clients} online`;
          if (msg.payload) {
            setState(msg.payload, false);
          }
        } else if (msg.type === "MEDIA_CONTROL") {
          applyLocalMediaControl(msg.action, msg.value);
        } else if (msg.type === "WEBRTC_WATCH" && msg.fromId !== deviceIdentity.id) {
          handleWebRtcWatch(msg.fromId);
        } else if (msg.type === "WEBRTC_OFFER" && msg.fromId !== deviceIdentity.id) {
          handleWebRtcOffer(msg.fromId, msg.sdp);
        } else if (msg.type === "WEBRTC_ANSWER" && msg.fromId !== deviceIdentity.id) {
          handleWebRtcAnswer(msg.fromId, msg.sdp);
        } else if (msg.type === "WEBRTC_ICE" && msg.fromId !== deviceIdentity.id) {
          handleWebRtcIce(msg.fromId, msg.candidate);
        } else if (msg.type === "DEVICES_LIST" && Array.isArray(msg.devices)) {
          renderDevicesList(msg.devices);
        } else if (msg.type === "CONNECT_REQUEST") {
          pendingConnectFromId = msg.fromId;
          els.connectBannerText.textContent = `${msg.fromName} quer controlar o áudio deste aparelho`;
          els.connectBanner.classList.remove("hidden");
          playNotifyChime("request");
        } else if (msg.type === "CONNECT_ACCEPT") {
          targetDeviceId = msg.fromId;
          showConnectedPeer(msg.fromName);
          playNotifyChime("accept");
          showToast(`Conectado a ${msg.fromName}`);
          if (els.castModal) els.castModal.classList.add("hidden");
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "WEBRTC_WATCH", fromId: deviceIdentity.id, targetDeviceId: msg.fromId }));
          }
        }
      } catch (_) {}
    });

    ws.addEventListener("close", () => {
      els.wsStatus.classList.remove("online");
      const lbl = els.wsStatus.querySelector("span");
      if (lbl) lbl.textContent = "Offline";
      wsReconnectTimer = setTimeout(connectWebSocket, wsReconnectDelay);
      wsReconnectDelay = Math.min(5000, Math.round(wsReconnectDelay * 1.5));
    });
  }

  let toastEl = null;
  let toastTimer = null;
  function showToast(msg) {
    if (!toastEl) {
      toastEl = document.createElement("div");
      toastEl.className = "toast";
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 1600);
  }

  let isViewerMode = false;
  let wsHeartbeat = null;

  function playNotifyChime(kind = "request") {
    try {
      const ctx = ensureAudioContext();
      const now = ctx.currentTime;
      const notes = kind === "accept" ? [523.25, 659.25] : [659.25, 880];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, now + idx * 0.11);
        env.gain.setValueAtTime(0.001, now + idx * 0.11);
        env.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.11 + 0.02);
        env.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.11 + 0.22);
        osc.connect(env).connect(ctx.destination);
        osc.start(now + idx * 0.11);
        osc.stop(now + idx * 0.11 + 0.25);
      });
    } catch (_) {}
  }

  function showConnectedPeer(name) {
    if (els.connectedBar && els.connectedPeerText) {
      els.connectedPeerText.textContent = `Conectado a ${name}`;
      els.connectedBar.classList.remove("hidden");
    }
  }

  document.querySelectorAll(".out-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      ensureAudioContext();
      setState({ audioOutputMode: btn.dataset.out });
      showToast(`Saída: ${btn.textContent}`);
    });
  });

  if (els.disconnectPeerBtn) {
    els.disconnectPeerBtn.addEventListener("click", () => {
      targetDeviceId = "all";
      isViewerMode = false;
      connectedViewers.clear();
      rtcPeers.forEach((pc) => { try { pc.close(); } catch (_) {} });
      rtcPeers.clear();
      if (els.connectedBar) els.connectedBar.classList.add("hidden");
      showToast("Desconectado");
    });
  }

  // WebRTC LAN Broadcaster & Viewer (Zero-Install Live Streaming to Phone/TV)
  const rtcPeers = new Map();
  const connectedViewers = new Set();

  function notifyConnectedViewers() {
    connectedViewers.forEach((viewerId) => handleWebRtcWatch(viewerId));
  }

  function getBroadcastStream() {
    if (!dsp || !dsp.streamDest) return null;
    const outStream = new MediaStream();
    dsp.streamDest.stream.getAudioTracks().forEach((t) => outStream.addTrack(t));
    if (activeStream) {
      activeStream.getVideoTracks().forEach((t) => outStream.addTrack(t));
    } else if (els.localVideo && els.localVideo.src && typeof els.localVideo.captureStream === "function") {
      try {
        els.localVideo.captureStream().getVideoTracks().forEach((t) => outStream.addTrack(t));
      } catch (_) {}
    }
    return outStream.getTracks().length > 0 ? outStream : null;
  }

  function boostSdpBitrate(sdp) {
    if (!sdp) return sdp;
    return sdp.replace(
      /(m=video .*\r\n)/,
      "$1b=AS:8000\r\n"
    ).replace(
      /(a=fmtp:.*\r\n)/g,
      "$1a=fmtp:96 x-google-min-bitrate=3000;x-google-start-bitrate=5000;x-google-max-bitrate=8000\r\n"
    );
  }

  async function handleWebRtcWatch(viewerId) {
    const stream = getBroadcastStream();
    if (!stream || !ws || ws.readyState !== WebSocket.OPEN) return;
    if (rtcPeers.has(viewerId)) {
      try { rtcPeers.get(viewerId).close(); } catch (_) {}
    }
    const pc = new RTCPeerConnection({ iceServers: [] });
    rtcPeers.set(viewerId, pc);
    stream.getTracks().forEach((track) => pc.addTrack(track, stream));

    // Prefer hardware H.264 / VP9 when available
    try {
      const caps = RTCRtpReceiver.getCapabilities && RTCRtpReceiver.getCapabilities("video");
      if (caps && caps.codecs) {
        const preferred = caps.codecs.filter((c) => /H264|VP9/i.test(c.mimeType));
        const others = caps.codecs.filter((c) => !/H264|VP9/i.test(c.mimeType));
        const videoTransceiver = pc.getTransceivers().find((t) => t.sender.track && t.sender.track.kind === "video");
        if (videoTransceiver && videoTransceiver.setCodecPreferences && preferred.length > 0) {
          videoTransceiver.setCodecPreferences([...preferred, ...others]);
        }
      }
    } catch (_) {}

    pc.onicecandidate = (e) => {
      if (e.candidate && ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "WEBRTC_ICE", fromId: deviceIdentity.id, targetDeviceId: viewerId, candidate: e.candidate }));
      }
    };
    const offer = await pc.createOffer();
    offer.sdp = boostSdpBitrate(offer.sdp);
    await pc.setLocalDescription(offer);

    // Apply bitrate & maintain-resolution after setLocalDescription
    pc.getSenders().forEach((sender) => {
      if (!sender.track) return;
      try {
        const params = sender.getParameters();
        if (!params.encodings || params.encodings.length === 0) params.encodings = [{}];
        if (sender.track.kind === "video") {
          params.degradationPreference = "maintain-resolution";
          params.encodings[0].maxBitrate = 8000000;
          params.encodings[0].maxFramerate = 30;
        } else if (sender.track.kind === "audio") {
          params.encodings[0].maxBitrate = 192000;
        }
        sender.setParameters(params).catch(() => {});
      } catch (_) {}
    });

    ws.send(JSON.stringify({ type: "WEBRTC_OFFER", fromId: deviceIdentity.id, targetDeviceId: viewerId, sdp: pc.localDescription }));
  }

  async function handleWebRtcOffer(broadcasterId, sdp) {
    if (rtcPeers.has(broadcasterId)) {
      try { rtcPeers.get(broadcasterId).close(); } catch (_) {}
    }
    const pc = new RTCPeerConnection({ iceServers: [] });
    rtcPeers.set(broadcasterId, pc);
    pc.ontrack = (e) => {
      if (e.receiver && "playoutDelayHint" in e.receiver) {
        e.receiver.playoutDelayHint = 0.04;
      }
      if (e.streams && e.streams[0]) {
        isViewerMode = true;
        els.localVideo.setAttribute("playsinline", "");
        els.localVideo.autoplay = true;
        els.localVideo.srcObject = e.streams[0];
        els.localVideo.muted = (state.audioOutputMode || "both") === "pc";
        els.localVideo.controls = true;
        els.videoContainer.classList.remove("hidden");
        switchTab("media");
        els.localVideo.onloadedmetadata = () => {
          if (els.localVideo.videoWidth > 0) {
            els.activeSourceBadge.textContent = `Espelhamento (${els.localVideo.videoWidth}×${els.localVideo.videoHeight})`;
          }
        };
        els.localVideo.play().catch(() => {
          showToast("Toque no vídeo para iniciar o som");
        });
        els.activeSourceBadge.textContent = "Espelhamento Ao Vivo (Wi-Fi)";
      }
    };
    pc.onicecandidate = (e) => {
      if (e.candidate && ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "WEBRTC_ICE", fromId: deviceIdentity.id, targetDeviceId: broadcasterId, candidate: e.candidate }));
      }
    };
    await pc.setRemoteDescription(new RTCSessionDescription(sdp));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    ws.send(JSON.stringify({ type: "WEBRTC_ANSWER", fromId: deviceIdentity.id, targetDeviceId: broadcasterId, sdp: pc.localDescription }));
  }

  async function handleWebRtcAnswer(peerId, sdp) {
    const pc = rtcPeers.get(peerId);
    if (pc) await pc.setRemoteDescription(new RTCSessionDescription(sdp));
  }

  async function handleWebRtcIce(peerId, candidate) {
    const pc = rtcPeers.get(peerId);
    if (pc && candidate) {
      try { await pc.addIceCandidate(new RTCIceCandidate(candidate)); } catch (_) {}
    }
  }

  if (els.watchLiveBtn) {
    els.watchLiveBtn.addEventListener("click", () => {
      ensureAudioContext();
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "WEBRTC_WATCH", fromId: deviceIdentity.id, targetDeviceId }));
        showToast("Solicitando transmissão ao vivo...");
      }
    });
  }

  // Keyboard shortcuts (1-4 presets, B = Bypass, F = Fullscreen)
  document.addEventListener("keydown", (e) => {
    if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "SELECT")) return;
    const key = e.key.toLowerCase();
    if (key === "1") { ensureAudioContext(); selectPreset("default"); showToast("Modo: Equilibrado"); }
    else if (key === "2") { ensureAudioContext(); selectPreset("voice"); showToast("Modo: Só Voz"); }
    else if (key === "3") { ensureAudioContext(); selectPreset("night"); showToast("Modo: Modo Noturno"); }
    else if (key === "4") { ensureAudioContext(); selectPreset("cinema"); showToast("Modo: Cinema"); }
    else if (key === "b") { ensureAudioContext(); setState({ bypass: !state.bypass }); showToast(!state.bypass ? "Bypass: OFF" : "Bypass: ON"); }
    else if (key === "f" && !els.videoContainer.classList.contains("hidden")) {
      if (els.videoContainer.classList.contains("is-fullscreen")) exitFullscreen();
      else enterFullscreen();
    } else if (e.code === "Space") {
      e.preventDefault();
      sendMediaControl("togglePlay");
    } else if (e.key === "ArrowLeft") {
      sendMediaControl("seek", -10);
    } else if (e.key === "ArrowRight") {
      sendMediaControl("seek", 10);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setState({ masterGain: Math.min(2, Math.round(((state.masterGain ?? 1) + 0.1) * 100) / 100) });
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setState({ masterGain: Math.max(0, Math.round(((state.masterGain ?? 1) - 0.1) * 100) / 100) });
    }
  });

  let pendingConnectFromId = null;

  async function scanNetworkDevices() {
    if (els.castLanDevices) els.castLanDevices.innerHTML = `<div class="muted">Escaneando rede Wi-Fi...</div>`;
    try {
      const res = await fetch("/api/discover");
      if (!res.ok) return;
      const data = await res.json();

      if (els.castWebDevices) {
        els.castWebDevices.innerHTML = "";
        (data.webDevices || []).forEach((d) => {
          const btn = document.createElement("button");
          btn.className = "device-item";
          btn.type = "button";
          const isSelf = d.id === deviceIdentity.id;
          btn.innerHTML = `<span>${d.kind}: ${d.name}${isSelf ? " (Este)" : ""}</span><span>${isSelf ? "Local" : "Solicitar Conexão"}</span>`;
          if (!isSelf) {
            btn.addEventListener("click", () => {
              if (ws && ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({
                  type: "CONNECT_REQUEST",
                  fromId: deviceIdentity.id,
                  fromName: deviceIdentity.name,
                  targetDeviceId: d.id
                }));
                showToast(`Solicitação enviada para ${d.name}`);
              }
            });
          }
          els.castWebDevices.appendChild(btn);
        });
      }

      if (els.castLanDevices) {
        els.castLanDevices.innerHTML = "";
        const list = data.lanDevices || [];
        if (list.length === 0) {
          els.castLanDevices.innerHTML = `<div class="muted">Nenhuma TV UPnP/DLNA respondeu. Use o QR Code ou Transmitir.</div>`;
        } else {
          list.forEach((d) => {
            const row = document.createElement("div");
            row.className = "device-item";
            row.innerHTML = `<span>${d.label} (${d.ip})</span><span>Wi-Fi</span>`;
            els.castLanDevices.appendChild(row);
          });
        }
      }
    } catch (_) {}
  }

  if (els.castBtn) {
    els.castBtn.addEventListener("click", () => {
      els.castModal.classList.remove("hidden");
      scanNetworkDevices();
    });
  }
  if (els.closeCastBtn) {
    els.closeCastBtn.addEventListener("click", () => els.castModal.classList.add("hidden"));
  }
  if (els.scanLanBtn) {
    els.scanLanBtn.addEventListener("click", scanNetworkDevices);
  }
  if (els.nativeCastBtn) {
    els.nativeCastBtn.addEventListener("click", async () => {
      const vid = els.localVideo;
      if (vid && vid.remote && typeof vid.remote.prompt === "function") {
        try {
          await vid.remote.prompt();
          return;
        } catch (_) {}
      }
      if (vid && typeof vid.webkitShowPlaybackTargetPicker === "function") {
        vid.webkitShowPlaybackTargetPicker();
        return;
      }
      showToast("Abra o link LAN no navegador da TV ou use o menu Transmitir do Chrome");
    });
  }
  if (els.acceptConnectBtn) {
    els.acceptConnectBtn.addEventListener("click", () => {
      els.connectBanner.classList.add("hidden");
      if (ws && ws.readyState === WebSocket.OPEN && pendingConnectFromId) {
        connectedViewers.add(pendingConnectFromId);
        ws.send(JSON.stringify({
          type: "CONNECT_ACCEPT",
          fromId: deviceIdentity.id,
          fromName: deviceIdentity.name,
          targetDeviceId: pendingConnectFromId
        }));
        showConnectedPeer(els.connectBannerText.textContent.split(" quer ")[0] || "Dispositivo");
        handleWebRtcWatch(pendingConnectFromId);
        showToast("Conexão aceita");
      }
    });
  }
  if (els.declineConnectBtn) {
    els.declineConnectBtn.addEventListener("click", () => {
      els.connectBanner.classList.add("hidden");
      pendingConnectFromId = null;
    });
  }

  // Living Status Dot: click to test live network ping & reconnect
  if (els.wsStatus) {
    els.wsStatus.addEventListener("click", async () => {
      const t0 = performance.now();
      try {
        const res = await fetch("/api/health");
        const data = await res.json();
        const ms = Math.max(1, Math.round(performance.now() - t0));
        showToast(`Online · Ping ${ms} ms · ${data.clients || 1} aparelho(s)`);
      } catch (_) {
        showToast("Reconectando...");
        connectWebSocket();
      }
    });
  }

  function switchTab(target) {
    document.querySelectorAll(".nav-tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === target));
    document.querySelectorAll(".tab-panel").forEach((panel) => {
      panel.classList.toggle("hidden-tab", panel.dataset.panel !== target);
    });
  }

  // Smooth Tab Navigation (Mixer / Mídia / Rede & TV)
  document.querySelectorAll(".nav-tab").forEach((tabBtn) => {
    tabBtn.addEventListener("click", () => switchTab(tabBtn.dataset.tab));
  });

  updateUI();
  loadNetworkInfo();
  connectWebSocket();
})();
