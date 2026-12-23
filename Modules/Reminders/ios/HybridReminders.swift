import Foundation
import NitroModules
import UserNotifications

final class ReminderCenter: NSObject, UNUserNotificationCenterDelegate {
  static let shared = ReminderCenter()
  private let center = UNUserNotificationCenter.current()
  private let identifierPrefix = "sanquincena.reminder."
  private static let categoryPayment = "sanquincena.payment"
  private static let categoryGeneric = "sanquincena.generic"
  private static let categoryGenericHoy = "sanquincena.generic.hoy"
  private static let categoryGenericDeudas = "sanquincena.generic.deudas"
  private static let actionMarkPaid = "sanquincena.mark_paid"
  private static let actionViewPlan = "sanquincena.view_plan"
  private var installed = false
  private(set) var authorized = false
  private var pendingDeepLink: String?
  private var pendingAction: String?
  var onOpen: (any Callback<(), Void>)?

  // Every sync()/cancelAll() takes a new generation. getPendingNotificationRequests
  // callbacks from an older generation are stale (a newer sync/cancelAll already
  // superseded them) and must not remove or add requests. The lock makes the
  // generation check + remove/add sequence atomic against a newer generation
  // being taken while an older callback runs.
  private let syncStateLock = NSLock()
  private var syncGeneration = 0

  private func nextSyncGeneration() -> Int {
    syncStateLock.lock()
    defer { syncStateLock.unlock() }
    syncGeneration += 1
    return syncGeneration
  }

  func installDelegate() {
    guard !installed else { return }
    installed = true
    center.delegate = self
    registerCategories()
    center.getNotificationSettings { [weak self] settings in
      self?.authorized =
        settings.authorizationStatus == .authorized ||
        settings.authorizationStatus == .provisional
    }
  }

  /// Notification actions mirror Android: "Marcar pagado" only when the plan
  /// item carries a mark_paid action; every reminder gets "Ver plan".
  private func registerCategories() {
    let markPaid = UNNotificationAction(
      identifier: Self.actionMarkPaid,
      title: "Marcar pagado",
      options: [.foreground]
    )
    let viewPlan = UNNotificationAction(
      identifier: Self.actionViewPlan,
      title: "Ver plan",
      options: [.foreground]
    )
    let viewHoy = UNNotificationAction(
      identifier: Self.actionViewPlan,
      title: "Ver hoy",
      options: [.foreground]
    )
    let viewDeudas = UNNotificationAction(
      identifier: Self.actionViewPlan,
      title: "Ver deuda",
      options: [.foreground]
    )
    let payment = UNNotificationCategory(
      identifier: Self.categoryPayment,
      actions: [markPaid, viewPlan],
      intentIdentifiers: [],
      options: []
    )
    let generic = UNNotificationCategory(
      identifier: Self.categoryGeneric,
      actions: [viewPlan],
      intentIdentifiers: [],
      options: []
    )
    let genericHoy = UNNotificationCategory(
      identifier: Self.categoryGenericHoy,
      actions: [viewHoy],
      intentIdentifiers: [],
      options: []
    )
    let genericDeudas = UNNotificationCategory(
      identifier: Self.categoryGenericDeudas,
      actions: [viewDeudas],
      intentIdentifiers: [],
      options: []
    )
    center.setNotificationCategories([payment, generic, genericHoy, genericDeudas])
  }

  func requestPermission() {
    installDelegate()
    center.requestAuthorization(options: [.alert, .sound, .badge]) { [weak self] granted, _ in
      self?.authorized = granted
    }
  }

