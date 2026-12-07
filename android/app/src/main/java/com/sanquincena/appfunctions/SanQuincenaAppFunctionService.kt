package com.sanquincena.appfunctions

import android.app.KeyguardManager
import android.content.Context
import androidx.appfunctions.AppFunctionContext
import androidx.appfunctions.AppFunctionInvalidArgumentException
import androidx.appfunctions.AppFunctionPermissionRequiredException
import androidx.appfunctions.AppFunctionSerializable
import androidx.appfunctions.service.AppFunction
import com.margelo.nitro.app.systemassistant.SystemAssistantBridge
import java.time.LocalDate

/**
 * Resumen de una deuda o tarjeta de crédito activa en SanQuincena.
 */
@AppFunctionSerializable(isDescribedByKDoc = true)
data class DebtSummaryResponse(
  /** Identificador estable de la deuda en SanQuincena. */
  val id: String,
  /** Nombre de la deuda o tarjeta de crédito. */
  val name: String,
  /** Tipo de deuda: "credit_card" o "loan". */
  val kind: String,
  /** Saldo pendiente en pesos colombianos (COP). */
  val balancePesos: Long,
  /** Cuota mensual estimada en pesos colombianos (COP). */
  val monthlyPaymentPesos: Long,
  /** Día del mes en que vence el pago (1 a 31). */
  val paymentDay: Int,
)

/**
 * Resumen financiero actual de SanQuincena (saldos, mes en curso, alertas y deudas activas).
 */
@AppFunctionSerializable(isDescribedByKDoc = true)
data class FinancialSummaryResponse(
  /** Indica si ya existe un snapshot sincronizado desde SanQuincena. */
  val available: Boolean,
  /** Mensaje explicativo en español para el usuario. */
  val message: String,
  /** Saldo actual del bolsillo operativo en pesos colombianos (COP). */
  val operatingBalancePesos: Long,
  /** Saldo actual del bolsillo remunerado en pesos colombianos (COP). */
  val remuneratedBalancePesos: Long,
  /** Saldo total combinado en pesos colombianos (COP). */
  val totalBalancePesos: Long,
  /** Piso de liquidez configurado en pesos colombianos (COP). */
  val liquidityFloorPesos: Long,
  /** Fecha de la primera alerta de piso de liquidez (YYYY-MM-DD), o null si no hay alerta. */
  val floorBreachDateISO: String?,
  /** Déficit proyectado frente al piso en pesos colombianos (COP), o 0 si no hay alerta. */
  val floorBreachDeficitPesos: Long,
  /** Mes actual en formato YYYY-MM. */
  val monthISO: String,
  /** Total de ingresos ya pagados/recibidos en el mes actual (COP). */
  val paidIncomePesos: Long,
  /** Total de gastos ya pagados en el mes actual (COP). */
  val paidExpensePesos: Long,
  /** Ingresos comprometidos aún pendientes en el mes actual (COP). */
  val committedIncomePendingPesos: Long,
  /** Gastos comprometidos aún pendientes en el mes actual (COP). */
  val committedExpensePendingPesos: Long,
  /** Lista de categorías disponibles en SanQuincena. */
  val categories: List<String>,
  /** Lista de deudas o tarjetas activas con saldo pendiente. */
  val activeDebts: List<DebtSummaryResponse>,
)

/**
 * Un próximo pago o ingreso programado pendiente en SanQuincena.
 */
@AppFunctionSerializable(isDescribedByKDoc = true)
data class UpcomingPaymentItemResponse(
  /** Nombre o descripción del compromiso. */
  val title: String,
  /** Tipo: "expense" o "income". */
  val kind: String,
  /** Fuente del compromiso: "rule", "debt", "receivable" o "card_purchase". */
  val source: String,
  /** Monto en pesos colombianos (COP). */
  val amountPesos: Long,
  /** Fecha programada en formato YYYY-MM-DD. */
  val scheduledDateISO: String,
  /** Categoría asociada. */
  val category: String,
  /** True si la fecha programada ya pasó y sigue pendiente. */
  val overdue: Boolean,
)

/**
 * Lista de próximos pagos pendientes dentro de una ventana de días.
 */
