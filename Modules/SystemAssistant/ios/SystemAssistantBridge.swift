public import Foundation
internal import NitroModules

public struct AssistantFloorBreachDTO: Sendable {
  public let dateISO: String
  public let projectedBalance: Int64
  public let deficit: Int64
}

public struct AssistantDebtDTO: Sendable {
  public let id: String
  public let name: String
  public let kind: String
  public let balance: Int64
  public let monthlyPayment: Int64
  public let paymentDay: Int
}

public struct AssistantUpcomingItemDTO: Sendable {
  public let key: String
  public let title: String
  public let kind: String
  public let source: String
  public let amount: Int64
  public let scheduledDateISO: String
  public let category: String
  public let overdue: Bool
}

public struct AssistantSnapshotDTO: Sendable {
  public let generatedAtISO: String
  public let todayISO: String
  public let operatingBalance: Int64
  public let remuneratedBalance: Int64
  public let totalBalance: Int64
  public let liquidityFloor: Int64
  public let floorBreach: AssistantFloorBreachDTO?
  public let monthISO: String
  public let paidIncome: Int64
  public let paidExpense: Int64
  public let committedIncomePending: Int64
  public let committedExpensePending: Int64
  public let categories: [String]
  public let debts: [AssistantDebtDTO]
  public let upcomingItems: [AssistantUpcomingItemDTO]
  public let pendingCommandsCount: Int
}

/// Shared native bridge between JS (`HybridSystemAssistant`) and iOS App Intents.
public final class SystemAssistantBridge {
  public static let shared = SystemAssistantBridge()

  private let snapshotKey = "sanquincena.assistant.snapshot"
  private let maxPendingCommands = 200
  private let maxPendingAgeSeconds: TimeInterval = 7 * 24 * 60 * 60
  private let lock = NSLock()
  private var enqueuedCallbacks: [any Callback<(), Void>] = []
  private var resumeCallbacks: [any Callback<(), Void>] = []

  private init() {}

  private func pendingFileURL() -> URL? {
    guard
      let base = FileManager.default.urls(
        for: .applicationSupportDirectory,
        in: .userDomainMask
      ).first
    else { return nil }
    let dir = base.appendingPathComponent("system-assistant", isDirectory: true)
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    return dir.appendingPathComponent("pending.jsonl", isDirectory: false)
  }

  public func publishSnapshotJson(_ snapshotJson: String) {
    UserDefaults.standard.set(snapshotJson, forKey: snapshotKey)
  }

  public func readRawSnapshotJson() -> String? {
    UserDefaults.standard.string(forKey: snapshotKey)
  }

  internal func addCommandsEnqueuedCallback(_ callback: any Callback<(), Void>) {
    lock.lock()
    enqueuedCallbacks.append(callback)
    lock.unlock()
  }

  internal func clearCommandsEnqueuedCallbacks() {
    lock.lock()
    enqueuedCallbacks.removeAll()
    lock.unlock()
  }

  internal func addResumeCallback(_ callback: any Callback<(), Void>) {
    lock.lock()
    resumeCallbacks.append(callback)
    lock.unlock()
  }

  internal func clearResumeCallbacks() {
    lock.lock()
    resumeCallbacks.removeAll()
    lock.unlock()
  }

  public func notifyMainAppResumed() {
    lock.lock()
    let callbacks = resumeCallbacks
    lock.unlock()
    DispatchQueue.main.async {
      for callback in callbacks {
        try? callback.callSync()
      }
    }
  }

  private func notifyCommandsEnqueued() {
    lock.lock()
    let callbacks = enqueuedCallbacks
    lock.unlock()
    DispatchQueue.main.async {
      for callback in callbacks {
        try? callback.callSync()
      }
    }
  }

  @discardableResult
  public func enqueueRegisterMovement(
    kind: String,
    amountPesos: Int64,
    title: String,
    category: String,
    pocketId: String,
    dateISO: String? = nil,
    affectBalance: Bool = true
  ) -> String {
    let id = "ai-\(UUID().uuidString)"
    let resolvedDate = normalizeDateISO(dateISO)
    let nowISO = ISO8601DateFormatter().string(from: Date())
    let trimmedTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
    let trimmedCategory = category.trimmingCharacters(in: .whitespacesAndNewlines)
    let payload: [String: Any] = [
      "version": 1,
      "id": id,
      "type": "register_movement",
      "createdAtISO": nowISO,
      "source": "ios_appintent",
      "kind": kind == "income" ? "income" : "expense",
      "amount": amountPesos,
      "title": trimmedTitle.isEmpty ? (kind == "income" ? "Ingreso" : "Gasto") : trimmedTitle,
      "category": trimmedCategory.isEmpty ? (kind == "income" ? "Ingresos" : "Otros") : trimmedCategory,
      "pocketId": pocketId == "remunerated" ? "remunerated" : "operating",
      "dateISO": resolvedDate,
      "affectBalance": affectBalance,
    ]
    appendCommand(payload)
    notifyCommandsEnqueued()
    return id
  }

