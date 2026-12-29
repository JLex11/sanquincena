# De la captura al cierre de quincena

Una compra de $45.000 debe figurar una sola vez en el historial y en los gastos de la quincena. Si el saldo digitado ya la incluye, se puede guardar solo en el historial.

## Qué se guarda

- [registerPaidRule](../../src/state/registerPaidRule.ts) prepara la regla, el pago, la entrada del historial y el efecto en el bolsillo. Guarda el estado financiero completo en una sola escritura. Un conflicto o un fallo al guardar no deja una regla pendiente. Las altas programadas siguen usando `upsertRule`.
- [Comprobantes](../../src/state/ReceiptStore.tsx) recarga la Bandeja y el estado financiero al confirmar. [La revisión](../../src/domain/receipt/confirmationSafety.ts) usa el importe, la fecha, la dirección y el comercio corregidos. Una coincidencia requiere confirmación explícita. Si cambia durante la revisión, se vuelve a mostrar la advertencia.
- [El detector](../../src/domain/receipt/identity.ts) excluye ajustes, aperturas, transferencias internas y rendimientos de las compras duplicadas. Un ajuste del mismo día, bolsillo e importe con signo impide el registro automático. El usuario puede elegir solo historial o afectar el saldo.
- [Ajustar saldo](../../src/screens/resumen/AjustarSaldoSheet.tsx) ofrece revisar un comprobante pendiente si explica la diferencia de un solo bolsillo. Abrirlo conserva el importe digitado y no aplica un ajuste. Se omiten posibles duplicados y comprobantes que coincidan con un ajuste previo.

## Pruebas reproducibles

Ejecutar desde la raíz del proyecto.

```sh
bun test src/domain/__tests__/captureClosingFlow.test.ts src/domain/__tests__/balanceReview.test.ts src/domain/receipt/__tests__/confirmationSafety.test.ts src/state/__tests__/registerPaidRule.test.ts src/storage/__tests__/financialWriteConcurrency.test.ts
```

| Escenario desde $100.000 | Saldo | Gastos del cierre | Movimientos económicos |
| --- | ---: | ---: | ---: |
| Ajustar el saldo real a $55.000 | $55.000 | $0 | 0 |
| Registrar la compra anterior solo en el historial | $55.000 | $45.000 | 1 |
| Registrar dos compras legítimas iguales con efecto en caja | $10.000 | $90.000 | 2 |
| Deshacer una copia si la segunda compra fue un error | $55.000 | $45.000 | 1 |

## Validación en Android

Se utilizó un emulador API 35 x86_64 temporal y una compilación de prueba con datos sintéticos. Los importes se obtuvieron del texto de un comprobante de prueba mediante el analizador de la app. No se probó la cámara ni el reconocimiento de imágenes.

1. En **Hoy → Ver desglose → Ajustar saldo**, escribir $55.000. Con el teclado abierto, desplegar las explicaciones y elegir el comprobante por $45.000. Abrirlo, registrar y volver. La pantalla mostró «Saldo registrado · $55.000» y «Listo». Se recorrió en claro y se repitió en oscuro tras corregir el cierre del teclado.
2. Con el ajuste a $55.000 ya aplicado, abrir **Plata → Comprobantes**. Elegir «Elegir solo historial» y «Guardar en historial». La compra pasó a registrada y Plata conservó $55.000.
3. Con los proveedores de la app y MMKV, se simuló un error al escribir la ficha del comprobante después de guardar el movimiento. Tras reiniciar la app seguían un gasto de $45.000 y un comprobante pendiente. El reintento sin aprobación no escribió nada. Al confirmar expresamente una segunda compra igual, quedaron dos gastos por $90.000 y $10.000 de saldo. En otra ejecución, el registro solo en historial dejó un gasto de $45.000 y $55.000 de saldo.
4. En una prueba aislada del bloqueo Java un proceso adquirió el archivo, otros dos no pudieron adquirirlo y un cuarto pudo hacerlo tras liberarlo. [La sesión financiera](../../src/storage/financialSession.ts) compara el documento leído con el actual dentro del bloqueo.

## Aviso de Android mientras se escribe en la burbuja

Validado en un emulador API 35 con el paquete de desarrollo, el permiso de superposición y el acceso a notificaciones habilitados. Una app emisora de pruebas (`org.example.sqnotifqa`) incluida en la lista permitida publicó notificaciones sintéticas mediante Android. La captura pasó por el servicio de escucha de la app. Se comprobaron tres procesos vivos al tocar «Registrar» en el panel del sistema.

1. Desde $100.000, recibir una compra de $45.000 con la app visible. Dejarla pendiente en Bandeja. Con la app en segundo plano, registrar desde el aviso una compra de $12.000 en D1. Deben quedar $88.000.
2. Abrir **Burbuja → Gasté** y escribir $7.000 sin guardar. La vista previa debe mostrar $88.000 → $81.000.
3. Publicar «Davivienda: Compraste $15.000 en EXITO.» y tocar **Registrar**. El aviso en `:inboxaction` muestra $88.000 → $73.000.
4. Al volver a `:quickadd`, comprobar que el monto sigue en $7.000 y la vista previa cambia a $73.000 → $66.000. Guardar una vez. Antes de la corrección, el formulario conservaba el saldo previo y el control de concurrencia rechazaba el primer intento.
5. Volver a **Hoy** y reiniciar la app. En ambas lecturas se vieron $66.000, tres gastos y un mensaje pendiente. MMKV contenía tres reglas y tres entradas en el libro.

La prueba intercala las acciones de los procesos. El bloqueo de escrituras simultáneas se comprobó por separado. Para iOS, consultar [Comprobantes en iOS](captura-ios.md).

## Límites

La ficha de Bandeja o Comprobantes se guarda por separado del estado financiero. Si se interrumpe ese paso, el elemento puede quedar pendiente. Se debe revisar la coincidencia antes de volver a confirmar. La prueba de interrupción inyectó un fallo controlado, sin forzar un apagado durante la escritura. Las notificaciones procedían del emisor de prueba, sin conexión con un banco.
