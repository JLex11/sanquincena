internal import Contacts
internal import NitroModules
import Foundation
import UIKit

final class HybridContactPicker: HybridContactPickerSpec, CNContactPickerDelegate {
  private var pendingPromise: Promise___ContactPicker__Variant_NullType_PickedContact_cxx?

  func pickContact() throws -> any Promise<Variant_NullType_PickedContact> {
    let promise = Promise___ContactPicker__Variant_NullType_PickedContact_cxx.pending()
    DispatchQueue.main.async { [weak self] in
      guard let self else {
        promise.resolve(result: .first(NullType()))
        return
      }
      if self.pendingPromise != nil {
        promise.resolve(result: .first(NullType()))
        return
      }
      guard let presenter = Self.topViewController() else {
        promise.reject(error: RuntimeError(message: "No hay una pantalla para mostrar el selector de contactos."))
        return
      }
      self.pendingPromise = promise
      let picker = CNContactPickerViewController()
      picker.delegate = self
      picker.displayedPropertyKeys = [CNContactPhoneNumbersKey]
      presenter.present(picker, animated: true)
    }
    return promise
  }

  func contactPickerDidCancel(_ picker: CNContactPickerViewController) {
    settle(with: .first(NullType()))
  }

  func contactPicker(
    _ picker: CNContactPickerViewController,
    didSelect contact: CNContact
  ) {
    settle(contact: contact, phone: contact.phoneNumbers.first?.value.stringValue)
  }

  // With displayedPropertyKeys set, picking a phone number arrives here
  // instead of didSelectContact: both paths must settle the promise.
  func contactPicker(
    _ picker: CNContactPickerViewController,
    didSelectContactProperty contactProperty: CNContactProperty
  ) {
    let phone = (contactProperty.value as? CNPhoneNumber)?.stringValue
    settle(contact: contactProperty.contact, phone: phone)
  }

  private func settle(contact: CNContact, phone: String?) {
    let name =
      CNContactFormatter.string(from: contact, options: .fullName)
      ?? "\(contact.givenName) \(contact.familyName)"
    let trimmedName = name.trimmingCharacters(in: .whitespacesAndNewlines)
    let phone = phone ?? ""
    if trimmedName.isEmpty || phone.isEmpty {
      settle(with: .first(NullType()))
    } else {
      settle(
        with: .second(PickedContact(displayName: trimmedName, phoneNumber: phone))
      )
    }
  }

  private func settle(with value: Variant_NullType_PickedContact) {
    let promise = pendingPromise
    pendingPromise = nil
    promise?.resolve(result: value)
  }

  private static func topViewController() -> UIViewController? {
    let window =
      UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .flatMap { $0.windows }
      .first(where: { $0.isKeyWindow })
      ?? UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .flatMap { $0.windows }
      .first
    var controller = window?.rootViewController
    while let presented = controller?.presentedViewController {
      controller = presented
    }
    return controller
  }
}