  func sync(_ planJson: String) {
    let generation = nextSyncGeneration()
    installDelegate()
    guard
      let data = planJson.data(using: .utf8),
      let items = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]]
    else { return }

    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.dateFormat = "yyyy-MM-dd"
    let calendar = Calendar.current

    var requests: [UNNotificationRequest] = []
    for item in items {
      guard
        let id = item["id"] as? String, !id.isEmpty,
        let dateISO = item["dateISO"] as? String,
        let date = formatter.date(from: dateISO),
        let fireDate = calendar.date(bySettingHour: 9, minute: 0, second: 0, of: date),
        fireDate > Date()
      else { continue }

      let content = UNMutableNotificationContent()
      content.title = item["title"] as? String ?? "SanQuincena"
      content.body = item["body"] as? String ?? ""
      content.sound = .default
      let actionObject = item["action"] as? [String: Any]
      let actionJson: String = {
        guard let actionObject,
          let data = try? JSONSerialization.data(withJSONObject: actionObject),
          let text = String(data: data, encoding: .utf8)
        else { return "" }
        return text
      }()
      let deepLink = item["deepLink"] as? String ?? "hoy"
      if actionObject != nil {
        content.categoryIdentifier = Self.categoryPayment
      } else if deepLink == "deudas" {
        content.categoryIdentifier = Self.categoryGenericDeudas
      } else if deepLink == "hoy" {
        content.categoryIdentifier = Self.categoryGenericHoy
      } else {
        content.categoryIdentifier = Self.categoryGeneric
      }
      content.userInfo = [
        "deepLink": item["deepLink"] as? String ?? "hoy",
        "action": actionJson,
      ]
      let components = calendar.dateComponents(
        [.year, .month, .day, .hour, .minute],
        from: fireDate
      )
      let trigger = UNCalendarNotificationTrigger(dateMatching: components, repeats: false)
      requests.append(
        UNNotificationRequest(
          identifier: identifierPrefix + id,
          content: content,
          trigger: trigger
        )
      )
    }

    // Chain the adds after removing the pending reminders: cancelAll() is
    // asynchronous, so adding first races its removal and can delete the
    // requests that were just scheduled (same identifiers).
    center.getPendingNotificationRequests { [weak self] pending in
      guard let self else { return }
      self.syncStateLock.lock()
      guard generation == self.syncGeneration else {
        self.syncStateLock.unlock()
        return
      }
      let staleIds = pending.map(\.identifier).filter { $0.hasPrefix(self.identifierPrefix) }
      self.center.removePendingNotificationRequests(withIdentifiers: staleIds)
      for request in requests {
        self.center.add(request)
      }
      self.syncStateLock.unlock()
    }
  }

  func cancelAll() {
    let generation = nextSyncGeneration()
    center.getPendingNotificationRequests { [weak self] requests in
      guard let self else { return }
      self.syncStateLock.lock()
      guard generation == self.syncGeneration else {
        self.syncStateLock.unlock()
        return
      }
      let ids = requests.map(\.identifier).filter { $0.hasPrefix(self.identifierPrefix) }
      self.center.removePendingNotificationRequests(withIdentifiers: ids)
      self.syncStateLock.unlock()
    }
  }

  func takeOpenedDeepLink() -> String {
    let link = pendingDeepLink ?? ""
    pendingDeepLink = nil
    return link
  }

  func takeOpenedAction() -> String {
    let action = pendingAction ?? ""
    pendingAction = nil
    return action
  }

  func userNotificationCenter(
    _ center: UNUserNotificationCenter,
    didReceive response: UNNotificationResponse,
    withCompletionHandler completionHandler: @escaping () -> Void
  ) {
    let userInfo = response.notification.request.content.userInfo
    switch response.actionIdentifier {
    case UNNotificationDismissActionIdentifier:
      // The user discarded the notification: drop any queued payload and do
      // not wake JS, or it would navigate for a reminder already dismissed.
      pendingDeepLink = nil
      pendingAction = nil
      completionHandler()
      return
    case Self.actionMarkPaid:
      // Android's pay intent strips the deep link extra for the same reason:
      // JS consumes the action first and must not find a residual link later.
      pendingAction = userInfo["action"] as? String
      pendingDeepLink = nil
    default:
      // A plain tap or the view action routes by deep link only, like
      // Android's content intent: never leak a stale mark_paid payload.
      if let link = userInfo["deepLink"] as? String {
        pendingDeepLink = link
      }
      pendingAction = nil
    }
    if let onOpen {
      DispatchQueue.main.async {
        try? onOpen.callSync()
      }
    }
    completionHandler()
  }

  func userNotificationCenter(
    _ center: UNUserNotificationCenter,
    willPresent notification: UNNotification,
    withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
  ) {
    completionHandler([.banner, .sound])
  }
}

final class HybridReminders: HybridRemindersSpec {
  func isSupported() -> Bool { true }

  func hasPermission() -> Bool {
    ReminderCenter.shared.installDelegate()
    return ReminderCenter.shared.authorized
  }

  func requestPermission() {
    ReminderCenter.shared.requestPermission()
  }

  func openNotificationSettings() {
    guard let url = URL(string: UIApplication.openSettingsURLString) else { return }
    DispatchQueue.main.async {
      UIApplication.shared.open(url)
    }
  }

  func sync(planJson: String) {
    ReminderCenter.shared.sync(planJson)
  }

  func cancelAll() {
    ReminderCenter.shared.cancelAll()
  }

  func takeOpenedDeepLink() -> String {
    ReminderCenter.shared.takeOpenedDeepLink()
  }

  func takeOpenedAction() -> String {
    ReminderCenter.shared.takeOpenedAction()
  }

  func setOnReminderOpened(callback: any Callback<(), Void>) {
    ReminderCenter.shared.onOpen = callback
  }

  func clearOnReminderOpened() {
    ReminderCenter.shared.onOpen = nil
  }

  // Live Activities land with the widget extension target; until then iOS
  // reports unsupported and every live call is a no-op (Android pilots alone).
  func isLiveSupported() -> Bool { false }
  func canPostLiveUpdates() -> Bool { false }
  func openLiveUpdateSettings() {}
  func publishLive(stateJson: String) {}
  func clearLive() {}
}