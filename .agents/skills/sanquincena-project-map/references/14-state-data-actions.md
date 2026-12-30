> Parte del mapa del proyecto SanQuincena (skill `sanquincena-project-map`). Índice: `../SKILL.md`. Si el código y este texto difieren, gana el código.

## 7. Estado, datos y acciones

Para dar de alta un movimiento ya pagado o recibido usa `registerPaidRule` de `state/registerPaidRule.ts`. `preparePaidRule` en `domain/paidRule.ts` calcula regla, pago y efecto en el saldo para una única escritura. En Comprobantes, `ReceiptStore` recarga Bandeja y finanzas antes de confirmar y pasa `currentInboxItems()` y el libro actualizado a `reviewReceipt` de `domain/receipt/confirmationSafety.ts`.

Cada `FinancialStoreProvider` usa `storage/financialSession.ts`. La sesión compara el JSON exacto que cargó con el documento actual bajo `Modules/FinancialWriteLock` antes de escribir o reiniciar. Android usa el mismo archivo privado en la app, `:quickadd` y `:inboxaction`. Mantén el parche MMKV multiproceso. Ante `FinancialWriteConflict`, recarga y pide revisar el historial antes de repetir. El bloqueo cubre una escritura financiera, no toda una secuencia de acciones ni los documentos de Bandeja o Comprobantes.

`recordChatSettlement(order, expected)` y `undoChatSettlement(id)` del store delegan a `state/chatSettlement.ts`. La confirmación exige la misma referencia financiera de la revisión. Deshacer agrega los reversos al libro y solo se admite para la última operación con el estado intacto.

El asistente usa `currentFinancialState()` para comprobar el resultado de cada acción síncrona en `chatActions.ts`, incluso dentro de un lote. Las vistas siguen leyendo los selectores reactivos.

```text
Arranque
  loadFinancialState (repository → MMKV)
    → accruePastPocketYield (domain/advanceDate)
    → includeAllInProjection (domain/projectionInclusion)
    → si normalizó, guarda

Acción de pantalla
  store.action(...)
    → commitState: valida fecha futura, devenga rendimiento
    → función pura de domain
    → saveFinancialState (JSON a MMKV)
    → actualiza refs + estado React
```

