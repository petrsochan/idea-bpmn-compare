import org.apache.tools.ant.taskdefs.condition.Os
import org.jetbrains.intellij.platform.gradle.TestFrameworkType

plugins {
    id("java")
    id("org.jetbrains.intellij.platform") version "2.20.1"
}

group = providers.gradleProperty("pluginGroup").get()
version = providers.gradleProperty("pluginVersion").get()

// 2026.2 runs on JBR 21; targeting 21 keeps the bytecode loadable across the supported range
tasks.withType<JavaCompile>().configureEach {
    options.release = 21
    options.encoding = "UTF-8"
    options.compilerArgs.add("-Xlint:deprecation")
}

repositories {
    mavenCentral()
    intellijPlatform {
        defaultRepositories()
    }
}

dependencies {
    intellijPlatform {
        // Build against a locally installed IDE when `localIdePath` is set (no download), otherwise fetch it.
        val localIdePath = providers.gradleProperty("localIdePath")
        if (localIdePath.isPresent && file(localIdePath.get()).exists()) {
            local(localIdePath)
        } else {
            intellijIdea(providers.gradleProperty("platformVersion"))
        }
        bundledPlugin("Git4Idea")
        bundledPlugin("com.intellij.modules.jcef")
        bundledModule("intellij.platform.vcs.dvcs")
        bundledModule("intellij.platform.vcs.dvcs.impl")
        bundledModule("intellij.platform.ui.jcef")
        bundledModule("intellij.libraries.jcef")
        // FrameDiffTool and the diff request model live in their own platform module since 2026.2.
        // Compile-time only: it is an internal module, so plugin.xml must NOT declare a dependency
        // on it (the Plugin Verifier rejects that as a possible module loading failure) - the API is
        // reachable at runtime through com.intellij.modules.platform.
        bundledModule("intellij.platform.diff")

        // IntelliJ Plugin Verifier: checks that every platform API the plugin calls exists in the
        // target IDEs - unlike verifyPluginStructure, which only validates the descriptor.
        pluginVerifier()

        // a running IDE application for the tests of the IDE side (@TestApplication)
        testFramework(TestFrameworkType.Platform)
        testFramework(TestFrameworkType.JUnit5)
    }

    testImplementation(platform("org.junit:junit-bom:6.1.3"))
    testImplementation("org.junit.jupiter:junit-jupiter")
    testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}

intellijPlatform {
    buildSearchableOptions = false
    // Instrumentation only adds runtime @NotNull checks and compiles .form files (there are none),
    // and its task still calls the Ant builder that Gradle 10 removes.
    instrumentCode = false

    pluginConfiguration {
        version = providers.gradleProperty("pluginVersion")
        // "What's new" in the plugin manager and on the Marketplace, taken from the CHANGELOG.md
        // section of the version being built, so the changelog stays the single source of truth.
        changeNotes = providers.provider {
            val version = providers.gradleProperty("pluginVersion").get()
            val changelog = layout.projectDirectory.file("CHANGELOG.md").asFile.readText()
            val section = Regex("(?ms)^## \\[${Regex.escape(version)}]\\s*(.*?)(?=^## \\[|\\z)")
                .find(changelog)?.groupValues?.get(1)?.trim()
                ?: error("CHANGELOG.md has no section for version $version")
            markdownToHtml(section)
        }
        ideaVersion {
            sinceBuild = providers.gradleProperty("pluginSinceBuild")
            untilBuild = provider { null }
        }
    }

    pluginVerification {
        ides {
            recommended()
        }
    }
}

// ---- bpmn.io web view (webview/) --------------------------------------------------------

val webviewDir = layout.projectDirectory.dir("webview")
val webviewOut = layout.buildDirectory.dir("generated/webview")

fun npm(vararg args: String): List<String> =
    if (Os.isFamily(Os.FAMILY_WINDOWS)) listOf("cmd", "/c", "npm", *args) else listOf("npm", *args)

val npmInstall = tasks.register<Exec>("npmInstall") {
    group = "webview"
    description = "Installs npm dependencies of the web view."
    workingDir = webviewDir.asFile
    commandLine(npm("install", "--no-audit", "--no-fund"))
    inputs.files(webviewDir.file("package.json"), webviewDir.file("package-lock.json"))
    outputs.dir(webviewDir.dir("node_modules"))
}

val buildWebview = tasks.register<Exec>("buildWebview") {
    group = "webview"
    description = "Bundles bpmn-js and the diff view into plugin resources."
    dependsOn(npmInstall)
    workingDir = webviewDir.asFile
    commandLine(npm("run", "build"))
    inputs.dir(webviewDir.dir("src"))
    inputs.file(webviewDir.file("build.mjs"))
    inputs.file(webviewDir.file("package-lock.json"))
    outputs.dir(webviewOut)
}

