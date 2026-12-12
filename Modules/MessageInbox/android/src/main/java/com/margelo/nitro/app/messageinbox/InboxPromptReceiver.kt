package com.margelo.nitro.app.messageinbox

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import org.json.JSONArray

/**
 * Handles the Registrar/Ignorar buttons of an inbox prompt (main process).
 *
 * Ignorar never opens anything: the action is queued and the live runtime, if
 * any, is woken through the callback. The notification's Registrar button is
 * an Activity PendingIntent straight to [InboxActionActivity] because Android
 * 12+ blocks receivers that start Activities; this receiver still accepts a
 * REGISTER broadcast as the fallback path, queueing the register when the
 * sheet cannot start so the movement stays pending instead of being lost.
 *
 * The prompt is only pruned from the group when its outcome is known: the
 * sheet finishes with RESOLVED, or this receiver cancels it on Ignorar, swipe
 * or a failed start. Hiding it earlier would lose a movement whose sheet never
 * ran.
 */
class InboxPromptReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    try {
      val itemId = intent.getStringExtra(InboxPromptBridge.EXTRA_ITEM_ID)?.trim().orEmpty()
      if (itemId.isEmpty()) return
      val action = intent.action ?: return
      when (action) {
        InboxPromptBridge.ACTION_RESOLVED -> {
          // JS finished with a known outcome: hide the prompt and prune its line.
          InboxPromptBridge.resolvePrompt(context, itemId)
        }
        InboxPromptBridge.ACTION_DISMISSED -> {
          // Swiped away: the notification is gone, so the group must not count it.
          InboxPromptBridge.cancel(context, JSONArray().put(itemId).toString())
        }
        InboxPromptBridge.ACTION_REGISTER -> {
          val opened =
            InboxActionActivity.start(context, itemId, InboxPromptBridge.ACTION_VALUE_REGISTER)
          if (!opened) {
            // No sheet means no confirmation: drop the prompt and keep the
            // movement pending through the queue instead of losing it.
            InboxPromptBridge.cancel(context, JSONArray().put(itemId).toString())
            InboxPromptBridge.enqueueAction(
              context,
              itemId,
              InboxPromptBridge.ACTION_VALUE_REGISTER,
            )
            InboxPromptBridge.notifyActionsAvailable()
          }
        }
        InboxPromptBridge.ACTION_IGNORE -> {
          InboxPromptBridge.cancel(context, JSONArray().put(itemId).toString())
          InboxPromptBridge.enqueueAction(context, itemId, InboxPromptBridge.ACTION_VALUE_IGNORE)
          InboxPromptBridge.notifyActionsAvailable()
        }
      }
    } catch (_: Throwable) {
      // A receiver must never crash the app.
    }
  }
}
