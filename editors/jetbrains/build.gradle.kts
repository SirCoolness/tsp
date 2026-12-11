import org.jetbrains.intellij.platform.gradle.IntelliJPlatformType
import org.jetbrains.intellij.platform.gradle.TestFrameworkType

plugins {
    id("org.jetbrains.kotlin.jvm") version "2.2.21"
    id("org.jetbrains.intellij.platform") version "2.20.1"
}

group = "tsp.jetbrains"
version = providers.gradleProperty("pluginVersion").get()

kotlin { jvmToolchain(21) }

repositories {
    mavenCentral()
    intellijPlatform { defaultRepositories() }
}

dependencies {
    intellijPlatform {
        create(providers.gradleProperty("platformType"), providers.gradleProperty("platformVersion"))
        bundledPlugin("org.jetbrains.plugins.textmate")
        plugin("com.redhat.devtools.lsp4ij", providers.gradleProperty("lsp4ijVersion").get())
        testFramework(TestFrameworkType.Platform)
    }
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.opentest4j:opentest4j:1.3.0")
}

intellijPlatform {
    pluginConfiguration {
        version = providers.gradleProperty("pluginVersion")
        ideaVersion {
            sinceBuild = "252"
            untilBuild = provider { null }
        }
    }
    pluginVerification {
        ides {
            // the last IntelliJ IDEA Community, and the current IntelliJ IDEA, which is free to use without a subscription since 2025.3
            create(IntelliJPlatformType.IntellijIdeaCommunity, "2025.2.6")
            create(IntelliJPlatformType.IntellijIdea, "2026.3.1")
        }
    }
    buildSearchableOptions = false
}

// plugin.xml has no license field (the Marketplace takes it on the plugin's page): the zip carries LICENSE at its root.
tasks.prepareSandbox {
    from(layout.projectDirectory.file("LICENSE")) { into(pluginName) }
}

// The grammars live once, in the repo's grammar/ folder; the bundle takes them from there.
tasks.processResources {
    from(layout.projectDirectory.dir("../../grammar")) {
        include("*.tmLanguage.json")
        into("textmate/tsp/syntaxes")
    }
}

tasks.test {
    systemProperty("tsp.test.binary", System.getenv("TSP_TEST_BINARY") ?: "")
    testLogging { events("passed", "skipped", "failed"); exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL }
}
