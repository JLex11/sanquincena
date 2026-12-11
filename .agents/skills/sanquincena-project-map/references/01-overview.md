> Parte del mapa del proyecto SanQuincena (skill `sanquincena-project-map`). Índice: `../SKILL.md`. Si el código y este texto difieren, gana el código.

## 1. En 30 segundos

SanQuincena es una app **nativa** de finanzas personales en COP para Android e iOS. Usa
**NitroUI 0.5.0 + Bun**, no React Native ni Expo. Todo se guarda localmente con MMKV; no hay
backend. La app tiene tres pestañas que responden tres preguntas: **Hoy** (¿cuánto puedo gastar?),
**Plan** (¿qué viene y cómo voy?) y **Plata** (¿dónde está mi plata y qué pasó?). Los detalles
usan _shared elements_ y los formularios viven en _bottom sheets_.

```text
src/index.tsx
  └─ src/App.tsx                       providers, tema y recuperación global
      └─ src/navigation/RootNavigator.tsx
          ├─ 3 tabs → pilas propias (Hoy, Plan, Plata)
          └─ pila raíz → Perfil, respaldo y formularios de alta rápida
              └─ src/screens/**  ←  UI de cada flujo
                  ├─ src/components/ui/**  ←  primitivas compartidas
                  ├─ src/state/FinancialStore.tsx  ←  estado y acciones
                  │   └─ src/domain/**  ←  reglas puras
                  │       └─ src/storage/**  ←  MMKV / repositorio
                  └─ src/theme/tokens.ts  ←  paleta, spacing, tipografía
```

En Android, `src/index.tsx` elige entre `App` y `src/quickadd/QuickAddOverlayApp.tsx` según el
proceso. La burbuja flotante y su Activity viven en el proceso `:quickadd`; no las muevas al
proceso principal (NitroUI 0.5.0 solo permite una Activity por proceso).

Regla de oro: **no empieces con `find .`**. Busca la tarea en la tabla de la sección 3, abre los
archivos en el orden indicado y solo después explora vecinos.

