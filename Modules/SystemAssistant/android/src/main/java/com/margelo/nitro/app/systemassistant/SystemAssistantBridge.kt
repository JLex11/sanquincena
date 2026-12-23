package com.margelo.nitro.app.systemassistant

import android.content.Context
import android.content.SharedPreferences
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callOnUI
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.time.Instant
import java.time.LocalDate
import java.util.UUID
import java.util.concurrent.CopyOnWriteArraySet

data class AssistantFloorBreachData(
  val dateISO: String,
  val projectedBalance: Long,
  val deficit: Long,
)

data class AssistantDebtData(
  val id: String,
  val name: String,
  val kind: String,
  val balance: Long,
  val monthlyPayment: Long,
  val paymentDay: Int,
)

data class AssistantUpcomingItemData(
  val key: String,
  val title: String,
  val kind: String,
  val source: String,
  val amount: Long,
  val scheduledDateISO: String,
  val category: String,
  val overdue: Boolean,
)

data class AssistantSnapshotData(
  val generatedAtISO: String,
  val todayISO: String,
  val operatingBalance: Long,
  val remuneratedBalance: Long,
  val totalBalance: Long,
  val liquidityFloor: Long,
  val floorBreach: AssistantFloorBreachData?,
  val monthISO: String,
  val paidIncome: Long,
  val paidExpense: Long,
  val committedIncomePending: Long,
  val committedExpensePending: Long,
  val categories: List<String>,
  val debts: List<AssistantDebtData>,
  val upcomingItems: List<AssistantUpcomingItemData>,
  val pendingCommandsCount: Int,
)

/**
 * Native bridge shared by [HybridSystemAssistant] (JS) and Android's
 * Jetpack AppFunctions service.
 *
 * The AppFunctions service can execute while no JS runtime exists, so the
 * latest Read-Model snapshot lives in SharedPreferences and queued write
 * commands live in an append-only JSONL file under
 * `filesDir/system-assistant/pending.jsonl`.
 */
object SystemAssistantBridge {
  private const val PREFS_NAME = "sanquincena.assistant.bridge"
  private const val KEY_SNAPSHOT_JSON = "snapshotJson"
  private const val DIRECTORY_NAME = "system-assistant"
  private const val PENDING_FILE_NAME = "pending.jsonl"

  private const val MAX_PENDING_COMMANDS = 200
  private const val MAX_PENDING_AGE_MILLIS = 7L * 24L * 60L * 60L * 1000L

  private val lock = Any()
  private val commandCallbacks = CopyOnWriteArraySet<Callback<() -> Unit>>()

  private fun preferences(context: Context): SharedPreferences =
    context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

  private fun pendingFile(context: Context): File {
    val dir = File(context.filesDir, DIRECTORY_NAME)
    if (!dir.exists()) dir.mkdirs()
    return File(dir, PENDING_FILE_NAME)
  }

  /** Path of the pending queue without creating the directory (read fast-paths). */
  private fun pendingFilePath(context: Context): File =
    File(File(context.filesDir, DIRECTORY_NAME), PENDING_FILE_NAME)

  fun publishSnapshotJson(context: Context, snapshotJson: String) {
    preferences(context).edit().putString(KEY_SNAPSHOT_JSON, snapshotJson).apply()
  }

  fun readRawSnapshotJson(context: Context): String? =
    preferences(context).getString(KEY_SNAPSHOT_JSON, null)

  fun addCommandsEnqueuedCallback(callback: Callback<() -> Unit>) {
    commandCallbacks.add(callback)
  }

  fun clearCommandsEnqueuedCallbacks() {
    commandCallbacks.clear()
  }

  private fun notifyCommandsEnqueued() {
    for (callback in commandCallbacks) callback.callOnUI()
  }

