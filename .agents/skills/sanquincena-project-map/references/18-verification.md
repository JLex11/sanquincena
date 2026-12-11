> Parte del mapa del proyecto SanQuincena (skill `sanquincena-project-map`). Índice: `../SKILL.md`. Si el código y este texto difieren, gana el código.

## 11. Verificación por tipo de cambio

| Cambio                  | Comandos mínimos                                                                  |
| ----------------------- | --------------------------------------------------------------------------------- |
| Cualquiera              | `bun run typecheck` · `bun test` · `bunx biome check <archivos>`                  |
| Solo formato            | `bun run format:check` o `bun run check`                                          |
| UI o navegación         | Lo anterior + build/instalación + captura en claro/oscuro + probar teclado y back |
| Iconos o recursos       | `bun run android` o `bun run ios` (no basta reload)                               |
| Módulo Nitro            | `bun run nitro-ui prepare` + build Android/iOS                                    |
| Antes de trabajar       | `bun run nitro-ui upgrade --json` (debe decir `current` o mostrar migraciones)    |
| Antes de actualizar SDK | Leer `docs/patches.md` y revalidar cada hunk                                      |

Device Android: `bun run android --device HUQ8TK8DKZJBAQTW`. Paquete `com.sanquincena`. Para
inspeccionar: Argent `list-devices`, `describe`, `screenshot`, `launch-app`; logs con
`adb logcat`. No detengas el tool-server, el emulador ni un dev server del usuario.

Protocolo, encadenado progresivo y recetas: [`.agents/skills/sanquincena-device-qa/SKILL.md`](../../../skills/sanquincena-device-qa/SKILL.md).
Guard barato de UI: `bun run argent:guard` (describe dobles, sleep, gestos crudos; `--all` para auditoría histórica).

