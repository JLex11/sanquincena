# Permiso de SMS (Android)

SanQuincena lee SMS **solo** para detectar avisos de transacción de bancos y proponerlos en la
bandeja. No se envía nada a un servidor: el análisis es local y el resultado vive en MMKV.

## Por qué existe

- Las notificaciones de las apps de bancos funcionan en todas las versiones, pero Android 15+
  redacta el contenido de notificaciones sensibles (`MessagingStyle`) para listeners no
  confiables: el listener recibe `"Sensitive notification content hidden"`. La permission
  `RECEIVE_SENSITIVE_NOTIFICATIONS` es `signature|role` y no está disponible para apps normales.
- Por eso el camino fiable en Android 15+ es `RECEIVE_SMS`: recibe el SMS real aunque las
  notificaciones estén redactadas o silenciadas.

## Qué hace la app

- `Modules/MessageInbox/.../SmsReceiver.kt` recibe `SMS_RECEIVED`, une las partes de un SMS
  multiparte y lo encola en la misma cola JSONL que las notificaciones.
- Solo captura si el usuario activó **Capturar SMS** en Perfil y concedió el permiso.
- `analyzeMessage` descarta OTP, marketing, login, recordatorios y conversaciones. Los SMS que
  no parecen un movimiento bancario no se guardan.
- Retención: cola nativa de 200 mensajes / 7 días; items de bandeja podados a 30 días; `rawBody`
  se borra al confirmar o ignorar.
- Duplicados: la notificación del banco, el SMS del sistema y el mismo SMS por notificación se
  unifican por identidad (emisor, tipo, monto, fecha; cuenta/comercio como comodín en 30 min).

## Declaración para Google Play

Permiso declarado: `android.permission.RECEIVE_SMS` (grupo SMS). No se declara `READ_SMS`,
`SEND_SMS` ni acceso al registro de llamadas.

Texto sugerido para el formulario (inglés):

> SanQuincena is a personal finance app. RECEIVE_SMS is used only to detect bank transaction
> alerts (purchases, deposits and card payments) sent by the user's banks, so they can be
> reviewed and confirmed as draft transactions. SMS content is processed entirely on-device,
> is never uploaded, shared or sold, and non-financial messages are discarded without being
> stored. The feature is optional, requires an explicit in-app disclosure and a runtime
> permission, and can be disabled at any time in the app settings.

Disclosure mostrada antes de pedir el permiso (Perfil → Detección de transacciones → SMS del
sistema): la tarjeta explica que solo se procesan avisos bancarios, que nada sale del teléfono y
que el permiso es opcional.

## QA

```bash
adb shell pm grant com.sanquincena android.permission.RECEIVE_SMS   # build debug
adb emu sms send 87400 "Bancolombia: Compraste COP47.000,00 en CARULLA con tu T.Cred *1234, el 08/12/2026 a las 17:47."
```

Luego: Perfil → SMS del sistema → «Capturar SMS», y la bandeja debe mostrar un pendiente con
monto 47.000 y comercio CARULLA. Un SMS personal no debe crear items.
