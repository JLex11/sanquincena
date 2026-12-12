# Share target (Android)

Compartir una o varias imágenes desde otra app abre SanQuincena como destino de `ACTION_SEND`/`ACTION_SEND_MULTIPLE` con `image/*`; el intent lo recibe `MainActivity`.

- Las imágenes se copian y normalizan en el proceso principal con `ReceiptScanner` (la misma tubería que el photo picker) y quedan en la cola nativa `files/receipt-share/pending.json`.
- El selector del sistema muestra dos entradas: «SanQuincena» (comprobantes) y «SanQuincena · Documentos» (`activity-alias` `.ShareDocumentActivity` → `MainActivity`, sin filtro LAUNCHER). El bridge etiqueta la cola con `destination: 'vehicle_document'` solo cuando todo lo encolado llegó por el alias; una cola mixta drena como destino regular.
- JS drena esa cola con `ReceiptShareSync` en arranque y resume y encola los comprobantes en `ReceiptStore`. Una sola imagen compartida **con moto registrada** queda retenida (`awaitingDestination`, sin OCR) y abre `SharedImageDestinationSheet` para elegir destino: comprobante (flujo normal) o documento de la moto (adopta la página al almacén `PocketQr` vía `adoptReceiptPageAsVehicleDocument`, pide el tipo y navega a Mi moto). Cerrar el sheet sin elegir = comprobante. Sin moto registrada o con varias imágenes, el flujo es el directo de siempre (revisión o lista con aviso). No muevas el intake a JS ni cambies la regla de una Activity por proceso.
- En QA, un share en frío con una build debug normal puede abrir el selector de Dev Servers; usa `debugBundled` para probar el arranque en frío.
