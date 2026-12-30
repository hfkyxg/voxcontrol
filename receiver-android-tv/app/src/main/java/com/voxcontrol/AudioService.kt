package com.voxcontrol

import android.media.audiofx.DynamicsProcessing
import android.os.Build
import androidx.annotation.RequiresApi

/**
 * Global audio hook (audioSession = 0) using Android DynamicsProcessing API
 * to boost dialogue clarity and tame explosions across any TV channel or streaming app.
 */
@RequiresApi(Build.VERSION_CODES.P)
class AudioService {
    private var processor: DynamicsProcessing? = null

    var voiceGain: Float = 1.0f
    var musicGain: Float = 1.0f
    var clarityDb: Float = 0.0f
    var compressorRatio: Float = 1.0f
    var nightMode: Boolean = false
    var bypass: Boolean = false

    fun start(audioSessionId: Int = 0) {
        val config = DynamicsProcessing.Config.Builder(
            DynamicsProcessing.VARIANT_FAVOR_FREQUENCY_RESOLUTION,
            2,
            true, 5,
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

        // 5-band PreEQ: cuts wall-shaking 80 Hz rumble in Night Mode & boosts 3 kHz dialogue
        val bassCut = if (nightMode) -8.0f else 0.0f
        val mudCut = if (nightMode) -3.0f else 0.0f
        val vocalWarmth = if (nightMode) 3.0f else 0.0f
        val vocalClarity = if (nightMode) 6.5f else clarityDb
        val harshCut = if (nightMode) -2.0f else 0.0f

        dp.setPreEqBandAllChannelsTo(0, DynamicsProcessing.EqBand(true, 80f, bassCut))
        dp.setPreEqBandAllChannelsTo(1, DynamicsProcessing.EqBand(true, 250f, mudCut))
        dp.setPreEqBandAllChannelsTo(2, DynamicsProcessing.EqBand(true, 1200f, vocalWarmth))
        dp.setPreEqBandAllChannelsTo(3, DynamicsProcessing.EqBand(true, 3000f, vocalClarity))
        dp.setPreEqBandAllChannelsTo(4, DynamicsProcessing.EqBand(true, 8000f, harshCut))

        // Night-mode dynamic range compression + safety limiter
        val ratio = if (nightMode) 10f else compressorRatio.coerceAtLeast(1f)
        val threshold = if (nightMode) -28f else -14f
        dp.setMbcBandAllChannelsTo(
            0,
            DynamicsProcessing.MbcBand(true, 20000f, 3f, 120f, ratio, threshold, 6f, -45f, 1f, 0f, 0f)
        )
        dp.setLimiterAllChannelsTo(
            DynamicsProcessing.Limiter(true, true, 0, 1f, 50f, 10f, -3f, 0f)
        )
    }

    fun stop() {
        processor?.release()
        processor = null
    }
}
