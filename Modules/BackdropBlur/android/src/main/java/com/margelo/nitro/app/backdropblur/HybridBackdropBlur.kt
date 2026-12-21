package com.margelo.nitro.app.backdropblur

import android.graphics.Bitmap
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.PixelCopy
import com.margelo.nitro.core.Promise
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.HybridViewSpec
import com.margelo.nitro.renderer.NativeView
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicLong
import kotlin.math.max
import kotlin.math.roundToInt

class HybridBackdropBlur : HybridBackdropBlurSpec() {
  companion object : HybridBackdropBlurSpec.Companion {
    private const val SNAPSHOT_PREFIX = "backdrop-"
    private const val SNAPSHOT_SUFFIX = ".jpg"
    private const val SNAPSHOTS_TO_KEEP = 4
    private val io = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())
    private val captureIds = AtomicLong()

    override fun constructor() = HybridBackdropBlur()
  }

  override fun attachBlur(
    source: HybridViewSpec,
    target: HybridViewSpec,
    radius: Double,
    cornerRadius: Double,
    dark: Boolean,
  ) {
    if (Build.VERSION.SDK_INT < 31) return
    detachBlur(target)
    val content = (source as NativeView).nativeState.view
    val host = (target as NativeView).nativeState.view
    val density = host.resources.displayMetrics.density
    if (radius <= 0 || host.foreground != null) return
    // NitroViewGroup expects a renderer layout node on each child. A foreground
    // drawable keeps both layout and hit testing under the renderer's control.
    val blur = LiveBlur(content, host, radius.toFloat() * density, cornerRadius.toFloat() * density)
    host.foreground = blur
    blur.attach()
  }

  override fun detachBlur(target: HybridViewSpec) {
    if (Build.VERSION.SDK_INT < 31) return
    val host = (target as NativeView).nativeState.view
    val blur = host.foreground as? LiveBlur ?: return
    blur.detach()
    host.foreground = null
  }

  // The sidebar needs a one-shot snapshot of the composited window, including
  // hardware-only shadows. Downscaling, blurring and JPEG encoding stay off JS.
  override fun captureBlurredBackdrop(radius: Double): Promise<String> {
    val promise = Promise<String>()
    val activity = AndroidHost.activity
    if (activity == null) {
      promise.resolve("")
      return promise
    }
    main.post {
      try {
        val decor = activity.window.decorView
        val width = decor.width
        val height = decor.height
        if (width <= 0 || height <= 0) {
          promise.resolve("")
          return@post
        }
        // Ask PixelCopy for the already-downscaled bitmap (API 26+ scales the
        // composited frame): allocating a full-screen ARGB bitmap only to
        // shrink it to 144px on the io thread wastes 10-18 MiB per capture.
        val targetWidth = 144
        val scale = targetWidth.toFloat() / width
        val smallWidth = max(1, targetWidth.coerceAtMost(width))
        val smallHeight = max(1, (height * scale).roundToInt())
        val small = Bitmap.createBitmap(smallWidth, smallHeight, Bitmap.Config.ARGB_8888)
        val density = activity.resources.displayMetrics.density
        val radiusPx = (radius * density).toFloat()
        PixelCopy.request(
          activity.window,
          small,
          { result ->
            if (result != PixelCopy.SUCCESS) {
              small.recycle()
              promise.resolve("")
              return@request
            }
            io.execute {
              var blurred: Bitmap? = null
              try {
                blurred = boxBlur(small, max(1.5f, radiusPx * scale))
                small.recycle()
                val dir = File(activity.cacheDir, "backdrop-blur").apply { mkdirs() }
                // Unique per capture: concurrent consumers (sidebar, header,
                // future surfaces) must never overwrite each other's file.
                val name = SNAPSHOT_PREFIX + System.currentTimeMillis() + "-" +
                  captureIds.incrementAndGet() + SNAPSHOT_SUFFIX
                val out = File(dir, name)
                FileOutputStream(out).use { stream ->
                  blurred.compress(Bitmap.CompressFormat.JPEG, 85, stream)
                }
                blurred.recycle()
                pruneSnapshots(dir)
                promise.resolve(out.absolutePath)
              } catch (_: Throwable) {
                runCatching { small.recycle() }
                blurred?.let { runCatching { it.recycle() } }
                promise.resolve("")
              }
            }
          },
          main,
        )
      } catch (_: Throwable) {
        promise.resolve("")
      }
    }
    return promise
  }

  /** Keep the cache bounded without deleting a snapshot that may still be loading. */
  private fun pruneSnapshots(dir: File) {
    val snapshots = dir.listFiles { file ->
      file.isFile && file.name.startsWith(SNAPSHOT_PREFIX) && file.name.endsWith(SNAPSHOT_SUFFIX)
    } ?: return
    if (snapshots.size <= SNAPSHOTS_TO_KEEP) return
    snapshots.sortByDescending { it.lastModified() }
    for (index in SNAPSHOTS_TO_KEEP until snapshots.size) {
      runCatching { snapshots[index].delete() }
    }
  }

  /** Separable box blur (3 passes) over packed ARGB pixels. */
  private fun boxBlur(source: Bitmap, radiusFloat: Float): Bitmap {
    val width = source.width
    val height = source.height
    val pixels = IntArray(width * height)
    source.getPixels(pixels, 0, width, 0, 0, width, height)
    val radius = max(1, radiusFloat.roundToInt())
    val window = 2 * radius + 1
    val scratch = IntArray(width * height)
    repeat(3) {
      horizontalPass(pixels, scratch, width, height, radius, window)
      verticalPass(scratch, pixels, width, height, radius, window)
    }
    BackdropTone.applyToPixels(pixels)
    val out = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    out.setPixels(pixels, 0, width, 0, 0, width, height)
    return out
  }

  private fun horizontalPass(
    src: IntArray,
    dst: IntArray,
    width: Int,
    height: Int,
    radius: Int,
    window: Int,
  ) {
    for (y in 0 until height) {
      val row = y * width
      var a = 0
      var r = 0
      var g = 0
      var b = 0
      for (k in -radius..radius) {
        val px = src[row + clamp(k, width)]
        a += px ushr 24
        r += (px shr 16) and 0xFF
        g += (px shr 8) and 0xFF
        b += px and 0xFF
      }
      for (x in 0 until width) {
        dst[row + x] =
          ((a / window) shl 24) or ((r / window) shl 16) or ((g / window) shl 8) or (b / window)
        val outPx = src[row + clamp(x - radius, width)]
        val inPx = src[row + clamp(x + radius + 1, width)]
        a += (inPx ushr 24) - (outPx ushr 24)
        r += ((inPx shr 16) and 0xFF) - ((outPx shr 16) and 0xFF)
        g += ((inPx shr 8) and 0xFF) - ((outPx shr 8) and 0xFF)
        b += (inPx and 0xFF) - (outPx and 0xFF)
      }
    }
  }

  private fun verticalPass(
    src: IntArray,
    dst: IntArray,
    width: Int,
    height: Int,
    radius: Int,
    window: Int,
  ) {
    for (x in 0 until width) {
      var a = 0
      var r = 0
      var g = 0
      var b = 0
      for (k in -radius..radius) {
        val px = src[clamp(k, height) * width + x]
        a += px ushr 24
        r += (px shr 16) and 0xFF
        g += (px shr 8) and 0xFF
        b += px and 0xFF
      }
      for (y in 0 until height) {
        dst[y * width + x] =
          ((a / window) shl 24) or ((r / window) shl 16) or ((g / window) shl 8) or (b / window)
        val outPx = src[clamp(y - radius, height) * width + x]
        val inPx = src[clamp(y + radius + 1, height) * width + x]
        a += (inPx ushr 24) - (outPx ushr 24)
        r += ((inPx shr 16) and 0xFF) - ((outPx shr 16) and 0xFF)
        g += ((inPx shr 8) and 0xFF) - ((outPx shr 8) and 0xFF)
        b += (inPx and 0xFF) - (outPx and 0xFF)
      }
    }
  }

  private fun clamp(value: Int, size: Int): Int = value.coerceIn(0, size - 1)
}
