> Parte del mapa del proyecto SanQuincena (skill `sanquincena-project-map`). Índice: `../SKILL.md`. Si el código y este texto difieren, gana el código.

## 7. Estado, datos y acciones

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
| Por cobrar               | `upsertReceivable`, `deleteReceivable`, `markReceivableCollected`                                                                                                                    | `receivable.ts`                                                    |
| Ocurrencias              | `toggleOccurrencePaid`, `payRuleOccurrence`, `registerOccurrencePartialPayment`, `reverseLastOccurrencePartialPayment`, `setOccurrenceException`, `removeOccurrenceException` | `occurrencePayment.ts`, `occurrenceException.ts`                   |
| Bolsillos                | `createPocket`, `updatePocket` (ambas aceptan `accountRef`/`qrFileName` opcionales; vacío limpia), `archivePocket`, `restorePocket`, `reconcileBalanceToday`, `transferBetweenPockets`, `confirmPocketTransfer`                                         | `pockets.ts`, `reconciliation.ts`, `rates.ts`, `pocketTransfer.ts` |
| Simulación               | `setSimulation`, `resetSimulation`, `replaceSimulation`, `saveScenario`, `deleteScenario`                                                                                                                                                   | `projection.ts`, `storage/scenarioRepository.ts`                   |
| Preferencias             | `setThemeMode`, `setProfileName`, `setHorizonDays`, `setQuickAddOverlayEnabled`, `setExperienceMode`, `setPayCycleDays`, `dismissOnboarding`, `dismissClosing`, `completeOnboarding`, `setLiveActivitiesEnabled` | `types.ts`, `repository.ts`, `payCycle.ts`                         |
| Piso de liquidez         | `setLiquidityFloor`                                                                                                                                                                      | `types.ts` (`liquidityFloor`)                                                    |
| Metas                    | `createGoal`, `updateGoal`, `archiveGoal`, `contributeToGoal`, `configureVehicleGoals`, `contributeToVehicleGoals`                                                                      | `goals.ts`, `vehicleGoalActions.ts`, `pocketTransfer.ts`, `pockets.ts` |
| Vehículos | `upsertVehicle`, `archiveVehicle`, `setVehicleDocument` | `vehicles.ts`, `vehiclePresets.ts`, `vehicleDocuments.ts` |
| Ingreso extra            | `applyIncomeAllocation`                                                                                                                                                              | `incomeAllocation.ts`, `debtPayment.ts`, `ledger.ts`               |
| Sobres                   | `setBudgets`                                                                                                                                                                         | `budgets.ts`, `repository.ts`                                      |
| Recordatorios            | `setReminderSettings`                                                                                                                                                                | `reminders.ts`, `repository.ts`                                    |
| Overlay / sincronización | `reloadFromStorage`                                                                                                                                                                  | `repository.ts`, MMKV multiproceso                                 |
| Respaldo                 | `exportBackup`, `importBackup`, `resetAllData`, `loadSampleData`                                                                                                                     | `backup.ts` (v4; acepta v3 y lo migra agregando `goals: []`)       |
| Derivados                | `projection`, `fullYearProjection`, `simulatedProjection`, `todayISO`, `numericError`, `safeToSpend`, `commitments`, `goalProgress`, `payCycle`                                      | `projection.ts`, `safeToSpend.ts`, `commitments.ts`, `goals.ts`    |

**Nombres canónicos:** los alias duplicados se eliminaron. Usa `upsertDebt`, `upsertReceivable`,
`upsertRule`, `exportBackup`, `importBackup`, `reconcileBalanceToday`, `setHorizonDays`. La tasa remunerada se edita vía bolsillo: `updatePocket` acepta `rateEA` (y `createPocket`); no existe `updateRemuneratedRateEA`. No reintroduzcas alias.

**Claves de almacenamiento:** `sanquincena:financial_state`, `sanquincena:preferences`,
`sanquincena:profile_name`, `sanquincena:financial_state_recovery`. El documento principal guarda
`FinancialState` completo; el respaldo puede venir envuelto en `{ schemaVersion, state, preferences }`.

