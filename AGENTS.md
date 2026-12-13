# NitroUI app

Before exploring the codebase, load the `sanquincena-project-map` skill (`.agents/skills/sanquincena-project-map/SKILL.md`) and read only the reference(s) for your task area — do not read the whole map: annotated files, task routes, navigation routes, domain glossary, invariants and known rework traps. Use it to jump straight to the right files, and update the corresponding reference when you move routes, store actions or primitives.

For any UI work, start at the design-system index (`.agents/design-system.md`) and read only the subdoc for your area (`design-system/01–05`); its migration to motion lives in `.agents/motion.md`.

For new or redesigned UI, identify the user's main decision and primary action before choosing components. Follow Mi moto for continuous screen layouts and Simulaciones for interactive sheets (design system 04, sections 4 and 10). Group related rows with alignment, spacing and typography first. Reserve cards for independent units. Give icons, rounded surfaces and semantic colors a clear role. Check the composition in both themes, including long COP amounts and relevant empty or urgent states. Treat feature-local examples as references and verify shared exports before importing them.

## Orchestration gate

Before non-trivial work, decide how to split it:

- **Work sequentially (no subagents)** only for small or tightly coupled changes (1–3 files in a single layer).
- **Parallelize after a minimal base** whenever there are 2+ independent slices (e.g. 3+ unrelated failures, or a feature touching contracts/state + UI + tests/docs spanning 4+ files):
  1. Write a short ownership plan and implement/freeze the shared contracts first.
  2. Dispatch independent slices in parallel with explicit **owned** and **read-only** files so subagents never edit the same file.
  3. Load `task-coordination-strategies`, `parallel-feature-development`, or `dispatching-parallel-agents` only if the dependency graph is complex (not required for straightforward UI/tests/docs splits).

The imported skills mention Claude Code tool names (`TaskCreate`/`TaskUpdate`/`SendMessage`); map those concepts to subagents here, and never let coordination rules override this app's native/NitroUI constraints.

Before working on this app, run `bun run nitro-ui upgrade --json` to check whether an SDK upgrade needs native project changes. When migrations are pending, read the skill and guides returned by that command. Apply them within the user's requested scope, or report the pending work. Do not mark migrations complete until their native changes have been validated. (Current SDK version and patches: `docs/patches.md` — do not hardcode a version elsewhere.)

Use the [nitro-ui skill](.agents/skills/nitro-ui/SKILL.md) to find and read the SDK package documentation relevant to the task.

Read [motion.md](.agents/motion.md) before adding or adjusting animations: primitives, timing tokens, exit-mount pattern and known traps.

Use [nitro-ui-migrate-react-native](.agents/skills/nitro-ui-migrate-react-native/SKILL.md) when porting an existing React Native or Expo app from source.

Use [nitro-ui-performance](.agents/skills/nitro-ui-performance/SKILL.md) when adding remote images, reviewing a feature for performance, or profiling the app.

`ios/` and `android/` are permanent, user-owned native projects. Native app settings and delegate customizations belong in those projects. Local Nitro modules live in `Modules/`, with their specs, Swift and Kotlin implementations, and native build manifests. `.nitro/` contains disposable build metadata and links to those sources. Run `bun run nitro-ui prepare` after changing module configuration or specs; do not edit generated files in `.nitro/`.

Bundled images (SVG or bitmap) become native resources during the build. After adding or changing one, rebuild with `bun run android` or `bun run ios`; reloading only JavaScript leaves the native resources stale and the new images render blank.

When NitroUI seems to be missing a feature, prop, or API, start with [nitro-ui-missing-api](.agents/skills/nitro-ui-missing-api/SKILL.md). For app-specific native functionality, use [nitro-ui-native-code](.agents/skills/nitro-ui-native-code/SKILL.md) to create or extend an app-local module or native view. The CLI scaffolds modules with `bun run nitro-ui module FeatureName`.

## Quick-add overlay (Android) — invariants

The floating bubble and its add-form sheets run in a dedicated `:quickadd` process: **one Activity per process — never move that Activity into the main process**, and do not remove the multi-process MMKV patch while the feature exists. Full detail (service/Activity, patches, debug picker): [guides/quickadd-overlay.md](.agents/guides/quickadd-overlay.md). Visual pattern: DS `04-features` §2.

## Share target (Android) — invariants

Shared images (`ACTION_SEND`/`ACTION_SEND_MULTIPLE` `image/*`) are received by `MainActivity` and normalized in the main process — **do not move the intake to JS**. The system sheet shows two entries: the regular one and the «SanQuincena · Documentos» activity-alias (`.ShareDocumentActivity` → `MainActivity`), which preselects the vehicle-document destination; a single shared image with a registered vehicle is held for the destination chooser instead of going straight to OCR. Full detail: [guides/share-target.md](.agents/guides/share-target.md).

## Avisos de confirmación de la bandeja (Android) — invariantes

Cuando la captura arma un movimiento registrable, el aviso del sistema ofrece Registrar/Ignorar. **Registrar no abre la app**: abre un sheet translúcido en `:inboxaction` (una Activity por proceso, nunca en `:quickadd` ni en el proceso principal) mediante un `PendingIntent.getActivity` directo: los trampolines de notificación están prohibidos desde Android 12. El nativo solo publica, cancela y encola; la elegibilidad, el bolsillo, la tarjeta y la guardia de duplicados viven en JS. Solo avisan los ítems `pending` claros. Detalle: [guides/inbox-prompts.md](.agents/guides/inbox-prompts.md).

## Argent (Android device control) — invariants

Argent (global install; never a project dependency) is the preferred way to drive a device/emulator. **Before the first UI action, read and follow [`.agents/skills/sanquincena-device-qa/SKILL.md`](.agents/skills/sanquincena-device-qa/SKILL.md)** — it holds the full protocol (lock por serial obligatorio vía `bun run device:lock acquire`, `argent:guard` antes de cada bloque, grabar/reproducir, un solo agente por serial). This is a NitroUI app, not React Native: never use `argent-react-native-*`/Metro skills. Do not stop the shared Argent tool-server or a dev server the user started unless asked. **POCO de físico:** lleva la *dev release* firmada con la keystore DEV del repo — actualízalo reinstalando la variante `--release`; nunca lo desinstales para cambiar de firma (`debug`/`debugBundled` fallan con `INSTALL_FAILED_UPDATE_INCOMPATIBLE` y desinstalar borra los datos). Tras `argent update`, reinicia la sesión del agente para recargar el MCP server y las skills.
