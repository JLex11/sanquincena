# Selectores estables

## Regla

1. **`id`** estable (si existe) — exacto, case-insensitive.
2. **`text`** o label de accesibilidad estable — substring, case-insensitive.
3. **`role`** — último recurso; puede haber varios del mismo rol.
4. Coordenadas — solo para un target realmente sin árbol, documentado como excepción.

En YAML escribe siempre mapas explícitos: `{ id: save-button }`, `{ text: 'Guardar' }`. Nunca una cadena suelta.

## `describe` vs runner de e2e

- `describe` lee el árbol de accesibilidad recortado (interactables).
- El runner de Android lee la jerarquía de accesibilidad completa; un `id` que no aparece en `describe` puede resolver en e2e.
- En iOS el rol cambia entre `describe` y el runner; por eso preferimos `id`/texto.
- Para repetidos, usa `within`/`after`/`next` en YAML; `await-ui-element` en vivo no los soporta.

## Labels actuales de SanQuincena

| Zona | Label |
| --- | --- |
| FAB | `Abrir acciones rápidas`, `Cerrar menú de acciones` |
| Filas del FAB (app) | `Registrar gasto o ingreso`, `Escanear comprobante`, `Pregúntale a tu plata` (la burbuja overlay usa `Registrar movimiento`, `Nueva deuda`, `Cuenta por cobrar`, `Transferir entre bolsillos`) |
| Selector de plantillas | `¿Qué vas a registrar?`, `Más tipos`, `Otro movimiento`; filas por detalle: `Ingreso quincenal`, `Servicios públicos` |
| Formulario de plantilla | `Volver a las plantillas`, `Cerrar`; monto `¿Cuánto te pagan?`; chips `15 y 30`, `¿Qué día llega la factura?`; CTA `Registrar salario` / `Registrar servicio`; sugerencia `Usar el último monto registrado: $X` / `Último registro: $X · DD Mmm` |
| Perfil | `Ver perfil y configuración` |
| Hoy | `Ajustar saldo real hoy` (label del bloque saldo+fecha; no hay texto visible, el lápiz es solo decorativo) |
| Overlay | `Botón flotante sobre otras apps`, `Conceder permiso para mostrarse sobre otras apps` |
| Asistente | `Cerrar asistente`, `Nueva conversación`, `Enviar mensaje`, `Más opciones del asistente` |
| Composer | label `Mensaje para el asistente`; placeholder `Escribe un movimiento…` |
| Menú del composer | `Abrir formulario`, `Limpiar conversación` |
| Sheets | `Cerrar`, `Cancelar`, `Guardar` |
| Tabs | `Hoy`, `Plan`, `Plata` (FrameLayout seleccionables por texto; en e2e se navega con los fragmentos `go-hoy`/`go-plan`/`go-plata`) |
| Filtro de Línea temporal | Trigger `Filtro de la línea temporal: <filtro activo>, menú cerrado`; filas del menú `Todos`, `Ingresos`, `Gastos`, `Pendientes`, `Rendimientos`; resumen `Filtros activos: …` |

Si un label cambia, actualiza esta tabla y los fragmentos que lo usan.

## Problemas actuales

- `useAccessibility` ya acepta `identifier` (ver sección siguiente), pero solo los componentes cableados lo exponen. El resto sigue dependiendo de labels visibles; un cambio de copy o un label repetido rompe el selector. Cablea id en componentes nuevos que sean target de e2e.
- El composer del asistente ya expone el label `Mensaje para el asistente`, pero el `TextInput` controlado pierde caracteres con `keyboard` en Android. Para e2e se usa `paste` y se verifica el valor; no es un atajo, es una limitación del entorno.
- El campo Monto comparte el texto `Monto` con su label; usa el identifier `movement-amount` (ya cableado en los sheets de movimiento, transferencia y por cobrar) en vez de `tap: { text: 'Monto' }`.
- Las tabs comparten texto con los títulos de header (`Hoy`, `Plan`): un `await` por ese texto prueba presencia de la tab/barra, no identidad fuerte de pantalla. Para identidad fuerte usa un elemento propio de la pantalla (p. ej. en Plan, la fila `Línea temporal. Ingresos y gastos futuros`). Las coordenadas de tab viven solo en los fragmentos `fragments/go-*.yaml`.

## Identificadores estables (implementado)

El módulo `AccessibilityControl` acepta `identifier` (hook: `useAccessibility(..., onActivate, identifier?)`; vacío = sin id, compatible con call sites viejos):

- iOS: `view.accessibilityIdentifier = identifier`.
- Android: `info.setViewIdResourceName("com.sanquincena:id/<identifier>")` en el delegate. **La forma calificada es obligatoria**: el runner matchea el resource-name completo y la forma bare (`quick-add-fab` a secas) no matchea y crashea la app al caminar el árbol. En YAML: `{ id: 'com.sanquincena:id/quick-add-fab' }`.
- Cambiar el spec exige `bun run nitro-ui prepare` + rebuild Android (y recompilar iOS).

Ids cableados hoy (los taps e2e ya los usan; los `await` de contenido siguen por texto):

| Elemento | Identificador |
| --- | --- |
| FAB | `quick-add-fab` |
| Filas del FAB | `quick-add-<action.id>` (movement, receipt, assistant, debt, receivable, transfer) |
| Composer | `assistant-composer` |
| Enviar | `assistant-send` |
| Cerrar asistente / Nueva conversación | `assistant-close` / `assistant-new-conversation` |
| Monto (movimiento, transferencia, por cobrar) | `movement-amount` / `transfer-amount` |
| Cerrar sheet (`SheetHeader`) | `sheet-close` |

La prop se enhebra como `accessibilityIdentifier` por `Button`, `FloatingPill`/`FloatingIconButton`, `TextField`, `MoneyInput` y `QuickAddRow`. Para elementos nuevos de flujos e2e, cablea el id en el componente y usa `{ id: ... }` en el tap en vez del label visible.
