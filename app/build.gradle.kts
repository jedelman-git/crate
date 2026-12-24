plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// GitHub's build number becomes the version, so every build is newer than the last one.
val buildNumber = System.getenv("GITHUB_RUN_NUMBER")?.toIntOrNull() ?: 1
// "owner/repo": where the installed app looks for its own updates.
val updateRepo = System.getenv("GITHUB_REPOSITORY") ?: ""
val keystore: String? = System.getenv("KEYSTORE_FILE")

android {
    namespace = "app.hebrew.gate"
    compileSdk = 35

    defaultConfig {
        // Never change applicationId: Android would treat the result as a different app
        // and the owner's words would not carry over.
        applicationId = "app.hebrew.gate"
        minSdk = 26
        targetSdk = 35
        versionCode = buildNumber
        versionName = "1.0.$buildNumber"
        buildConfigField("String", "UPDATE_REPO", "\"$updateRepo\"")
    }
    signingConfigs {
        if (keystore != null) create("release") {
            storeFile = file(keystore)
            storePassword = System.getenv("KEYSTORE_PASSWORD")
            keyAlias = "crate" // the owner's one signing key, shared with Crate
            keyPassword = System.getenv("KEYSTORE_PASSWORD")
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { buildConfig = true }
    lint { checkReleaseBuilds = false; abortOnError = false }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    testImplementation("junit:junit:4.13.2")
}
