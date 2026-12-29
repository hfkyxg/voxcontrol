import numpy as np
from scipy.signal import butter, sosfilt, sosfilt_zi


class VoxDspEngine:
    """Real-time Mid-Side + Vocal Clarity + Dynamic Compressor DSP (<20ms latency)."""

    def __init__(self, sample_rate: int = 48000):
        self.sample_rate = sample_rate
        self.voice_gain = 1.0
        self.music_gain = 1.0
        self.clarity_db = 0.0
        self.compressor_ratio = 1.0
        self.bypass = False

        # 80 Hz high-pass for Mid (dialogue) channel
        self.hp_sos = butter(2, 80.0, btype="highpass", fs=sample_rate, output="sos")
        self.hp_zi = sosfilt_zi(self.hp_sos)

        # 3 kHz band-pass presence boost for vocal clarity
        self.bp_sos = butter(2, [2000.0, 4500.0], btype="bandpass", fs=sample_rate, output="sos")
        self.bp_zi = sosfilt_zi(self.bp_sos)

    def update_params(self, payload: dict):
        self.voice_gain = float(payload.get("voiceGain", self.voice_gain))
        self.music_gain = float(payload.get("musicGain", self.music_gain))
        self.clarity_db = float(payload.get("clarityDb", self.clarity_db))
        self.compressor_ratio = float(payload.get("compressorRatio", self.compressor_ratio))
        self.bypass = bool(payload.get("bypass", self.bypass))

    def process_block(self, indata: np.ndarray) -> np.ndarray:
        if self.bypass or indata.shape[1] < 2:
            return indata.copy()

        left = indata[:, 0]
        right = indata[:, 1]

        # Mid-Side matrix
        mid = 0.5 * (left + right)
        side = 0.5 * (left - right)

        # Dialogue path: high-pass + presence boost
        mid_hp, self.hp_zi = sosfilt(self.hp_sos, mid, zi=self.hp_zi)
        if abs(self.clarity_db) > 0.1:
            presence, self.bp_zi = sosfilt(self.bp_sos, mid_hp, zi=self.bp_zi)
            clarity_lin = 10.0 ** (self.clarity_db / 20.0) - 1.0
            mid_proc = (mid_hp + presence * clarity_lin) * self.voice_gain
        else:
            mid_proc = mid_hp * self.voice_gain

        side_proc = side * self.music_gain

        out_l = mid_proc + side_proc
        out_r = mid_proc - side_proc
        out = np.column_stack((out_l, out_r))

        # Soft-knee dynamic range compression for Night Mode
        if self.compressor_ratio > 1.1:
            threshold = 0.15
            mag = np.abs(out)
            over = mag > threshold
            if np.any(over):
                compressed = threshold + (mag[over] - threshold) / self.compressor_ratio
                out[over] = np.sign(out[over]) * compressed

        return np.clip(out, -1.0, 1.0).astype(np.float32)
