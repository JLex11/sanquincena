package com.margelo.nitro.app.messageinbox

import android.Manifest
import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callOnUI
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.CopyOnWriteArraySet

/**
 * Posts one silent notification per registrable movement, collects the
 * Registrar/Ignorar actions and hands them back to JS.
 *
 * The receiver, the confirmation sheet (its own :inboxaction process) and the
 * JS runtime all meet here, so the shared state lives in SharedPreferences and
 * in an append-only JSONL queue under filesDir/message-inbox/prompt-actions.jsonl.
 */
object InboxPromptBridge {
  private const val PREFS_NAME = "sanquincena.inbox.prompts"
  private const val KEY_POSTED = "posted"
  private const val KEY_DEV_SERVER_URL = "devServerUrl"
  private const val KEY_PROMPT_PERMISSION_ASKED = "promptPermissionAsked"

  /** Notification channel the prompts share; JS can check it in settings. */
  const val CHANNEL_ID = "sanquincena.inbox.prompts"

  /** Notification group the prompts and the summary share. */
  const val GROUP_KEY = "sanquincena.inbox.prompts"

  /** Stable id of the group summary ("N movimientos por confirmar"). */
  const val SUMMARY_ID = 4210

  /** Prefix of the stable per-item notification id: id.hashCode(). */
  const val NOTIFICATION_ID_PREFIX = "sq-inbox-"

  /**
   * Button actions. Notification Registrar is an Activity PendingIntent (the
   * trampoline block forbids a receiver that starts it); the REGISTER broadcast
   * stays as the fallback path handled by [InboxPromptReceiver].
   */
  const val ACTION_REGISTER = "com.sanquincena.inbox.REGISTER"
  const val ACTION_IGNORE = "com.sanquincena.inbox.IGNORE"

  /**
   * Sent by the confirmation sheet when it opens an item. The receiver lives in
   * the main process, which owns the posted registry and the group summary.
   */
  const val ACTION_RESOLVED = "com.sanquincena.inbox.RESOLVED"

  /** Sent when the user swipes a prompt away: prune it from the group too. */
  const val ACTION_DISMISSED = "com.sanquincena.inbox.DISMISSED"

  /** Item id extra shared by the notification buttons and the sheet Activity. */
  const val EXTRA_ITEM_ID = "com.sanquincena.inbox.ITEM_ID"

  /** Extra that asks MainActivity to open the inbox. */
  const val EXTRA_OPEN_INBOX = "com.sanquincena.inbox.OPEN"

  /** Contract values JS receives in a queued action or in the sheet request. */
  const val ACTION_VALUE_REGISTER = "register"
  const val ACTION_VALUE_IGNORE = "ignore"

  private const val MAIN_ACTIVITY_CLASS = "com.sanquincena.MainActivity"
  private const val ACTION_DIRECTORY_NAME = "message-inbox"
  private const val ACTIONS_FILE_NAME = "prompt-actions.jsonl"
  private const val MAX_QUEUED_ACTIONS = 50
  private const val PERMISSION_REQUEST_CODE = 4203

  private const val FALLBACK_PUBLIC_TITLE = "SanQuincena"
  private const val SUMMARY_HINT = "Toca para revisar la bandeja"

  private val actionCallbacks = CopyOnWriteArraySet<Callback<() -> Unit>>()
  private val openInboxCallbacks = CopyOnWriteArraySet<Callback<() -> Unit>>()
  private val lock = Any()
  private val actionLock = Any()

  /** MainActivity sets this while it is on screen: prompts wait for the inbox. */
  @Volatile
  var isAppForeground: Boolean = false
    private set

  // Process-local request left by tapping a prompt body. MainActivity writes it
  // and the live JS runtime consumes it with takeOpenInboxRequest().
  @Volatile private var openInboxRequested = false

  // Process-local request read by the :inboxaction JS runtime on startup.
  @Volatile private var actionRequestItemId: String? = null
  @Volatile private var actionRequestAction: String? = null

