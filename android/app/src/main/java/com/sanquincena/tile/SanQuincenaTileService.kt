package com.sanquincena.tile

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.Intent
import android.graphics.drawable.Icon
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import com.margelo.nitro.app.homewidget.HomeWidgetContract
import com.margelo.nitro.app.reminders.ReminderScheduler
import com.sanquincena.MainActivity
import com.sanquincena.R
import org.json.JSONObject

/**
 * Quick Settings tile with the same display snapshot as the home widget:
 * the available-per-day number as subtitle, nothing computed here.
 */
class SanQuincenaTileService : TileService() {
  override fun onStartListening() {
    super.onStartListening()
    refreshTile()
  }

  override fun onTileAdded() {
    super.onTileAdded()
    refreshTile()
  }

  private fun refreshTile() {
    val tile = qsTile ?: return
    val raw = HomeWidgetContract.prefs(this).getString(HomeWidgetContract.KEY_SNAPSHOT, null)
    val snapshot = raw?.takeIf { it.isNotBlank() }?.let {
      runCatching { JSONObject(it) }.getOrNull()
    }
    tile.label = getString(R.string.app_name)
    if (snapshot == null) {
      tile.state = Tile.STATE_INACTIVE
      setSubtitle(tile, "Abre la app")
    } else {
      tile.state = Tile.STATE_ACTIVE
      val perDayText = snapshot.optString("perDayText")
      val caption = snapshot.optString("perDayCaption")
      val subtitle =
        if (snapshot.optBoolean("hideAmounts", false)) {
          "Montos ocultos"
        } else {
          listOf(perDayText, caption).filter { it.isNotBlank() }.joinToString(" ")
        }
      setSubtitle(tile, subtitle.ifBlank { "Abre la app" })
    }
    tile.icon = Icon.createWithResource(this, R.drawable.sq_tile_icon)
    tile.updateTile()
  }

  private fun setSubtitle(tile: Tile, subtitle: String) {
    if (Build.VERSION.SDK_INT >= 29) {
      tile.subtitle = subtitle
    }
    if (Build.VERSION.SDK_INT >= 30) {
      @SuppressLint("InlinedApi")
      tile.stateDescription = subtitle
    }
  }

  @Suppress("DEPRECATION")
  override fun onClick() {
    super.onClick()
    val intent =
      Intent(this, MainActivity::class.java).apply {
        putExtra(ReminderScheduler.EXTRA_DEEP_LINK, "hoy")
        addFlags(
          Intent.FLAG_ACTIVITY_NEW_TASK or
            Intent.FLAG_ACTIVITY_SINGLE_TOP or
            Intent.FLAG_ACTIVITY_CLEAR_TOP
        )
      }
    if (Build.VERSION.SDK_INT >= 34) {
      val pending =
        PendingIntent.getActivity(
          this,
          TILE_REQUEST_CODE,
          intent,
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
      startActivityAndCollapse(pending)
    } else {
      startActivityAndCollapse(intent)
    }
  }

  companion object {
    private const val TILE_REQUEST_CODE = 7301
  }
}