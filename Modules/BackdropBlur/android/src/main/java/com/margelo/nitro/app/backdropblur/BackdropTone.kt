package com.margelo.nitro.app.backdropblur

import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import kotlin.math.roundToInt

/**
 * Shared tonal boost for blurred backdrops: lifts saturation and brightness of
 * the content showing through the blur, like system glass vibrancy. Used by
 * live blur (RenderEffect) and captured snapshots so both paths match.
 */
internal object BackdropTone {
  private const val SATURATION = 1.4f
  private const val BRIGHTNESS_SCALE = 1.08f

  private val matrix = ColorMatrix().apply {
    val saturation = ColorMatrix().apply { setSaturation(SATURATION) }
    val brightness = ColorMatrix().apply {
      setScale(BRIGHTNESS_SCALE, BRIGHTNESS_SCALE, BRIGHTNESS_SCALE, 1f)
    }
    setConcat(brightness, saturation)
  }

  fun colorFilter(): ColorMatrixColorFilter = ColorMatrixColorFilter(matrix)

  fun applyToPixels(pixels: IntArray) {
    val values = matrix.array
    for (index in pixels.indices) {
      val pixel = pixels[index]
      val alpha = pixel ushr 24
      val red = (pixel shr 16) and 0xFF
      val green = (pixel shr 8) and 0xFF
      val blue = pixel and 0xFF
      val outRed = clamp(values[0] * red + values[1] * green + values[2] * blue + values[4])
      val outGreen = clamp(values[5] * red + values[6] * green + values[7] * blue + values[9])
      val outBlue = clamp(values[10] * red + values[11] * green + values[12] * blue + values[14])
      pixels[index] = (alpha shl 24) or (outRed shl 16) or (outGreen shl 8) or outBlue
    }
  }

  private fun clamp(value: Float): Int = value.roundToInt().coerceIn(0, 255)
}
