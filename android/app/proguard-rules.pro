# Conservative R8/ProGuard keep rules for SanQuincena release builds.

# Jetpack AppFunctions (1.0.0-alpha08): KSP generates invoker, inventory,
# metadata objects and serializable factories discovered via reflection/service.
-keep class androidx.appfunctions.** { *; }
-keep class com.sanquincena.appfunctions.** { *; }
-keep @androidx.appfunctions.AppFunctionSerializable class * { *; }

# Local Nitro modules and HybridObjects registered dynamically from generated loaders.
-keep class com.margelo.nitro.app.** { *; }
-keepclassmembers class com.margelo.nitro.app.** {
  *;
}

# JNI bridge for local assistant llama.cpp native library.
-keepclasseswithmembernames,includedescriptorclasses class com.margelo.nitro.app.localassistantmodel.LlamaNativeBridge {
  native <methods>;
}
