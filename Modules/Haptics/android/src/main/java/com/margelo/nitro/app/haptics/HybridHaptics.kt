package com.margelo.nitro.app.haptics

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.VibrationEffect
import android.os.SystemClock
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.Settings
import com.margelo.nitro.renderer.AndroidHost
import java.util.concurrent.ConcurrentHashMap

class HybridHaptics : HybridHapticsSpec() {
  companion object : HybridHapticsSpec.Companion {
    private val appContext: Context? get() = AndroidHost.context

    // A haptic tick can fire many times per second (e.g. scrubbing), and each
    // uncached call resolved the VibratorManager, created a VibrationEffect
    // and crossed Binder IPC to SettingsProvider. The vibrator, the predefined
    // effects and the system toggle are effectively static per device/boot, so
    // resolve them once; the toggle is re-read after a short TTL so turning
    // system haptics off in Settings still takes effect almost immediately.
    private const val HAPTIC_SETTING_TTL_MS = 2_000L

    private val vibratorLock = Any()
    @Volatile private var cachedVibrator: Vibrator? = null
    @Volatile private var vibratorResolved = false

    private val predefinedEffects = ConcurrentHashMap<Int, VibrationEffect>()

    @Volatile private var cachedTactileFeedback: Boolean? = null
    @Volatile private var tactileFeedbackAtMs = 0L

    private fun vibrator(): Vibrator? {
      if (vibratorResolved) return cachedVibrator
      val context = appContext ?: return null
      synchronized(vibratorLock) {
        if (!vibratorResolved) {
          val service =
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
              (context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)
                ?.defaultVibrator
            } else {
              @Suppress("DEPRECATION")
              context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
            }
          cachedVibrator = service?.takeIf { it.hasVibrator() }
          // Only latch the resolution when the service actually resolved:
          // a transient null must be retried on the next call.
          vibratorResolved = service != null
        }
        return cachedVibrator
      }
    }

    /** Mirrors the OS touch-feedback preference instead of adding an app setting. */
    private fun tactileFeedbackEnabled(): Boolean {
      val cached = cachedTactileFeedback
      if (cached != null &&
        SystemClock.elapsedRealtime() - tactileFeedbackAtMs < HAPTIC_SETTING_TTL_MS) {
        return cached
      }
      val context = appContext ?: return false
      val enabled =
        try {
          @Suppress("DEPRECATION")
          Settings.System.getInt(
            context.contentResolver,
            Settings.System.HAPTIC_FEEDBACK_ENABLED,
            1,
          ) != 0
        } catch (_: Exception) {
          true
        }
      cachedTactileFeedback = enabled
      tactileFeedbackAtMs = SystemClock.elapsedRealtime()
      return enabled
    }

    private fun predefinedEffect(effect: Int): VibrationEffect =
      predefinedEffects.getOrPut(effect) { VibrationEffect.createPredefined(effect) }

    /**
     * `Vibrator.vibrate()` enforces android.permission.VIBRATE. Keep the check
     * here so a missing permission surfaces as "unsupported" instead of as a
     * SecurityException crossing the bridge.
     */
    private fun hasVibratePermission(): Boolean {
      val context = appContext ?: return false
      return context.checkSelfPermission(Manifest.permission.VIBRATE) ==
        PackageManager.PERMISSION_GRANTED
    }

    private fun play(effect: Int, fallbackMilliseconds: Long) {
      val target = vibrator() ?: return
      if (!tactileFeedbackEnabled()) return
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          target.vibrate(predefinedEffect(effect))
          return
        }
        @Suppress("DEPRECATION")
        target.vibrate(fallbackMilliseconds)
      } catch (_: SecurityException) {
        // The manifest must declare VIBRATE; never let a denied call escape.
      }
    }

    private fun playPattern(pattern: LongArray) {
      val target = vibrator() ?: return
      if (!tactileFeedbackEnabled()) return
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          target.vibrate(VibrationEffect.createWaveform(pattern, -1))
          return
        }
        @Suppress("DEPRECATION")
        target.vibrate(pattern, -1)
      } catch (_: SecurityException) {
        // Same as play(): a denied call must stay silent, not crash JS.
      }
    }

    override fun isSupported(): Boolean = vibrator() != null && hasVibratePermission()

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
        // Two short pulses so a result is unmistakable from the single
        // EFFECT_CLICK that "medium" (confirm) uses on Android.
        "success" -> playPattern(longArrayOf(0, 12, 40, 12))
        else -> play(VibrationEffect.EFFECT_CLICK, 20L)
      }
    }

    override fun selection() {
      play(VibrationEffect.EFFECT_TICK, 6L)
    }
  }
}