| Grupo                    | Acciones del store                                                                                                                                                                   | Dominio relacionado                                                |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| Reglas                   | `upsertRule`, `deleteRule`                                                                                                                                                           | `projection.ts`, `types.ts`, `ruleLifecycle.ts`                    |
| Prestaciones             | `savePayroll`, `patchPayrollSchedule`, `syncPayrollSchedule`, `clearPayroll`, `setPayrollCesantiaAcknowledged`, `setPayrollVacationTaken`, `saveSalaryHistory`                                            | `domain/payroll/`, `state/payrollSelectors.ts`                     |
| Deudas                   | `upsertDebt`, `deleteDebt`, `recordExtraDebtPayment`, `payDebtInstallment`, `undoDebtInstallment`, `recordCardPurchase`, `reverseCardPurchase`, `setDebtStatementOverride`                                                                                    | `amortization.ts`, `debtPayment.ts`, `cardPurchase.ts`             |
| Extracto de préstamo | `syncDebtStatement`: ajusta saldo y próxima cuota exigible sin movimientos de caja ni pagos ficticios; conserva el historial y protege las reversiones anteriores | `debtStatementSync.ts` |
| Por cobrar               | `upsertReceivable`, `deleteReceivable`, `markReceivableCollected`, `recordReceivableCollection`, `recordCollectionSplit`, `reverseReceivableCollection` | `receivable.ts`, `receivableEffect.ts` (capital y excedente), `collectionSplit.ts` |
| Conciliación bancaria | `resolveBank`, `undoBank` validan la coincidencia de nuevo antes de confirmar. Vincular a un asiento existente deja intacto el saldo. | `inbox/bankResolution.ts`, `ledger.ts` |
| Ocurrencias              | `toggleOccurrencePaid`, `registerPaidRule`, `registerOccurrencePartialPayment`, `reverseLastOccurrencePartialPayment`, `setOccurrenceException`, `removeOccurrenceException`, `setPaidExpenseCategory` | `paidRule.ts`, `occurrencePayment.ts`, `occurrenceException.ts`, `expenseCategory.ts`. `paymentPocketId` opcional en toggle (7.º argumento) o en el primer abono cambia solo el origen de ese gasto. Los abonos posteriores conservan el bolsillo del snapshot. |
| Pagos registrados | `editRecording`, `removeRecording`, `offerRecordingUndo` | `recordedEdit.ts`, `FinancialStore.tsx`. `correctPayment` revierte y reemplaza con la fecha efectiva original. En pagos recurrentes conserva la programación. Solo se eliminan registros únicos. `restorePayment` añade un asiento al deshacer la eliminación o la vuelta a pendiente. |
| Bolsillos                | `createPocket`, `updatePocket` (ambas aceptan `accountRef`/`qrFileName` opcionales; vacío limpia), `archivePocket`, `restorePocket`, `reconcileBalanceToday`, `transferBetweenPockets`, `confirmPocketTransfer`                                         | `pockets.ts`, `reconciliation.ts`, `rates.ts`, `pocketTransfer.ts` |
| Simulación               | `setSimulation`, `resetSimulation`, `replaceSimulation`, `saveScenario`, `deleteScenario`                                                                                                                                                   | `projection.ts`, `storage/scenarioRepository.ts`                   |
| Preferencias             | `setThemeMode`, `setProfileName`, `setHorizonDays`, `setQuickAddOverlayEnabled`, `setExperienceMode`, `setPayCycleDays`, `dismissOnboarding`, `dismissClosing`, `completeOnboarding`, `setLiveActivitiesEnabled` | `types.ts`, `repository.ts`, `payCycle.ts`                         |
| Piso de liquidez         | `setLiquidityFloor`                                                                                                                                                                      | `types.ts` (`liquidityFloor`)                                                    |
| Metas                    | `createGoal`, `updateGoal`, `archiveGoal`, `contributeToGoal`, `configureVehicleGoals`, `contributeToVehicleGoals`                                                                      | `goals.ts`, `vehicleGoalActions.ts`, `pocketTransfer.ts`, `pockets.ts` |
| Vehículos | `upsertVehicle`, `archiveVehicle`, `setVehicleDocument` | `vehicles.ts`, `vehiclePresets.ts`, `vehicleDocuments.ts` |
| Perfiles y negocio | `ProfileStore` (`switchProfile`, `enableAndSwitchProfile`, `activateOnlyProfile`, `reloadProfileRegistry`, `useProfileLabel`, `setPendingPostSwitchRoute`/`consumePendingPostSwitchRoute`); en `FinancialStore`: `upsertEmployee`, `archiveEmployee`, `restoreEmployee`, `addPayrollNovelty`, `removePayrollNovelty`, `payEmployeePayroll`, `payPendingPayrollBatch`, `reverseEmployeePayroll`, `updateBusinessPayrollSettings` | `domain/profiles.ts`, `storage/profileRepository.ts`, `domain/businessPayroll/`, `domain/businessSummary.ts`, `state/businessPayrollSelectors.ts` (`useBusinessPayrollSummary`) |
| Reparto | `applyIncomeAllocation` suma un ingreso nuevo por defecto. Con `source: 'operating'` reparte el saldo de la cuenta operativa sin crear un ingreso. | `incomeAllocation.ts`, `debtPayment.ts`, `ledger.ts` |
| Sobres                   | `setBudgets`                                                                                                                                                                         | `budgets.ts`, `repository.ts`                                      |
| Recordatorios            | `setReminderSettings`                                                                                                                                                                | `reminders.ts`, `repository.ts`                                    |
| Overlay / sincronización | `reloadFromStorage`                                                                                                                                                                  | `repository.ts`, MMKV multiproceso                                 |
| Respaldo | `exportBackup`, `importBackup`, `resetFinancialData` | Desde la UI usar `useDataReplacement().resetAllData` o `.importBackup` para limpiar también chat, comprobantes y datos auxiliares. El ejemplo vive en memoria en `EjemploSheet`. |
| Derivados                | `projection`, `fullYearProjection`, `simulatedProjection`, `todayISO`, `numericError`, `safeToSpend`, `commitments`, `goalProgress`, `payCycle`                                      | `projection.ts`, `safeToSpend.ts`, `commitments.ts`, `goals.ts`    |

**Nombres canónicos:** los alias duplicados se eliminaron. Usa `upsertDebt`, `upsertReceivable`,
`upsertRule`, `exportBackup`, `importBackup`, `reconcileBalanceToday`, `setHorizonDays`. La tasa remunerada se edita vía bolsillo: `updatePocket` acepta `rateEA` (y `createPocket`); no existe `updateRemuneratedRateEA`. No reintroduzcas alias.

**Claves de almacenamiento:** `sanquincena:profiles` (registro global), `sanquincena:financial_state`, `sanquincena:preferences`,
`sanquincena:profile_name`, `sanquincena:financial_state_recovery`. El perfil `personal` conserva las claves históricas sin prefijo y el perfil `business` prefija sus claves con `sanquincena:business:` vía `scopeProfileKey`. El documento principal guarda
`FinancialState` completo; el respaldo puede venir envuelto en `{ schemaVersion, state, preferences }`.

