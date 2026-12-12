> Parte del mapa del proyecto SanQuincena (skill `sanquincena-project-map`). Índice: `../SKILL.md`. Si el código y este texto difieren, gana el código.

## 14. Sesiones revisadas (2026-12-04)

| Sesión                                     | Lección que quedó en este mapa                                                                                                                                      |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Estado actual del proyecto                 | Capas, hotspots y reparto paralelo por archivos disjuntos.                                                                                                          |
| Cambiar identidad nativa                   | `com.sanquincena` en Gradle, `MainActivity.kt` y bundle ID de iOS.                                                                                                  |
| Auditar parches de dependencias            | Los parches siguen siendo necesarios; un upgrade los omite en silencio.                                                                                             |
| Limpieza de API, iconos y README           | Nombres canónicos del store e iconos huérfanos.                                                                                                                     |
| Actualizar design system                   | La guía es nativa; los tokens reales mandan.                                                                                                                        |
| Botón flotante para agregar gastos         | Formularios en pila raíz, geometría del FAB, rebuild por SVG, sombra y accesibilidad.                                                                               |
| Feedback sutil al pulsar botones           | `usePressFeedback` compartido; no repetir lógica por control.                                                                                                       |
| Simplificar formularios y acciones rápidas | Detents por contenido, teclado global, footer inline y opciones avanzadas.                                                                                          |
| Warnings de List en monthHeader            | Es un aviso de desarrollo, no un bug.                                                                                                                               |
| Pill del sheet bajo la status bar          | Histórico (2026-12-04): «grabber nativo fuera; píldora propia». **SUPERADA**: verificado en código, el grabber nativo está activado (`sheetGrabberVisible: true`) y la píldora propia de `SheetHeader` está OFF por defecto y sin pantallas que la activen; ver refs. 11, 13, 15 y 16.                                                                                                           |
| Argent global para Codex/OpenCode          | Config global, dispositivo y límites de las skills RN.                                                                                                              |
| Borde e icono de perfil                    | `FloatingPill surface={false}` y avatar a 44 para llenar el botón.                                                                                                  |
| Burbuja flotante Android                   | Proceso `:quickadd`, Activity translúcida, menú anclado, MMKV multiproceso, arranque desde `onResume` y recarga del store.                                          |
| Auditoría de uso de Argent                 | Protocolo de dispositivo, encadenado manual→grabado→replay y skill `sanquincena-device-qa`.                                                                         |
| Bandeja Bancolombia                        | Fold con offsets, doble formato COP, máscaras de teléfonos/cuentas, `#` literal rompe el AST, `affectBalance=false` para históricos y límites de `paste` en físico. |

