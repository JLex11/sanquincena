# SanQuincena

Aplicación nativa de proyección financiera personal para Android e iOS, construida con NitroUI y Bun.

Instala las dependencias con `bun install`, comprueba el proyecto con `bun run typecheck` y `bun test`, y prepara los módulos nativos con `bun run nitro-ui prepare`. Usa `bun run android` o `bun run ios` para ejecutar la aplicación en un dispositivo configurado.

## Firma de Android

La compilación `:app:assembleRelease` genera un APK sin firmar cuando no se configuran credenciales. Para firmarla, proporciona las cuatro variables de entorno `SANQUINCENA_KEYSTORE_PATH`, `SANQUINCENA_KEYSTORE_PASSWORD`, `SANQUINCENA_KEY_ALIAS` y `SANQUINCENA_KEY_PASSWORD` con una clave de producción propia. Conserva esa clave y sus credenciales fuera del repositorio: son necesarias para instalar futuras actualizaciones firmadas de la misma aplicación. La clave de depuración del proyecto solo se usa para compilaciones de depuración.

El identificador de aplicación actual (`com.example.sanquincena`) es el del proyecto inicial; define uno propio antes de distribuir o instalar una versión definitiva cuya identidad deba conservarse.
