# LeafPulse OBD — Release ProGuard / R8 Keep Rules

# Preserve Capacitor runtime, native plugins, and JS bridge methods
-keep class com.getcapacitor.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod <methods>;
    @com.getcapacitor.annotation.PermissionCallback <methods>;
    @com.getcapacitor.annotation.ActivityCallback <methods>;
}

# Preserve LeafPulse native Android plugins & foreground services
-keep class com.leafpulse.obd.** { *; }

# Preserve RevenueCat / Google Play Billing classes when installed
-keep class com.revenuecat.purchases.** { *; }
-keep class com.android.billingclient.** { *; }

# Preserve line numbers for Play Console ANR & crash stack traces
-keepattributes SourceFile,LineNumberTable
