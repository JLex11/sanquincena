---
name: sanquincena-project-map
description: Locate SanQuincena files, routes, store actions, domain glossary, invariants and known rework traps before exploring the codebase. Use when starting work in this repo, when you need the right file for a task, or after moving routes, screens, store actions or primitives.
---

# Mapa del proyecto y glosario — SanQuincena (índice)

> Lee solo la(s) referencia(s) de tu área. No cargues todo el mapa: son ~258 KB pensados para consulta por sección, no para pegarse enteros en contexto.
> **Fuente de verdad:** el código y las pruebas. Este índice solo orienta; si algo no coincide, gana el código.
> **Documentos hermanos:** [AGENTS.md](../../../AGENTS.md) (reglas), [design-system.md](../../design-system.md) (índice UI/tokens; detalle en `design-system/`), [motion.md](../../motion.md) (animaciones), [docs/patches.md](../../../docs/patches.md) (parches NitroUI), [README.md](../../../README.md) (producto).

## Lee solo lo que necesitas

| Si vas a… | Lee |
| --- | --- |
| Entender la app en 30 s o saber qué capa toca tu cambio | `references/01-overview.md` y como mucho `references/02-inventory-layers.md` |
| Buscar dónde vive un archivo (raíz/estado/UI, dominio, componentes, pantallas, nativos, tests) | La referencia de inventario de esa capa (`02`–`07`) |
| Preguntarte "quiero hacer X, ¿por dónde empiezo?" | `references/08-task-routes.md` |
| Tocar navegación: árbol, rutas, convenciones shared-elements/tabs | `references/09-navigation-tree.md`, `10-navigation-routes.md`, `11-navigation-conventions.md` (solo la que aplique) |
| Entender términos del negocio (cuota, ciclo, bolsillo…) | `references/12-glossary-domain.md` |
| Entender términos técnicos (MMKV, selectores, proyección…) | `references/13-glossary-technical.md` |
| Tocar estado, persistencia o acciones del store | `references/14-state-data-actions.md` |
| Cambiar algo que "siempre se hizo así" | `references/15-invariants.md` — léelo antes de tocar store, dominio o navegación |
| Perseguir un bug o un síntoma ya visto | `references/16-known-traps.md` |
| Repartir trabajo entre agentes en paralelo | `references/17-parallel-work.md` |
| Elegir cómo verificar según el tipo de cambio | `references/18-verification.md` |
| Ubicar dónde van los tests | `references/19-test-map.md` |
| Buscar código con grep/recetas | `references/20-search-recipes.md` |
| Contexto histórico de sesiones revisadas (2026-12-04) | `references/21-sessions-reviewed.md` (raramente necesario) |
| Actualizar este mapa | `references/22-maintenance.md` |

No cargues todas: cada referencia es independiente y varias rondan las 15–35 KB.

## Mantenimiento

Actualiza la referencia correspondiente en el mismo cambio cuando muevas rutas, pantallas, primitivas o acciones del store, o descubras una trampa nueva. El antiguo `.agents/project-map.md` quedó como stub índice que apunta aquí; los detalles de UI van en el índice `design-system.md` y su carpeta `design-system/` (01–05), los de parches en `docs/patches.md` y las reglas en `AGENTS.md`.
