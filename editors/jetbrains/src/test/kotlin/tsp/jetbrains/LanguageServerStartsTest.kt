package tsp.jetbrains

import com.intellij.testFramework.fixtures.BasePlatformTestCase
import org.eclipse.lsp4j.ClientCapabilities
import org.eclipse.lsp4j.DidOpenTextDocumentParams
import org.eclipse.lsp4j.HoverParams
import org.eclipse.lsp4j.InitializeParams
import org.eclipse.lsp4j.InitializedParams
import org.eclipse.lsp4j.MessageActionItem
import org.eclipse.lsp4j.MessageParams
import org.eclipse.lsp4j.Position
import org.eclipse.lsp4j.PublishDiagnosticsParams
import org.eclipse.lsp4j.ShowMessageRequestParams
import org.eclipse.lsp4j.TextDocumentIdentifier
import org.eclipse.lsp4j.TextDocumentItem
import org.eclipse.lsp4j.WorkspaceFolder
import org.eclipse.lsp4j.jsonrpc.Launcher
import org.eclipse.lsp4j.services.LanguageClient
import org.eclipse.lsp4j.services.LanguageServer
import java.nio.file.Files
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit

/** Starts the server the way the plugin does (settings path → connection provider) and talks LSP to it. */
class LanguageServerStartsTest : BasePlatformTestCase() {
    fun testServerAnswersInitializeAndHover() {
        val binary = System.getProperty("tsp.test.binary").orEmpty()
        assertTrue("set TSP_TEST_BINARY to a tsp or tsp-lsp build", binary.isNotEmpty())
        TspSettings.getInstance().binaryPath = binary

        val root = Files.createTempDirectory("shop")
        val file = root.resolve("cart.tsp")
        val source = "function total(price: int, count: int): int {\n    return price * count;\n}\n\nlet sum = total(3, 4);\n"
        Files.writeString(file, source)

        val provider = TspConnectionProvider(TspBinary(java.io.File(binary)), root.toString())
        provider.start()
        try {
            val launcher = Launcher.createLauncher(QuietClient(), LanguageServer::class.java, provider.inputStream, provider.outputStream)
            launcher.startListening()
            val server = launcher.remoteProxy

            val init = server.initialize(InitializeParams().apply {
                processId = ProcessHandle.current().pid().toInt()
                capabilities = ClientCapabilities()
                workspaceFolders = listOf(WorkspaceFolder(root.toUri().toString(), "shop"))
            }).get(30, TimeUnit.SECONDS)
            assertNotNull("hover capability", init.capabilities.hoverProvider)
            server.initialized(InitializedParams())

            val uri = file.toUri().toString()
            server.textDocumentService.didOpen(DidOpenTextDocumentParams(TextDocumentItem(uri, "tsp", 1, source)))
            val callColumn = source.lines()[4].indexOf("total") + 1
            val hover = server.textDocumentService.hover(HoverParams(TextDocumentIdentifier(uri), Position(4, callColumn)))
                .get(30, TimeUnit.SECONDS)
            assertNotNull("hover on a call", hover)
            println("hover: ${hover.contents}")

            server.shutdown().get(10, TimeUnit.SECONDS)
            server.exit()
        } finally {
            provider.stop()
            TspSettings.getInstance().binaryPath = ""
        }
    }

    private class QuietClient : LanguageClient {
        override fun telemetryEvent(`object`: Any?) {}
        override fun publishDiagnostics(diagnostics: PublishDiagnosticsParams?) {}
        override fun showMessage(messageParams: MessageParams?) {}
        override fun showMessageRequest(requestParams: ShowMessageRequestParams?): CompletableFuture<MessageActionItem> =
            CompletableFuture.completedFuture(null)
        override fun logMessage(message: MessageParams?) {}
    }
}
