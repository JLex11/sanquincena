> Parte del mapa del proyecto SanQuincena (skill `sanquincena-project-map`). Índice: `../SKILL.md`. Si el código y este texto difieren, gana el código.

## 6. Glosario técnico

| Término                    | Qué significa                                                                                                                                                                        |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **NitroUI**                | Framework nativo de esta app. No es React Native: no hay Metro, Babel ni APIs DOM.                                                                                                   |
| **`nitro-ui-renderer`**    | `View`, `Text`, `Image`, `ScrollView`, `List`, `Canvas`, `useSafeAreaInsets`, `useKeyboardInset`, `Appearance`.                                                                      |
| **`nitro-ui-navigation`**  | `NavigationContainer`, stacks, tabs, `useNavigation`, opciones de sheet.                                                                                                             |
| **`nitro-ui-core`**        | `Platform.select` y utilidades de plataforma.                                                                                                                                        |
| **`nitro-ui-tgfx`**        | Canvas y gráficos usados por `ProjectionChart` y `HeroChartBackground`.                                                                                                                                      |
| **`layout` vs `style`**    | `layout` = geometría (flex, padding, width); `style` = pintura (background, cornerRadius, boxShadow). Las claves están listadas en `design-system.md` y validadas por los contratos. |
| **Sheet / detent**         | Bottom sheet modal; el detent es la fracción de altura permitida (`[0.9, 1]` o ajustada al contenido).                                                                               |
| **Grabber / píldora**      | Indicador de arrastre. El nativo está desactivado; la app dibuja el suyo en `SheetHeader`.                                                                                           |
| **FAB**                    | Botón flotante de alta rápida (`QuickAddFab`, 56 dp) presente en las pantallas raíz de tab.                                                                                           |
| **Floating header**        | Encabezado flotante con botón de sidebar y acciones opcionales a la izquierda, título centrado en pantalla sin superficie y acciones a la derecha; ambos lados reservan el inset mayor (`floatingHeaderLayout.ts`) para que agregar un botón nunca desplace el título; usa offsets de safe area. |
| **MMKV**                   | Almacenamiento local síncrono; se accede solo a través de `storage/kv.ts` y el repositorio.                                                                                          |
| **Módulo Nitro**           | Módulo nativo local en `Modules/` con spec TypeScript y código Swift/Kotlin.                                                                                                         |
| **SVG nativo**             | Los SVG se convierten en recursos nativos al compilar; no se actualizan con un reload de JS.                                                                                         |
| **Biome**                  | Formatter/linter único. 2 espacios, comillas simples, sin punto y coma, ancho 100.                                                                                                   |
| **Argent**                 | CLI + MCP + skills para controlar el dispositivo Android; no es dependencia del proyecto.                                                                                            |
| **Shared element**         | Transición entre tarjeta y detalle; se configura en `RootNavigator`.                                                                                                                 |
| **Contrato AST**           | Prueba que lee el código fuente y exige archivos, claves o patrones concretos.                                                                                                       |
| **Patch**                  | Corrección local a `nitro-ui-renderer`/`nitro-ui-navigation` aplicada con `patchedDependencies`.                                                                                     |

