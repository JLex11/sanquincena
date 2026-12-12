package com.margelo.nitro.app.messageinbox

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import com.margelo.nitro.navigation.OverlayNavigationMode
import com.margelo.nitroui.runtime.NitroActivity

/**
 * Translucent confirmation sheet for one inbox prompt.
 *
 * It lives in the :inboxaction process and never opens MainActivity: NitroUI
 * supports one Activity per process, so this sheet needs its own. JS reads the
 * request through [InboxPromptBridge.actionRequestJson] and finishes the sheet
 * when the movement was registered or discarded.
 */
class InboxActionActivity : NitroActivity() {
  companion object {
    const val EXTRA_ITEM_ID = InboxPromptBridge.EXTRA_ITEM_ID
    const val EXTRA_ACTION = "com.sanquincena.inbox.ACTION"

    /** NitroUI's launch extra that tells the overlay process where the dev server is. */
    private const val DEV_SERVER_URL_EXTRA = "NitroUIDevServerURL"

    /** JS normally finishes the sheet; this bounds a runtime that never started. */
    private const val WATCHDOG_MILLIS = 20_000L

    /** True while the :inboxaction runtime belongs to the confirmation sheet. */
    @Volatile
    var isActionLaunch: Boolean = false

    fun start(context: Context, itemId: String, action: String): Boolean {
      val intent =
        Intent(context, InboxActionActivity::class.java).apply {
          addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK or
              Intent.FLAG_ACTIVITY_CLEAR_TOP or
              Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS,
          )
          putExtra(EXTRA_ITEM_ID, itemId)
          putExtra(EXTRA_ACTION, action)
        }
      InboxPromptBridge.devServerUrl(context)?.let { url ->
        intent.putExtra(DEV_SERVER_URL_EXTRA, url)
      }
      return runCatching {
        context.startActivity(intent)
        true
      }.getOrDefault(false)
    }
  }

  /** Item this sheet is resolving; the group header is pruned only on finish. */
  private var requestItemId: String? = null

  private val watchdogHandler = Handler(Looper.getMainLooper())
  private val watchdog =
    Runnable {
      if (!isFinishing && !isDestroyed) finish()
    }

  override fun onCreate(savedInstanceState: Bundle?) {
    isActionLaunch = true
    OverlayNavigationMode.transparentBackground = true
    // Written before super.onCreate so the JS runtime reads it while mounting.
    requestItemId = applyRequest(intent)
    super.onCreate(savedInstanceState)
    // The prompt stays in the shade until the movement is really resolved:
    // hiding it here would lose it if the runtime never confirms (watchdog,
    // Home, a slow boot).
    watchdogHandler.postDelayed(watchdog, WATCHDOG_MILLIS)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    // One sheet resolves one movement, and JS reads the request only once at
    // mount. A second Registrar tap reuses this instance (singleTop): leave
    // the new prompt untouched so its own tap opens a fresh sheet after this
    // one closes, instead of being cancelled without registering anything.
  }

  /**
   * Called by JS once the movement was registered or definitively failed:
   * hides the prompt, prunes its line from the group and closes the sheet.
   */
  fun resolveAndFinish() {
    val itemId = requestItemId
    if (itemId != null) {
      runCatching {
        sendBroadcast(
          Intent(this, InboxPromptReceiver::class.java)
            .setAction(InboxPromptBridge.ACTION_RESOLVED)
            .putExtra(InboxPromptBridge.EXTRA_ITEM_ID, itemId),
        )
      }
    }
    finish()
  }

  override fun onDestroy() {
    watchdogHandler.removeCallbacks(watchdog)
    isActionLaunch = false
    super.onDestroy()
  }

  private fun applyRequest(intent: Intent?): String? {
    val itemId = intent?.getStringExtra(EXTRA_ITEM_ID)?.trim().orEmpty()
    if (itemId.isEmpty()) return null
    val action =
      intent?.getStringExtra(EXTRA_ACTION)?.trim().orEmpty().ifEmpty {
        InboxPromptBridge.ACTION_VALUE_REGISTER
      }
    InboxPromptBridge.setActionRequest(itemId, action)
    return itemId
  }
}
