package com.sanquincena

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.provider.Settings
import androidx.appcompat.app.AppCompatDelegate
import com.margelo.nitro.app.messageinbox.MessageInboxResumeBridge
import com.margelo.nitro.app.quickaddoverlay.QuickAddOverlayResumeBridge
import com.margelo.nitro.app.quickaddoverlay.QuickAddOverlayService
import com.margelo.nitro.app.reminders.ReminderResumeBridge
import com.margelo.nitro.app.receiptscanner.ReceiptShareBridge
import com.margelo.nitro.app.systemassistant.SystemAssistantResumeBridge
import com.margelo.nitro.storage.StorageModule
import com.margelo.nitroui.runtime.NitroActivity
import com.tencent.mmkv.MMKV
import com.tencent.mmkv.MMKVLogLevel
import org.json.JSONObject
import java.security.MessageDigest

class MainActivity : NitroActivity() {
  companion object {
    /** NitroUI's launch extra that tells the overlay process where the dev server is. */
    private const val DEV_SERVER_URL_EXTRA = "NitroUIDevServerURL"

    /** The JavaScript store that holds `AppPreferences` (see `src/storage/kv.ts`). */
    private const val MAIN_STORE_ID = "sanquincena.main"
    private const val PREFERENCES_KEY = "sanquincena:preferences"
    private const val THEME_MODE_KEY = "themeMode"

    /**
     * Nitro's MMKV wrapper names its files after the SHA-256 of the JavaScript
     * store id, so the native side can open the same file before JavaScript runs.
     */
    private val mainStoreFile: String by lazy {
      val digest = MessageDigest.getInstance("SHA-256")
        .digest(MAIN_STORE_ID.toByteArray())
        .joinToString("") { byte -> "%02x".format(byte) }
      "nitro-ui-storage-" + digest
    }

    private fun storedThemeMode(context: Context): String = runCatching {
      StorageModule.initialize(context)
      // MMKV logs dozens of lines per launch; they are useful in development
      // but pure I/O on the main thread in production. The level resets when
      // the native library initializes, so it has to be set afterwards.
      MMKV.setLogLevel(MMKVLogLevel.LevelNone)
      val store = MMKV.mmkvWithID(mainStoreFile, MMKV.MULTI_PROCESS_MODE)
        ?: return@runCatching "auto"
      val raw = store.getString(PREFERENCES_KEY, null) ?: return@runCatching "auto"
      JSONObject(raw).optString(THEME_MODE_KEY, "auto")
    }.getOrDefault("auto")

    private fun nightModeFor(themeMode: String): Int = when (themeMode) {
      "light" -> AppCompatDelegate.MODE_NIGHT_NO
      "dark" -> AppCompatDelegate.MODE_NIGHT_YES
      else -> AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    // AppCompat recreates the Activity when the night mode changes after the
    // Activity exists. The app stores the user's choice, so apply it first:
    // the Window, the splash screen and the first layout are already themed
    // and JavaScript never has to recreate the Activity on a cold start.
    AppCompatDelegate.setDefaultNightMode(nightModeFor(storedThemeMode(this)))
    super.onCreate(savedInstanceState)
    // The share sheet opens SanQuincena here; the bridge imports the images off
    // the main thread and queues them for JS.
    ReceiptShareBridge.handleIntent(this, intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    // This Activity is `singleTask`, so a new share replaces the intent it was
    // created with. Carry the dev server URL over or debug builds would lose it.
    if (!intent.hasExtra(DEV_SERVER_URL_EXTRA)) {
      this.intent?.getStringExtra(DEV_SERVER_URL_EXTRA)?.let { url ->
        intent.putExtra(DEV_SERVER_URL_EXTRA, url)
      }
    }
    setIntent(intent)
    ReceiptShareBridge.handleIntent(this, intent)
  }

  override fun onResume() {
    super.onResume()
    // The overlay process may have written to MMKV while this app was paused.
    QuickAddOverlayResumeBridge.notifyMainAppResumed()
    // Drain bank notifications captured while the app was in the background.
    MessageInboxResumeBridge.notifyMainAppResumed()
    // A share imported before JS subscribed still waits in the native queue.
    ReceiptShareBridge.notifyIfPending(applicationContext)
    // Drain system assistant commands queued while the app was in the background.
    SystemAssistantResumeBridge.notifyMainAppResumed()
    // A reminder notification may have opened the app; let JS read its deep link.
    ReminderResumeBridge.notifyMainAppResumed()
    QuickAddOverlayService.broadcastAppForeground(this, true)
    // Starting here (instead of from JS before the window is focused) is always a
    // foreground start and survives app restarts.
    if (QuickAddOverlayService.isEnabled(this) && Settings.canDrawOverlays(this)) {
      QuickAddOverlayService.start(
        this,
        true,
        intent.getStringExtra(DEV_SERVER_URL_EXTRA),
      )
    }
  }

  override fun onStop() {
    QuickAddOverlayService.broadcastAppForeground(this, false)
    super.onStop()
  }
}