@AppFunctionSerializable(isDescribedByKDoc = true)
data class UpcomingPaymentsResponse(
  /** Indica si ya existe un snapshot sincronizado desde SanQuincena. */
  val available: Boolean,
  /** Mensaje resumen en español para el usuario. */
  val message: String,
  /** Lista de compromisos pendientes dentro de la ventana consultada. */
  val items: List<UpcomingPaymentItemResponse>,
)

/**
 * Confirmación del registro encolado de un movimiento o pago de deuda.
 */
@AppFunctionSerializable(isDescribedByKDoc = true)
data class RegisterActionResponse(
  /** Identificador único de la orden registrada. */
  val commandId: String,
  /** Mensaje de confirmación en español para el usuario. */
  val message: String,
  /** Saldo estimado del bolsillo afectado tras este registro (COP), o null si no hay snapshot. */
  val estimatedPocketBalancePesos: Long?,
)

/**
 * Funciones Jetpack AppFunctions (Android 16+) expuestas por SanQuincena.
 *
 * Exige que el dispositivo esté desbloqueado para proteger la privacidad de los
 * datos financieros y delega en [SystemAssistantBridge] para leer el Read-Model
 * y encolar mutaciones que el dominio TypeScript ejecuta con todas sus reglas.
 */
class SanQuincenaAppFunctions {

  private fun requireUnlockedDevice(context: Context) {
    val keyguard = context.getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
    if (keyguard?.isDeviceLocked == true) {
      throw AppFunctionPermissionRequiredException(
        "Desbloquea el dispositivo para consultar o registrar datos en SanQuincena.",
      )
    }
  }

  /**
   * Registra un gasto o ingreso único en SanQuincena en pesos colombianos (COP).
   *
   * @param appFunctionContext Contexto de ejecución provisto por Android AppFunctions.
   * @param kind Tipo de movimiento: "expense" para gasto o "income" para ingreso.
   * @param amountPesos Monto entero positivo en pesos colombianos (COP), por ejemplo 25000.
   * @param title Descripción corta o nombre del comercio, por ejemplo "Almuerzo" o "Supermercado".
   * @param category Categoría del movimiento (por ejemplo "Comida", "Transporte", "Servicios", "Vivienda", "Ocio", "Salud", "Ingresos", "Otros").
   * @param pocketId Bolsillo afectado: "operating" (operativo, por defecto) o "remunerated" (remunerado).
   * @param dateISO Fecha opcional en formato YYYY-MM-DD. Si se omite o viene vacía se usa hoy.
   * @param affectBalance Si es true (por defecto), afecta el saldo del bolsillo elegido.
   */
  @AppFunction(isDescribedByKDoc = true)
  suspend fun registrarMovimiento(
    appFunctionContext: AppFunctionContext,
    kind: String,
    amountPesos: Long,
    title: String,
    category: String? = null,
    pocketId: String? = null,
    dateISO: String? = null,
    affectBalance: Boolean? = null,
  ): RegisterActionResponse {
    val context = appFunctionContext.context.applicationContext
    requireUnlockedDevice(context)
    if (amountPesos <= 0L) {
      throw AppFunctionInvalidArgumentException("El monto debe ser mayor a cero pesos.")
    }
    val normalizedKind = if (kind.trim().lowercase() == "income") "income" else "expense"
    val normalizedPocket =
      if (pocketId?.trim()?.lowercase() == "remunerated") "remunerated" else "operating"
    val normalizedCategory =
      category?.trim().orEmpty().ifEmpty { if (normalizedKind == "income") "Ingresos" else "Otros" }
    val normalizedTitle =
      title.trim().ifEmpty { if (normalizedKind == "income") "Ingreso" else "Gasto" }
    val shouldAffectBalance = affectBalance ?: true

    val commandId =
      SystemAssistantBridge.enqueueRegisterMovement(
        context = context,
        kind = normalizedKind,
        amountPesos = amountPesos,
        title = normalizedTitle,
        category = normalizedCategory,
        pocketId = normalizedPocket,
        dateISO = dateISO,
        affectBalance = shouldAffectBalance,
      )

    val snapshot = SystemAssistantBridge.readSnapshotWithPendingAdjustments(context)
    val estimatedBalance =
      snapshot?.let {
        if (normalizedPocket == "remunerated") it.remuneratedBalance else it.operatingBalance
      }
    val label = if (normalizedKind == "income") "Ingreso" else "Gasto"
    return RegisterActionResponse(
      commandId = commandId,
      message = "$label de $$amountPesos COP en $normalizedTitle ($normalizedCategory) registrado en SanQuincena.",
      estimatedPocketBalancePesos = estimatedBalance,
    )
  }

