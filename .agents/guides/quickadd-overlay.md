# Quick-add overlay (Android) — guía de proceso

Detalle operativo del overlay de alta rápida. Invariantes resumidas en `AGENTS.md`; patrón visual en `.agents/design-system/04-features.md` §2. Versión de NitroUI y parches vigentes: `docs/patches.md` (no fijar versión aquí).

The floating bubble, its anchored menu and the add-form sheets run in a dedicated `:quickadd` process. NitroUI supports one Activity per process, so this Activity must never be moved into the main process. The service and Activity live together in `Modules/QuickAddOverlay/`.

- `QuickAddOverlayService` owns the native bubble, drag/snap, notification, theme and foreground/background state.
- `QuickAddActivity` hosts the tiny NitroUI app in `src/quickadd/QuickAddOverlayApp.tsx`. It is translucent and its root is transparent.
- The menu is anchored to the bubble and reuses `QUICK_ADD_ACTIONS`/`QuickAddRow` from `QuickAddFab`. The close button must land exactly where the bubble was.
- MMKV runs in multi-process mode (`patches/nitro-mmkv@0.5.0.patch`). The main app reloads its store on resume through `reloadFromStorage` and the native resume bridge. Do not remove the multi-process patch while this feature exists.
- `QuickAddActivity.onResume` also signals its own process-local bridge. Keep the subscription in `QuickAddOverlayContent` so returning from `:inboxaction` updates the balance preview without discarding an open draft.
- `patches/nitro-ui-navigation@0.5.0.patch` adds `OverlayNavigationMode` so only the overlay process paints navigation screens transparent. Do not upgrade NitroUI without revalidating it.
- Permission/onboarding lives in Perfil, not in the overlay. The setting is Android-only and defaults off.
- In debug, the overlay process can show the NitroUI “Dev Servers” picker if it was opened without the `NitroUIDevServerURL` launch extra. Choose “This computer”; release builds use the bundled `main.js`.
- Changing the module spec requires `bun run nitro-ui prepare` and a native rebuild. Do not stop the bubble service or emulator from scripts unless the user asks.
