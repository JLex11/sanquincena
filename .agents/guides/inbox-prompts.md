# Avisos de confirmación de la bandeja (Android)

> Cuando la app lee una notificación bancaria y arma un movimiento registrable,
> publica un aviso silencioso con **Registrar** e **Ignorar**. Registrar no abre
> la app: abre un sheet translúcido en su propio proceso.

## Invariantes

- **Una Activity por proceso.** El sheet vive en `:inboxaction` con una sola
  `InboxActionActivity`. Nunca lo muevas al proceso principal ni lo mezcles con
  `:quickadd`.
- **Registrar nunca abre `MainActivity`.** La acción es un
  `PendingIntent.getActivity` directo a `InboxActionActivity` (los trampolines
  de notificación están prohibidos desde Android 12: un receiver que llama
  `startActivity` se ignora).
- **El aviso se poda solo cuando el resultado es conocido.** Abrir el sheet no
  toca el aviso: `finishInboxAction()` manda `ACTION_RESOLVED` (oculta + poda) y
  el receiver cancela en Ignorar, swipe o arranque fallido. Un sheet que muere
  sin resolver (Home, watchdog) deja el aviso vivo para reintentar.
- **Un sheet resuelve un movimiento.** `onNewIntent` se ignora: un segundo
  Registrar con el sheet en pantalla deja su propio aviso intacto.
- **El sheet revalida la elegibilidad.** `inboxPromptEligibility` se vuelve a
  evaluar antes de confirmar; si la tarjeta emparejada desapareció, muestra
  error en vez de degradar la compra a gasto de efectivo.
- **Nada de datos sensibles fuera de la versión privada.** Monto, comercio,
  banco y billetera solo existen en la notificación privada; la versión pública
  (`setPublicVersion`) dice `SanQuincena · Tienes un movimiento por confirmar`
  y no lleva acciones.
- **En pantalla bloqueada no se muestra nada.** `VISIBILITY_SECRET` en el aviso
  y en el resumen: con el ajuste de Android por defecto (`contenido sensible`
  activo) un `VISIBILITY_PRIVATE` enseñaría el monto en el bloqueo. Al
  desbloquear, el aviso y sus acciones aparecen normalmente.
- **El dinero lo decide JS.** El nativo solo publica, cancela y encola acciones.
  La elegibilidad, el bolsillo, la tarjeta y la guardia de duplicados viven en
  `domain/inbox/actionable.ts` + `InboxStore.confirm`.
- **Solo `pending` con lectura clara.** Ítems `review` (monto ambiguo, pago de
  tarjeta, transferencia externa, otra moneda) se quedan en la bandeja. Una
  compra a tarjeta de crédito solo avisa si la tarjeta está emparejada.
- **El resumen lo escribe solo el proceso principal.** El nativo guarda
  `{id, línea}` por aviso en `sanquincena.inbox.prompts` y reconstruye
  «N movimientos por confirmar» al publicar y al resolver. El sheet
  (`:inboxaction`) nunca toca esas prefs —solo oculta su notificación y manda
  `com.sanquincena.inbox.RESOLVED`—: un SharedPreferences leído desde otro
  proceso queda viejo y el grupo mentiría.
- **JS publica solo el lote nuevo.** El resumen acumulado es del registro
  nativo; republicar candidatos viejos resucita avisos que el nativo descartó
  (app visible) o que otra superficie ya resolvió.
- **Un solo escritor por documento a la vez.** El sheet escribe el mismo MMKV
  `sanquincena.inbox` desde otro proceso; `InboxStore.reloadFromStorage()`
  corre antes de ingerir/confirmar/ignorar/deshacer y al reanudar.
- **Deshacer ignorado es temporal y local al proceso.** La bandeja ofrece ocho
  segundos para recuperar el último mensaje ignorado. El cuerpo original se
  conserva solo en memoria durante esa ventana y un breve margen; nunca se
  persiste en el ítem ignorado. Si el proceso termina o el ítem cambió, no se
  restaura una copia incompleta. Deshacer un registro fallido muestra el error
  en el sheet en vez de cerrarlo como si hubiera funcionado.

