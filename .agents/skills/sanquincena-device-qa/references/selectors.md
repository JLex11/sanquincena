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
| Filas del FAB | `Asistente`, `Registrar movimiento`, `Nueva deuda`, `Cuenta por cobrar`, `Transferir entre bolsillos` |
| Selector de plantillas | `¿Qué vas a registrar?`, `Más tipos`, `Otro movimiento`; filas por detalle: `Ingreso quincenal`, `Servicios públicos` |
| Formulario de plantilla | `Volver a las plantillas`, `Cerrar`; monto `¿Cuánto te pagan?`; chips `15 y 30`, `¿Qué día llega la factura?`; CTA `Registrar salario` / `Registrar servicio`; sugerencia `Usar el último monto registrado: $X` / `Último registro: $X · DD Mmm` |
| Perfil | `Ver perfil y configuración` |
| Resumen | `Ajustar saldo real hoy` (label del bloque saldo+fecha; no hay texto visible, el lápiz es solo decorativo) |
| Overlay | `Botón flotante sobre otras apps`, `Conceder permiso para mostrarse sobre otras apps` |
| Asistente | `Cerrar asistente`, `Nueva conversación`, `Enviar mensaje`, `Más opciones del asistente` |
| Composer | label `Mensaje para el asistente`; placeholder `Escribe un movimiento…` |
| Menú del composer | `Abrir formulario`, `Limpiar conversación` |
| Sheets | `Cerrar`, `Cancelar`, `Guardar` |
| Tabs | `Resumen`, `Línea temporal`, `Deudas`, `Movimientos` |
| Filtro de Línea temporal | Trigger `Filtro de la línea temporal: <filtro activo>, menú cerrado`; filas del menú `Todos`, `Ingresos`, `Gastos`, `Pendientes`, `Rendimientos`; resumen `Filtros activos: …` |

Si un label cambia, actualiza esta tabla y los fragmentos que lo usan.

## Problemas actuales

- `useAccessibility` configura label, rol, estado y acción, pero **no un identificador estable**. Los flujos dependen de labels visibles; un cambio de copy o un label repetido rompe el selector.
- El composer del asistente ya expone el label `Mensaje para el asistente`, pero el `TextInput` controlado pierde caracteres con `keyboard` en Android. Para e2e se usa `paste` y se verifica el valor; no es un atajo, es una limitación del entorno.
- El campo Monto comparte el texto `Monto` con su label; un `tap: { text: 'Monto' }` puede enfocar el label. Usa el frame del campo o, mejor, agrega un identifier `movement-amount`.
- Los tabs pueden compartir texto con títulos de pantalla y el pill de warnings de desarrollo tapa el centro de Línea temporal/Deudas. Por eso `smoke-tabs` usa coordenadas normalizadas en la barra de 4 columnas.

## Mejora propuesta: identificador

Extender el módulo `AccessibilityControl` con un `identifier` opcional:

```ts
configure(view, label, role, enabled, checked, identifier, onActivate)
```

- iOS: `view.accessibilityIdentifier = identifier`.
- Android: exponerlo como `viewIdResourceName` en `onInitializeAccessibilityNodeInfo` (o un resource-id estable).
- TS: `useAccessibility(viewRef, label, role, enabled, checked, onActivate, identifier?)`.

Identificadores sugeridos:

| Elemento | Identificador |
| --- | --- |
| FAB | `quick-add-fab` |
| Filas del FAB | `quick-add-assistant`, `quick-add-movement`, `quick-add-debt`, `quick-add-receivable`, `quick-add-transfer` |
| Composer | `assistant-composer` |
| Enviar | `assistant-send` |
| Card de sugerencia | `assistant-suggestion-<kind>` |
| Pill del sheet | `sheet-pill` |
| Cerrar sheet | `sheet-close` |
| Toggle overlay | `overlay-toggle` |

Mientras no exista, usa labels y actualiza el fragmento dueño cuando cambien.
