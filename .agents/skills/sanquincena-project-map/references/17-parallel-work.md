> Parte del mapa del proyecto SanQuincena (skill `sanquincena-project-map`). Índice: `../SKILL.md`. Si el código y este texto difieren, gana el código.

## 10. Reparto seguro entre agentes en paralelo

| Grupo                | Archivos                                                                                 | Puede correr junto a…                                        |
| -------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Dominio              | `src/domain/**`, `src/domain/__tests__/**`, `src/storage/**`, `src/storage/__tests__/**` | UI y nativo, si no cambia firmas que consumen las pantallas. |
| Primitivas UI        | `src/components/ui/**`, `src/theme/tokens.ts`                                            | Dominio y nativo; avisa antes de cambiar props.              |
| Pantalla por feature | `src/screens/resumen/**`, `timeline/**`, `debts/**`, `movements/**`, `profile/**`        | Otra feature distinta y dominio.                             |
| Navegación           | `src/navigation/**` + puntos de entrada                                                  | Nadie más que agregue rutas o formularios.                   |
| Nativo               | `android/**`, `ios/**`, `Modules/**`                                                     | TS, salvo cambios de API de módulo.                          |
| Documentación        | `.agents/**`, `docs/**`, `README.md`                                                     | Casi todo.                                                   |

**Cuellos de botella que se serializan:** `src/state/FinancialStore.tsx`,
`src/state/financialSelectors.ts`, `src/screens/timeline/timelineListItems.ts`,
`src/theme/tokens.ts`, `src/navigation/types.ts`, `src/navigation/RootNavigator.tsx`,
`src/components/ui/index.ts`, `package.json`, `tests/e2e/helpers.ts`,
`src/domain/chat/query/engine.ts` y `src/screens/assistant/components/answer/answerLabels.ts`.
Asigna **un dueño por archivo caliente**; los demás esperan o trabajan en otra capa. Antes de
integrar, ejecuta `bun run typecheck` y `bun test` una sola vez en el árbol combinado.

