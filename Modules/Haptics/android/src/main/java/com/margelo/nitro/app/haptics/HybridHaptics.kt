package com.margelo.nitro.app.haptics

import android.content.Context
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.Settings
import com.margelo.nitro.renderer.AndroidHost

class HybridHaptics : HybridHapticsSpec() {
  companion object : HybridHapticsSpec.Companion {
    private val appContext: Context? get() = AndroidHost.context

    private fun vibrator(): Vibrator? {
      val context = appContext ?: return null
      val service =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          (context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)
            ?.defaultVibrator
        } else {
          @Suppress("DEPRECATION")
          context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        }
      return service?.takeIf { it.hasVibrator() }
    }

    /** Mirrors the OS touch-feedback preference instead of adding an app setting. */
    private fun tactileFeedbackEnabled(): Boolean {
      val context = appContext ?: return false
      return try {
        @Suppress("DEPRECATION")
        Settings.System.getInt(
          context.contentResolver,
          Settings.System.HAPTIC_FEEDBACK_ENABLED,
          1,
        ) != 0
      } catch (_: Exception) {
        true
      }
    }

    private fun play(effect: Int, fallbackMilliseconds: Long) {
      val target = vibrator() ?: return
      if (!tactileFeedbackEnabled()) return
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        target.vibrate(VibrationEffect.createPredefined(effect))
        return
      }
      @Suppress("DEPRECATION")
      target.vibrate(fallbackMilliseconds)
    }

    private fun playPattern(pattern: LongArray) {
      val target = vibrator() ?: return
      if (!tactileFeedbackEnabled()) return
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        target.vibrate(VibrationEffect.createWaveform(pattern, -1))
        return
      }
      @Suppress("DEPRECATION")
      target.vibrate(pattern, -1)
    }

    override fun isSupported(): Boolean = vibrator() != null

    override fun impact(kind: String) {
      when (kind) {
        "medium" -> play(VibrationEffect.EFFECT_CLICK, 18L)
        "heavy" -> play(VibrationEffect.EFFECT_HEAVY_CLICK, 28L)
        "rigid" -> play(VibrationEffect.EFFECT_HEAVY_CLICK, 14L)
        "soft" -> play(VibrationEffect.EFFECT_TICK, 8L)
        else -> play(VibrationEffect.EFFECT_TICK, 10L)
      }
    }

    override fun notification(kind: String) {
      when (kind) {
        "warning" -> playPattern(longArrayOf(0, 18, 70, 18))
        "error" -> play(VibrationEffect.EFFECT_HEAVY_CLICK, 32L)
        else -> play(VibrationEffect.EFFECT_CLICK, 20L)
      }
    }

    override fun selection() {
      play(VibrationEffect.EFFECT_TICK, 6L)
    }
  }
}