  fun enqueueRegisterMovement(
    context: Context,
    kind: String,
    amountPesos: Long,
    title: String,
    category: String,
    pocketId: String,
    dateISO: String?,
    affectBalance: Boolean,
  ): String {
    val id = "af-${UUID.randomUUID()}"
    val resolvedDate = normalizeDateISO(dateISO)
    val nowISO = Instant.now().toString()
    val payload =
      JSONObject()
        .put("version", 1)
        .put("id", id)
        .put("type", "register_movement")
        .put("createdAtISO", nowISO)
        .put("source", "android_appfunction")
        .put("kind", if (kind == "income") "income" else "expense")
        .put("amount", amountPesos)
        .put("title", title.trim().ifEmpty { if (kind == "income") "Ingreso" else "Gasto" })
        .put(
          "category",
          category.trim().ifEmpty { if (kind == "income") "Ingresos" else "Otros" },
        )
        .put("pocketId", if (pocketId == "remunerated") "remunerated" else "operating")
        .put("dateISO", resolvedDate)
        .put("affectBalance", affectBalance)

    appendCommand(context, payload)
    notifyCommandsEnqueued()
    return id
  }

  fun enqueueRegisterDebtPayment(
    context: Context,
    debtId: String?,
    debtName: String?,
    mode: String,
    amountPesos: Long?,
    dateISO: String?,
    deductFromOperating: Boolean,
  ): String {
    val id = "af-${UUID.randomUUID()}"
    val resolvedDate = normalizeDateISO(dateISO)
    val nowISO = Instant.now().toString()
    val resolvedMode = if (mode == "extra") "extra" else "installment"
    val payload =
      JSONObject()
        .put("version", 1)
        .put("id", id)
        .put("type", "register_debt_payment")
        .put("createdAtISO", nowISO)
        .put("source", "android_appfunction")
        .put("mode", resolvedMode)
        .put("dateISO", resolvedDate)
        .put("deductFromOperating", deductFromOperating)

    if (!debtId.isNullOrBlank()) payload.put("debtId", debtId.trim())
    if (!debtName.isNullOrBlank()) payload.put("debtName", debtName.trim())
    if (amountPesos != null && amountPesos > 0) payload.put("amount", amountPesos)

    appendCommand(context, payload)
    notifyCommandsEnqueued()
    return id
  }

  private fun appendCommand(context: Context, command: JSONObject) {
    synchronized(lock) {
      val file = pendingFile(context)
      val existing = readPendingObjectsLocked(file)
      existing.add(command)
      val pruned = prunePending(existing)
      writePendingObjectsLocked(file, pruned)
    }
  }

  fun takePendingCommandsJson(context: Context): String {
    val directory = pendingFilePath(context).parentFile
    // The common case (JS polls on every resume) has no queue file at all:
    // skip mkdirs() and the lock instead of touching the filesystem.
    val hasLeftover =
      directory?.listFiles { file -> file.name.startsWith("draining-") }?.isNotEmpty() == true
    if (!pendingFilePath(context).exists() && !hasLeftover) return "[]"
    synchronized(lock) {
      val rawItems = mutableListOf<JSONObject>()
      // Recover leftovers from a crash mid-drain before touching the live queue.
      directory
        ?.listFiles { file -> file.name.startsWith("draining-") }
        ?.sortedBy { it.name }
        ?.forEach { leftover ->
          rawItems.addAll(readPendingObjectsLocked(leftover))
          runCatching { leftover.delete() }
        }
      val file = pendingFilePath(context)
      if (file.isFile) {
        val draining = File(directory, "draining-${System.currentTimeMillis()}.jsonl")
        if (file.renameTo(draining)) {
          rawItems.addAll(readPendingObjectsLocked(draining))
          runCatching { draining.delete() }
        } else {
          rawItems.addAll(readPendingObjectsLocked(file))
          runCatching { file.delete() }
        }
      }
      val items = prunePending(rawItems)
      val array = JSONArray()
      for (item in items) array.put(item)
      return array.toString()
    }
  }

  fun clearPendingCommands(context: Context) {
    synchronized(lock) {
      val file = pendingFile(context)
      if (file.exists()) file.delete()
    }
  }