  /**
   * Registra el pago de una cuota o un abono extra a una tarjeta de crédito o préstamo en SanQuincena.
   *
   * @param appFunctionContext Contexto de ejecución provisto por Android AppFunctions.
   * @param debtName Nombre de la deuda o tarjeta de crédito (por ejemplo "Visa Bancolombia").
   * @param debtId Identificador opcional de la deuda si ya se conoce por consultarResumenFinanciero.
   * @param mode Modalidad del pago: "installment" para pagar la cuota mensual o "extra" para un abono extra a capital.
   * @param amountPesos Monto entero en pesos colombianos (COP). Obligatorio en "extra"; opcional en "installment" si coincide con la cuota.
   * @param dateISO Fecha opcional del pago en formato YYYY-MM-DD. Si se omite se usa hoy.
   * @param deductFromOperating Si es true (por defecto), descuenta el pago del bolsillo operativo.
   */
  @AppFunction(isDescribedByKDoc = true)
  suspend fun registrarPagoDeuda(
    appFunctionContext: AppFunctionContext,
    debtName: String? = null,
    debtId: String? = null,
    mode: String? = null,
    amountPesos: Long? = null,
    dateISO: String? = null,
    deductFromOperating: Boolean? = null,
  ): RegisterActionResponse {
    val context = appFunctionContext.context.applicationContext
    requireUnlockedDevice(context)
    if (debtId.isNullOrBlank() && debtName.isNullOrBlank()) {
      throw AppFunctionInvalidArgumentException("Debes indicar el nombre o identificador de la deuda.")
    }
    val normalizedMode = if (mode?.trim()?.lowercase() == "extra") "extra" else "installment"
    if (normalizedMode == "extra" && (amountPesos == null || amountPesos <= 0L)) {
      throw AppFunctionInvalidArgumentException("Para un abono extra debes indicar un monto mayor a cero pesos.")
    }

    val snapshotBefore = SystemAssistantBridge.readSnapshotWithPendingAdjustments(context)
    val matchedDebt =
      snapshotBefore?.let { SystemAssistantBridge.findDebtMatch(it.debts, debtId, debtName) }

    val commandId =
      SystemAssistantBridge.enqueueRegisterDebtPayment(
        context = context,
        debtId = matchedDebt?.id ?: debtId,
        debtName = matchedDebt?.name ?: debtName,
        mode = normalizedMode,
        amountPesos = amountPesos,
        dateISO = dateISO,
        deductFromOperating = deductFromOperating ?: true,
      )

    val snapshotAfter = SystemAssistantBridge.readSnapshotWithPendingAdjustments(context)
    val targetName = matchedDebt?.name ?: debtName?.trim().orEmpty().ifEmpty { "tu deuda" }
    val actionLabel = if (normalizedMode == "extra") "Abono extra" else "Pago de cuota"
    return RegisterActionResponse(
      commandId = commandId,
      message = "$actionLabel a $targetName registrado en SanQuincena.",
      estimatedPocketBalancePesos = snapshotAfter?.operatingBalance,
    )
  }

