plugins {
  id("com.android.application")
  id("org.jetbrains.kotlin.android")
  id("com.google.devtools.ksp")
  id("com.margelo.nitroui")
}

val releaseStorePath = System.getenv("SANQUINCENA_KEYSTORE_PATH")
val releaseStorePassword = System.getenv("SANQUINCENA_KEYSTORE_PASSWORD")
val releaseKeyAlias = System.getenv("SANQUINCENA_KEY_ALIAS")
val releaseKeyPassword = System.getenv("SANQUINCENA_KEY_PASSWORD")
val hasReleaseSigning = listOf(releaseStorePath, releaseStorePassword, releaseKeyAlias, releaseKeyPassword).all { !it.isNullOrBlank() }
if (!hasReleaseSigning && listOf(releaseStorePath, releaseStorePassword, releaseKeyAlias, releaseKeyPassword).any { !it.isNullOrBlank() }) {
  throw GradleException("Para firmar release configura las cuatro variables SANQUINCENA_KEYSTORE_PATH, SANQUINCENA_KEYSTORE_PASSWORD, SANQUINCENA_KEY_ALIAS y SANQUINCENA_KEY_PASSWORD.")
}

// Clave compartida solo para desarrollo y QA: nunca es la clave de producción.
// Permite instalar releases sin credenciales externas y que un dev pueda
// actualizar sobre la build anterior. No distribuir APKs firmados con ella.
val devKeystoreFile = file("devrelease.keystore")
val devKeystorePassword = "sanquincena-dev"
val devKeyAliasName = "sanquincena-dev"
val releaseSigningConfigName = if (hasReleaseSigning) "production" else "dev"
if (!hasReleaseSigning) {
  logger.warn("Release sin credenciales de producción: se firma con la clave DEV (android/app/devrelease.keystore). No distribuir este APK.")
}

android {
  namespace = "com.sanquincena"
  compileSdk = 36
  ndkVersion = "29.0.14206865"
  defaultConfig {
    applicationId = "com.sanquincena"
    minSdk = 26
    targetSdk = 36
    versionCode = 1
    versionName = "1.0"
  }
  signingConfigs {
    getByName("debug") {
      storeFile = file("debug.keystore")
      storePassword = "android"
      keyAlias = "androiddebugkey"
      keyPassword = "android"
    }
    create("dev") {
      storeFile = devKeystoreFile
      storePassword = devKeystorePassword
      keyAlias = devKeyAliasName
      keyPassword = devKeystorePassword
    }
    if (hasReleaseSigning) {
      create("production") {
        storeFile = file(releaseStorePath!!)
        storePassword = releaseStorePassword
        keyAlias = releaseKeyAlias
        keyPassword = releaseKeyPassword
      }
    }
  }
  buildTypes {
    getByName("debug") {
      signingConfig = signingConfigs.getByName("debug")
      // Dev client (servidor JS): se instala en paralelo con la dev release.
      applicationIdSuffix = ".dev"
    }
    getByName("release") {
      isMinifyEnabled = true
      isShrinkResources = true
      proguardFiles(
        getDefaultProguardFile("proguard-android-optimize.txt"),
        "proguard-rules.pro",
      )
      signingConfig = signingConfigs.getByName(releaseSigningConfigName)
    }
    // Debug-signed, debuggable build with the JavaScript bundle embedded and no
    // dev server or dev tools. It takes the runtime's release variant, which
    // omits the dev client.
    create("debugBundled") {
      initWith(getByName("debug"))
      matchingFallbacks += "release"
    }
  }
}

android {
  sourceSets {
    // La dev release no hereda src/debug; debugBundled sí comparte identidad "Dev"
    // con el dev client (mismo applicationId con sufijo y mismos textos).
    getByName("debugBundled") {
      res.srcDir("src/debug/res")
    }
  }
}

ksp {
  arg("appfunctions:aggregateAppFunctions", "true")
}

dependencies {
  val runtime = project(":runtime")
  implementation(runtime)
  implementation("androidx.appfunctions:appfunctions:1.0.0-alpha08")
  implementation("androidx.appfunctions:appfunctions-service:1.0.0-alpha08")
  // Provided at runtime by :runtime; needed here only to read the theme before the Activity is created.
  compileOnly("com.tencent:mmkv-shared:2.4.2")
  ksp("androidx.appfunctions:appfunctions-compiler:1.0.0-alpha08")
}
