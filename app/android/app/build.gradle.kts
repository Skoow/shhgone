import java.util.Properties

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// La vraie clé reste hors du dépôt : key.properties n'existe que sur la machine qui publie.
val cle = Properties().apply { rootProject.file("key.properties").takeIf { it.exists() }?.reader()?.use(::load) }

android {
    namespace = "com.shhgone.app"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        applicationId = "com.shhgone.app"
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    if (!cle.isEmpty) {
        buildTypes.getByName("release").signingConfig = signingConfigs.create("release") {
            storeFile = file(cle.getProperty("storeFile"))
            storePassword = cle.getProperty("storePassword")
            keyAlias = cle.getProperty("keyAlias")
            keyPassword = cle.getProperty("keyPassword")
        }
    }
}

// Jamais de version finale signée par une clé d'essai ; `empreintes` relève les dépendances, sans signature.
gradle.taskGraph.whenReady {
    check(!cle.isEmpty || hasProperty("empreintes") || allTasks.none { it.name == "packageRelease" || it.name == "signReleaseBundle" }) {
        "Version finale sans la vraie clé : android/key.properties manque."
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}