  /**
   * Consulta el resumen financiero actual en SanQuincena: saldos por bolsillo,
   * gastos e ingresos pagados y pendientes del mes actual, alertas de piso de liquidez
   * y lista de deudas activas.
   *
   * @param appFunctionContext Contexto de ejecución provisto por Android AppFunctions.
   */
  @AppFunction(isDescribedByKDoc = true)
  suspend fun consultarResumenFinanciero(
    appFunctionContext: AppFunctionContext,
  ): FinancialSummaryResponse {
    val context = appFunctionContext.context.applicationContext
    requireUnlockedDevice(context)
    val snapshot = SystemAssistantBridge.readSnapshotWithPendingAdjustments(context)
    if (snapshot == null) {
      return FinancialSummaryResponse(
        available = false,
        message = "Abre SanQuincena una vez para sincronizar tu resumen financiero.",
        operatingBalancePesos = 0L,
        remuneratedBalancePesos = 0L,
        totalBalancePesos = 0L,
        liquidityFloorPesos = 0L,
        floorBreachDateISO = null,
        floorBreachDeficitPesos = 0L,
        monthISO = LocalDate.now().toString().take(7),
        paidIncomePesos = 0L,
        paidExpensePesos = 0L,
        committedIncomePendingPesos = 0L,
        committedExpensePendingPesos = 0L,
        categories = emptyList(),
        activeDebts = emptyList(),
      )
    }

    val breach = snapshot.floorBreach
    return FinancialSummaryResponse(
      available = true,
      message = "Saldo total $${snapshot.totalBalance} COP (operativo $${snapshot.operatingBalance}, remunerado $${snapshot.remuneratedBalance}). En ${snapshot.monthISO} llevas $${snapshot.paidExpense} en gastos pagados y $${snapshot.committedExpensePending} pendientes.",
      operatingBalancePesos = snapshot.operatingBalance,
      remuneratedBalancePesos = snapshot.remuneratedBalance,
      totalBalancePesos = snapshot.totalBalance,
      liquidityFloorPesos = snapshot.liquidityFloor,
      floorBreachDateISO = breach?.dateISO,
      floorBreachDeficitPesos = breach?.deficit ?: 0L,
      monthISO = snapshot.monthISO,
      paidIncomePesos = snapshot.paidIncome,
      paidExpensePesos = snapshot.paidExpense,
      committedIncomePendingPesos = snapshot.committedIncomePending,
      committedExpensePendingPesos = snapshot.committedExpensePending,
      categories = snapshot.categories,
      activeDebts =
        snapshot.debts.map { d ->
          DebtSummaryResponse(
            id = d.id,
            name = d.name,
            kind = d.kind,
            balancePesos = d.balance,
            monthlyPaymentPesos = d.monthlyPayment,
            paymentDay = d.paymentDay,
          )
        },
    )
  }

  /**
   * Consulta los próximos pagos, cuotas de deuda o cobros pendientes en SanQuincena.
   *
   * @param appFunctionContext Contexto de ejecución provisto por Android AppFunctions.
   * @param daysAhead Ventana de días hacia adelante para filtrar compromisos (entre 1 y 90; por defecto 15).
   */
  @AppFunction(isDescribedByKDoc = true)
  suspend fun consultarProximosPagos(
    appFunctionContext: AppFunctionContext,
    daysAhead: Int? = null,
  ): UpcomingPaymentsResponse {
    val context = appFunctionContext.context.applicationContext
    requireUnlockedDevice(context)
    val snapshot = SystemAssistantBridge.readSnapshotWithPendingAdjustments(context)
    if (snapshot == null) {
      return UpcomingPaymentsResponse(
        available = false,
        message = "Abre SanQuincena una vez para sincronizar tus próximos pagos.",
        items = emptyList(),
      )
    }

    val clampedDays = (daysAhead ?: 15).coerceIn(1, 90)
    val cutoffISO = LocalDate.now().plusDays(clampedDays.toLong()).toString()
    val items =
      snapshot.upcomingItems
        .filter { it.scheduledDateISO <= cutoffISO }
        .map { item ->
          UpcomingPaymentItemResponse(
            title = item.title,
            kind = item.kind,
            source = item.source,
            amountPesos = item.amount,
            scheduledDateISO = item.scheduledDateISO,
            category = item.category,
            overdue = item.overdue,
          )
        }

    val message =
      if (items.isEmpty()) {
        "No tienes compromisos pendientes en los próximos $clampedDays días."
      } else {
        "Tienes ${items.size} compromisos pendientes en los próximos $clampedDays días."
      }

    return UpcomingPaymentsResponse(
      available = true,
      message = message,
      items = items,
    )
  }
}
