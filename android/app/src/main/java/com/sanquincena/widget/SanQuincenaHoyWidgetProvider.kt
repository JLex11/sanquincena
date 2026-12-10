package com.sanquincena.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.content.res.Resources
import android.content.res.ColorStateList
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.LinearGradient
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Shader
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import com.margelo.nitro.app.homewidget.HomeWidgetContract
import com.sanquincena.MainActivity
import com.sanquincena.R
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Widget "Hoy" de la pantalla de inicio.
 *
 * Solo pinta el snapshot V2 que publica JS a través de [HomeWidgetContract]: no calcula
 * montos ni reimplementa formatos. JS precalcula los próximos 7 días y este proveedor
 * elige el del día local (la caducidad ya no depende de abrir la app). El gráfico de
 * fondo es un Bitmap dibujado aquí con la serie normalizada que ya trae el snapshot;
 * RemoteViews no ofrece Canvas propio. El layout base es 4x2 y se adapta al tamaño
 * real que reporta el launcher: en 2x2 oculta pago y siguiente pago, en 4x1 se queda
 * con el estado, el número del día y su subtítulo, y en alto (≥170dp MIN) muestra el
 * desglose del disponible con el segundo pago.
 */
class SanQuincenaHoyWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetIds: IntArray,
  ) {
    for (appWidgetId in appWidgetIds) {
      render(context, appWidgetManager, appWidgetId)
    }
  }

  /** Redimensionar el widget vuelve a pintarlo con el layout del nuevo tamaño. */
  override fun onAppWidgetOptionsChanged(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetId: Int,
    newOptions: Bundle,
  ) {
    // El bundle recibido ya trae el tamaño nuevo: se pinta desde él al instante.
    // Un único reintento a los 800ms cubre launchers cuyo manager asienta tarde.
    render(context, appWidgetManager, appWidgetId, newOptions)
    val appContext = context.applicationContext
    Handler(Looper.getMainLooper()).postDelayed({
      render(appContext, AppWidgetManager.getInstance(appContext), appWidgetId)
    }, 800)
  }

  companion object {
    private const val DEEP_LINK_EXTRA = "sanquincena.reminder.deepLink"
    private const val DEEP_LINK_HOY = "hoy"
    private const val DEEP_LINK_PLAN = "plan"

    /** Tamaño asumido mientras el launcher no reporta opciones (4x2). */
    private const val FALLBACK_WIDTH_DP = 250
    private const val FALLBACK_HEIGHT_DP = 110

    /** Bajo este alto el widget es de una fila (≈4x1): se oculta la fila de métricas. */
    private const val COMPACT_HEIGHT_DP = 96

    /** Bajo este ancho el widget tiene dos columnas (≈2x2): se oculta el próximo pago. */
    private const val NARROW_WIDTH_DP = 176

    /**
     * Sobre este alto hay sitio para el desglose sin recortar las métricas.
     * Las opciones MIN/MAX del launcher son la cota inferior del rango de
     * tamaños (≈75% del alto real, medido en Pixel: 2 filas = 135, 3 filas ≈200),
     * así que el umbral va en esa escala: 170 separa 2 filas (~180dp reales,
     * no cabe el desglose de ~235dp) de 3 filas (~270dp reales, sí cabe).
     */
    private const val EXPANDED_HEIGHT_DP = 170

    // Un solo Bitmap en caché para todos los widgets colocados: la serie solo cambia
    // cuando cambia el snapshot, y cada widget comparte el mismo dibujo ya rasterizado.
    private var cachedChartKey: String? = null
    private var cachedChartBitmap: Bitmap? = null

    fun render(
      context: Context,
      manager: AppWidgetManager,
      appWidgetId: Int,
      optionsOverride: Bundle? = null,
    ) {
      val views = RemoteViews(context.packageName, R.layout.sq_widget_hoy)
      val options = optionsOverride ?: manager.getAppWidgetOptions(appWidgetId)
      val widthDp = options.sizeDp(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, FALLBACK_WIDTH_DP)
      val heightDp = options.sizeDp(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, FALLBACK_HEIGHT_DP)
      val compact = heightDp < COMPACT_HEIGHT_DP
      val narrow = widthDp < NARROW_WIDTH_DP
      val expanded = heightDp >= EXPANDED_HEIGHT_DP && (!narrow || heightDp >= 200)

      applyFrame(context, views, compact)
      if (narrow) {
        views.setViewVisibility(R.id.sq_widget_updated, View.GONE)
        views.setViewVisibility(R.id.sq_widget_payday_column, View.GONE)
        views.setViewVisibility(R.id.sq_widget_next_column, View.GONE)
        views.setViewVisibility(R.id.sq_widget_extra, View.GONE)
      }

      val snapshot = readSnapshot(context)
      if (snapshot == null) {
        renderEmpty(context, views, compact, narrow)
      } else {
        renderSnapshot(context, views, snapshot, compact, narrow, expanded)
      }

      views.setOnClickPendingIntent(R.id.sq_widget_root, openIntent(context, appWidgetId, DEEP_LINK_HOY, appWidgetId))
      val planIntent = openIntent(context, appWidgetId, DEEP_LINK_PLAN, appWidgetId + 100_000)
      views.setOnClickPendingIntent(R.id.sq_widget_payday_column, planIntent)
      views.setOnClickPendingIntent(R.id.sq_widget_next_column, planIntent)
      views.setOnClickPendingIntent(R.id.sq_widget_extra, planIntent)
      manager.updateAppWidget(appWidgetId, views)
    }

    /** Ajustes de densidad tipográfica y piezas visibles según el alto disponible. */
    private fun applyFrame(context: Context, views: RemoteViews, compact: Boolean) {
      if (!compact) return
      views.setViewPadding(
        R.id.sq_widget_content,
        dp(context, 16),
        dp(context, 9),
        dp(context, 16),
        dp(context, 9),
      )
      views.setViewVisibility(R.id.sq_widget_divider, View.GONE)
      views.setViewVisibility(R.id.sq_widget_metrics, View.GONE)
      views.setViewVisibility(R.id.sq_widget_cycle_progress, View.GONE)
      views.setViewVisibility(R.id.sq_widget_extra, View.GONE)
      views.setViewVisibility(R.id.sq_widget_chart, View.GONE)
      // Los dos espaciadores del layout siguen visibles a propósito: reparten el alto
      // sobrante y dejan "estado + número" centrado en el widget de una fila.
    }

    private fun renderSnapshot(
      context: Context,
      views: RemoteViews,
      json: JSONObject,
      compact: Boolean,
      narrow: Boolean,
      expanded: Boolean,
    ) {
      val perDay = json.optString("perDayText").ifBlank { "—" }
      val caption =
        json.optString("perDayCaption").ifBlank { context.getString(R.string.sq_widget_caption_fallback) }
      val total = json.optString("totalText")
      val payday = json.optString("paydayText")
      val days = json.optString("daysText")
      val status = json.optString("statusLabel")
      val updated = json.optString("updatedAtText")
      val tone = json.optString("statusTone", "ok")
      val toneInt = toneColor(context, tone)

      views.setTextViewText(R.id.sq_widget_status, status)
      views.setTextColor(R.id.sq_widget_status, toneInt)
      views.setImageViewResource(R.id.sq_widget_status_dot, toneDot(tone))
      // RemoteViews aplica acciones sobre la jerarquía ya inflada: toda vista
      // oculta en algún render necesita su VISIBLE explícito en los demás.
      views.setViewVisibility(R.id.sq_widget_status, View.VISIBLE)
      views.setViewVisibility(R.id.sq_widget_status_dot, View.VISIBLE)
      // En compacto (4x1) la cabecera derecha lleva total y próximo pago: las
      // columnas no caben y una línea propia en el flujo no se pintaba en
      // HyperOS. Esta vista ya conmuta visibilidad bien en todos los launchers.
      views.setTextViewText(
        R.id.sq_widget_updated,
        if (compact) context.getString(R.string.sq_widget_compact_format, total, payday, days) else updated,
      )
      views.setViewVisibility(R.id.sq_widget_updated, if (narrow) View.GONE else View.VISIBLE)
      views.setTextColor(R.id.sq_widget_updated, widgetColor(context, R.color.sq_widget_text_muted))

      views.setTextViewText(R.id.sq_widget_per_day, perDay)
      views.setTextViewTextSize(
        R.id.sq_widget_per_day,
        TypedValue.COMPLEX_UNIT_SP,
        perDaySize(perDay, compact, narrow),
      )
      views.setTextViewText(R.id.sq_widget_caption, caption)
      views.setTextViewTextSize(
        R.id.sq_widget_caption,
        TypedValue.COMPLEX_UNIT_SP,
        if (compact) 11f else 12f,
      )


      views.setProgressBar(R.id.sq_widget_cycle_progress, 100, json.optInt("cycleProgressPct", 0).coerceIn(0, 100), false)
      views.setViewVisibility(R.id.sq_widget_cycle_progress, if (compact) View.GONE else View.VISIBLE)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        views.setColorStateList(R.id.sq_widget_cycle_progress, "setProgressTintList", ColorStateList.valueOf(toneInt))
      }

      applyChart(views, json, toneInt, compact)

      views.setTextViewText(R.id.sq_widget_total, total)
      views.setTextViewText(R.id.sq_widget_payday, payday)
      views.setTextViewText(R.id.sq_widget_days, days)

      val nextPayments = json.optJSONArray("nextPayments")
      val nextAmount = nextPayments?.optJSONObject(0)?.optString("amountText")?.ifBlank { null }
      val nextDetail = nextPayments?.optJSONObject(0)?.optString("detailText")?.ifBlank { null }
      views.setTextViewText(R.id.sq_widget_next_amount, nextAmount ?: "—")
      // Sin array (payload V1) no hay datos de pagos: no afirmes que no hay ninguno.
      val nextDetailText =
        when {
          nextPayments == null -> context.getString(R.string.sq_widget_next_unknown)
          nextDetail != null -> nextDetail
          else -> context.getString(R.string.sq_widget_next_none)
        }
      views.setTextViewText(R.id.sq_widget_next_detail, nextDetailText)
      views.setContentDescription(
        R.id.sq_widget_payday_column,
        context.getString(R.string.sq_widget_a11y_payday_tap, payday, days),
      )
      views.setContentDescription(
        R.id.sq_widget_next_column,
        context.getString(R.string.sq_widget_a11y_next_tap, nextAmount ?: "—", nextDetailText),
      )

      views.setViewVisibility(R.id.sq_widget_metrics, if (compact) View.GONE else View.VISIBLE)
      views.setViewVisibility(R.id.sq_widget_divider, if (compact) View.GONE else View.VISIBLE)
      views.setViewVisibility(R.id.sq_widget_payday_column, if (narrow) View.GONE else View.VISIBLE)
      views.setViewVisibility(R.id.sq_widget_next_column, if (narrow) View.GONE else View.VISIBLE)

      val secondPayment = if (nextPayments != null && nextPayments.length() > 1) nextPayments.optJSONObject(1) else null
      applyExtra(context, views, json, expanded, secondPayment)

      views.setContentDescription(
        R.id.sq_widget_root,
        if (compact) {
          context.getString(R.string.sq_widget_a11y_summary_compact, perDay, caption, total, payday, days, status)
        } else {
          context.getString(
          R.string.sq_widget_a11y_summary,
          perDay,
          caption,
          total,
          payday,
          days,
          status,
          updated,
          nextDetailText,
          )
        },
      )
    }

    /** Bloque grande: desglose del disponible + segundo pago, solo si hay alto y líneas. */
    private fun applyExtra(
      context: Context,
      views: RemoteViews,
      json: JSONObject,
      expanded: Boolean,
      secondPayment: JSONObject?,
    ) {
      val lines = json.optJSONArray("breakdownLines")
      val hasLines = lines !== null && lines.length() > 0
      val secondAmount = secondPayment?.optString("amountText")?.ifBlank { null }
      val secondDetail = secondPayment?.optString("detailText")?.ifBlank { null }
      if (!expanded || (!hasLines && secondAmount == null)) {
        views.setViewVisibility(R.id.sq_widget_extra, View.GONE)
        return
      }
      val ids = intArrayOf(R.id.sq_widget_breakdown_1, R.id.sq_widget_breakdown_2, R.id.sq_widget_breakdown_3)
      for (index in ids.indices) {
        val line = lines?.optString(index)?.ifBlank { null }
        views.setTextViewText(ids[index], line ?: "")
        views.setViewVisibility(ids[index], if (line == null) View.GONE else View.VISIBLE)
      }
      if (secondAmount != null && secondDetail != null) {
        views.setTextViewText(
          R.id.sq_widget_second_payment,
          context.getString(R.string.sq_widget_next_payment_format, secondAmount, secondDetail),
        )
        views.setViewVisibility(R.id.sq_widget_second_payment, View.VISIBLE)
      } else {
        views.setViewVisibility(R.id.sq_widget_second_payment, View.GONE)
      }
      views.setContentDescription(R.id.sq_widget_extra, context.getString(R.string.sq_widget_a11y_extra_tap))
      views.setViewVisibility(R.id.sq_widget_extra, View.VISIBLE)
    }

    /**
     * Gráfico en franja reservada: pinta la serie normalizada (0–100) que ya trae JS
     * como área suave en una franja sin texto tras el bloque de datos. Sin ejes ni etiquetas.
     * Bitmap de tamaño fijo (480×128) para no inflar el parcel de RemoteViews ni
     * depender del aspecto que reporte el launcher en cada resize.
     */
    private fun applyChart(
      views: RemoteViews,
      json: JSONObject,
      toneInt: Int,
      compact: Boolean,
    ) {
      if (compact) {
        views.setViewVisibility(R.id.sq_widget_chart, View.GONE)
        return
      }
      val raw = json.optJSONArray("chart") ?: run {
        views.setViewVisibility(R.id.sq_widget_chart, View.GONE)
        return
      }
      if (raw.length() < 3) {
        views.setViewVisibility(R.id.sq_widget_chart, View.GONE)
        return
      }
      val values = IntArray(raw.length()) { raw.optInt(it, -1).coerceIn(0, 100) }
      val bitmap = chartBitmap(values, toneInt) ?: run {
        views.setViewVisibility(R.id.sq_widget_chart, View.GONE)
        return
      }
      views.setImageViewBitmap(R.id.sq_widget_chart, bitmap)
      views.setViewVisibility(R.id.sq_widget_chart, View.VISIBLE)
    }

    @Synchronized
    private fun chartBitmap(values: IntArray, toneInt: Int): Bitmap? {
      val key = toneInt.toString() + "/v2/" + values.contentToString()
      if (key == cachedChartKey) return cachedChartBitmap
      val widthPx = 480
      val heightPx = 128
      val bitmap = Bitmap.createBitmap(widthPx, heightPx, Bitmap.Config.ARGB_8888)
      val canvas = Canvas(bitmap)
      val n = values.size
      val xPad = heightPx * 0.07f
      fun xAt(i: Int): Float = if (n <= 1) xPad else xPad + i.toFloat() / (n - 1) * (widthPx - 2 * xPad)
      fun yAt(v: Int): Float {
        val bottomPad = heightPx * 0.20f
        val topPad = heightPx * 0.14f
        return heightPx - bottomPad - (v / 100f) * (heightPx - topPad - bottomPad)
      }
      val xs = FloatArray(n) { xAt(it) }
      val ys = FloatArray(n) { yAt(values[it]) }
      fun withAlpha(alpha: Int): Int = (toneInt and 0x00FFFFFF) or (alpha shl 24)
      // Onda suave estilo tarjeta de estadísticas: Catmull-Rom a Bézier sobre los
      // puntos diarios. Es textura de fondo; el dato duro sigue en los textos.
      val linePath = Path().apply {
        moveTo(xs[0], ys[0])
        for (i in 0 until n - 1) {
          val p0x = xs[maxOf(0, i - 1)]
          val p0y = ys[maxOf(0, i - 1)]
          val p3x = xs[minOf(n - 1, i + 2)]
          val p3y = ys[minOf(n - 1, i + 2)]
          cubicTo(
            xs[i] + (xs[i + 1] - p0x) / 6f,
            ys[i] + (ys[i + 1] - p0y) / 6f,
            xs[i + 1] - (p3x - xs[i]) / 6f,
            ys[i + 1] - (p3y - ys[i]) / 6f,
            xs[i + 1],
            ys[i + 1],
          )
        }
      }
      var markerIndex = n - 1
      var maxDrop = 0
      for (i in 1 until n) {
        val drop = values[i - 1] - values[i]
        if (drop > maxDrop) {
          maxDrop = drop
          // Último punto alto antes de la caída: la barra nace ahí y tiene
          // altura hasta la base (en el punto bajo ya estaría en el suelo).
          markerIndex = i - 1
        }
      }
      // Rejilla vertical tenue del fondo (sin etiquetas legibles a este tamaño).
      // Se salta la línea que caería bajo el marcador para no camuflarlo.
      val gridPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = withAlpha(26)
        strokeWidth = 1.5f
        style = Paint.Style.STROKE
      }
      for (fraction in floatArrayOf(0.125f, 0.375f, 0.625f, 0.875f)) {
        val gx = fraction * widthPx
        if (kotlin.math.abs(gx - xs[markerIndex]) < 28f) continue
        canvas.drawLine(gx, 0f, gx, heightPx.toFloat(), gridPaint)
      }
      val fillPath = Path(linePath).apply {
        lineTo(xs[n - 1], heightPx.toFloat())
        lineTo(xs[0], heightPx.toFloat())
        close()
      }
      val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = toneInt
        alpha = 40
        style = Paint.Style.FILL
      }
      canvas.drawPath(fillPath, fillPaint)
      // Marcador en el punto alto justo antes de la mayor bajada (el pago fuerte
      // que viene): barra con degradado vertical desde la onda hasta la base,
      // como en la tarjeta de referencia.
      val markerPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        shader = LinearGradient(
          xs[markerIndex],
          ys[markerIndex],
          xs[markerIndex],
          yAt(0),
          intArrayOf(withAlpha(215), withAlpha(95)),
          null,
          Shader.TileMode.CLAMP,
        )
        style = Paint.Style.FILL
      }
      canvas.drawRoundRect(
        RectF(xs[markerIndex] - 15f, ys[markerIndex], xs[markerIndex] + 15f, yAt(0)),
        15f,
        15f,
        markerPaint,
      )
      val strokeWidth = 2.5f
      val linePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = toneInt
        alpha = 155
        style = Paint.Style.STROKE
        this.strokeWidth = strokeWidth
        strokeJoin = Paint.Join.ROUND
        strokeCap = Paint.Cap.ROUND
      }
      canvas.drawPath(linePath, linePaint)
      val dotPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = toneInt
        alpha = 165
        style = Paint.Style.FILL
      }
      canvas.drawCircle(xAt(n - 1), yAt(values[n - 1]), strokeWidth * 1.1f, dotPaint)
      // Punto brillante sobre la onda en el marcador: lo distingue de la rejilla.
      val markerDotPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = withAlpha(255)
        style = Paint.Style.FILL
      }
      canvas.drawCircle(xs[markerIndex], ys[markerIndex], 7f, markerDotPaint)
      cachedChartKey = key
      cachedChartBitmap = bitmap
      return bitmap
    }

    /** Estado vacío: invita a abrir la app, sin montos ni etiquetas inventadas. */
    private fun renderEmpty(
      context: Context,
      views: RemoteViews,
      compact: Boolean,
      narrow: Boolean,
    ) {
      views.setViewVisibility(R.id.sq_widget_status_dot, View.GONE)
      views.setViewVisibility(R.id.sq_widget_status, View.GONE)
      views.setViewVisibility(R.id.sq_widget_divider, View.GONE)
      views.setViewVisibility(R.id.sq_widget_metrics, View.GONE)
      views.setViewVisibility(R.id.sq_widget_chart, View.GONE)
      views.setViewVisibility(R.id.sq_widget_cycle_progress, View.GONE)
      views.setViewVisibility(R.id.sq_widget_extra, View.GONE)

      views.setTextViewText(R.id.sq_widget_per_day, context.getString(R.string.sq_widget_empty_title))
      views.setTextViewTextSize(
        R.id.sq_widget_per_day,
        TypedValue.COMPLEX_UNIT_SP,
        when {
          narrow -> 15f
          compact -> 17f
          else -> 20f
        },
      )
      views.setTextViewText(R.id.sq_widget_caption, context.getString(R.string.sq_widget_empty_caption))

      // En 2x2 se oculta la hora arriba a la derecha; el aviso de toque sí importa.
      views.setViewVisibility(R.id.sq_widget_updated, View.VISIBLE)
      views.setTextViewText(R.id.sq_widget_updated, context.getString(R.string.sq_widget_empty_hint))
      views.setTextColor(R.id.sq_widget_updated, widgetColor(context, R.color.sq_widget_text_secondary))

      views.setContentDescription(
        R.id.sq_widget_root,
        context.getString(R.string.sq_widget_a11y_empty),
      )
    }

    private fun openIntent(context: Context, appWidgetId: Int, deepLink: String, requestCode: Int): PendingIntent {
      val intent =
        Intent(context, MainActivity::class.java).apply {
          addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK or
              Intent.FLAG_ACTIVITY_CLEAR_TOP or
              Intent.FLAG_ACTIVITY_SINGLE_TOP,
          )
          putExtra(DEEP_LINK_EXTRA, deepLink)
        }
      return PendingIntent.getActivity(
        context,
        requestCode,
        intent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
    }

    /**
     * Lee el snapshot y, si JS precalculó el día de hoy en future, lo superpone
     * sobre la raíz (conservando updatedAt/hideAmounts). Sin futuro para hoy, la
     * raíz sigue mandando: un payload de una build vieja se pinta igual (V1).
     */
    private fun readSnapshot(context: Context): JSONObject? {
      val raw =
        HomeWidgetContract.prefs(context).getString(HomeWidgetContract.KEY_SNAPSHOT, null) ?: return null
      val root = runCatching { JSONObject(raw) }.getOrNull() ?: return null
      val future = root.optJSONArray("future") ?: return root
      val today = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
      for (i in 0 until future.length()) {
        val day = future.optJSONObject(i) ?: continue
        if (day.optString("dateISO") != today) continue
        val merged = JSONObject(root.toString())
        val keys = day.keys()
        while (keys.hasNext()) {
          val key = keys.next()
          merged.put(key, day.opt(key))
        }
        merged.put("dateISO", today)
        return merged
      }
      // Pasada la ventana precalculada, pintar la raíz sería mostrar cifras caducadas:
      // mejor el estado vacío, que invita a abrir la app. Un payload V1 (sin future)
      // sí cae aquí y sigue pintando la raíz como antes.
      val last = if (future.length() > 0) future.optJSONObject(future.length() - 1) else null
      if (last != null && today > last.optString("dateISO")) return null
      return root
    }

    /**
     * El monto llega ya formateado; solo se reduce el tamaño cuando es largo para no
     * recortarlo. Mantiene el número del día como el elemento dominante del widget.
     */
    private fun perDaySize(text: String, compact: Boolean, narrow: Boolean): Float {
      val base =
        when {
          compact && narrow -> 18f
          compact -> 22f
          narrow -> 24f
          else -> 30f
        }
      val scale =
        when {
          text.length >= 14 -> 0.72f
          text.length >= 12 -> 0.82f
          text.length >= 10 -> 0.92f
          else -> 1f
        }
      return base * scale
    }

    /**
     * Color del tema del SISTEMA (el que usa el launcher para el XML), no el de
     * la app: la app puede forzar noche propia y su contexto devolvería la
     * variante oscura (blanco/mint) sobre el fondo claro del widget.
     */
    private fun widgetColor(context: Context, resId: Int): Int {
      val systemConfig = Configuration(Resources.getSystem().configuration)
      return context.createConfigurationContext(systemConfig).getColor(resId)
    }

    private fun toneColor(context: Context, tone: String): Int =
      widgetColor(
        context,
        when (tone) {
          "tight" -> R.color.sq_widget_status_tight
          "short" -> R.color.sq_widget_status_short
          else -> R.color.sq_widget_status_ok
        },
      )

    private fun toneDot(tone: String): Int =
      when (tone) {
        "tight" -> R.drawable.sq_widget_dot_tight
        "short" -> R.drawable.sq_widget_dot_short
        else -> R.drawable.sq_widget_dot_ok
      }

    private fun Bundle.sizeDp(key: String, fallback: Int): Int {
      val value = getInt(key, 0)
      return if (value in 1..4000) value else fallback
    }

    private fun dp(context: Context, value: Int): Int =
      (value * context.resources.displayMetrics.density + 0.5f).toInt()
  }
}