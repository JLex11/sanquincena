package com.margelo.nitro.app.riverlight

import android.animation.ValueAnimator
import android.graphics.*
import android.graphics.drawable.Drawable
import android.os.PowerManager
import android.os.SystemClock
import android.view.View
import android.view.ViewTreeObserver
import kotlin.math.PI
import kotlin.math.sin

/** No frame callback between pulses. The host owns the drawing and clips it to the river. */
internal class RiverPulse(
  private val host: View,
  stop: Int,
  private val night: Boolean,
) : Drawable(), View.OnAttachStateChangeListener, ViewTreeObserver.OnWindowFocusChangeListener {
  private val power = host.context.getSystemService(PowerManager::class.java)
  private val sunX = 211.5f - stop * 12f
  private val waterX = floatArrayOf(208f, 235f, 264f, 282f)[stop]
  private val waterY = if (stop == 2) 149f else 143f
  private val glow = if (night) 0xffb4ceff.toInt() else 0xffffed9a.toInt()
  private val highlight = if (night) 0xffe2eeff.toInt() else 0xfffffbd8.toInt()
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val halo = RadialGradient(sunX, 68f, 65f, glow, glow and 0xffffff, Shader.TileMode.CLAMP)
  private val wings = Path()
  private val visibleArea = Rect()
  private var observer: ViewTreeObserver? = null
  private var startTime = 0L
  private var phase = 0f
  private var cycle = 0
  private var scheduled = false

  fun start() {
    host.addOnAttachStateChangeListener(this)
    if (host.isAttachedToWindow) onViewAttachedToWindow(host)
  }

  fun dispose() {
    host.removeOnAttachStateChangeListener(this)
    onViewDetachedFromWindow(host)
  }

  override fun onViewAttachedToWindow(v: View) {
    observer = v.viewTreeObserver.also { it.addOnWindowFocusChangeListener(this) }
    onWindowFocusChanged(v.hasWindowFocus())
  }

  override fun onViewDetachedFromWindow(v: View) {
    observer?.takeIf { it.isAlive }?.removeOnWindowFocusChangeListener(this)
    observer = null
    pause()
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    if (!hasFocus) pause()
    else if (!scheduled) schedule(2000)
  }

  private fun schedule(delay: Long) {
    scheduled = host.postDelayed(tick, delay)
  }

  private fun pause() {
    host.removeCallbacks(tick)
    scheduled = false
    startTime = 0
    if (phase != 0f) {
      phase = 0f
      invalidateSelf()
    }
  }

  private val tick = Runnable {
    scheduled = false
    if (!host.hasWindowFocus() || !host.isShown || !host.getLocalVisibleRect(visibleArea)
      || power.isPowerSaveMode || !ValueAnimator.areAnimatorsEnabled()) {
      pause()
      return@Runnable
    }
    val now = SystemClock.uptimeMillis()
    if (startTime == 0L) startTime = now
    phase = (now - startTime) / 3600f
    if (phase >= 1f) {
      cycle++
      pause()
      schedule(32000)
    } else {
      invalidateSelf()
      schedule(50)
    }
  }

  override fun draw(canvas: Canvas) {
    if (phase <= 0f || bounds.isEmpty) return
    val saved = canvas.save()
    canvas.scale(bounds.width() / 390f, bounds.height() / 219f)
    val pulse = sin(PI * phase).toFloat()
    paint.style = Paint.Style.FILL
    paint.shader = halo
    paint.alpha = (pulse * pulse * 40).toInt()
    canvas.drawCircle(sunX, 68f, 65f, paint)
    paint.shader = null
    paint.color = highlight
    // Stagger the short glints down the existing column of reflected sunlight.
    for (i in 0..8) {
      val age = (phase * 1.55f - i * 0.115f) / 0.62f
      if (age <= 0f || age >= 1f) continue
      val wave = sin(PI * age).toFloat()
      val x = waterX + ((i * 13 + cycle * 5) % 27 - 13) + age * 3f
      val y = waterY + i * 2.45f + age * 1.6f
      val length = (3f + (i % 3) * 1.6f) * wave
      paint.alpha = (wave * pulse * 155).toInt()
      canvas.drawOval(x - length, y - .55f, x + length, y + .55f, paint)
    }
    if (cycle % 3 == 0) {
      paint.style = Paint.Style.STROKE
      paint.strokeCap = Paint.Cap.ROUND
      paint.color = if (night) 0xffc9dbf8.toInt() else 0xff233448.toInt()
      paint.alpha = (pulse * if (night) 105 else 165).toInt()
      bird(canvas, 130f + phase * 48, 44f - pulse * 6, 4.4f, phase * 4)
      bird(canvas, 119f + phase * 46, 38f - pulse * 4, 3.2f, phase * 3.6f + .3f)
    }
    canvas.restoreToCount(saved)
  }

  private fun bird(canvas: Canvas, x: Float, y: Float, span: Float, beat: Float) {
    val lift = span * (.23f + .29f * sin(beat * 2 * PI).toFloat())
    paint.strokeWidth = span * .19f
    wings.rewind()
    wings.moveTo(x - span, y - lift)
    wings.quadTo(x - span * .38f, y - 1.2f, x, y)
    wings.quadTo(x + span * .38f, y - 1.2f, x + span, y - lift)
    canvas.drawPath(wings, paint)
  }

  override fun setAlpha(alpha: Int) {}
  override fun setColorFilter(filter: ColorFilter?) { paint.colorFilter = filter }
  @Deprecated("Legacy Drawable API")
  override fun getOpacity(): Int = PixelFormat.TRANSLUCENT
}