  /**
   * Reads the latest JS snapshot and applies an optimistic delta for any
   * commands still waiting in `pending.jsonl`, so consecutive queries stay
   * coherent even before the app opens and drains the queue.
   */
  fun readSnapshotWithPendingAdjustments(context: Context): AssistantSnapshotData? {
    val raw = readRawSnapshotJson(context) ?: return null
    val pending =
      synchronized(lock) {
        prunePending(readPendingObjectsLocked(pendingFile(context)))
      }

    return try {
      val root = JSONObject(raw)
      val pocketsObj = root.getJSONObject("pockets")
      var operating = pocketsObj.optLong("operatingBalance", 0L)
      var remunerated = pocketsObj.optLong("remuneratedBalance", 0L)

      val monthObj = root.getJSONObject("currentMonth")
      val monthISO = monthObj.optString("monthISO", LocalDate.now().toString().take(7))
      var paidIncome = monthObj.optLong("paidIncome", 0L)
      var paidExpense = monthObj.optLong("paidExpense", 0L)
      val committedIncomePending = monthObj.optLong("committedIncomePending", 0L)
      val committedExpensePending = monthObj.optLong("committedExpensePending", 0L)

      val debts = mutableListOf<AssistantDebtData>()
      val debtsArray = root.optJSONArray("debts")
      if (debtsArray != null) {
        for (i in 0 until debtsArray.length()) {
          val d = debtsArray.getJSONObject(i)
          debts.add(
            AssistantDebtData(
              id = d.optString("id"),
              name = d.optString("name"),
              kind = d.optString("kind", "loan"),
              balance = d.optLong("balance", 0L),
              monthlyPayment = d.optLong("monthlyPayment", 0L),
              paymentDay = d.optInt("paymentDay", 1),
            ),
          )
        }
      }

      for (cmd in pending) {
        when (cmd.optString("type")) {
          "register_movement" -> {
            val amount = cmd.optLong("amount", 0L)
            if (amount <= 0L) continue
            val isIncome = cmd.optString("kind") == "income"
            val affectBalance = cmd.optBoolean("affectBalance", true)
            val dateISO = cmd.optString("dateISO", "")
            if (affectBalance) {
              val delta = if (isIncome) amount else -amount
              if (cmd.optString("pocketId") == "remunerated") remunerated += delta
              else operating += delta
            }
            if (dateISO.startsWith(monthISO)) {
              if (isIncome) paidIncome += amount else paidExpense += amount
            }
          }
          "register_debt_payment" -> {
            val deduct = cmd.optBoolean("deductFromOperating", true)
            val explicitAmount = cmd.optLong("amount", 0L)
            val matchedDebt = findDebtMatch(debts, cmd.optString("debtId", ""), cmd.optString("debtName", ""))
            val effectiveAmount = if (explicitAmount > 0L) explicitAmount else (matchedDebt?.monthlyPayment ?: 0L)
            if (effectiveAmount > 0L) {
              if (deduct) operating -= effectiveAmount
              val dateISO = cmd.optString("dateISO", "")
              if (dateISO.startsWith(monthISO)) paidExpense += effectiveAmount
            }
          }
        }
      }

      val breachObj = root.optJSONObject("floorBreach")
      val floorBreach =
        if (breachObj != null) {
          AssistantFloorBreachData(
            dateISO = breachObj.optString("dateISO"),
            projectedBalance = breachObj.optLong("projectedBalance", 0L),
            deficit = breachObj.optLong("deficit", 0L),
          )
        } else null

      val categories = mutableListOf<String>()
      val catArray = root.optJSONArray("categories")
      if (catArray != null) {
        for (i in 0 until catArray.length()) {
          val value = catArray.optString(i)
          if (value.isNotBlank()) categories.add(value)
        }
      }

      val upcomingItems = mutableListOf<AssistantUpcomingItemData>()
      val upArray = root.optJSONArray("upcomingItems")
      if (upArray != null) {
        for (i in 0 until upArray.length()) {
          val u = upArray.getJSONObject(i)
          upcomingItems.add(
            AssistantUpcomingItemData(
              key = u.optString("key"),
              title = u.optString("title"),
              kind = u.optString("kind", "expense"),
              source = u.optString("source", "rule"),
              amount = u.optLong("amount", 0L),
              scheduledDateISO = u.optString("scheduledDateISO"),
              category = u.optString("category", "Otros"),
              overdue = u.optBoolean("overdue", false),
            ),
          )
        }
      }

      AssistantSnapshotData(
        generatedAtISO = root.optString("generatedAtISO"),
        todayISO = root.optString("todayISO", LocalDate.now().toString()),
        operatingBalance = operating,
        remuneratedBalance = remunerated,
        totalBalance = operating + remunerated,
        liquidityFloor = root.optLong("liquidityFloor", 0L),
        floorBreach = floorBreach,
        monthISO = monthISO,
        paidIncome = paidIncome,
        paidExpense = paidExpense,
        committedIncomePending = committedIncomePending,
        committedExpensePending = committedExpensePending,
        categories = categories,
        debts = debts,
        upcomingItems = upcomingItems,
        pendingCommandsCount = pending.size,
      )
    } catch (_: Exception) {
      null
    }
  }