val testWebview = tasks.register<Exec>("testWebview") {
    group = "verification"
    description = "Runs the unit tests of the web view."
    dependsOn(npmInstall)
    workingDir = webviewDir.asFile
    commandLine(npm("test"))
    inputs.dir(webviewDir.dir("src"))
    inputs.dir(webviewDir.dir("test"))
    inputs.dir(webviewDir.dir("cli"))
    // node --test reports nothing on an up-to-date run, which would hide a genuine regression
    outputs.upToDateWhen { false }
}

val installTestBrowser = tasks.register<Exec>("installTestBrowser") {
    group = "webview"
    description = "Downloads the Chromium the browser tests of the web view run in; a no-op once it is there."
    dependsOn(npmInstall)
    workingDir = webviewDir.asFile
    // on a CI runner also the system libraries Chromium needs (installed with apt, which runners allow)
    val withDeps = if (providers.environmentVariable("CI").isPresent) listOf("--with-deps") else emptyList()
    commandLine(npm("exec", "--", "playwright", "install", *withDeps.toTypedArray(), "chromium"))
}

val e2eWebview = tasks.register<Exec>("e2eWebview") {
    group = "verification"
    description = "Runs the browser tests of the built web view (webview/e2e, Playwright)."
    dependsOn(buildWebview, installTestBrowser)
    workingDir = webviewDir.asFile
    commandLine(npm("exec", "--", "playwright", "test"))
    inputs.dir(webviewOut)
    inputs.dir(webviewDir.dir("e2e"))
    // like testWebview: a passing run prints its tests, an up-to-date one would print nothing
    outputs.upToDateWhen { false }
}

tasks.check {
    dependsOn(testWebview, e2eWebview)
}

sourceSets {
    main {
        resources.srcDir(files(webviewOut).builtBy(buildWebview))
    }
}

// plugin license and third-party notices at the top level of the plugin distribution
tasks.prepareSandbox {
    from(layout.projectDirectory.file("LICENSE")) {
        into(intellijPlatform.projectName)
    }
    from(webviewOut.map { it.file("bpmn-compare/THIRD-PARTY-NOTICES.txt") }) {
        into(intellijPlatform.projectName)
    }
    dependsOn(buildWebview)
}

tasks.jar {
    from(layout.projectDirectory.file("LICENSE")) { into("META-INF") }
}

tasks.test {
    useJUnitPlatform()
}

// ---- changelog -> change-notes ------------------------------------------------------------

/**
 * Minimal markdown to HTML conversion for one changelog section. `change-notes` is HTML and is
 * validated, so raw markdown would be rendered as a single unreadable blob in the plugin manager.
 * Supports what CHANGELOG.md actually uses: `### headings`, `- item` lists and `[text](url)` links.
 */
fun markdownToHtml(markdown: String): String {
    val html = StringBuilder()
    var inList = false

    fun closeList() {
        if (inList) {
            html.append("</ul>")
            inList = false
        }
    }

    for (raw in markdown.lines()) {
        val line = raw.trim()
        when {
            line.startsWith("### ") -> {
                closeList()
                html.append("<b>").append(escapeHtml(line.removePrefix("### "))).append("</b>")
            }
            line.startsWith("- ") -> {
                if (!inList) {
                    html.append("<ul>")
                    inList = true
                }
                html.append("<li>").append(inlineMarkdown(line.removePrefix("- "))).append("</li>")
            }
            line.isEmpty() -> closeList()
            else -> {
                closeList()
                html.append("<p>").append(inlineMarkdown(line)).append("</p>")
            }
        }
    }
    closeList()
    return html.toString()
}

/** Inline markdown of a changelog line: links, `code`, **bold**, *italic*. */
fun inlineMarkdown(text: String): String {
    var html = escapeHtml(text)
    // code first, so markers inside a code span are left alone
    html = Regex("`([^`]+)`").replace(html) { "<code>${it.groupValues[1]}</code>" }
    html = Regex("\\[([^]]+)]\\(([^)]+)\\)").replace(html) { "<a href=\"${it.groupValues[2]}\">${it.groupValues[1]}</a>" }
    // bold before italic, otherwise ** would be eaten as two italics
    html = Regex("\\*\\*([^*]+)\\*\\*").replace(html) { "<b>${it.groupValues[1]}</b>" }
    html = Regex("\\*([^*]+)\\*").replace(html) { "<i>${it.groupValues[1]}</i>" }
    return html
}

fun escapeHtml(text: String): String =
    text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
