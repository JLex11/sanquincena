package com.margelo.nitro.app.backdropblur

import android.graphics.Canvas
import android.graphics.ColorFilter
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.RenderEffect
import android.graphics.RenderNode
import android.graphics.Shader
import android.graphics.drawable.Drawable
import android.util.LruCache
import android.view.View
import android.view.ViewTreeObserver
import androidx.annotation.RequiresApi
import kotlin.math.roundToInt

@RequiresApi(31)
private object LiveBlurEffects {
  // RenderEffects are immutable and shareable between RenderNodes. Rebuild one
  // per attach would repeat the same setup BoxShadowRenderer caches for shadows.
  private val effects = LruCache<Int, RenderEffect>(32)

  fun get(radius: Float): RenderEffect {
    val quantized = (radius * 2f).roundToInt()
    effects.get(quantized)?.let { return it }
    val effectiveRadius = quantized / 2f
    val blur = RenderEffect.createBlurEffect(
      effectiveRadius,
      effectiveRadius,
      Shader.TileMode.CLAMP,
    )
    // Blur first, then lift saturation/brightness like system glass.
    val effect = RenderEffect.createChainEffect(
      RenderEffect.createColorFilterEffect(BackdropTone.colorFilter()),
      blur,
    )
    effects.put(quantized, effect)
    return effect
  }
}

@RequiresApi(31)
internal class LiveBlur(
  private val source: View,
  private val host: View,
  radius: Float,
  private val cornerRadius: Float,
) : Drawable(), View.OnAttachStateChangeListener, ViewTreeObserver.OnScrollChangedListener,
  ViewTreeObserver.OnGlobalLayoutListener {
  private val node = RenderNode("Backdrop blur").apply {
    setRenderEffect(LiveBlurEffects.get(radius))
  }
  private val clip = Path()
  private val sourcePosition = IntArray(2)
  private val hostPosition = IntArray(2)
  private var observer: ViewTreeObserver? = null

  fun attach() {
    host.addOnAttachStateChangeListener(this)
    if (host.isAttachedToWindow) onViewAttachedToWindow(host)
  }

  fun detach() {
    host.removeOnAttachStateChangeListener(this)
    onViewDetachedFromWindow(host)
  }

  override fun onViewAttachedToWindow(view: View) {
    observer = view.viewTreeObserver.also {
      it.addOnScrollChangedListener(this)
      it.addOnGlobalLayoutListener(this)
    }
    invalidateSelf()
  }

  override fun onViewDetachedFromWindow(view: View) {
    observer?.takeIf { it.isAlive }?.let {
      it.removeOnScrollChangedListener(this)
      it.removeOnGlobalLayoutListener(this)
    }
    observer = null
    node.discardDisplayList()
  }

  override fun onScrollChanged() = invalidateSelf()
  override fun onGlobalLayout() = invalidateSelf()

  override fun onBoundsChange(bounds: Rect) {
    node.setPosition(0, 0, bounds.width(), bounds.height())
    clip.rewind()
    clip.addRoundRect(0f, 0f, bounds.width().toFloat(), bounds.height().toFloat(),
      cornerRadius, cornerRadius, Path.Direction.CW)
  }

  override fun draw(canvas: Canvas) {
    if (!canvas.isHardwareAccelerated || bounds.isEmpty || !source.isShown) return
    // A source that contains this drawable would recursively record itself.
    var ancestor: View? = host
    while (ancestor != null) {
      if (ancestor === source) return
      ancestor = ancestor.parent as? View
    }
    source.getLocationInWindow(sourcePosition)
    host.getLocationInWindow(hostPosition)
    val recording = node.beginRecording()
    try {
      // Clip in the node's coordinate space before translating into the source
      // view's local coordinates, so Skia culls source operations outside the
      // blurred surface. Clipping after translate would offset the clip too.
      recording.clipRect(0f, 0f, bounds.width().toFloat(), bounds.height().toFloat())
      recording.translate(
        (sourcePosition[0] - hostPosition[0]).toFloat(),
        (sourcePosition[1] - hostPosition[1]).toFloat(),
      )
      source.draw(recording)
    } finally {
      node.endRecording()
    }
    val save = canvas.save()
    canvas.clipPath(clip)
    canvas.drawRenderNode(node)
    canvas.restoreToCount(save)
  }

  override fun setAlpha(alpha: Int) {
    if (node.setAlpha(alpha / 255f)) invalidateSelf()
  }

  override fun setColorFilter(colorFilter: ColorFilter?) = Unit
  @Deprecated("Deprecated by Android")
  override fun getOpacity() = PixelFormat.TRANSLUCENT
}
