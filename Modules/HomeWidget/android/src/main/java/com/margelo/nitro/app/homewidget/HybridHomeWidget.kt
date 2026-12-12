package com.margelo.nitro.app.homewidget

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.service.quicksettings.TileService
import com.margelo.nitro.renderer.AndroidHost

/**
 * Shared contract between the Nitro module and the app's AppWidgetProvider.
 * The provider lives in the app module because Nitro modules do not autolink
 * Android resources or manifests.
 */
object HomeWidgetContract {
  const val PREFS = "sanquincena.homewidget"
  const val KEY_SNAPSHOT = "snapshot_json"
  const val KEY_MOTO_SNAPSHOT = "snapshot_moto_json"
  const val PROVIDER = "com.sanquincena.widget.SanQuincenaHoyWidgetProvider"
  const val PROVIDER_MOTO = "com.sanquincena.widget.SanQuincenaMotoWidgetProvider"
  const val TILE_PROVIDER = "com.sanquincena.tile.SanQuincenaTileService"

  fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  /** Asks every placed widget to re-read the stored snapshot. */
  fun refresh(context: Context) {
    // The QS tile reads the same snapshot; keep it fresh even when no widget
    // is placed on the home screen (the early return below would skip it).
    runCatching {
      TileService.requestListeningState(
        context,
        ComponentName(context.packageName, TILE_PROVIDER),
      )
    }
    val manager = AppWidgetManager.getInstance(context)
    for (provider in listOf(PROVIDER, PROVIDER_MOTO)) {
      val component = ComponentName(context.packageName, provider)
      val ids = manager.getAppWidgetIds(component)
      if (ids.isEmpty()) continue
      val intent = Intent(AppWidgetManager.ACTION_APPWIDGET_UPDATE).apply {
        this.component = component
        putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids)
      }
      context.sendBroadcast(intent)
    }
  }
}

class HybridHomeWidget : HybridHomeWidgetSpec() {
  private val context get() = AndroidHost.context

  override fun isSupported(): Boolean = true

  override fun update(snapshotJson: String) {
    val prefs = HomeWidgetContract.prefs(context)
    // JS publishes after every state revision; an identical snapshot needs no
    // SharedPreferences write and no AppWidgetManager update broadcast.
    if (prefs.getString(HomeWidgetContract.KEY_SNAPSHOT, null) == snapshotJson) return
    prefs.edit().putString(HomeWidgetContract.KEY_SNAPSHOT, snapshotJson).apply()
    HomeWidgetContract.refresh(context)
  }

  override fun clear() {
    HomeWidgetContract.prefs(context).edit().remove(HomeWidgetContract.KEY_SNAPSHOT).apply()
    HomeWidgetContract.refresh(context)
  }

  override fun updateMoto(snapshotJson: String) {
    val prefs = HomeWidgetContract.prefs(context)
    if (prefs.getString(HomeWidgetContract.KEY_MOTO_SNAPSHOT, null) == snapshotJson) return
    prefs.edit().putString(HomeWidgetContract.KEY_MOTO_SNAPSHOT, snapshotJson).apply()
    HomeWidgetContract.refresh(context)
  }

  override fun clearMoto() {
    HomeWidgetContract.prefs(context).edit().remove(HomeWidgetContract.KEY_MOTO_SNAPSHOT).apply()
    HomeWidgetContract.refresh(context)
  }

  companion object : HybridHomeWidgetSpec.Companion {
    override fun constructor() = HybridHomeWidget()
  }
}