  private fun preferences(context: Context): SharedPreferences =
    context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

  // ---- Channel and permission ----------------------------------------------

  /** Creates the prompts channel once; later calls are no-ops. */
  fun ensureChannel(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = context.getSystemService(NotificationManager::class.java) ?: return
    if (manager.getNotificationChannel(CHANNEL_ID) != null) return
    val channel =
      NotificationChannel(CHANNEL_ID, "Movimientos por confirmar", NotificationManager.IMPORTANCE_HIGH)
        .apply {
          description = "Te avisa cuando un movimiento capturado se puede registrar."
          setSound(null, null)
          enableVibration(false)
          lockscreenVisibility = Notification.VISIBILITY_PRIVATE
          setShowBadge(true)
        }
    manager.createNotificationChannel(channel)
  }

  fun canPost(context: Context): Boolean {
    val appContext = context.applicationContext
    if (!NotificationManagerCompat.from(appContext).areNotificationsEnabled()) return false
    if (isChannelBlocked(appContext)) return false
    if (Build.VERSION.SDK_INT >= 33 &&
      ContextCompat.checkSelfPermission(appContext, Manifest.permission.POST_NOTIFICATIONS) !=
        PackageManager.PERMISSION_GRANTED
    ) {
      return false
    }
    return true
  }

  /** True when the user turned notifications or the prompts channel off. */
  fun arePromptsBlocked(context: Context): Boolean {
    val appContext = context.applicationContext
    return !NotificationManagerCompat.from(appContext).areNotificationsEnabled() ||
      isChannelBlocked(appContext)
  }

