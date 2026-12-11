package tsp.jetbrains

import com.intellij.openapi.extensions.ExtensionPointName
import com.intellij.testFramework.fixtures.BasePlatformTestCase
import com.redhat.devtools.lsp4ij.LanguageServersRegistry
import org.jetbrains.plugins.textmate.TextMateService
import org.jetbrains.plugins.textmate.api.TextMateBundleProvider
import java.nio.file.Files

class PluginLoadsTest : BasePlatformTestCase() {
    fun testBundleProviderIsRegisteredAndUnpacksTheGrammars() {
        val providers = ExtensionPointName<TextMateBundleProvider>("com.intellij.textmate.bundleProvider").extensionList
        val bundle = providers.filterIsInstance<TspBundleProvider>().single().getBundles().single()

        val grammars = listOf("tsp.tmLanguage.json" to "source.tsp", "tsp-template.tmLanguage.json" to "text.tspx")
        for ((file, scope) in grammars) {
            val text = Files.readString(bundle.path.resolve("syntaxes/$file"))
            assertTrue("$file names $scope", text.contains("\"scopeName\": \"$scope\""))
        }
        assertTrue(Files.readString(bundle.path.resolve("package.json")).contains("\".tspx\""))
    }

    /** TextMate's own reader on the bundle the provider hands it: the IDE registers what this returns. */
    fun testTextMateReadsTheBundle() {
        val bundle = TspBundleProvider().getBundles().single()
        val reader = TextMateService.getInstance().readBundle(bundle.path)
        assertNotNull("TextMate reads ${bundle.path}", reader)

        val grammars = reader!!.readGrammars().toList()
        val matchers = grammars.flatMap { it.fileNameMatchers }.map { it.toString() }
        assertEquals("grammars: $matchers", 2, grammars.size)
        assertTrue("a .tsp matcher in $matchers", matchers.any { "tsp" in it && "tspx" !in it })
        assertTrue("a .tspx matcher in $matchers", matchers.any { "tspx" in it })

        val comments = reader.readPreferences().flatMap { it.variables }.map { it.value }.toList()
        assertTrue("block comment from language-configuration.json in $comments", comments.any { it.trim() == "/*" })
    }

    fun testLanguageServerIsRegisteredWithLsp4ij() {
        val definition = LanguageServersRegistry.getInstance().getServerDefinition(TSP_SERVER_ID)
        assertNotNull("server definition $TSP_SERVER_ID", definition)
        assertEquals("TSP", definition!!.displayName)
    }

    fun testCodeBrowserActionIsRegistered() {
        val action = com.intellij.openapi.actionSystem.ActionManager.getInstance().getAction("tsp.jetbrains.OpenCodeBrowser")
        assertInstanceOf(action, OpenCodeBrowserAction::class.java)
    }

    fun testMissingBinaryLeavesTheServerOff() {
        TspSettings.getInstance().binaryPath = "/nonexistent/tsp"
        try {
            assertNull(TspBinary.resolve())
            assertFalse(TspLanguageServerFactory().isEnabled(project))
        } finally {
            TspSettings.getInstance().binaryPath = ""
        }
    }

    fun testCommandLineForEachBinaryKind() {
        assertEquals(listOf("/opt/tsp/tsp", "lsp"), TspBinary(java.io.File("/opt/tsp/tsp")).languageServer(null).getCommandLineList(null))
        assertEquals(listOf("/opt/tsp/tsp-lsp"), TspBinary(java.io.File("/opt/tsp/tsp-lsp")).languageServer(null).getCommandLineList(null))
    }
}
