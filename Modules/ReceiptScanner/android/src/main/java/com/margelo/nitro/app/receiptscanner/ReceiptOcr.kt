package com.margelo.nitro.app.receiptscanner

import android.graphics.BitmapFactory
import android.graphics.Rect
import android.os.SystemClock
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.common.MlKit
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.Text
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.TextRecognizer
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import com.margelo.nitro.renderer.AndroidHost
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
    // MlKitInitProvider is removed from the manifest (OPT-17), so initialize
    // ML Kit lazily on the io thread that runs recognize(), only when OCR is
    // actually used. MlKit.initialize is a synchronized singleton no-op after
    // the first call, and the unbundled client also initializes via Play
    // services, so this stays safe if the host context is unavailable.
    runCatching { AndroidHost.context?.applicationContext }.getOrNull()?.let { appContext ->
      MlKit.initialize(appContext)
    }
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

    // Incremental row-top average: recomputing it from the whole row on every
    // line made ordering O(lines^2) when a receipt collapses into few rows.
    val rows = mutableListOf<MutableList<Text.Line>>()
    var rowTopSum = 0.0
    var rowTopCount = 0
    for (line in sorted) {
      val boxTop = line.boundingBox?.top
      val top = (boxTop ?: 0).toDouble()
      val current = rows.lastOrNull()
      val currentTop = if (rowTopCount > 0) rowTopSum / rowTopCount else Double.NaN
      if (current == null || currentTop.isNaN() || abs(top - currentTop) > tolerance) {
        rows.add(mutableListOf(line))
        rowTopSum = boxTop?.toDouble() ?: 0.0
        rowTopCount = if (boxTop != null) 1 else 0
      } else {
        current.add(line)
        if (boxTop != null) {
          rowTopSum += boxTop.toDouble()
          rowTopCount += 1
        }
      }
    }

    return rows.flatMap { row -> row.sortedBy { it.boundingBox?.left ?: 0 } }
  }
}