## Flujo

1. El listener captura (o `SmsReceiver`), encola y despierta a JS si vive.
2. `MessageInboxSync` recarga el buzón, ingiere y, si la captura y el ajuste
   «Pedir confirmación» están activos, resuelve cada ítem nuevo con
   `resolveInboxAction` y publica el lote.
3. El nativo descarta la publicación si la app está visible o si el canal está
   bloqueado, y agrupa por `sanquincena.inbox.prompts` con un resumen.
4. **Registrar** → `InboxActionActivity` en `:inboxaction`, que ejecuta el mismo
   `confirm()` del buzón y muestra saldo antes → después. Al cerrar manda
   `ACTION_RESOLVED`; auto-cierra a los 5 s. `Deshacer` sigue en la tarjeta
   registrada del buzón.
5. **Ignorar** → el receiver cancela el aviso y encola la acción; se aplica con
   el runtime vivo o en el próximo arranque.
6. Abrir la app cancela todos los avisos; tocar el cuerpo abre `BandejaSheet`.

## Piezas

| Capa | Archivo |
| --- | --- |
| Elegibilidad/plan compartido | `src/domain/inbox/actionable.ts` |
| Copy privado y público | `src/domain/inbox/prompt.ts` |
| Publicación, cancelación y cola | `src/state/MessageInboxSync.tsx` |
| Sheet | `src/inboxaction/InboxActionApp.tsx` + `src/screens/inbox/InboxActionSheet.tsx` |
| Rama raíz del proceso | `src/index.tsx` |
| Nativo | `Modules/MessageInbox/android/.../InboxPromptBridge.kt`, `InboxPromptReceiver.kt`, `InboxActionActivity.kt` |
| Ajuste y permiso | `src/screens/profile/CapturaTab.tsx`, `src/state/useMessageInboxPermissions.ts` |

## Constantes nativas

| Cosa | Valor |
| --- | --- |
| Canal / grupo | `sanquincena.inbox.prompts` |
| Resumen | id `4210` |
| Aviso por ítem | `("sq-inbox-" + itemId).hashCode()` |
| Acciones | `com.sanquincena.inbox.REGISTER` / `.IGNORE` |
| Resuelto / descartado | `com.sanquincena.inbox.RESOLVED` / `.DISMISSED` |
| Extra ítem | `com.sanquincena.inbox.ITEM_ID` |
| Extra abrir bandeja | `com.sanquincena.inbox.OPEN` |
| Cola de acciones | `filesDir/message-inbox/prompt-actions.jsonl` |

## Límites conocidos

- Si el proceso muere **antes** de analizar, no hay aviso: la captura se analiza
  al abrir la app. El análisis es JS.
- Un movimiento capturado con la app visible no genera aviso: queda `pending`
  en la bandeja y no se republica al pasar a segundo plano.
- Si el fabricante no muestra el banner por ser silencioso, el aviso queda en la
  bandeja de notificaciones: las acciones siguen ahí.
- Si el permiso `POST_NOTIFICATIONS` falta o el canal está bloqueado, no se
  publica; el buzón y el ajuste siguen funcionando. Si el sistema ya no muestra
  el diálogo, «Activar avisos» abre los ajustes del canal.
- Widget/asistente pueden quedar unos segundos atrás tras confirmar desde el
  sheet; el sheet muestra el saldo ya confirmado.

## QA

1. SMS real al emulador con captura activa y la app en segundo plano:
   `adb emu sms send 85540 "Daviplata: pagaste 45.900 en D1. Saldo: 1.204.100"`.
2. Dos o tres seguidos: debe salir un solo grupo con «N movimientos por confirmar».
3. Bloquear el teléfono: solo el texto público, sin monto ni acciones.
4. Registrar sin abrir la app: `dumpsys activity activities | grep -i Resumed`
   debe mostrar `InboxActionActivity`, nunca `MainActivity`.
5. Saldo antes → después, `Deshacer`, doble toque, `am kill` antes de Ignorar,
   duplicado y compra a tarjeta emparejada.
