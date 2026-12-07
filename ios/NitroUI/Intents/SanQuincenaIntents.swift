import AppIntents
import Foundation
import SystemAssistant

@available(iOS 16.0, *)
struct RegistrarMovimientoIntent: AppIntent {
  static var title: LocalizedStringResource = "Registrar movimiento"
  static var description = IntentDescription(
    "Anota un gasto o ingreso en SanQuincena y descuenta o suma del bolsillo elegido."
  )
  static var openAppWhenRun: Bool = false
  static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

  @Parameter(title: "Tipo", default: .expense)
  var kind: MovementKindAppEnum

  @Parameter(title: "Monto en pesos (COP)")
  var amountPesos: Int

  @Parameter(title: "Descripción o comercio")
  var title: String

  @Parameter(title: "Categoría")
  var category: CategoryAppEntity?

  @Parameter(title: "Bolsillo", default: .operating)
  var pocket: PocketAppEnum

  @Parameter(title: "Afectar saldo", default: true)
  var affectBalance: Bool

  static var parameterSummary: some ParameterSummary {
    Summary("Registrar \(\.$kind) de \(\.$amountPesos) en \(\.$title)") {
      \.$category
      \.$pocket
      \.$affectBalance
    }
  }

  func perform() async throws -> some IntentResult & ProvidesDialog {
    guard amountPesos > 0 else {
      return .result(dialog: "El monto debe ser mayor a cero pesos.")
    }
    let resolvedCategory = category?.name ?? (kind == .income ? "Ingresos" : "Otros")
    _ = SystemAssistantBridge.shared.enqueueRegisterMovement(
      kind: kind.rawValue,
      amountPesos: Int64(amountPesos),
      title: title,
      category: resolvedCategory,
      pocketId: pocket.rawValue,
      dateISO: nil,
      affectBalance: affectBalance
    )

    let label = kind == .income ? "Ingreso" : "Gasto"
    let formatted = formatCOP(Int64(amountPesos))
    if let snapshot = SystemAssistantBridge.shared.readSnapshotWithPendingAdjustments() {
      let pocketBalance = pocket == .remunerated ? snapshot.remuneratedBalance : snapshot.operatingBalance
      let pocketName = pocket == .remunerated ? "remunerado" : "operativo"
      return .result(
        dialog: "\(label) de \(formatted) en \(title) (\(resolvedCategory)) anotado. Saldo \(pocketName) estimado: \(formatCOP(pocketBalance))."
      )
    }
    return .result(dialog: "\(label) de \(formatted) en \(title) (\(resolvedCategory)) anotado en SanQuincena.")
  }
}

@available(iOS 16.0, *)
struct RegistrarPagoDeudaIntent: AppIntent {
  static var title: LocalizedStringResource = "Registrar pago de deuda o crédito"
  static var description = IntentDescription(
    "Registra el pago de una cuota o un abono extra a una tarjeta de crédito o préstamo en SanQuincena."
  )
  static var openAppWhenRun: Bool = false
  static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

  @Parameter(title: "Deuda o crédito")
  var debt: DebtAppEntity

  @Parameter(title: "Tipo de pago", default: .installment)
  var mode: DebtPaymentModeAppEnum

  @Parameter(title: "Monto en pesos (COP, opcional en cuota)")
  var amountPesos: Int?

  @Parameter(title: "Descontar del bolsillo operativo", default: true)
  var deductFromOperating: Bool

  static var parameterSummary: some ParameterSummary {
    Summary("Pagar \(\.$mode) de \(\.$debt)") {
      \.$amountPesos
      \.$deductFromOperating
    }
  }

  func perform() async throws -> some IntentResult & ProvidesDialog {
    if mode == .extra, (amountPesos ?? 0) <= 0 {
      return .result(dialog: "Para un abono extra debes indicar un monto mayor a cero pesos.")
    }
    let effectiveAmount: Int64? = (amountPesos ?? 0) > 0 ? Int64(amountPesos!) : nil
    _ = SystemAssistantBridge.shared.enqueueRegisterDebtPayment(
      debtId: debt.id,
      debtName: debt.name,
      mode: mode.rawValue,
      amountPesos: effectiveAmount,
      dateISO: nil,
      deductFromOperating: deductFromOperating
    )

    let shownAmount = effectiveAmount ?? debt.monthlyPayment
    let actionLabel = mode == .extra ? "Abono extra" : "Pago de cuota"
    return .result(
      dialog: "\(actionLabel) de \(formatCOP(shownAmount)) a \(debt.name) registrado en SanQuincena."
    )
  }
}

