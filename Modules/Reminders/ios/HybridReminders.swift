import Foundation
import NitroModules
import UserNotifications

final class ReminderCenter: NSObject, UNUserNotificationCenterDelegate {
  static let shared = ReminderCenter()
  private let center = UNUserNotificationCenter.current()
  private let identifierPrefix = "sanquincena.reminder."
  private var installed = false
  private(set) var authorized = false
  private var pendingDeepLink: String?
  private var pendingAction: String?
  var onOpen: (() -> Void)?

  func installDelegate() {
    guard !installed else { return }
    installed = true
    center.delegate = self
    center.getNotificationSettings { [weak self] settings in
      self?.authorized =
        settings.authorizationStatus == .authorized ||
        settings.authorizationStatus == .provisional
    }
  }

  func requestPermission() {
    installDelegate()
    center.requestAuthorization(options: [.alert, .sound, .badge]) { [weak self] granted, _ in
      self?.authorized = granted
    }
  }

  func sync(_ planJson: String) {
    installDelegate()
    guard
      let data = planJson.data(using: .utf8),
      let items = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]]
    else { return }
    cancelAll()

    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.dateFormat = "yyyy-MM-dd"
    let calendar = Calendar.current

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
      content.userInfo = ["deepLink": item["deepLink"] as? String ?? "hoy"]
      let components = calendar.dateComponents(
        [.year, .month, .day, .hour, .minute],
        from: fireDate
      )
      let trigger = UNCalendarNotificationTrigger(dateMatching: components, repeats: false)
      let request = UNNotificationRequest(
        identifier: identifierPrefix + id,
        content: content,
        trigger: trigger
      )
      center.add(request)
    }
  }

  func cancelAll() {
    center.getPendingNotificationRequests { [weak self] requests in
      guard let self else { return }
      let ids = requests.map(\.identifier).filter { $0.hasPrefix(self.identifierPrefix) }
      self.center.removePendingNotificationRequests(withIdentifiers: ids)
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
    if let link = response.notification.request.content.userInfo["deepLink"] as? String {
      pendingDeepLink = link
    }
    if let action = response.notification.request.content.userInfo["action"] as? String {
      pendingAction = action
    }
    onOpen?()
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

  func setOnReminderOpened(callback: @escaping () -> Void) {
    ReminderCenter.shared.onOpen = callback
  }

  func clearOnReminderOpened() {
    ReminderCenter.shared.onOpen = nil
  }
}