# SanQuincena

Aplicación nativa de proyección financiera personal para Android e iOS, construida con NitroUI y Bun. El nombre visible es **SanQuincena** y el identificador de la aplicación es `com.sanquincena` en ambas plataformas.

## Funcionalidades

- **Hoy**: un solo número con lo que puedes gastar al día hasta el próximo pago, los compromisos que vienen, tus metas y las alertas de atraso o colchón.
- **Plan**: proyección de caja a 90 días o 12 meses, línea temporal, deudas, metas, prestaciones, colchón y escenarios.
- **Plata**: cuentas/bolsillos, reglas, historial y captura de comprobantes, mensajes bancarios y SMS de bancos (notificaciones de las apps de bancos y de Google Wallet y, con permiso de SMS, el SMS del sistema; ver [docs/sms-permission.md](docs/sms-permission.md)).
- **Prestaciones sociales**: detecta el salario ya registrado y estima prima, cesantías, intereses, vacaciones, salario neto y liquidación final; la prima y los intereses se agendan en la línea temporal.
- **Línea temporal**: ingresos y gastos proyectados, marcado de ocurrencias pagadas y excepciones puntuales.
- **Deudas y por cobrar**: cuotas, abonos extra, simulación de pagos, plan avalancha/bola de nieve, fecha libre de deudas y semáforo deuda/ingreso.
- **Reparto de un ingreso extra**: cuando llega una prima, un bono o una venta, suma la plata una vez y la divide entre deuda, meta y cuenta operativa en un solo paso.
- **Sobres y suscripciones**: límites mensuales por categoría sugeridos desde tus últimos 3 meses, progreso del gasto real y auditoría de los cobros que se repiten.
- **Recordatorios**: avisos de pagos, corte de tarjeta, caída bajo el colchón y cierre de quincena, con notificación del sistema cuando das permiso y opción de ocultar los montos.
- **Cierre de quincena**: resumen del período que terminó, en qué se fue la plata, pagos pendientes y una nota para la próxima.
- **Onboarding**: fecha de pago, saldo, ingreso, pagos fijos, deuda y meta opcional en un flujo corto.
- **Movimientos y bolsillos**: reglas recurrentes, bolsillos ilimitados con nombre y tasa E.A. propia (la cuenta operativa es la base protegida), archivado con historial y transferencias entre cualquier par de bolsillos.
- **Alta rápida**: botón flotante en las pestañas principales para crear un gasto o ingreso, una deuda, una cuenta por cobrar o una transferencia.
- **Burbuja flotante (Android)**: con el permiso "Mostrar sobre otras apps", una burbuja arrastrable abre el mismo menú de alta rápida y sus hojas sobre cualquier app, sin abrir SanQuincena por completo. Se activa en Perfil y requiere una notificación permanente.
- **Comprobantes compartidos (Android)**: comparte una o varias imágenes desde otra app y SanQuincena las recibe para revisarlas y registrarlas.
- **Perfil**: nombre visible local, tema (claro, oscuro o sistema) y horizonte predeterminado.
- **Respaldo JSON**: exportación e importación del estado y las preferencias.

## Arquitectura

- `src/domain`: reglas de negocio puras (proyección, amortización, rendimiento, reconciliación), sin dependencias de UI.
- `src/state`: estado global y acciones de la aplicación (`FinancialStore`).
- `src/storage`: persistencia local con MMKV y repositorio.
- `src/components`: componentes reutilizables de interfaz.
- `src/navigation`: pestañas, pantallas y hojas modales.
- `src/quickadd`: app mínima del overlay Android (menú anclado y sus cuatro hojas).
- `Modules/`: módulos nativos locales (respaldo de archivos, control de accesibilidad y burbuja flotante).
- `android/` e `ios/`: proyectos nativos. La burbuja flotante vive en el proceso `com.sanquincena:quickadd`.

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
