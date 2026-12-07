import AppIntents
import Foundation
import SystemAssistant

@available(iOS 16.0, *)
enum PocketAppEnum: String, AppEnum {
  case operating
  case remunerated

  static var typeDisplayRepresentation: TypeDisplayRepresentation = "Bolsillo"

  static var caseDisplayRepresentations: [PocketAppEnum: DisplayRepresentation] = [
    .operating: "Operativo",
    .remunerated: "Remunerado",
  ]
}

@available(iOS 16.0, *)
enum MovementKindAppEnum: String, AppEnum {
  case expense
  case income

  static var typeDisplayRepresentation: TypeDisplayRepresentation = "Tipo de movimiento"

  static var caseDisplayRepresentations: [MovementKindAppEnum: DisplayRepresentation] = [
    .expense: "Gasto",
    .income: "Ingreso",
  ]
}

@available(iOS 16.0, *)
enum DebtPaymentModeAppEnum: String, AppEnum {
  case installment
  case extra

  static var typeDisplayRepresentation: TypeDisplayRepresentation = "Tipo de pago de deuda"

  static var caseDisplayRepresentations: [DebtPaymentModeAppEnum: DisplayRepresentation] = [
    .installment: "Cuota",
    .extra: "Abono extra",
  ]
}

@available(iOS 16.0, *)
struct CategoryAppEntity: AppEntity {
  static var typeDisplayRepresentation: TypeDisplayRepresentation = "Categoría"
  static var defaultQuery = CategoryEntityQuery()

  var id: String
  var name: String

  var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(title: "\(name)")
  }
}

@available(iOS 16.0, *)
struct CategoryEntityQuery: EntityQuery, EntityStringQuery {
  private static let fallbackCategories = [
    "Comida",
    "Transporte",
    "Vivienda",
    "Servicios",
    "Ocio",
    "Salud",
    "Educacion",
    "Ingresos",
    "Otros",
  ]

  private func allEntities() -> [CategoryAppEntity] {
    let names = SystemAssistantBridge.shared.readSnapshotWithPendingAdjustments()?.categories
    let list = (names?.isEmpty == false) ? names! : Self.fallbackCategories
    return list.map { CategoryAppEntity(id: $0, name: $0) }
  }

  func entities(for identifiers: [String]) async throws -> [CategoryAppEntity] {
    let set = Set(identifiers.map { $0.lowercased() })
    return allEntities().filter { set.contains($0.id.lowercased()) }
  }

  func entities(matching string: String) async throws -> [CategoryAppEntity] {
    let query = string.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    guard !query.isEmpty else { return allEntities() }
    return allEntities().filter { $0.name.lowercased().contains(query) }
  }

  func suggestedEntities() async throws -> [CategoryAppEntity] {
    allEntities()
  }
}

@available(iOS 16.0, *)
struct DebtAppEntity: AppEntity {
  static var typeDisplayRepresentation: TypeDisplayRepresentation = "Deuda o crédito"
  static var defaultQuery = DebtEntityQuery()

  var id: String
  var name: String
  var balance: Int64
  var monthlyPayment: Int64

  var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(
      title: "\(name)",
      subtitle: "Saldo \(formatCOP(balance)) · Cuota \(formatCOP(monthlyPayment))"
    )
  }
}

@available(iOS 16.0, *)
struct DebtEntityQuery: EntityQuery, EntityStringQuery {
  private func allDebts() -> [DebtAppEntity] {
    let debts = SystemAssistantBridge.shared.readSnapshotWithPendingAdjustments()?.debts ?? []
    return debts.map {
      DebtAppEntity(id: $0.id, name: $0.name, balance: $0.balance, monthlyPayment: $0.monthlyPayment)
    }
  }

  func entities(for identifiers: [String]) async throws -> [DebtAppEntity] {
    let set = Set(identifiers)
    return allDebts().filter { set.contains($0.id) }
  }

  func entities(matching string: String) async throws -> [DebtAppEntity] {
    let query = string.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    guard !query.isEmpty else { return allDebts() }
    return allDebts().filter { $0.name.lowercased().contains(query) }
  }

  func suggestedEntities() async throws -> [DebtAppEntity] {
    allDebts()
  }
}

internal func formatCOP(_ amount: Int64) -> String {
  let formatter = NumberFormatter()
  formatter.numberStyle = .currency
  formatter.currencyCode = "COP"
  formatter.currencySymbol = "$"
  formatter.maximumFractionDigits = 0
  formatter.locale = Locale(identifier: "es_CO")
  return formatter.string(from: NSNumber(value: amount)) ?? "$\(amount)"
}
