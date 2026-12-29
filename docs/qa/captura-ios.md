# Comprobantes en iOS

El recorrido en iOS empieza en **Plata → Comprobantes → Subir desde galería**. La app usa Apple Vision para leer la imagen. Los avisos bancarios de Android y la burbuja no están disponibles en iOS.

## Comprobaciones desde Linux

Con las dependencias del proyecto instaladas, ejecutar desde la raíz.

```sh
bun run nitro-ui prepare
qa=$(mktemp -d)
bun run nitro-ui bundle --release --platform ios --asset-catalog "$qa/Assets.xcassets" --output "$qa/app.bundle"
grep -Fq 'app.financialwritelock.FinancialWriteLock' "$qa/app.bundle"
grep -Fq 'financialwritelock::registerHybridClasses()' .nitro/app/Sources/NitroUIApp.cpp
grep -Fq 'nitroUIRegisterAppModules()' ios/NitroUI/AppDelegate.swift
bun test src/domain/__tests__/captureClosingFlow.test.ts src/domain/__tests__/balanceReview.test.ts src/domain/receipt/__tests__/confirmationSafety.test.ts src/state/__tests__/registerPaidRule.test.ts src/storage/__tests__/financialWriteConcurrency.test.ts
```

El paquete de JavaScript para iOS se generó con su catálogo de recursos. Rolldown emitió avisos sobre directivas de módulos en dependencias. Las 23 pruebas compartidas pasaron. Se verificaron el enlace al archivo Swift, las firmas generadas por Nitrogen, el registro en C++ y su llamada desde el delegado de la app.

En [Swift](../../Modules/FinancialWriteLock/ios/HybridFinancialWriteLock.swift), `tryAcquire()` devuelve `true` y `release()` no realiza operaciones. La app de iOS tiene un único proceso escritor. [La sesión financiera](../../src/storage/financialSession.ts) sigue comprobando la versión del documento antes de guardar. Si se incorpora una extensión que escriba en el mismo almacén, habrá que revisar esta suposición.

## Prueba pendiente en macOS

La compilación y el simulador requieren Xcode con soporte para la versión de Swift declarada en [Package.swift](../../Modules/FinancialWriteLock/Package.swift). Usar un simulador de pruebas sin datos personales. Elegir el UDID de la lista y sustituirlo en los comandos.

```sh
xcrun simctl list devices available
UDID='UDID_DEL_SIMULADOR'
xcrun simctl bootstatus "$UDID" -b
bun run ios --device "$UDID" --release
```

Preparar dos imágenes de prueba con el mismo comercio, fecha actual, total de $45.000 y pago en efectivo. Usar dos fotos distintas para que la segunda comprobación no dependa del hash de la primera. Importarlas a Fotos con `xcrun simctl addmedia "$UDID" compra-a.png compra-b.png`.

Para cada caso, partir de un perfil de prueba independiente con saldo operativo de $100.000, sin gastos y con registro de comprobantes en **Manual**. Verificar la lectura de Vision antes de tocar los campos. Si falla la lectura, anotar el fallo y corregir los datos manualmente para comprobar el resto del flujo.

1. **Conciliación desde Hoy**. Dejar la primera imagen pendiente. En **Hoy → Ver desglose → Ajustar saldo**, escribir $55.000 y elegir el comprobante. Al registrar, comprobar un gasto de $45.000 y saldo de $55.000.
2. **Ajuste anterior**. Ajustar primero a $55.000 e importar después la primera imagen. Elegir **Elegir solo historial → Guardar en historial**. Comprobar que el saldo se mantiene en $55.000 y el gasto figura una vez en el cierre.
3. **Dos compras legítimas**. Registrar la primera compra, importar la segunda y confirmar que se muestra una advertencia. Cancelar debe conservar $55.000. Confirmar expresamente que es otra compra debe dejar $10.000 y dos gastos que suman $90.000.
4. **Persistencia**. Tras cada caso, cerrar y relanzar la app con los comandos siguientes y comprobar que los importes y el número de gastos coinciden. El relanzamiento comprueba persistencia después de guardar. El fallo entre escrituras se detalla en [la prueba de Android](captura-cierre.md).

```sh
xcrun simctl terminate "$UDID" com.sanquincena
xcrun simctl launch "$UDID" com.sanquincena
```
