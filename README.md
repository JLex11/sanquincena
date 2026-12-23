# SanQuincena

Aplicación nativa de proyección financiera personal para Android e iOS, construida con NitroUI y Bun. El nombre visible es **SanQuincena** y el identificador de la aplicación es `com.sanquincena` en ambas plataformas.

## Funcionalidades

La aplicación está organizada en **cuatro pestañas principales** (`Hoy`, `Plan`, `Plata` y `Asistente`), un menú lateral con accesos directos y Perfil, y un botón flotante de alta rápida.

- **Hoy**: un solo número con lo que puedes gastar al día hasta el próximo pago, desglose interactivo del disponible, histograma de próximos pagos, alertas de atraso o colchón, metas activas e historial por fecha efectiva con búsqueda y gráfico diario arrastrable.
- **Plan**: proyección de caja a 90 días o 12 meses con panel diario, línea temporal con calendario, deudas, metas, vehículo (**Mi moto / Mi carro**), prestaciones, colchón, **Resumen anual («modo Renta»)** exportable a CSV y simuladores de escenarios (`WhatIf`, solo en modo avanzado).
- **Plata**: bolsillos ilimitados con nombre, tasa E.A. propia, referencia de cuenta (`accountRef`) y **QR para recibir**; reglas recurrentes (con soporte opcional de **suscripciones en USD con TRM automática oficial SFC** desde `datos.gov.co`, caché local MMKV y edición manual), historial, sobres con ritmo de gasto mensual, calendario de suscripciones y captura de movimientos.
- **Asistente (local)**: 4.ª pestaña conversacional determinista con router semántico local, historial de sesiones, consultas compuestas con tarjetas interactivas (ver [docs/asistente-cobertura.md](docs/asistente-cobertura.md)), borradores de movimientos/metas/repartos y un modelo local de *embeddings* opcional (beta en Android).
- **Bandeja de captura y avisos**: detecta notificaciones bancarias y de Google Wallet (y SMS del sistema con permiso opcional, ver [docs/sms-permission.md](docs/sms-permission.md)) con parsers dedicados para 11 emisores en Colombia (Bancolombia, BBVA, Banco de Bogotá, Colpatria, Daviplata, Davivienda, Falabella, Nequi, Nu, Sistecrédito y Google Wallet, más fallback genérico). En Android publica avisos silenciosos con **Registrar/Ignorar** en el proceso `:inboxaction` sin abrir la app principal (ver [.agents/guides/inbox-prompts.md](.agents/guides/inbox-prompts.md)).
- **Comprobantes con OCR y compartir**: escaneo de cámara y galería con OCR local, revisión y vinculación de recibos, y **Share Target dual en Android** («SanQuincena» para comprobantes y «SanQuincena · Documentos» para papeles del vehículo; ver [.agents/guides/share-target.md](.agents/guides/share-target.md)).
- **Vehículo (Mi moto / Mi carro)**: registro de moto o carro, gastos y mantenimientos con comparativa frente al estimado mensual, metas vinculadas para reservar cada obligación, calendario y bóveda de documentos (SOAT, técnico-mecánica, tarjeta de propiedad y licencia).
- **Prestaciones sociales y nómina**: detecta el salario registrado, mantiene historial salarial por tramos y calcula prima, cesantías, intereses, vacaciones, salario neto (con **estimador opcional de retención en la fuente por tabla UVT, Art. 383 ET**), horas extra/recargos y liquidación final, con parámetros legales 2025–2026 editables por año; prima e intereses se agendan en la línea temporal.
- **Deudas y por cobrar**: tarjetas y préstamos (con **cuota de manejo y seguro mensual opcionales**), cuotas, reparto de pagos, abonos extra con simulación en vivo, plan avalancha/bola de nieve, simulador de crédito, fecha libre de deudas y seguimiento por deudor en «Me deben».
- **Reparto de un ingreso extra**: cuando llega una prima, un bono o una venta, suma la plata una vez y la divide entre deuda, meta y cuenta operativa en un solo paso.
- **Recordatorios**: avisos de pagos, corte de tarjeta, caída bajo el colchón y cierre de quincena, con notificación local (en Android incluye programación nativa y *Live Updates* opcionales) y opción de ocultar los montos.
- **Cierre de quincena**: resumen del ciclo terminado, distribución del gasto por categoría con acceso a Historial, pagos pendientes y seguimiento de cierres vistos.
- **Superficies del sistema (Android)**: widgets de pantalla de inicio para **Hoy** y **Mi moto**, *Quick Settings Tile* con el disponible diario y **AppFunctions** para consultas del asistente del sistema.
- **Burbuja flotante (Android)**: con el permiso «Mostrar sobre otras apps», una burbuja arrastrable en `:quickadd` abre el menú de alta rápida y sus hojas sobre cualquier app (ver [.agents/guides/quickadd-overlay.md](.agents/guides/quickadd-overlay.md)).
- **Onboarding y Perfil**: flujo corto inicial (fecha de pago, saldo, ingreso, pagos fijos, deuda y meta opcional), modo Simple/Avanzada, tema (claro, oscuro o sistema), horizonte predeterminado y configuración de fuentes de captura.
- **Respaldo JSON y exportación CSV**: exportación e importación del respaldo JSON ampliado (`FinancialState`, `AppPreferences`, `profileName`, decisiones de recurrencia y memoria de transferencias; retrocompatible con respaldos anteriores) en archivo o texto manual, más **exportación CSV** (UTF-8 con BOM y escape RFC 4180) de movimientos filtrable por alcance (`Este año`, `Últimos 90 días` o `Todo`). Los almacenes locales separados —historial del chat, bandeja, comprobantes, QRs de bolsillos y documentos de vehículo— no viajan en el JSON.

