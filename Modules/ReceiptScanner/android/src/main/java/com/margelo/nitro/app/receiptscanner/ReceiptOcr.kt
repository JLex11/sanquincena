package com.margelo.nitro.app.receiptscanner

import android.graphics.BitmapFactory
import android.graphics.Rect
import android.os.SystemClock
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.Text
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.TextRecognizer
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import java.io.File
import java.util.concurrent.TimeUnit
import kotlin.math.abs

/**
 * On-device OCR + reading-order reconstruction. ML Kit returns blocks and
 * lines with boxes; receipts mix columns (label on the left, amount on the
 * right), so lines are grouped into visual rows before joining them.
 */
object ReceiptOcr {
  private const val TIMEOUT_SECONDS = 20L

  private val recognizer: TextRecognizer by lazy {
    TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
  }

  fun recognize(file: File): OcrResult {
    val started = SystemClock.elapsedRealtime()
    val bitmap = BitmapFactory.decodeFile(file.absolutePath)
      ?: throw IllegalStateException("No se pudo abrir la imagen para OCR.")
    try {
      val image = InputImage.fromBitmap(bitmap, 0)
      val text = Tasks.await(recognizer.process(image), TIMEOUT_SECONDS, TimeUnit.SECONDS)
      val ordered = orderLines(text.textBlocks.flatMap { it.lines })
      val width = bitmap.width.toDouble().coerceAtLeast(1.0)
      val height = bitmap.height.toDouble().coerceAtLeast(1.0)
      val lines =
        ordered.map { line ->
          val box = line.boundingBox ?: Rect(0, 0, 0, 0)
          OcrLine(
            text = line.text,
            confidence = line.confidence.toDouble().coerceIn(0.0, 1.0),
            x = (box.left / width).coerceIn(0.0, 1.0),
            y = (box.top / height).coerceIn(0.0, 1.0),
            width = (box.width() / width).coerceIn(0.0, 1.0),
            height = (box.height() / height).coerceIn(0.0, 1.0),
          )
        }
      return OcrResult(
        text = lines.joinToString("\n") { it.text },
        lines = lines.toTypedArray(),
        durationMs = (SystemClock.elapsedRealtime() - started).toDouble(),
      )
    } finally {
      bitmap.recycle()
    }
  }

  private fun orderLines(lines: List<Text.Line>): List<Text.Line> {
    val visible = lines.filter { it.text.isNotBlank() }
    if (visible.isEmpty()) return emptyList()
    val sorted = visible.sortedBy { it.boundingBox?.top ?: 0 }
    val heights = sorted.mapNotNull { it.boundingBox?.height()?.takeIf { value -> value > 0 } }
    val median = heights.sorted().getOrNull(heights.size / 2) ?: 1
    val tolerance = (median * 0.6).coerceAtLeast(6.0)

    val rows = mutableListOf<MutableList<Text.Line>>()
    for (line in sorted) {
      val top = (line.boundingBox?.top ?: 0).toDouble()
      val current = rows.lastOrNull()
      val currentTop =
        current?.mapNotNull { it.boundingBox?.top }?.average() ?: Double.NaN
      if (current == null || currentTop.isNaN() || abs(top - currentTop) > tolerance) {
        rows.add(mutableListOf(line))
      } else {
        current.add(line)
      }
    }

    return rows.flatMap { row -> row.sortedBy { it.boundingBox?.left ?: 0 } }
  }
}