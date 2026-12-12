# Sistema de diseño — SanQuincena

App nativa de finanzas personales (NitroUI, iOS/Android), interfaz en español, claro/oscuro y montos en COP. Este archivo es **solo el índice**: el detalle vive en `design-system/` (01–05). Si vas a construir una pantalla, lee el subdocumento de tu área antes de escribir código.

> **Fuente de verdad:** el código manda sobre estos docs. Valores en `src/theme/tokens.ts`, APIs en `src/components/ui/` + `src/components/MoneyInput.tsx`. Si un doc contradice el código, gana el código y se corrige el doc en el mismo cambio. Última revisión: 2026-12-11.

## Principios (lo que no cambia)

1. **Canvas limpio.** Fondo `background`; las superficies agrupan información, no decoran. Sin texturas ni ilustraciones de relleno (excepciones cerradas y listadas en [03-patterns](design-system/03-patterns.md)).
2. **Una jerarquía por pantalla.** Un solo número protagonista (máx. un `displayLg`), secciones `headlineMd`, filas `titleMd`, meta `bodySm`.
3. **Divulgación progresiva.** Resumen + acción principal en pantalla; detalle en stack o en sheet. Nada de formularios largos en la raíz.
4. **Superficies con propósito.** `surface` principal, `surfaceContainerLow` paneles internos/campos, `surfaceContainer` pistas inactivas. `warning`/`error` solo con estado real.
5. **Accesibilidad primero.** Etiqueta en español + rol + estado en todo control; mínimo 44×44 (excepciones existentes listadas en [05](design-system/05-quality.md)); el color nunca es la única señal.
6. **Consistencia antes que novedad.** Token y primitiva existente antes que variante nueva. Una pantalla nueva no introduce colores, radios, sombras ni duraciones propias.

## Mapa — qué leer según la tarea

| Si vas a… | Lee |
| --- | --- |
| Usar un color, spacing, radio, fuente o sombra | [01 · Fundamentos](design-system/01-foundations.md) |
| Elegir o crear una primitiva (Button, Card, campos, sheets…) | [02 · Primitivas](design-system/02-primitives.md) |
| Montar una pantalla raíz, detalle, lista o sheet; aplicar reglas de agente | [03 · Patrones](design-system/03-patterns.md) |
| Tocar una feature concreta (asistente, Mi moto, comprobantes, deudas…) | [04 · Features](design-system/04-features.md) |
| Animación (tokens, recetas, trampas) | [motion.md](motion.md) — canónico, no duplicar aquí |
| Accesibilidad, copy, deuda conocida, gobernanza | [05 · Calidad y gobernanza](design-system/05-quality.md) |
| Saber dónde vive cada pantalla/primitiva en el repo | Skill `sanquincena-project-map` (índice de inventario) |

## No negociable (resumen; detalle en su subdoc)

- **Solo tokens de `useTheme()`.** Sin hex, `fontSize`, radios ni sombras sueltas en pantallas. Importar primitivas desde `src/components/ui` (o `src/components/MoneyInput`).
- **NitroUI, nunca web.** Sin `react-native`, DOM, Tailwind, CSS ni `StyleSheet`. Geometría en `layout`, pintura en `style` — listas cerradas de claves en [03](design-system/03-patterns.md).
- **Sheets con `SheetFormLayout`** (35 de 36 rutas `*Sheet*` hoy; excepción registrada: el pseudo-sheet manual de revisión de comprobante, en [04](design-system/04-features.md)). Nunca `View` + `ScrollView` propios para un sheet nuevo.
- **Montos:** `MoneyInput` + `formatCOP` + tabular solo vía `fonts.tabular*`. Nunca concatenar símbolos a mano ni pasar `font` a un `TextInput`.
- **Sin estados de carga inventados en botones:** patrón actual `disabled={busy}` + layout estable (ver deuda en [05](design-system/05-quality.md)).
- **Animación imperativa** con tokens de `motion` (ver [motion.md](motion.md)). Sin `Animated`; bucles decorativos prohibidos en UI nueva (excepción registrada: rotación del sparkle busy del composer, en [04](design-system/04-features.md)).

## Guía rápida: primitiva para cada caso

| Caso | Usa | No uses |
| --- | --- | --- |
| Acción principal / secundaria | `Button` `primary` / `secondary` | Tarjeta pulsable como CTA |
| Superficie agrupada | `Card` (radio `lg` 20) | `View` con fondo y radio propios |
| Estado / categoría (no interactivo) | `Badge` | Chip local nuevo (ver taxonomía en [03](design-system/03-patterns.md)) |
| Elección exclusiva (opciones cortas) | `SegmentedControl `fullWidth`` o chips `tonal` de campo | Check manual por opción |
| Texto / fecha | `TextField` (+ calendario, ver [04](design-system/04-features.md)) | `TextInput` directo |
| Monto COP | `MoneyInput` | `TextField` |
| Interruptor inmediato | `ToggleSwitch` | Switch dentro de formulario «Guardar» |
| Colección vacía | `EmptyStateCard` | Vacío artesanal (excepción: comprobantes, en [04](design-system/04-features.md)) |
| Menú anclado | `PopupMenu` (sin sombra) | Menú propio con sombra |

## Antes de entregar UI (checklist corta)

Detalle completo en [03 § Reglas para agentes](design-system/03-patterns.md) y [05](design-system/05-quality.md):

- [ ] Solo tokens; claro y oscuro verificados; acciones ≥44×44 con etiqueta/rol/estado.
- [ ] `layout`/`style` solo con claves permitidas; offsets flotantes y keyboard inset con los helpers, sin números mágicos.
- [ ] Estados vacío, busy, error y confirmación destructiva cubiertos si el flujo los necesita.
- [ ] Montos con `formatCOP`/`MoneyInput`/tabular; textos largos con `numberOfLines` o `flexShrink` (probado en español).
- [ ] Si creaste primitiva, patrón o token nuevo: doc en su subdoc **en el mismo cambio**. `bun test` y `bun run typecheck` en verde.

## Referencias externas

`@openai/apps-sdk-ui` es solo inspiración de tono/densidad: librería web que **no se instala ni se importa**. Si una guía externa contradice a `tokens.ts`/`src/components/ui`/tests de contrato, prevalece el código del proyecto.
