package com.margelo.nitro.app.receiptscanner

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.net.Uri
import androidx.exifinterface.media.ExifInterface
import java.io.File
import java.io.FileOutputStream
import java.security.DigestOutputStream
import java.security.MessageDigest
import java.util.UUID
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * Normalizes captured pages into the app's private storage and keeps a small
 * thumbnail for list rendering. Everything is keyed by file name so an iOS
 * container path change can never break a persisted receipt.
 */
class ReceiptImageStore(private val context: Context) {
  companion object {
    private const val DIRECTORY_NAME = "receipts"
    private const val MAX_EDGE = 2400
    private const val THUMBNAIL_EDGE = 480
    private const val JPEG_QUALITY = 90
    private const val THUMBNAIL_QUALITY = 75
    private const val THUMBNAIL_SUFFIX = "_thumb"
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

  fun save(uri: Uri): ScanPage {
    val resolver = context.contentResolver

    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    val boundsStream =
      resolver.openInputStream(uri)
        ?: throw IllegalStateException("No se pudo abrir la imagen seleccionada.")
    boundsStream.use { BitmapFactory.decodeStream(it, null, bounds) }
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) {
      throw IllegalStateException("No se pudo abrir la imagen seleccionada.")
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

    return try {
      saveBitmap(normalized)
    } finally {
      normalized.recycle()
    }.also {
      // The camera writes into a cache file; once it is copied into the receipt
      // store it is safe to remove the temporary original.
      if (uri.scheme == "file") {
        val source = uri.path?.let(::File)
        if (source != null && source.absolutePath.startsWith(context.cacheDir.absolutePath)) {
          source.delete()
        }
      }
    }
  }

  fun saveBitmap(bitmap: Bitmap): ScanPage {
    val id = UUID.randomUUID().toString()
    val fileName = "$id.jpg"
    val thumbnailFileName = "$id$THUMBNAIL_SUFFIX.jpg"
    val original = File(directory, fileName)
    val thumbnailFile = File(directory, thumbnailFileName)

    try {
      // Hash while the JPEG bytes are written instead of re-reading the whole
      // file afterwards for SHA-256.
      val digest = MessageDigest.getInstance("SHA-256")
      DigestOutputStream(FileOutputStream(original), digest).use { out ->
        if (!bitmap.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, out)) {
          throw IllegalStateException("No se pudo guardar la imagen.")
        }
      }
      val contentHash = digest.digest().toHex()

      val thumbnail = thumbnailFor(bitmap)
      try {
        FileOutputStream(thumbnailFile).use { out ->
          if (!thumbnail.compress(Bitmap.CompressFormat.JPEG, THUMBNAIL_QUALITY, out)) {
            throw IllegalStateException("No se pudo guardar la miniatura.")
          }
        }
      } finally {
        thumbnail.recycle()
      }

      return ScanPage(
        fileName = fileName,
        thumbnailFileName = thumbnailFileName,
        contentHash = contentHash,
        width = bitmap.width.toDouble(),
        height = bitmap.height.toDouble(),
      )
    } catch (error: Throwable) {
      original.delete()
      thumbnailFile.delete()
      throw error
    }
  }

  fun delete(fileName: String): Boolean {
    val original = fileFor(fileName)
    val thumbnail = File(directory, thumbnailNameFor(original.name))
    val removedOriginal = original.delete()
    thumbnail.delete()
    return removedOriginal
  }

  fun clear(): Boolean {
    val files = directory.listFiles() ?: return true
    var removed = false
    for (file in files) {
      if (file.isFile) removed = file.delete() || removed
    }
    return removed
  }

  /**
   * Deletes pages older than [maxAgeDays]. File names listed in [keepFileNames]
   * are protected together with their derived thumbnail, so an open receipt in
   * review never loses the image it still needs for "Reintentar".
   */
  fun prune(maxAgeDays: Int, keepFileNames: Set<String> = emptySet()): Int {
    val dir = directory
    if (!dir.isDirectory) return 0
    val protectedNames = keepFileNames.toHashSet()
    val cutoff = System.currentTimeMillis() - maxAgeDays.coerceAtLeast(1) * 86_400_000L
    // One listing for the whole prune; the name set tracks deletions below so
    // the orphan sweep sees the same state the old re-listings produced.
    val files = dir.listFiles().orEmpty()
    val names = files.map { it.name }.toHashSet()
    var removed = 0
    for (file in files) {
      if (!file.isFile) continue
      if (file.name.contains(THUMBNAIL_SUFFIX)) continue
      if (protectedNames.contains(file.name)) continue
      if (file.lastModified() < cutoff) {
        val thumbnail = File(dir, thumbnailNameFor(file.name))
        if (file.delete()) {
          removed += 1
          names.remove(file.name)
        }
        if (thumbnail.delete()) names.remove(thumbnail.name)
      }
    }
    // Remove thumbnails whose original disappeared outside the app.
    for (file in files) {
      if (!file.isFile || !file.name.contains(THUMBNAIL_SUFFIX)) continue
      val originalName = file.name.replace(THUMBNAIL_SUFFIX, "")
      // A protected page keeps its thumbnail even if the JPEG is already gone.
      if (protectedNames.contains(originalName)) continue
      if (!names.contains(originalName)) file.delete()
    }
    return removed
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

  private fun thumbnailFor(source: Bitmap): Bitmap {
    val longest = max(source.width, source.height)
    if (longest <= THUMBNAIL_EDGE) return source.copy(Bitmap.Config.ARGB_8888, false)
    val scale = THUMBNAIL_EDGE.toFloat() / longest
    return Bitmap.createScaledBitmap(
      source,
      (source.width * scale).roundToInt().coerceAtLeast(1),
      (source.height * scale).roundToInt().coerceAtLeast(1),
      true,
    )
  }

  private fun thumbnailNameFor(fileName: String): String {
    val dot = fileName.lastIndexOf('.')
    return if (dot > 0) {
      "${fileName.substring(0, dot)}$THUMBNAIL_SUFFIX${fileName.substring(dot)}"
    } else {
      "$fileName$THUMBNAIL_SUFFIX"
    }
  }

  private fun ByteArray.toHex(): String {
    val digits = "0123456789abcdef"
    val result = StringBuilder(size * 2)
    for (byte in this) {
      val value = byte.toInt() and 0xFF
      result.append(digits[value ushr 4]).append(digits[value and 0x0F])
    }
    return result.toString()
  }

  private fun validateFileName(fileName: String) {
    require(fileName.isNotBlank()) { "El nombre del archivo está vacío." }
    require(!fileName.contains('/') && !fileName.contains('\\') && !fileName.contains("..")) {
      "Nombre de archivo inválido."
    }
  }
}