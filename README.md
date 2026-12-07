# SanQuincena

Aplicación nativa de proyección financiera personal para Android e iOS, construida con NitroUI y Bun. El nombre visible es **SanQuincena** y el identificador de la aplicación es `com.sanquincena` en ambas plataformas.

## Funcionalidades

- **Resumen y proyección**: saldo real de hoy, proyección de caja a 90 días o 12 meses, simulación de escenarios y piso de liquidez.
- **Línea temporal**: ingresos y gastos proyectados, marcado de ocurrencias pagadas y excepciones puntuales.
- **Deudas y por cobrar**: cuotas, abonos extra, simulación de pagos y seguimiento de cuentas por cobrar.
- **Movimientos y bolsillos**: reglas recurrentes, bolsillo operativo y remunerado con tasa EA, y transferencias entre bolsillos.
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
- `bun run android --release --device <serial>`: release con Hermes AOT y R8. Para instalarla localmente, fírmala con las variables de la sección siguiente; sin ellas Gradle genera un APK sin firmar.

## Firma de Android

La compilación `:app:assembleRelease` genera un APK sin firmar cuando no se configuran credenciales. Para firmarla, proporciona las cuatro variables de entorno `SANQUINCENA_KEYSTORE_PATH`, `SANQUINCENA_KEYSTORE_PASSWORD`, `SANQUINCENA_KEY_ALIAS` y `SANQUINCENA_KEY_PASSWORD` con una clave de producción propia. Conserva esa clave y sus credenciales fuera del repositorio: son necesarias para instalar futuras actualizaciones firmadas de la misma aplicación. La clave de depuración del proyecto solo se usa para compilaciones de depuración.
