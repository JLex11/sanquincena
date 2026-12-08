package com.sanquincena.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import com.margelo.nitro.app.homewidget.HomeWidgetContract
import com.sanquincena.MainActivity
import com.sanquincena.R
import org.json.JSONObject

/** Home-screen widget backed by the snapshot published from JS. */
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

  companion object {
    fun render(context: Context, manager: AppWidgetManager, appWidgetId: Int) {
      val views = RemoteViews(context.packageName, R.layout.sq_widget_hoy)
      val raw = HomeWidgetContract.prefs(context).getString(HomeWidgetContract.KEY_SNAPSHOT, null)
      val json = raw?.let { runCatching { JSONObject(it) }.getOrNull() }

      if (json == null) {
        views.setTextViewText(R.id.sq_widget_per_day, "—")
        views.setTextViewText(R.id.sq_widget_caption, "Abre SanQuincena")
        views.setTextViewText(R.id.sq_widget_total, "")
        views.setTextViewText(R.id.sq_widget_payday, "Configura tu quincena")
        views.setTextViewText(R.id.sq_widget_days, "")
        views.setTextViewText(R.id.sq_widget_status, "Sin datos")
        views.setTextColor(R.id.sq_widget_status, 0xFF9E9E9E.toInt())
        views.setTextViewText(R.id.sq_widget_updated, "Toca para abrir")
      } else {
        views.setTextViewText(R.id.sq_widget_per_day, json.optString("perDayText", "—"))
        views.setTextViewText(R.id.sq_widget_caption, json.optString("perDayCaption", "por día"))
        views.setTextViewText(R.id.sq_widget_total, json.optString("totalText", ""))
        views.setTextViewText(R.id.sq_widget_payday, json.optString("paydayText", ""))
        views.setTextViewText(R.id.sq_widget_days, json.optString("daysText", ""))
        views.setTextViewText(R.id.sq_widget_status, json.optString("statusLabel", ""))
        views.setTextColor(R.id.sq_widget_status, toneColor(json.optString("statusTone", "ok")))
        views.setTextViewText(R.id.sq_widget_updated, json.optString("updatedAtText", ""))
      }

      val intent =
        Intent(context, MainActivity::class.java).apply {
          addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK or
              Intent.FLAG_ACTIVITY_CLEAR_TOP or
              Intent.FLAG_ACTIVITY_SINGLE_TOP,
          )
          putExtra("sanquincena.reminder.deepLink", "hoy")
        }
      val pending =
        PendingIntent.getActivity(
          context,
          appWidgetId,
          intent,
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
      views.setOnClickPendingIntent(R.id.sq_widget_root, pending)
      manager.updateAppWidget(appWidgetId, views)
    }

    private fun toneColor(tone: String): Int =
      when (tone) {
        "tight" -> 0xFFF59E0B.toInt()
        "short" -> 0xFFEF4444.toInt()
        else -> 0xFF34D399.toInt()
      }
  }
}