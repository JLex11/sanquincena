# Asistente · Fase 3.5: vista previa y confianza visual

> Estado: completada · 2026-12-05 · Base: commit `860b725`.
> Objetivo: compactar la vista previa en vivo, dar datos reales de rendimiento al seed y cerrar la QA visual de las tarjetas nuevas.
>
> **Resultado:** 874 pruebas en 52 archivos. Suite Argent de 14 flujos, dos pasadas en verde. Vista previa compacta, seed de rendimiento con deep link y QA en tema claro verificados en emulador.

## 1. Lanes

### Lane 0 · Integración, seed, e2e y QA (principal)

- Seed de ejemplo con un `yield_accrual` ya incluido en el saldo inicial.
- Flujo e2e de rendimientos: consulta → Ver detalle → Línea temporal con filtro.
- QA visual en tema claro y texto grande; restaurar preferencias.
- Suite, docs y commit.

### Lane A · Vista previa compacta

**Archivos:** `livePreview.ts`, `LiveAnswerPreview.tsx`, `AssistantScreen.tsx` y pruebas.

- Modelo compacto para métricas, desglose, tendencia, eventos, deudas, cobros y proyección.
- Tarjeta compacta con cifra, caption y botón «Responder».
- Aclaraciones y comparaciones conservan la tarjeta completa.
- Los chips de la vista previa parchean la consulta viva, no la última congelada.

## 2. Criterios

- Escribir una consulta muestra una tarjeta compacta, no la tarjeta completa.
- «Responder» congela la respuesta con el mismo query y el mismo monto.
- Una aclaración sigue mostrando sus chips completos.
- «cuánto rendí este mes» muestra `12.345` en el ejemplo y abre Línea temporal en Rendimientos.
- La suite determinista sigue en verde.
