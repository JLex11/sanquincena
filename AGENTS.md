# NitroUI app

Before exploring the codebase, read the [project map and glossary](.agents/project-map.md): annotated files, task routes, navigation routes, domain glossary, invariants and known rework traps. Use it to jump straight to the right files, and update it when you move routes, store actions or primitives.

Before working on this app, run `bun run nitro-ui upgrade --json` to check whether an SDK upgrade needs native project changes. When migrations are pending, read the skill and guides returned by that command. Apply them within the user's requested scope, or report the pending work. Do not mark migrations complete until their native changes have been validated.

Use the [nitro-ui skill](.agents/skills/nitro-ui/SKILL.md) to find and read the SDK package documentation relevant to the task.

Use [nitro-ui-migrate-react-native](.agents/skills/nitro-ui-migrate-react-native/SKILL.md) when porting an existing React Native or Expo app from source.

Use [nitro-ui-performance](.agents/skills/nitro-ui-performance/SKILL.md) when adding remote images, reviewing a feature for performance, or profiling the app.

`ios/` and `android/` are permanent, user-owned native projects. Native app settings and delegate customizations belong in those projects. Local Nitro modules live in `Modules/`, with their specs, Swift and Kotlin implementations, and native build manifests. `.nitro/` contains disposable build metadata and links to those sources. Run `bun run nitro-ui prepare` after changing module configuration or specs; do not edit generated files in `.nitro/`.

Bundled images (SVG or bitmap) become native resources during the build. After adding or changing one, rebuild with `bun run android` or `bun run ios`; reloading only JavaScript leaves the native resources stale and the new images render blank.

When NitroUI seems to be missing a feature, prop, or API, start with [nitro-ui-missing-api](.agents/skills/nitro-ui-missing-api/SKILL.md). For app-specific native functionality, use [nitro-ui-native-code](.agents/skills/nitro-ui-native-code/SKILL.md) to create or extend an app-local module or native view. The CLI scaffolds modules with `bun run nitro-ui module FeatureName`.

## Quick-add overlay (Android)

The floating bubble, its anchored menu and the add-form sheets run in a dedicated `:quickadd` process. NitroUI 0.3.0 supports one Activity per process, so this Activity must never be moved into the main process. The service and Activity live together in `Modules/QuickAddOverlay/`.

- `QuickAddOverlayService` owns the native bubble, drag/snap, notification, theme and foreground/background state.
- `QuickAddActivity` hosts the tiny NitroUI app in `src/quickadd/QuickAddOverlayApp.tsx`. It is translucent and its root is transparent.
- The menu is anchored to the bubble and reuses `QUICK_ADD_ACTIONS`/`QuickAddRow` from `QuickAddFab`. The close button must land exactly where the bubble was.
- MMKV runs in multi-process mode (`patches/nitro-mmkv@0.3.0.patch`). The main app reloads its store on resume through `reloadFromStorage` and the native resume bridge. Do not remove the multi-process patch while this feature exists.
- `patches/nitro-ui-navigation@0.3.0.patch` adds `OverlayNavigationMode` so only the overlay process paints navigation screens transparent. Do not upgrade NitroUI without revalidating it.
- Permission/onboarding lives in Perfil, not in the overlay. The setting is Android-only and defaults off.
- In debug, the overlay process can show the NitroUI “Dev Servers” picker if it was opened without the `NitroUIDevServerURL` launch extra. Choose “This computer”; release builds use the bundled `main.js`.
- Changing the module spec requires `bun run nitro-ui prepare` and a native rebuild. Do not stop the bubble service or emulator from scripts unless the user asks.

## Argent (Android device control)

Argent is installed globally (`argent` CLI + MCP server + skills) and is the preferred way to inspect and drive this app on a device or emulator. Do not add it as a project dependency.

- Devices: physical POCO X8 Pro (`HUQ8TK8DKZJBAQTW`, package `com.sanquincena`) and the `MobileDev_API_35` AVD. Confirm with Argent `list-devices` or `adb devices`.
- Build and install with `bun run android`; launch through Argent `launch-app` with the package name instead of tapping the launcher.
- **Antes de la primera acción de UI, lee y sigue [`.agents/skills/sanquincena-device-qa/SKILL.md`](.agents/skills/sanquincena-device-qa/SKILL.md).** Resume el protocolo del proyecto: manual una vez → graba/reproduce → edita solo la cola; `run-sequence` para cadenas conocidas; fragmentos `run:` para prefijos; `snapshot:`/`screenshot-diff` para píxeles. Sus `references/` se cargan solo cuando hacen falta.
- Reglas mínimas: `launch-app`/`restart-app` en vez de home/back en bucle; no `describe` después de cada toque; `await-ui-element`/`await-screen-idle` en vez de `sleep`; toca el campo antes de `keyboard` y usa `paste` solo para OTP/textos largos (excepción: el composer del asistente pierde caracteres con `keyboard`; usa `paste` y verifica); capturas con `includeImageInContext:false`; un solo agente usa el dispositivo a la vez.
- Flujos base en `.argent/e2e/` (`smoke-tabs`, `quick-add-form`, `assistant-query`); reprodúcelos con `argent e2e run .argent/e2e --device <serial>` antes de cambiar UI.
- This is a NitroUI app, not React Native: do not use the `argent-react-native-*`/Metro skills or the JS debugger/Metro tooling. Restrict Argent to native interaction, Android emulator/device setup, and system logs: `adb logcat` for logs and `argent-native-profiler` (Perfetto) for native traces.
- Do not stop the shared Argent tool-server, emulator services, or a dev server the user started unless they ask.
- After upgrading Argent (`argent update`), restart the agent so it reloads the MCP server and skills.

## Adaptive orchestration

For non-trivial tasks, proactively evaluate opportunities for parallel execution without requiring explicit user instructions.

- Identify dependencies and the critical path before implementation.
- Establish shared foundations, interfaces and architectural contracts first.
- Delegate independent work concurrently to subagents with isolated, minimal context and explicit file ownership.
- Continue working on non-conflicting tasks while subagents execute.
- Integrate and verify results centrally.
- Avoid delegation when coordination overhead exceeds its benefits.
- Optimize execution time, context usage and total token consumption, not the number of agents.
- Load [task-coordination-strategies](.agents/skills/task-coordination-strategies/SKILL.md), [parallel-feature-development](.agents/skills/parallel-feature-development/SKILL.md) and [dispatching-parallel-agents](.agents/skills/dispatching-parallel-agents/SKILL.md) when applicable.
- These skills come from Claude Code-oriented collections. Adapt their `TaskCreate`/`TaskUpdate`/`SendMessage` workflow concepts to this harness (subagents plus the project's own tracking), and never let coordination rules override the app's native/NitroUI constraints.