  fun requestPermission(activity: Activity) {
    if (Build.VERSION.SDK_INT >= 33) {
      if (ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS) ==
        PackageManager.PERMISSION_GRANTED
      ) {
        return
      }
      // Android stops showing the dialog after a denial; repeating the call
      // does nothing, so send the user to the settings screen instead.
      if (wasPromptPermissionAsked(activity) &&
        !ActivityCompat.shouldShowRequestPermissionRationale(
          activity,
          Manifest.permission.POST_NOTIFICATIONS,
        )
      ) {
        openNotificationSettings(activity)
        return
      }
      markPromptPermissionAsked(activity)
      activity.runOnUiThread {
        ActivityCompat.requestPermissions(
          activity,
          arrayOf(Manifest.permission.POST_NOTIFICATIONS),
          PERMISSION_REQUEST_CODE,
        )
      }
      return
    }
    // Below Android 13 the app toggle and the channel only change in settings.
    openNotificationSettings(activity)
  }

  private fun wasPromptPermissionAsked(context: Context): Boolean =
    preferences(context).getBoolean(KEY_PROMPT_PERMISSION_ASKED, false)

  private fun markPromptPermissionAsked(context: Context) {
    preferences(context).edit().putBoolean(KEY_PROMPT_PERMISSION_ASKED, true).apply()
  }

  private fun isChannelBlocked(context: Context): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false
    val manager = context.getSystemService(NotificationManager::class.java) ?: return false
    val channel = manager.getNotificationChannel(CHANNEL_ID) ?: return false
    return channel.importance == NotificationManager.IMPORTANCE_NONE
  }

  private fun openNotificationSettings(activity: Activity) {
    // A blocked channel has to be opened directly: the app screen hides it.
    ensureChannel(activity)
    val channelIntent =
      Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
        .putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName)
        .putExtra(Settings.EXTRA_CHANNEL_ID, CHANNEL_ID)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    if (runCatching { activity.startActivity(channelIntent) }.isSuccess) return
    val intent =
      Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
        .putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    val opened = runCatching { activity.startActivity(intent) }.isSuccess
    if (opened) return
    runCatching {
      activity.startActivity(
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${activity.packageName}"))
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      )
    }
  }

  // ---- Foreground gate ------------------------------------------------------

  fun setAppForeground(context: Context, foreground: Boolean) {
    isAppForeground = foreground
    if (foreground) cancelAll(context)
  }

  // ---- Publishing -----------------------------------------------------------

  fun publish(context: Context, promptsJson: String, summaryJson: String) {
    if (isAppForeground) return
    val appContext = context.applicationContext
    if (!canPost(appContext)) return
    val prompts = runCatching { JSONArray(promptsJson) }.getOrNull() ?: return
    if (prompts.length() == 0) return
    ensureChannel(appContext)
    val manager = NotificationManagerCompat.from(appContext)
    val icon = smallIcon(appContext)
    val posted = mutableListOf<PostedEntry>()
    for (index in 0 until prompts.length()) {
      // The user can open the app between the check above and this line; a
      // prompt published after onResume would stay without an owner.
      if (isAppForeground) break
      val prompt = prompts.optJSONObject(index) ?: continue
      val itemId = prompt.optString("itemId").trim()
      if (itemId.isEmpty()) continue
      val notification = buildItemNotification(appContext, icon, prompt, itemId)
      val shown = runCatching { manager.notify(notificationId(itemId), notification) }.isSuccess
      if (shown) {
        val title = prompt.optString("title")
        val text = prompt.optString("text")
        posted.add(PostedEntry(itemId, "$title · $text"))
      }
    }
    if (isAppForeground) {
      // onResume ran while this batch was posting: it cancelled what it knew
      // about, so cancel the rest here and keep the screen clean.
      cancelAll(appContext)
      return
    }
    if (posted.isEmpty()) return
    rememberPosted(appContext, posted)
    // The summary goes last so the group never renders without its header.
    postSummary(appContext, icon)
  }

  private fun buildItemNotification(
    context: Context,
    icon: Int,
    prompt: JSONObject,
    itemId: String,
  ): Notification {
    val title = prompt.optString("title")
    val text = prompt.optString("text")
    val detail = prompt.optString("detail", text)
    val publicTitle = prompt.optString("publicTitle", FALLBACK_PUBLIC_TITLE)
    val publicText = prompt.optString("publicText", "Tienes un movimiento por confirmar")
    val requestCode = notificationId(itemId)
    val contentIntent = openInboxPendingIntent(context, requestCode)
    val publicVersion =
      NotificationCompat.Builder(context, CHANNEL_ID)
        .setSmallIcon(icon)
        .setContentTitle(publicTitle)
        .setContentText(publicText)
        .setContentIntent(contentIntent)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .build()
    val builder =
      NotificationCompat.Builder(context, CHANNEL_ID)
        .setSmallIcon(icon)
        .setContentTitle(title)
        .setContentText(text)
        .setStyle(NotificationCompat.BigTextStyle().bigText(detail))
        .setAutoCancel(true)
        .setOnlyAlertOnce(true)
        .setSilent(true)
        .setDefaults(0)
        .setPriority(NotificationCompat.PRIORITY_HIGH)
        .setCategory(NotificationCompat.CATEGORY_STATUS)
        // Hidden while the phone is locked: the OS default still shows private
        // content on a secure lockscreen, so PRIVATE alone would leak the amount.
        .setVisibility(NotificationCompat.VISIBILITY_SECRET)
        .setGroup(GROUP_KEY)
        .setGroupSummary(false)
        .setContentIntent(contentIntent)
        .setPublicVersion(publicVersion)
        .setDeleteIntent(dismissIntent(context, itemId, requestCode))
    builder.addAction(
      registerAction(
        context,
        android.R.drawable.checkbox_on_background,
        "Registrar",
        itemId,
        requestCode,
      )
    )
    builder.addAction(
      action(
        context,
        android.R.drawable.ic_menu_close_clear_cancel,
        "Ignorar",
        ACTION_IGNORE,
        itemId,
        requestCode,
      )
    )
    return builder.build()
  }

  /**
   * Rebuilds the grouped header from the posted registry. The main process owns
   * this registry, so a register/ignore handled by the sheet's broadcast keeps
   * the count and lines right even when no JS runtime is alive.
   */
  private fun postSummary(context: Context, icon: Int) {
    val entries = synchronized(lock) { postedEntries(context) }
    postSummary(context, icon, entries)
  }

  /** Renders the grouped header from a snapshot taken under the registry lock. */
  private fun postSummary(context: Context, icon: Int, entries: List<PostedEntry>) {
    if (entries.isEmpty()) {
      runCatching { NotificationManagerCompat.from(context).cancel(SUMMARY_ID) }
      return
    }
    val count = entries.size
    val title = countLabel(count)
    val contentIntent = openInboxPendingIntent(context, SUMMARY_ID)
    val publicVersion =
      NotificationCompat.Builder(context, CHANNEL_ID)
        .setSmallIcon(icon)
        .setContentTitle(FALLBACK_PUBLIC_TITLE)
        .setContentText(title)
        .setContentIntent(contentIntent)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .build()
    val style =
      NotificationCompat.InboxStyle()
        .setBigContentTitle(title)
        .setSummaryText(SUMMARY_HINT)
    for (entry in entries) if (entry.line.isNotBlank()) style.addLine(entry.line)
    val notification =
      NotificationCompat.Builder(context, CHANNEL_ID)
        .setSmallIcon(icon)
        .setContentTitle(title)
        .setContentText(SUMMARY_HINT)
        .setStyle(style)
        .setAutoCancel(true)
        .setOnlyAlertOnce(true)
        .setSilent(true)
        .setDefaults(0)
        .setPriority(NotificationCompat.PRIORITY_HIGH)
        .setCategory(NotificationCompat.CATEGORY_STATUS)
        // The count survives the lock screen but its lines would not: keep the
        // whole group off a secure lockscreen.
        .setVisibility(NotificationCompat.VISIBILITY_SECRET)
        .setGroup(GROUP_KEY)
        .setGroupSummary(true)
        .setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_SUMMARY)
        .setContentIntent(contentIntent)
        .setPublicVersion(publicVersion)
        .build()
    runCatching { NotificationManagerCompat.from(context).notify(SUMMARY_ID, notification) }
  }

  private fun countLabel(count: Int): String =
    if (count == 1) "1 movimiento por confirmar" else "$count movimientos por confirmar"

  /**
   * Registrar opens the confirmation sheet directly: since Android 12 a
   * notification action that is a broadcast receiver cannot start an Activity
   * (notification trampoline block), so this action is an Activity PendingIntent.
   * The sheet cancels its own notification once it is created.
   */
  private fun registerAction(
    context: Context,
    icon: Int,
    label: String,
    itemId: String,
    requestCode: Int,
  ): NotificationCompat.Action {
    val intent =
      Intent(context, InboxActionActivity::class.java)
        .addFlags(
          Intent.FLAG_ACTIVITY_NEW_TASK or
            Intent.FLAG_ACTIVITY_CLEAR_TOP or
            Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS
        )
        .putExtra(EXTRA_ITEM_ID, itemId)
        .putExtra(InboxActionActivity.EXTRA_ACTION, ACTION_VALUE_REGISTER)
    val pending =
      PendingIntent.getActivity(
        context,
        requestCode,
        intent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
    val builder = NotificationCompat.Action.Builder(icon, label, pending)
    // A locked device must be unlocked before Registrar changes data.
    if (Build.VERSION.SDK_INT >= 31) builder.setAuthenticationRequired(true)
    return builder.build()
  }

  private fun action(
    context: Context,
    icon: Int,
    label: String,
    action: String,
    itemId: String,
    requestCode: Int,
  ): NotificationCompat.Action {
    val intent =
      Intent(context, InboxPromptReceiver::class.java)
        .setAction(action)
        .putExtra(EXTRA_ITEM_ID, itemId)
    val pending =
      PendingIntent.getBroadcast(
        context,
        requestCode,
        intent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
    val builder = NotificationCompat.Action.Builder(icon, label, pending)
    // A locked device must be unlocked before Registrar/Ignorar changes data.
    if (Build.VERSION.SDK_INT >= 31) builder.setAuthenticationRequired(true)
    return builder.build()
  }

  /** Swiping a prompt away must also drop its line from the group header. */
  private fun dismissIntent(context: Context, itemId: String, requestCode: Int): PendingIntent =
    PendingIntent.getBroadcast(
      context,
      requestCode,
      Intent(context, InboxPromptReceiver::class.java)
        .setAction(ACTION_DISMISSED)
        .putExtra(EXTRA_ITEM_ID, itemId),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

  private fun openInboxPendingIntent(context: Context, requestCode: Int): PendingIntent {
    val intent =
      Intent()
        .setClassName(context.packageName, MAIN_ACTIVITY_CLASS)
        .addFlags(
          Intent.FLAG_ACTIVITY_NEW_TASK or
            Intent.FLAG_ACTIVITY_SINGLE_TOP or
            Intent.FLAG_ACTIVITY_CLEAR_TOP
        )
        .putExtra(EXTRA_OPEN_INBOX, true)
    return PendingIntent.getActivity(
      context,
      requestCode,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }

  private fun smallIcon(context: Context): Int =
    context.applicationInfo.icon.takeIf { it != 0 } ?: android.R.drawable.ic_dialog_info

  /** Stable per-item notification id; deleting and reposting keeps the same slot. */
  fun notificationId(itemId: String): Int = (NOTIFICATION_ID_PREFIX + itemId).hashCode()

  // ---- Cancelling -----------------------------------------------------------

  /** Main-process cancel: removes the prompts and rebuilds the group header. */
  fun cancel(context: Context, itemIdsJson: String) {
    val appContext = context.applicationContext
    val ids = parseIds(itemIdsJson)
    if (ids.isEmpty()) return
    val manager = NotificationManagerCompat.from(appContext)
    for (itemId in ids) runCatching { manager.cancel(notificationId(itemId)) }
    postSummary(appContext, smallIcon(appContext), forgetPosted(appContext, ids))
  }

  /** Main-process resolution from the sheet: cancel, forget and rebuild the group. */
  fun resolvePrompt(context: Context, itemId: String) {
    val id = itemId.trim()
    if (id.isEmpty()) return
    val appContext = context.applicationContext
    runCatching { NotificationManagerCompat.from(appContext).cancel(notificationId(id)) }
    postSummary(appContext, smallIcon(appContext), forgetPosted(appContext, listOf(id)))
  }

  fun cancelAll(context: Context) {
    val appContext = context.applicationContext
    val manager = NotificationManagerCompat.from(appContext)
    val entries =
      synchronized(lock) {
        val current = postedEntries(appContext)
        persistPostedEntries(appContext, emptyList())
        current
      }
    for (entry in entries) runCatching { manager.cancel(notificationId(entry.itemId)) }
    runCatching { manager.cancel(SUMMARY_ID) }
  }

  // ---- Posted registry ------------------------------------------------------

  /** One posted prompt: its id and the private line the summary shows. */
  private class PostedEntry(val itemId: String, val line: String)

  private fun postedEntries(context: Context): List<PostedEntry> {
    val raw = preferences(context).getString(KEY_POSTED, "[]") ?: "[]"
    val array = runCatching { JSONArray(raw) }.getOrNull() ?: return emptyList()
    val entries = LinkedHashMap<String, String>()
    for (index in 0 until array.length()) {
      val entry = array.optJSONObject(index) ?: continue
      val itemId = entry.optString("id").trim()
      if (itemId.isEmpty()) continue
      entries[itemId] = entry.optString("line")
    }
    return entries.map { (itemId, line) -> PostedEntry(itemId, line) }
  }

  private fun persistPostedEntries(context: Context, entries: List<PostedEntry>) {
    val array = JSONArray()
    for (entry in entries) {
      array.put(JSONObject().put("id", entry.itemId).put("line", entry.line))
    }
    // The receiver may see the process die right after onReceive; a queued
    // write would leave notifications without a registry.
    preferences(context).edit().putString(KEY_POSTED, array.toString()).commit()
  }

  /** Merges the new lines in posting order so the summary lists them as they arrived. */
  private fun rememberPosted(context: Context, posted: List<PostedEntry>) {
    synchronized(lock) {
      val entries = LinkedHashMap<String, String>()
      for (entry in postedEntries(context)) entries[entry.itemId] = entry.line
      for (entry in posted) entries[entry.itemId] = entry.line
      persistPostedEntries(
        context,
        entries.map { (itemId, line) -> PostedEntry(itemId, line) },
      )
    }
  }

  /** Removes ids and returns what is still posted, rebuilding nothing yet. */
  private fun forgetPosted(context: Context, itemIds: Collection<String>): List<PostedEntry> =
    synchronized(lock) {
      val ids = itemIds.toSet()
      val remaining = postedEntries(context).filterNot { ids.contains(it.itemId) }
      persistPostedEntries(context, remaining)
      remaining
    }

  private fun parseIds(raw: String): List<String> {
    val array = runCatching { JSONArray(raw) }.getOrNull() ?: return emptyList()
    val ids = LinkedHashSet<String>()
    for (index in 0 until array.length()) {
      val value = array.optString(index).trim()
      if (value.isNotEmpty()) ids.add(value)
    }
    return ids.toList()
  }

  // ---- Queued actions -------------------------------------------------------

  /**
   * Stores a button press for the next JS drain. Duplicate pairs are dropped
   * (a double tap must not register twice) and the queue is capped at 50.
   */
  fun enqueueAction(context: Context, itemId: String, action: String) {
    val normalized = normalizeAction(action) ?: return
    val id = itemId.trim()
    if (id.isEmpty()) return
    synchronized(actionLock) {
      val file = actionsFile(context)
      val entries = readQueuedActions(file).toMutableList()
      if (entries.any { it.itemId == id && it.action == normalized }) return
      entries.add(QueuedAction(id, normalized))
      val trimmed =
        if (entries.size > MAX_QUEUED_ACTIONS) {
          entries.subList(entries.size - MAX_QUEUED_ACTIONS, entries.size).toList()
        } else {
          entries
        }
      writeQueuedActions(file, trimmed)
    }
  }

  /** Drains the queue and returns the contract JSON array consumed by JS. */
  fun takeActions(context: Context): String =
    synchronized(actionLock) {
      val file = actionsFile(context)
      val directory = file.parentFile
      val entries = mutableListOf<QueuedAction>()
      // Recover leftovers from a crash mid-drain before touching the live queue.
      directory
        ?.listFiles { candidate ->
          candidate.name.startsWith("prompt-actions-draining-") &&
            candidate.name.endsWith(".jsonl")
        }
        ?.sortedBy { it.name }
        ?.forEach { leftover ->
          entries.addAll(readQueuedActions(leftover))
          runCatching { leftover.delete() }
        }
      if (file.isFile) {
        val draining = File(directory, "prompt-actions-draining-${System.currentTimeMillis()}.jsonl")
        if (file.renameTo(draining)) {
          entries.addAll(readQueuedActions(draining))
          runCatching { draining.delete() }
        } else {
          entries.addAll(readQueuedActions(file))
          runCatching { file.delete() }
        }
      }
      if (entries.isEmpty()) return@synchronized "[]"
      val deduped = mutableListOf<QueuedAction>()
      for (entry in entries) {
        if (deduped.any { it.itemId == entry.itemId && it.action == entry.action }) continue
        deduped.add(entry)
      }
      val array = JSONArray()
      for (entry in deduped) {
        array.put(JSONObject().put("itemId", entry.itemId).put("action", entry.action))
      }
      array.toString()
    }

  private class QueuedAction(val itemId: String, val action: String)

  private fun normalizeAction(action: String): String? =
    when (action.trim()) {
      ACTION_VALUE_REGISTER -> ACTION_VALUE_REGISTER
      ACTION_VALUE_IGNORE -> ACTION_VALUE_IGNORE
      ACTION_REGISTER -> ACTION_VALUE_REGISTER
      ACTION_IGNORE -> ACTION_VALUE_IGNORE
      else -> null
    }

  private fun actionsFile(context: Context): File =
    File(File(context.filesDir, ACTION_DIRECTORY_NAME), ACTIONS_FILE_NAME)

  private fun readQueuedActions(file: File): List<QueuedAction> {
    if (!file.isFile) return emptyList()
    return runCatching {
      file.readLines(Charsets.UTF_8).mapNotNull { line ->
        val text = line.trim()
        if (text.isEmpty()) return@mapNotNull null
        val entry = runCatching { JSONObject(text) }.getOrNull() ?: return@mapNotNull null
        val itemId = entry.optString("itemId").trim()
        val action = normalizeAction(entry.optString("action")) ?: return@mapNotNull null
        if (itemId.isEmpty()) null else QueuedAction(itemId, action)
      }
    }.getOrElse { emptyList() }
  }

  private fun writeQueuedActions(file: File, entries: List<QueuedAction>) {
    val directory = file.parentFile ?: return
    if (!directory.isDirectory && !directory.mkdirs()) return
    val content =
      buildString {
        for (entry in entries) {
          append(JSONObject().put("itemId", entry.itemId).put("action", entry.action).toString())
          append('\n')
        }
      }
    runCatching {
      val temporary = File(directory, "${file.name}.tmp")
      temporary.writeText(content, Charsets.UTF_8)
      if (!temporary.renameTo(file)) {
        file.delete()
        if (!temporary.renameTo(file)) {
          file.writeText(content, Charsets.UTF_8)
          temporary.delete()
        }
      }
    }
  }

  // ---- Callbacks ------------------------------------------------------------

  fun addActionCallback(callback: Callback<() -> Unit>) {
    actionCallbacks.add(callback)
  }

  fun clearActionCallbacks() {
    actionCallbacks.clear()
  }

  fun notifyActionsAvailable() {
    for (callback in actionCallbacks) callback.callOnUI()
  }

  fun addOpenInboxCallback(callback: Callback<() -> Unit>) {
    openInboxCallbacks.add(callback)
  }

  fun clearOpenInboxCallbacks() {
    openInboxCallbacks.clear()
  }

  fun notifyOpenInboxRequested() {
    for (callback in openInboxCallbacks) callback.callOnUI()
  }

  // ---- Open-inbox request ---------------------------------------------------

  fun markOpenInboxRequested() {
    openInboxRequested = true
  }

  /** Consumes the request; only the first caller opens the inbox. */
  fun takeOpenInboxRequest(): Boolean {
    synchronized(lock) {
      if (!openInboxRequested) return false
      openInboxRequested = false
      return true
    }
  }

  // ---- Confirmation sheet request ------------------------------------------

  fun setActionRequest(itemId: String, action: String) {
    actionRequestItemId = itemId.trim().takeIf { it.isNotEmpty() }
    actionRequestAction = action.trim().takeIf { it.isNotEmpty() }
  }

  /** JSON `{ itemId, action }` for the :inboxaction runtime, or `{}`. */
  fun actionRequestJson(): String {
    val itemId = actionRequestItemId ?: return "{}"
    val action = actionRequestAction ?: return "{}"
    return runCatching {
      JSONObject().put("itemId", itemId).put("action", action).toString()
    }.getOrElse { "{}" }
  }

  // ---- Dev server URL -------------------------------------------------------

  fun devServerUrl(context: Context): String? =
    preferences(context).getString(KEY_DEV_SERVER_URL, null)?.takeIf { it.isNotBlank() }

  fun setDevServerUrl(context: Context, url: String) {
    if (url.isBlank()) return
    preferences(context).edit().putString(KEY_DEV_SERVER_URL, url).apply()
  }
}
