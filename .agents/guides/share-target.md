# Share target (Android)

Compartir una o varias imágenes desde otra app abre SanQuincena como destino de `ACTION_SEND`/`ACTION_SEND_MULTIPLE` con `image/*`; el intent lo recibe `MainActivity`.

- Las imágenes se copian y normalizan en el proceso principal con `ReceiptScanner` (la misma tubería que el photo picker) y quedan en la cola nativa `files/receipt-share/pending.json`.
- JS drena esa cola con `ReceiptShareSync` en arranque y resume, encola los comprobantes en `ReceiptStore` y navega a la revisión o a la lista con un aviso. No muevas el intake a JS ni cambies la regla de una Activity por proceso.
- En QA, un share en frío con una build debug normal puede abrir el selector de Dev Servers; usa `debugBundled` para probar el arranque en frío.