@available(iOS 16.0, *)
struct ConsultarResumenFinancieroIntent: AppIntent {
  static var title: LocalizedStringResource = "Consultar resumen financiero"
  static var description = IntentDescription(
    "Consulta tus saldos por bolsillo, gastos e ingresos del mes actual y alertas de piso de liquidez."
  )
  static var openAppWhenRun: Bool = false
  static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

  func perform() async throws -> some IntentResult & ProvidesDialog {
    guard let snapshot = SystemAssistantBridge.shared.readSnapshotWithPendingAdjustments() else {
      return .result(
        dialog: "Abre SanQuincena una vez para sincronizar tu resumen financiero."
      )
    }

    var parts: [String] = [
      "Saldo total \(formatCOP(snapshot.totalBalance)) (operativo \(formatCOP(snapshot.operatingBalance)), remunerado \(formatCOP(snapshot.remuneratedBalance))).",
      "En \(snapshot.monthISO) llevas \(formatCOP(snapshot.paidExpense)) pagados en gastos y \(formatCOP(snapshot.paidIncome)) en ingresos, con \(formatCOP(snapshot.committedExpensePending)) pendientes por pagar.",
    ]
    if let breach = snapshot.floorBreach {
      parts.append(
        "Alerta: tu proyección cae por debajo del piso el \(breach.dateISO) con un déficit de \(formatCOP(breach.deficit))."
      )
    }
    return .result(dialog: IntentDialog(stringLiteral: parts.joined(separator: " ")))
  }
}

@available(iOS 16.0, *)
struct ConsultarProximosPagosIntent: AppIntent {
  static var title: LocalizedStringResource = "Consultar próximos pagos"
  static var description = IntentDescription(
    "Lista los próximos gastos, cuotas o cobros pendientes en SanQuincena."
  )
  static var openAppWhenRun: Bool = false
  static var authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication

  @Parameter(title: "Días hacia adelante", default: 15)
  var daysAhead: Int

  func perform() async throws -> some IntentResult & ProvidesDialog {
    guard let snapshot = SystemAssistantBridge.shared.readSnapshotWithPendingAdjustments() else {
      return .result(
        dialog: "Abre SanQuincena una vez para sincronizar tus próximos pagos."
      )
    }

    let clampedDays = max(1, min(daysAhead, 90))
    let cutoffDate = Calendar.current.date(byAdding: .day, value: clampedDays, to: Date()) ?? Date()
    let formatter = DateFormatter()
    formatter.calendar = Calendar(identifier: .gregorian)
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.dateFormat = "yyyy-MM-dd"
    let cutoffISO = formatter.string(from: cutoffDate)

    let matching = snapshot.upcomingItems
      .filter { $0.kind == "expense" && $0.scheduledDateISO <= cutoffISO }
      .prefix(5)

    guard !matching.isEmpty else {
      return .result(dialog: "No tienes pagos pendientes en los próximos \(clampedDays) días.")
    }

    let summary = matching
      .map { item in
        let prefix = item.overdue ? "Atrasado: " : ""
        return "\(prefix)\(item.title) por \(formatCOP(item.amount)) el \(item.scheduledDateISO)"
      }
      .joined(separator: "; ")
    return .result(dialog: IntentDialog(stringLiteral: "Próximos pagos: \(summary)."))
  }
}

@available(iOS 16.0, *)
struct SanQuincenaShortcutsProvider: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: RegistrarMovimientoIntent(),
      phrases: [
        "Anota un gasto en \(.applicationName)",
        "Registra un movimiento en \(.applicationName)",
      ],
      shortTitle: "Registrar movimiento",
      systemImageName: "plus.circle.fill"
    )
    AppShortcut(
      intent: RegistrarPagoDeudaIntent(),
      phrases: [
        "Registra un pago de deuda en \(.applicationName)",
        "Paga una cuota en \(.applicationName)",
      ],
      shortTitle: "Pagar deuda",
      systemImageName: "creditcard.fill"
    )
    AppShortcut(
      intent: ConsultarResumenFinancieroIntent(),
      phrases: [
        "Consulta mi presupuesto en \(.applicationName)",
        "Cuál es mi saldo en \(.applicationName)",
      ],
      shortTitle: "Resumen financiero",
      systemImageName: "chart.line.uptrend.xyaxis"
    )
    AppShortcut(
      intent: ConsultarProximosPagosIntent(),
      phrases: [
        "Qué pagos tengo próximos en \(.applicationName)",
        "Próximos pagos en \(.applicationName)",
      ],
      shortTitle: "Próximos pagos",
      systemImageName: "calendar.badge.clock"
    )
  }
}