### Paridad Android vs iOS

SanQuincena es **Android-first** hoy. Las funciones exclusivas o aún sin implementar en iOS son:

- **Burbuja flotante** (`:quickadd`), **captura de notificaciones/SMS y avisos `:inboxaction`**, **Share Target dual**, **widgets de inicio**, **Quick Settings Tile**, **Live Updates / Live Activities**, **AppFunctions** y el **gesto predictivo de cierre del menú lateral**: solo Android (en iOS los módulos reportan no soportado o son *no-op*).
- **Modelo local opcional de *embeddings*** (`LocalAssistantModel`): la inferencia en iOS está pendiente de enlazar `llama.xcframework` (`supported = false`).

## Arquitectura

- `src/domain`: reglas de negocio puras (proyección, amortización, nómina, recibos, bandeja, motor y router semántico del asistente), sin dependencias de UI.
- `src/state`: estado global y acciones de la aplicación (`FinancialStore`, `InboxStore`, `ReceiptStore`, `RecurrenceStore`, `LocalModelStore`) y sincronizadores de superficies nativas.
- `src/storage`: persistencia local con MMKV y repositorios (financiero, chat, bandeja, comprobantes, recurrencia, escenarios y modelo local).
- `src/components`: componentes reutilizables de interfaz y gráficas interactivas.
- `src/navigation`: cuatro pestañas (`Hoy`, `Plan`, `Plata`, `Asistente`), menú lateral, pantallas y hojas modales.
- `src/quickadd`: app mínima del overlay flotante en Android (`com.sanquincena:quickadd`).
- `src/inboxaction`: app mínima del sheet translúcido de confirmación de bandeja en Android (`com.sanquincena:inboxaction`).
- `Modules/`: 14 módulos nativos locales (`AccessibilityControl`, `BackdropBlur`, `BackupFiles`, `ContactPicker`, `Haptics`, `HomeWidget`, `LocalAssistantModel`, `MessageInbox`, `QuickAddOverlay`, `ReceiptScanner`, `Reminders`, `SidebarBack`, `SystemAssistant`, `TextInputKeyboard`).
- `android/` e `ios/`: proyectos nativos; en Android viven además los *providers* de widgets, el *Quick Settings Tile* y el servicio de *AppFunctions*.

## Scripts

Requiere Bun. `bun install` instala las dependencias y ejecuta `nitro-ui prepare`.

| Comando                | Descripción                          |
| ---------------------- | ------------------------------------ |
| `bun run start`        | inicia el entorno de desarrollo      |
| `bun run ios`          | compila y ejecuta en iOS             |
| `bun run android`      | compila y ejecuta en Android         |
| `bun run typecheck`    | verifica los tipos con TypeScript    |
| `bun test`             | ejecuta las pruebas                  |
| `bun run format`       | formatea el código con Biome         |
| `bun run format:check` | comprueba el formato sin escribir    |
| `bun run lint`         | analiza el código con Biome          |
| `bun run check`        | formato, lint y correcciones seguras |

## Compilaciones

- `bun run android --variant debugBundled --device <serial>`: debug firmada con la clave de depuración, con el JavaScript empaquetado y sin dev server ni dev tools. Es la build debuggable para QA y perfiles nativos.
- `bun run android --release --device <serial>`: release con Hermes AOT y R8, lista para medir rendimiento sin dev client. Sin credenciales de producción se firma con la clave DEV del repositorio, así que se instala directamente.

## Firma de Android

La release se firma en dos modos:

- **DEV (por defecto):** `android/app/devrelease.keystore`, alias `sanquincena-dev`, contraseña `sanquincena-dev` (keystore y contraseña viven en el repo a propósito). Es la firma de desarrollo y QA: permite instalar la release en cualquier equipo y actualizar sobre la build anterior. **No distribuir** APKs firmados con ella.
- **Producción:** define las cuatro variables de entorno `SANQUINCENA_KEYSTORE_PATH`, `SANQUINCENA_KEYSTORE_PASSWORD`, `SANQUINCENA_KEY_ALIAS` y `SANQUINCENA_KEY_PASSWORD` con la clave real. Si están presentes, sustituyen a la clave DEV; si solo se define una parte, Gradle falla. Conserva esa clave y sus credenciales fuera del repositorio: son necesarias para instalar futuras actualizaciones firmadas de la misma aplicación.

Cada build imprime con qué clave se firma la release. Para comprobar la firma de un APK:

```sh
apksigner verify --print-certs android/app/build/outputs/apk/release/app-release.apk
```

La clave DEV se generó con `keytool -genkeypair -keystore android/app/devrelease.keystore -alias sanquincena-dev -keyalg RSA -keysize 4096 -validity 10950` y caduca en 2056. La clave de depuración del proyecto solo se usa para compilaciones de depuración.