  fun findDebtMatch(
    debts: List<AssistantDebtData>,
    debtId: String?,
    debtName: String?,
  ): AssistantDebtData? {
    if (!debtId.isNullOrBlank()) {
      debts.firstOrNull { it.id == debtId.trim() }?.let { return it }
    }
    val query = debtName?.trim()?.lowercase().orEmpty()
    if (query.isEmpty()) return null
    debts.firstOrNull { it.name.trim().lowercase() == query }?.let { return it }
    val partials =
      debts.filter {
        val candidate = it.name.trim().lowercase()
        candidate.contains(query) || query.contains(candidate)
      }
    return if (partials.size == 1) partials.first() else null
  }

  private fun normalizeDateISO(dateISO: String?): String {
    val trimmed = dateISO?.trim().orEmpty()
    if (trimmed.matches(Regex("^\\d{4}-\\d{2}-\\d{2}$"))) return trimmed
    return LocalDate.now().toString()
  }

  private fun readPendingObjectsLocked(file: File): MutableList<JSONObject> {
    if (!file.exists()) return mutableListOf()
    val result = mutableListOf<JSONObject>()
    try {
      file.forEachLine(Charsets.UTF_8) { line ->
        if (line.isBlank()) return@forEachLine
        runCatching { JSONObject(line) }.getOrNull()?.let { result.add(it) }
      }
    } catch (_: Exception) {
      // Ignore partial/corrupted reads.
    }
    return result
  }

  private fun prunePending(items: List<JSONObject>): List<JSONObject> {
    val cutoff = System.currentTimeMillis() - MAX_PENDING_AGE_MILLIS
    val filtered =
      items.filter { obj ->
        val created = obj.optString("createdAtISO", "")
        val epoch = runCatching { Instant.parse(created).toEpochMilli() }.getOrNull()
        epoch == null || epoch >= cutoff
      }
    return if (filtered.size > MAX_PENDING_COMMANDS) {
      filtered.takeLast(MAX_PENDING_COMMANDS)
    } else {
      filtered
    }
  }

  private fun writePendingObjectsLocked(file: File, items: List<JSONObject>) {
    val directory = file.parentFile ?: return
    if (!directory.isDirectory && !directory.mkdirs()) return
    val text = items.joinToString(separator = "\n") { it.toString() }
    val content = if (text.isEmpty()) "" else "$text\n"
    val temporary = File(directory, "${file.name}.tmp")
    try {
      temporary.writeText(content, Charsets.UTF_8)
      if (!temporary.renameTo(file)) {
        file.delete()
        if (!temporary.renameTo(file)) {
          file.writeText(content, Charsets.UTF_8)
        }
      }
    } finally {
      if (temporary.exists()) runCatching { temporary.delete() }
    }
  }
}
