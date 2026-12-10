package com.sanquincena

import android.app.Application
import android.app.UiModeManager
import android.content.Context
import android.os.Build
import androidx.appcompat.app.AppCompatDelegate
import com.margelo.nitro.storage.StorageModule
import com.tencent.mmkv.MMKV
import com.tencent.mmkv.MMKVLogLevel
import org.json.JSONObject
import java.security.MessageDigest

class SanQuincenaApplication : Application() {
  override fun onCreate() {
    super.onCreate()
    // Apply the persisted theme mode BEFORE any Activity is created so
    // AppCompatActivity.attachBaseContext() and installSplashScreen() resolve
    // values-night/styles.xml on the very first Activity instance without a
    // light-mode flash or Activity recreation.
    applyStoredNightMode(this)
  }

  companion object {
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

    internal fun storedThemeMode(context: Context): String = runCatching {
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

    internal fun nightModeFor(themeMode: String): Int = when (themeMode) {
      "light" -> AppCompatDelegate.MODE_NIGHT_NO
      "dark" -> AppCompatDelegate.MODE_NIGHT_YES
      else -> AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM
    }

    @Volatile private var lastSyncedSystemMode: Int = Int.MIN_VALUE

    internal fun applyStoredNightMode(context: Context) {
      val mode = storedThemeMode(context)
      AppCompatDelegate.setDefaultNightMode(nightModeFor(mode))
      syncSystemNightMode(context, mode)
    }

    internal fun syncSystemNightMode(context: Context, mode: String = storedThemeMode(context)) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
      val appNightMode = when (mode) {
        "light" -> UiModeManager.MODE_NIGHT_NO
        "dark" -> UiModeManager.MODE_NIGHT_YES
        else -> UiModeManager.MODE_NIGHT_AUTO
      }
      if (lastSyncedSystemMode == appNightMode) return
      lastSyncedSystemMode = appNightMode
      val uiModeManager = context.getSystemService(UiModeManager::class.java)
      runCatching { uiModeManager?.setApplicationNightMode(appNightMode) }
    }
  }
}