  @discardableResult
  public func enqueueRegisterDebtPayment(
    debtId: String?,
    debtName: String?,
    mode: String,
    amountPesos: Int64?,
    dateISO: String? = nil,
    deductFromOperating: Bool = true
  ) -> String {
    let id = "ai-\(UUID().uuidString)"
    let resolvedDate = normalizeDateISO(dateISO)
    let nowISO = ISO8601DateFormatter().string(from: Date())
    var payload: [String: Any] = [
      "version": 1,
      "id": id,
      "type": "register_debt_payment",
      "createdAtISO": nowISO,
      "source": "ios_appintent",
      "mode": mode == "extra" ? "extra" : "installment",
      "dateISO": resolvedDate,
      "deductFromOperating": deductFromOperating,
    ]
    if let debtId = debtId?.trimmingCharacters(in: .whitespacesAndNewlines), !debtId.isEmpty {
      payload["debtId"] = debtId
    }
    if let debtName = debtName?.trimmingCharacters(in: .whitespacesAndNewlines), !debtName.isEmpty {
      payload["debtName"] = debtName
    }
    if let amountPesos, amountPesos > 0 {
      payload["amount"] = amountPesos
    }
    appendCommand(payload)
    notifyCommandsEnqueued()
    return id
  }

  public func takePendingCommandsJson() -> String {
    lock.lock()
    defer { lock.unlock() }
    let items = prunePending(readPendingLocked())
    if let url = pendingFileURL() {
      try? FileManager.default.removeItem(at: url)
    }
    guard let data = try? JSONSerialization.data(withJSONObject: items),
      let json = String(data: data, encoding: .utf8)
    else { return "[]" }
    return json
  }

  public func clearPendingCommands() {
    lock.lock()
    defer { lock.unlock() }
    if let url = pendingFileURL() {
      try? FileManager.default.removeItem(at: url)
    }
  }

  public func readSnapshotWithPendingAdjustments() -> AssistantSnapshotDTO? {
    guard let raw = readRawSnapshotJson(),
      let data = raw.data(using: .utf8),
      let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
      let pockets = root["pockets"] as? [String: Any],
      let month = root["currentMonth"] as? [String: Any]
    else { return nil }

    lock.lock()
    let pending = prunePending(readPendingLocked())
    lock.unlock()

    var operating = int64Value(pockets["operatingBalance"])
    var remunerated = int64Value(pockets["remuneratedBalance"])
    let todayISO = (root["todayISO"] as? String) ?? todayString()
    let monthISO = (month["monthISO"] as? String) ?? String(todayISO.prefix(7))
    var paidIncome = int64Value(month["paidIncome"])
    var paidExpense = int64Value(month["paidExpense"])
    let committedIncomePending = int64Value(month["committedIncomePending"])
    let committedExpensePending = int64Value(month["committedExpensePending"])

    let debtsArray = (root["debts"] as? [[String: Any]]) ?? []
    let debts: [AssistantDebtDTO] = debtsArray.map { d in
      AssistantDebtDTO(
        id: (d["id"] as? String) ?? "",
        name: (d["name"] as? String) ?? "Deuda",
        kind: (d["kind"] as? String) ?? "loan",
        balance: int64Value(d["balance"]),
        monthlyPayment: int64Value(d["monthlyPayment"]),
        paymentDay: (d["paymentDay"] as? Int) ?? 1
      )
    }

    for cmd in pending {
      let type = (cmd["type"] as? String) ?? ""
      if type == "register_movement" {
        let amount = int64Value(cmd["amount"])
        if amount <= 0 { continue }
        let isIncome = (cmd["kind"] as? String) == "income"
        let affectBalance = (cmd["affectBalance"] as? Bool) ?? true
        let dateISO = (cmd["dateISO"] as? String) ?? ""
        if affectBalance {
          let delta = isIncome ? amount : -amount
          if (cmd["pocketId"] as? String) == "remunerated" {
            remunerated += delta
          } else {
            operating += delta
          }
        }
        if dateISO.hasPrefix(monthISO) {
          if isIncome { paidIncome += amount } else { paidExpense += amount }
        }
      } else if type == "register_debt_payment" {
        let deduct = (cmd["deductFromOperating"] as? Bool) ?? true
        let explicitAmount = int64Value(cmd["amount"])
        let matched = findDebtMatch(
          debts: debts,
          debtId: cmd["debtId"] as? String,
          debtName: cmd["debtName"] as? String
        )
        let effectiveAmount = explicitAmount > 0 ? explicitAmount : (matched?.monthlyPayment ?? 0)
        if effectiveAmount > 0 {
          if deduct { operating -= effectiveAmount }
          let dateISO = (cmd["dateISO"] as? String) ?? ""
          if dateISO.hasPrefix(monthISO) { paidExpense += effectiveAmount }
        }
      }
    }

    var breach: AssistantFloorBreachDTO? = nil
    if let breachObj = root["floorBreach"] as? [String: Any] {
      breach = AssistantFloorBreachDTO(
        dateISO: (breachObj["dateISO"] as? String) ?? "",
        projectedBalance: int64Value(breachObj["projectedBalance"]),
        deficit: int64Value(breachObj["deficit"])
      )
    }

    let categories = (root["categories"] as? [String]) ?? []
    let upcomingArray = (root["upcomingItems"] as? [[String: Any]]) ?? []
    let upcomingItems: [AssistantUpcomingItemDTO] = upcomingArray.map { u in
      AssistantUpcomingItemDTO(
        key: (u["key"] as? String) ?? "",
        title: (u["title"] as? String) ?? "Movimiento",
        kind: (u["kind"] as? String) ?? "expense",
        source: (u["source"] as? String) ?? "rule",
        amount: int64Value(u["amount"]),
        scheduledDateISO: (u["scheduledDateISO"] as? String) ?? "",
        category: (u["category"] as? String) ?? "Otros",
        overdue: (u["overdue"] as? Bool) ?? false
      )
    }

    return AssistantSnapshotDTO(
      generatedAtISO: (root["generatedAtISO"] as? String) ?? "",
      todayISO: todayISO,
      operatingBalance: operating,
      remuneratedBalance: remunerated,
      totalBalance: operating + remunerated,
      liquidityFloor: int64Value(root["liquidityFloor"]),
      floorBreach: breach,
      monthISO: monthISO,
      paidIncome: paidIncome,
      paidExpense: paidExpense,
      committedIncomePending: committedIncomePending,
      committedExpensePending: committedExpensePending,
      categories: categories,
      debts: debts,
      upcomingItems: upcomingItems,
      pendingCommandsCount: pending.count
    )
  }

