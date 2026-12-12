# Motion · 03 Hápticos

> Alcance: guía única de hápticos —qué suena, cuándo y quién NO suena—, fusionando las dos secciones duplicadas de la versión monolítica (§4.10 «Hápticos» y §4.14 «Haptics: cuándo sí, cuándo no») sin perder ninguna regla. Sustituye a ambas.
> Fuentes: §4.10 y §4.14 de la versión monolítica de `.agents/motion.md`; el módulo es `src/native/haptics.ts` sobre `Modules/Haptics`. Si un dato de este doc no coincide con el código, gana el código.
> Relacionados: [índice](../motion.md) · [01 Recetas de menús](01-recipes-menus.md) · [02 Recetas de valores](02-recipes-values.md)

## Hápticos — fusión de §4.10 y §4.14

`src/native/haptics.ts` expone `hapticImpact(kind)`, `hapticNotification(kind)` y `hapticSelection()` sobre el módulo `Modules/Haptics`. Son best-effort: si el módulo no está registrado, el dispositivo no vibra, no hay soporte o el feedback táctil del sistema está desactivado, no hacen nada (se auto-apagan); nunca hay que envolverlas en `try/catch`. Tres verbos, tres momentos:

- **`hapticImpact('light')`** — una superficie se abre o empieza un gesto: FAB de alta rápida, menú del composer, sidebar (`openSidebar`, al confirmar el gesto o el toque, antes de la captura del backdrop) y entrar al scrub. Es la apertura concreta, no la primitiva genérica (ver «No suenan»).
- **`hapticImpact('medium')`** — solo al confirmar acciones con consecuencia ya establecidas: pagar cuota, marcar pagada en la línea temporal. No extender a otros cambios de estado desde una fila sin registrar el caso aquí (ver resolución de solapes).
- **`hapticSelection()`** — cambia un valor discreto ya seleccionado: segmento distinto en `SegmentedControl`, `ToggleSwitch`, página nueva al soltar el `PerfilPager`, punto nuevo durante el scrub del Resumen (el inicio del scrub ya disparó `light`; en §4.10, el día del scrub) y al cerrar el sidebar (`closeSidebar`: swipe, fondo o back; navegar desde una fila no suena, la navegación es el feedback).
- **`hapticNotification`** — resultado, no intención: `success` cuando una operación que mueve dinero terminó bien y queda confirmada (guardar movimiento, registrar pago; guardar/pagar/borrar confirmado), `error` si la operación falla, `warning` al armar una acción destructiva.

**Nunca en bucle ni por frame:** el scrub emite un impacto `light` al entrar, no uno por día; lo que se repite por punto nuevo es `selection`, no el impacto. Android respeta el feedback táctil del sistema; iOS deja que el sistema silencie sus generadores.

**No suenan:** botones genéricos (`usePressFeedback` no lleva haptic a propósito), tabs principales, ni `PopupMenu` genérico (sus aperturas concretas —FAB, composer— ya suenan; un haptic en la primitiva duplicaría). Re-tocar el segmento ya activo tampoco suena. Si una primitiva nueva se abre con frecuencia, decide si es superficie (`light`) o valor (`selection`) y documéntalo aquí en vez de disparar desde cada pantalla.

### Cómo se resolvieron los solapes entre §4.10 y §4.14

- **Apertura genérica vs. concreta — prevalece §4.14 (más específica).** §4.10 decía `light` al abrir «una superficie (FAB, menú)», sin distinguir primitiva y uso. §4.14 lo acota: `light` en las aperturas concretas (FAB, composer, sidebar) y nada en `PopupMenu` genérico ni en botones genéricos, porque duplicaría. Se conserva de §4.10 el caso «entrar al scrub».
- **Scrub — prevalece el detalle de §4.14, sin perder la regla de §4.10.** §4.10 pedía `selection()` por cambio de día y a la vez «nunca en bucle ni por frame: el scrub emite un impacto al entrar, no uno por día». §4.14 lo precisa: `light` al entrar y `selection` por punto nuevo. La prohibición de §4.10 queda para `impact` (un solo `light` al entrar); `selection` es el pulso discreto por punto nuevo.
- **`medium` — prevalece la restricción de §4.14.** §4.10 lo ejemplificaba con «marcar pagado»; §4.14 lo limita a «confirmar acciones con consecuencia» (pagar cuota, marcar pagada en la línea temporal). El ejemplo de §4.10 sobrevive como caso de esa regla, no como permiso general.
- **`warning`/`error` — prevalece el mapeo de §4.14.** §4.10 los agrupaba («confirmación destructiva o fallo»); §4.14 los separa por intención: `warning` al armar lo destructivo, `error` cuando la operación falla. Sin conflicto de fondo: es el mismo par, ya repartido.
- **Resto, unión sin conflicto:** el best-effort de §4.10 (módulo no registrado o dispositivo sin vibración, sin `try/catch`) y el de §4.14 (auto-apagado sin soporte o con el feedback del sistema desactivado) se complementan; y los ejemplos de `success` de ambas («operación que mueve dinero» en §4.10, «guardar/pagar/borrar confirmado» en §4.14) quedan juntos bajo «resultado, no intención».
