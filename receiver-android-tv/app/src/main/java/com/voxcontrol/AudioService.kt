package com.voxcontrol

import android.media.audiofx.DynamicsProcessing
import android.os.Build
import androidx.annotation.RequiresApi

/**
 * Global audio hook (audioSession = 0) using Android DynamicsProcessing API
 * to boost dialogue presence and apply night-mode compression across any streaming app.
 */
@RequiresApi(Build.VERSION_CODES.P)
class AudioService {
    private var processor: DynamicsProcessing? = null

    var voiceGain: Float = 1.0f
    var musicGain: Float = 1.0f
    var clarityDb: Float = 0.0f
    var compressorRatio: Float = 1.0f
    var bypass: Boolean = false

    fun start(audioSessionId: Int = 0) {
        val config = DynamicsProcessing.Config.Builder(
            DynamicsProcessing.VARIANT_FAVOR_FREQUENCY_RESOLUTION,
            2,
            true, 3,
            true, 1,
            true, 1,
            true
        ).build()

        processor = DynamicsProcessing(0, audioSessionId, config).apply {
            enabled = !bypass
        }
        applyParams()
    }

    fun applyParams() {
        val dp = processor ?: return
        dp.enabled = !bypass

        // Vocal clarity band (~3 kHz)
        val preEqBand = DynamicsProcessing.EqBand(true, 3000f, clarityDb)
        dp.setPreEqBandAllChannelsTo(0, preEqBand)

        // Night-mode dynamic range compression
        val mbcBand = DynamicsProcessing.MbcBand(
            true, 20000f,
            5f, 150f,
            compressorRatio.coerceAtLeast(1f),
            -24f, 6f,
            -40f, 1f, 0f, 0f
        )
        dp.setMbcBandAllChannelsTo(0, mbcBand)
    }

    fun stop() {
        processor?.release()
        processor = null
    }
}