  public func findDebtMatch(
    debts: [AssistantDebtDTO],
    debtId: String?,
    debtName: String?
  ) -> AssistantDebtDTO? {
    if let id = debtId?.trimmingCharacters(in: .whitespacesAndNewlines), !id.isEmpty {
      if let match = debts.first(where: { $0.id == id }) { return match }
    }
    guard let rawName = debtName?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased(),
      !rawName.isEmpty
    else { return nil }
    if let exact = debts.first(where: { $0.name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() == rawName }) {
      return exact
    }
    let partials = debts.filter {
      let candidate = $0.name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
      return candidate.contains(rawName) || rawName.contains(candidate)
    }
    return partials.count == 1 ? partials.first : nil
  }

  private func appendCommand(_ command: [String: Any]) {
    lock.lock()
    defer { lock.unlock() }
    var items = readPendingLocked()
    items.append(command)
    writePendingLocked(prunePending(items))
  }

  private func readPendingLocked() -> [[String: Any]] {
    guard let url = pendingFileURL(),
      let content = try? String(contentsOf: url, encoding: .utf8)
    else { return [] }
    var result: [[String: Any]] = []
    for line in content.split(separator: "\n") {
      guard let data = line.data(using: .utf8),
        let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
      else { continue }
      result.append(obj)
    }
    return result
  }

  private func prunePending(_ items: [[String: Any]]) -> [[String: Any]] {
    let cutoff = Date().addingTimeInterval(-maxPendingAgeSeconds)
    let formatter = ISO8601DateFormatter()
    let filtered = items.filter { item in
      guard let created = item["createdAtISO"] as? String,
        let date = formatter.date(from: created)
      else { return true }
      return date >= cutoff
    }
    if filtered.count > maxPendingCommands {
      return Array(filtered.suffix(maxPendingCommands))
    }
    return filtered
  }

  private func writePendingLocked(_ items: [[String: Any]]) {
    guard let url = pendingFileURL() else { return }
    let lines: [String] = items.compactMap { item in
      guard let data = try? JSONSerialization.data(withJSONObject: item),
        let text = String(data: data, encoding: .utf8)
      else { return nil }
      return text
    }
    let output = lines.isEmpty ? "" : lines.joined(separator: "\n") + "\n"
    try? output.write(to: url, atomically: true, encoding: .utf8)
  }

  private func normalizeDateISO(_ value: String?) -> String {
    if let trimmed = value?.trimmingCharacters(in: .whitespacesAndNewlines),
      trimmed.count == 10,
      trimmed.range(of: #"^\d{4}-\d{2}-\d{2}$"#, options: .regularExpression) != nil
    {
      return trimmed
    }
    return todayString()
  }

  private func todayString() -> String {
    let formatter = DateFormatter()
    formatter.calendar = Calendar(identifier: .gregorian)
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.dateFormat = "yyyy-MM-dd"
    return formatter.string(from: Date())
  }

  private func int64Value(_ value: Any?) -> Int64 {
    if let n = value as? NSNumber { return n.int64Value }
    if let i = value as? Int64 { return i }
    if let i = value as? Int { return Int64(i) }
    if let d = value as? Double { return Int64(d.rounded()) }
    return 0
  }
}
