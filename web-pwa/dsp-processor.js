class VoxStemProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: "voiceGain", defaultValue: 1.0, minValue: 0.0, maxValue: 4.0, automationRate: "k-rate" },
      { name: "sfxGain", defaultValue: 1.0, minValue: 0.0, maxValue: 2.0, automationRate: "k-rate" },
      { name: "musicGain", defaultValue: 1.0, minValue: 0.0, maxValue: 2.0, automationRate: "k-rate" },
      { name: "masterGain", defaultValue: 1.0, minValue: 0.0, maxValue: 2.0, automationRate: "k-rate" },
      { name: "nightMode", defaultValue: 0.0, minValue: 0.0, maxValue: 1.0, automationRate: "k-rate" },
      { name: "bypass", defaultValue: 0.0, minValue: 0.0, maxValue: 1.0, automationRate: "k-rate" }
    ];
  }

  constructor() {
    super();
    const sr = sampleRate || 48000;

    // 1-pole crossover coefficients
    this.lp200 = 1 - Math.exp((-2 * Math.PI * 200) / sr);
    this.lp3600 = 1 - Math.exp((-2 * Math.PI * 3600) / sr);

    // Filter states
    this.midLowState = 0;
    this.midVocalLpState = 0;

    // Envelope & correlation followers
    this.corrSmooth = 0.5;
    this.fastEnv = 0;
    this.slowEnv = 0;
    this.vadSmooth = 0;
    this.vocalEnv = 0.05;
    this.nightEnv = 0;

    this.fastAlpha = 1 - Math.exp(-1 / (0.002 * sr));
    this.slowAlpha = 1 - Math.exp(-1 / (0.08 * sr));
    this.corrAlpha = 1 - Math.exp(-1 / (0.015 * sr));
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || input.length === 0 || !output || output.length === 0) {
      return true;
    }

    const inL = input[0];
    const inR = input.length > 1 ? input[1] : input[0];
    const outL = output[0];
    const outR = output.length > 1 ? output[1] : output[0];

    const voiceGain = parameters.voiceGain[0];
    const sfxGain = parameters.sfxGain[0];
    const musicGain = parameters.musicGain[0];
    const masterGain = parameters.masterGain[0];
    const nightMode = parameters.nightMode[0] > 0.5;
    const bypass = parameters.bypass[0] > 0.5;

    for (let i = 0; i < inL.length; i++) {
      const l = inL[i];
      const r = inR[i];

      if (bypass) {
        outL[i] = l;
        outR[i] = r;
        continue;
      }

      // 1. Mid-Side Matrix
      const mid = 0.5 * (l + r);
      const side = 0.5 * (l - r);

      // 2. Complementary 3-Band Crossover on Mid
      this.midLowState += this.lp200 * (mid - this.midLowState);
      const midLow = this.midLowState; // < 200 Hz (explosions, sub-bass SFX)

      const midRest = mid - midLow;
      this.midVocalLpState += this.lp3600 * (midRest - this.midVocalLpState);
      const midVocal = this.midVocalLpState; // 200 Hz - 3.6 kHz (dialogue formants)
      const midHigh = midRest - midVocal; // > 3.6 kHz (foley, impacts, sibilance)

      // 3. L/R Stereo Correlation (distinguishes true center dialogue from wide stereo music)
      const energy = l * l + r * r + 1e-7;
      const instCorr = Math.max(0, Math.min(1, (2 * l * r) / energy));
      this.corrSmooth += this.corrAlpha * (instCorr - this.corrSmooth);
      const corr = this.corrSmooth;

      // 4. Transient / Impact Detector (fast vs slow envelope on full signal)
      const absMid = Math.abs(mid);
      this.fastEnv += this.fastAlpha * (absMid - this.fastEnv);
      this.slowEnv += this.slowAlpha * (absMid - this.slowEnv);
      const impact = Math.max(0, Math.min(1, (this.fastEnv - this.slowEnv * 1.35) * 6.0));

      // 5. Voice Activity Detector (VAD)
      const vocalLevel = Math.abs(midVocal);
      const instVad = vocalLevel > 0.015 && corr > 0.5 ? 1.0 : 0.0;
      this.vadSmooth += this.corrAlpha * (instVad - this.vadSmooth);

      // 6. Adaptive Stem Separation + Vocal Upward Leveler (AGC)
      this.vocalEnv += this.slowAlpha * (vocalLevel - this.vocalEnv);
      const agcBoost = voiceGain > 1.05 ? Math.min(2.2, 0.14 / (this.vocalEnv + 0.04)) : 1.0;
      const voiceStem = midVocal * voiceGain * agcBoost;

      const duckSfx = voiceGain > 1.2 ? 1.0 - 0.35 * this.vadSmooth : 1.0;
      const sfxStem = (midLow + midHigh + midVocal * impact * 0.45) * sfxGain * duckSfx;

      // Broadcast Auto-Ducking: when user boosts voice (> 1.15) and speech is active, duck music
      const duckFactor = voiceGain > 1.15 ? 1.0 - 0.55 * this.vadSmooth : 1.0;
      const musicCenterLeak = midVocal * (1.0 - corr) * 0.55;
      const musicStemL = (side + musicCenterLeak) * musicGain * duckFactor;
      const musicStemR = (-side + musicCenterLeak) * musicGain * duckFactor;

      let yL = (voiceStem + sfxStem + musicStemL) * masterGain;
      let yR = (voiceStem + sfxStem + musicStemR) * masterGain;

      // 7. Night Mode Soft Compressor
      if (nightMode) {
        const peak = Math.max(Math.abs(yL), Math.abs(yR));
        this.nightEnv += this.fastAlpha * (peak - this.nightEnv);
        if (this.nightEnv > 0.16) {
          const gainRed = (0.16 + (this.nightEnv - 0.16) / 6.0) / (this.nightEnv + 1e-7);
          yL *= gainRed;
          yR *= gainRed;
        }
      }

      // 8. Warm tanh Safety Limiter (zero clipping)
      outL[i] = Math.tanh(yL * 0.95);
      outR[i] = Math.tanh(yR * 0.95);
    }

    return true;
  }
}

registerProcessor("vox-stem-processor", VoxStemProcessor);
