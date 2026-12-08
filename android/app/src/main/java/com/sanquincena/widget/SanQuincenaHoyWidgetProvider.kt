package com.sanquincena.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import com.margelo.nitro.app.homewidget.HomeWidgetContract
import com.sanquincena.MainActivity
import com.sanquincena.R
import org.json.JSONObject

/**
 * Widget "Hoy" de la pantalla de inicio.
 *
 * Solo pinta el snapshot que publica JS a través de [HomeWidgetContract]: no calcula
 * montos ni reimplementa formatos. El layout base es 4x2 y se adapta al tamaño real que
 * reporta el launcher: en 2x2 oculta la columna de próximo pago y en 4x1 se queda con el
 * estado, el número del día y su subtítulo para no recortar contenido.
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
    render(context, appWidgetManager, appWidgetId)
  }

  companion object {
    private const val DEEP_LINK_EXTRA = "sanquincena.reminder.deepLink"
    private const val DEEP_LINK_HOY = "hoy"

    /** Tamaño asumido mientras el launcher no reporta opciones (4x2). */
    private const val FALLBACK_WIDTH_DP = 250
    private const val FALLBACK_HEIGHT_DP = 110

    /** Bajo este alto el widget es de una fila (≈4x1): se oculta la fila de métricas. */
    private const val COMPACT_HEIGHT_DP = 96

    /** Bajo este ancho el widget tiene dos columnas (≈2x2): se oculta el próximo pago. */
    private const val NARROW_WIDTH_DP = 176

    fun render(context: Context, manager: AppWidgetManager, appWidgetId: Int) {
      val views = RemoteViews(context.packageName, R.layout.sq_widget_hoy)
      val options = manager.getAppWidgetOptions(appWidgetId)
      val widthDp = options.sizeDp(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, FALLBACK_WIDTH_DP)
      val heightDp = options.sizeDp(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, FALLBACK_HEIGHT_DP)
      val compact = heightDp < COMPACT_HEIGHT_DP
      val narrow = widthDp < NARROW_WIDTH_DP

      applyFrame(context, views, compact)
      if (narrow) {
        views.setViewVisibility(R.id.sq_widget_updated, View.GONE)
        views.setViewVisibility(R.id.sq_widget_payday_column, View.GONE)
      }

      val snapshot = readSnapshot(context)
      if (snapshot == null) {
        renderEmpty(context, views, compact, narrow)
      } else {
        renderSnapshot(context, views, snapshot, compact, narrow)
      }

      views.setOnClickPendingIntent(R.id.sq_widget_root, openTodayIntent(context, appWidgetId))
      manager.updateAppWidget(appWidgetId, views)
    }

    /** Ajustes de densidad tipográfica y piezas visibles según el alto disponible. */
    private fun applyFrame(context: Context, views: RemoteViews, compact: Boolean) {
      if (!compact) return
      views.setViewPadding(
        R.id.sq_widget_root,
        dp(context, 16),
        dp(context, 9),
        dp(context, 16),
        dp(context, 9),
      )
      views.setViewVisibility(R.id.sq_widget_updated, View.GONE)
      views.setViewVisibility(R.id.sq_widget_divider, View.GONE)
      views.setViewVisibility(R.id.sq_widget_metrics, View.GONE)
      // Los dos espaciadores del layout siguen visibles a propósito: reparten el alto
      // sobrante y dejan "estado + número" centrado en el widget de una fila.
    }

    private fun renderSnapshot(
      context: Context,
      views: RemoteViews,
      json: JSONObject,
      compact: Boolean,
      narrow: Boolean,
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

      views.setTextViewText(R.id.sq_widget_status, status)
      views.setTextColor(R.id.sq_widget_status, toneColor(context, tone))
      views.setImageViewResource(R.id.sq_widget_status_dot, toneDot(tone))
      views.setTextViewText(R.id.sq_widget_updated, updated)
      views.setTextColor(R.id.sq_widget_updated, context.getColor(R.color.sq_widget_text_muted))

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

      views.setTextViewText(R.id.sq_widget_total, total)
      views.setTextViewText(R.id.sq_widget_payday, payday)
      views.setTextViewText(R.id.sq_widget_days, days)

      views.setContentDescription(
        R.id.sq_widget_root,
        context.getString(
          R.string.sq_widget_a11y_summary,
          perDay,
          caption,
          total,
          payday,
          days,
          status,
          updated,
        ),
      )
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
      views.setTextColor(R.id.sq_widget_updated, context.getColor(R.color.sq_widget_text_secondary))

      views.setContentDescription(
        R.id.sq_widget_root,
        context.getString(R.string.sq_widget_a11y_empty),
      )
    }

    private fun openTodayIntent(context: Context, appWidgetId: Int): PendingIntent {
      val intent =
        Intent(context, MainActivity::class.java).apply {
          addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK or
              Intent.FLAG_ACTIVITY_CLEAR_TOP or
              Intent.FLAG_ACTIVITY_SINGLE_TOP,
          )
          putExtra(DEEP_LINK_EXTRA, DEEP_LINK_HOY)
        }
      return PendingIntent.getActivity(
        context,
        appWidgetId,
        intent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
    }

    private fun readSnapshot(context: Context): JSONObject? {
      val raw =
        HomeWidgetContract.prefs(context).getString(HomeWidgetContract.KEY_SNAPSHOT, null) ?: return null
      return runCatching { JSONObject(raw) }.getOrNull()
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

    private fun toneColor(context: Context, tone: String): Int =
      context.getColor(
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
