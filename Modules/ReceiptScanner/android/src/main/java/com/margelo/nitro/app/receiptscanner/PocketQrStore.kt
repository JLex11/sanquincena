package com.margelo.nitro.app.receiptscanner

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.net.Uri
import androidx.exifinterface.media.ExifInterface
import java.io.File
import java.io.FileOutputStream
import java.util.UUID
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * Stores Pocket QR images as PNG in their own private directory. Kept apart
 * from [ReceiptImageStore] so receipt pruning never deletes them and the PNG
 * bytes are never recompressed as JPEG. Only file names cross to JS.
 */
class PocketQrStore(private val context: Context) {
  companion object {
    private const val DIRECTORY_NAME = "PocketQr"
    private const val MAX_EDGE = 2048
  }

  val directory: File
    get() = File(context.filesDir, DIRECTORY_NAME).apply {
      if (!isDirectory) mkdirs()
    }

  fun fileFor(fileName: String): File {
    validateFileName(fileName)
    return File(directory, fileName)
  }

  fun absolutePath(fileName: String): String = fileFor(fileName).absolutePath

  fun save(uri: Uri): String {
    val resolver = context.contentResolver

    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    val boundsStream =
      resolver.openInputStream(uri)
        ?: throw IllegalStateException("No se pudo abrir la imagen seleccionada.")
    boundsStream.use { BitmapFactory.decodeStream(it, null, bounds) }
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) {
      throw IllegalStateException("La imagen seleccionada no es válida.")
    }

    val orientation =
      resolver.openInputStream(uri)?.use {
        ExifInterface(it).getAttributeInt(
          ExifInterface.TAG_ORIENTATION,
          ExifInterface.ORIENTATION_NORMAL,
        )
      } ?: ExifInterface.ORIENTATION_NORMAL

    val longest = max(bounds.outWidth, bounds.outHeight)
    if (longest <= 0) throw IllegalStateException("La imagen seleccionada no es válida.")

    var sampleSize = 1
    // Decode at roughly twice the target edge, then scale once for quality.
    while (longest / sampleSize > MAX_EDGE * 2) sampleSize *= 2

    val decodeOptions =
      BitmapFactory.Options().apply {
        inSampleSize = sampleSize
        inPreferredConfig = Bitmap.Config.ARGB_8888
      }

    val decoded =
      resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, decodeOptions) }
        ?: throw IllegalStateException("No se pudo decodificar la imagen seleccionada.")

    val normalized =
      try {
        normalize(decoded, orientation)
      } catch (error: Throwable) {
        decoded.recycle()
        throw error
      }
    if (normalized !== decoded) decoded.recycle()

    val flattened = flattenOnWhite(normalized)
    return try {
      savePng(flattened)
    } finally {
      if (flattened !== normalized) flattened.recycle()
      normalized.recycle()
    }
  }

  /** Copies an existing image file (e.g. a receipt page) into the store as a new PNG. */
  fun saveFromFile(source: File): String = save(Uri.fromFile(source))

  fun delete(fileName: String): Boolean = fileFor(fileName).delete()

  fun clear(): Boolean {
    val files = directory.listFiles() ?: return true
    var removed = false
    for (file in files) {
      if (file.isFile) removed = file.delete() || removed
    }
    return removed
  }

  private fun savePng(bitmap: Bitmap): String {
    val fileName = "${UUID.randomUUID()}.png"
    val destination = File(directory, fileName)
    try {
      FileOutputStream(destination).use { out ->
        if (!bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)) {
          throw IllegalStateException("No se pudo guardar la imagen.")
        }
      }
      return fileName
    } catch (error: Throwable) {
      destination.delete()
      throw error
    }
  }

  private fun normalize(source: Bitmap, orientation: Int): Bitmap {
    val matrix = Matrix()
    when (orientation) {
      ExifInterface.ORIENTATION_ROTATE_90 -> matrix.postRotate(90f)
      ExifInterface.ORIENTATION_ROTATE_180 -> matrix.postRotate(180f)
      ExifInterface.ORIENTATION_ROTATE_270 -> matrix.postRotate(270f)
      ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.postScale(-1f, 1f)
      ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.postScale(1f, -1f)
      ExifInterface.ORIENTATION_TRANSPOSE -> {
        matrix.postRotate(90f)
        matrix.postScale(-1f, 1f)
      }
      ExifInterface.ORIENTATION_TRANSVERSE -> {
        matrix.postRotate(270f)
        matrix.postScale(-1f, 1f)
      }
    }

    val rotated =
      if (orientation == ExifInterface.ORIENTATION_NORMAL) {
        source
      } else {
        Bitmap.createBitmap(source, 0, 0, source.width, source.height, matrix, true)
      }

    val longest = max(rotated.width, rotated.height)
    if (longest <= MAX_EDGE) return rotated

    val scale = MAX_EDGE.toFloat() / longest
    val scaled =
      Bitmap.createScaledBitmap(
        rotated,
        (rotated.width * scale).roundToInt().coerceAtLeast(1),
        (rotated.height * scale).roundToInt().coerceAtLeast(1),
        true,
      )
    if (rotated !== source) rotated.recycle()
    return scaled
  }

  // PNG keeps alpha; a transparent QR background must read as white.
  private fun flattenOnWhite(source: Bitmap): Bitmap {
    if (source.config != Bitmap.Config.ARGB_8888) return source
    val flattened =
      Bitmap.createBitmap(source.width, source.height, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(flattened)
    canvas.drawColor(Color.WHITE)
    canvas.drawBitmap(source, 0f, 0f, Paint(Paint.FILTER_BITMAP_FLAG))
    return flattened
  }

  private fun validateFileName(fileName: String) {
    require(fileName.isNotBlank()) { "El nombre del archivo está vacío." }
    require(!fileName.contains('/') && !fileName.contains('\\') && !fileName.contains("..")) {
      "Nombre de archivo inválido."
    }
  }
}
