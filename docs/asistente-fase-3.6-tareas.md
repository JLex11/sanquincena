# Asistente · Fase 3.6: accesibilidad y transferencia ejecutable

> Estado: completada · 2026-12-05 · Base: commit `63d86e1`.
> Objetivo: escalar la tipografía con el ajuste del sistema y permitir confirmar una transferencia desde el handoff, sin salir del chat, con undo.
>
> **Resultado:** 883 pruebas en 53 archivos. Módulo nativo `getFontScale`, tipografía 1–1.3, transferencia directa con inversa, build Android validado y 14 flujos e2e en dos pasadas antes de la QA física.
>
> **QA física (POCO `HUQ8TK8DKZJBAQTW`):** build instalado y app arrancada; se validaron vista previa compacta con teclado, tipografía escalada, «Responder», handoff de transferencia directa, refresco de respuesta y el formulario de transferencia. Se corrigieron dos hallazgos reales: el composer descartaba `markedTextRange` en Android y «Responder» quedaba oculto con el teclado abierto (ahora hay modo compacto). El runner no soporta `paste` en dispositivo físico; la entrada se hizo con `adb shell input text` carácter por carácter. El undo de transferencia quedó cubierto por e2e en emulador tras un Fast Refresh; TalkBack no se activó para no alterar el dispositivo. iOS sigue no disponible en este entorno.

## 1. Lanes

### Lane A · Tipografía dinámica

**Archivos:** `Modules/AccessibilityControl` (spec + Android/iOS), `src/theme/tokens.ts`, helper de escala y pruebas.

- `getFontScale()` nativo (Android `Resources.getSystem().configuration.fontScale`; iOS `UIFontMetrics`).
- `useTheme` escala `fontSize` y `lineHeight` con clamp 1–1.3.
- Si el módulo falla, la app sigue con escala 1.

### Lane B · Transferencia en dos pasos

**Archivos:** `HandoffCard`, `AssistantScreen`, `useChatSession`, `chatActions`, `ReceiptCard`.

- El handoff de transferencia ofrece «Transferir ahora» además de «Abrir formulario».
- La confirmación ejecuta `transferBetweenPockets`, agrega recibo y undo.
- El undo crea la transferencia inversa; nunca borra historia.

### Lane 0 · Integración, QA y cierre

- Build nativo, e2e de transferencia confirmada y de tipografía.
- Auditoría de etiquetas de accesibilidad (TalkBack tree), POCO/iOS documentados como no disponibles.
- Docs, suite y commit.

## 2. Criterios

- Con texto extra-large, las tarjetas y botones del asistente escalan sin recortes.
- «pasa 100 mil a la remunerada» → «Transferir ahora» mueve los bolsillos y deja un recibo con Deshacer.
- «Deshacer» restaura los saldos con una transferencia inversa.
- «Abrir formulario» sigue disponible y el formulario conserva el prefill.
- Suite determinista en verde.
