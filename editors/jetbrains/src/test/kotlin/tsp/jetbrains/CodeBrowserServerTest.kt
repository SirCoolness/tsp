package tsp.jetbrains

import com.intellij.openapi.application.ApplicationManager
import com.intellij.testFramework.fixtures.BasePlatformTestCase
import java.io.File
import java.nio.file.Files

class CodeBrowserServerTest : BasePlatformTestCase() {
    private val root: String by lazy { Files.createTempDirectory("shop").toString() }

    private fun waitFor(what: String, check: () -> Boolean) {
        val until = System.currentTimeMillis() + 10_000
        while (!check()) {
            assertTrue("timed out waiting for $what", System.currentTimeMillis() < until)
            Thread.sleep(50)
        }
    }

    fun testOpensThePrintedUrlOnceAndStopsGracefullyOnClose() {
        val term = Files.createTempDirectory("mark").resolve("term").toFile()
        val server = CodeBrowserServer(project)
        val opened = mutableListOf<String>()
        server.openUrl = { opened += it }

        val child = server.launch(TspBinary(Scripts.ourTsp(term, "http://127.0.0.1:41999")), root)!!
        assertNull("a second start while one is pending", server.launch(TspBinary(Scripts.ourTsp(term)), root))
        assertEquals("http://127.0.0.1:41999", server.awaitStart(child) { false })
        assertEquals(listOf("http://127.0.0.1:41999"), opened)

        server.dispose()
        waitFor("SIGTERM handled") { term.exists() }
        waitFor("child exit") { !child.process.isAlive }
        assertTrue(server.isIdle)
    }

    fun testCancellingTheStartStopsTheChild() {
        val term = Files.createTempDirectory("mark").resolve("term").toFile()
        val silent = Scripts.write("tsp", "trap \"touch '${term.absolutePath}'; exit 0\" TERM\nwhile :; do sleep 0.1; done")
        val server = CodeBrowserServer(project)
        server.openUrl = { fail("opened $it") }

        val child = server.launch(TspBinary(silent), root)!!
        assertNull(server.awaitStart(child) { true })
        waitFor("SIGTERM handled") { term.exists() }
        assertTrue(server.isIdle)
        assertNotNull("a new start is allowed after a cancel", server.launch(TspBinary(silent), root)?.also(server::stop))
    }

    fun testAChildThatIgnoresSigtermIsKilled() {
        val stubborn = Scripts.write("tsp", "trap '' TERM\necho http://127.0.0.1:41998\nwhile :; do sleep 0.1; done")
        val server = CodeBrowserServer(project)
        server.openUrl = {}
        val child = server.launch(TspBinary(stubborn), root)!!
        server.awaitStart(child) { false }
        server.stop(child)
        Thread.sleep(1_000)
        assertTrue("still alive inside the grace period", child.process.isAlive)
        waitFor("forced kill") { !child.process.isAlive }
    }

    fun testACancelThatLandsAsTheUrlArrivesWins() {
        val term = Files.createTempDirectory("mark").resolve("term").toFile()
        val server = CodeBrowserServer(project)
        server.openUrl = { fail("opened $it") }
        val child = server.launch(TspBinary(Scripts.ourTsp(term)), root)!!
        waitFor("the URL") { child.url.isDone }
        var calls = 0
        assertNull(server.awaitStart(child) { calls++ > 0 })   // not cancelled at the top of the wait, cancelled on accepting
        waitFor("SIGTERM handled") { term.exists() }
        assertTrue(server.isIdle)
    }

    fun testOpenLeavesTheLookupToTheBackgroundAndKeepsOneStart() {
        val term = Files.createTempDirectory("mark").resolve("term").toFile()
        val slow = Scripts.write("tsp", "sleep 20; echo '${Scripts.OURS_HELP}'")
        val server = CodeBrowserServer(project)
        val opened = mutableListOf<String>()
        server.openUrl = { opened += it }
        val starts = mutableListOf<((() -> Boolean)) -> Unit>()
        server.runInBackground = { starts += it }
        TspSettings.getInstance().binaryPath = slow.path
        try {
            val began = System.currentTimeMillis()
            server.open()
            assertTrue("open() didn't probe on the UI thread", System.currentTimeMillis() - began < 1_000)
            server.open()
            assertEquals("one pending start", 1, starts.size)

            TspSettings.getInstance().binaryPath = Scripts.ourTsp(term, "http://127.0.0.1:41997").path
            ApplicationManager.getApplication().executeOnPooledThread { starts.single().invoke { false } }.get()
            assertEquals(listOf("http://127.0.0.1:41997"), opened)
            server.dispose()
            waitFor("SIGTERM handled") { term.exists() }
        } finally {
            TspSettings.getInstance().binaryPath = ""
        }
    }

    fun testCancelWhileFindingTheBinaryClearsThePendingStart() {
        val server = CodeBrowserServer(project)
        server.openUrl = { fail("opened $it") }
        val starts = mutableListOf<((() -> Boolean)) -> Unit>()
        server.runInBackground = { starts += it }
        server.open()
        starts.single().invoke { true }
        assertTrue(server.isIdle)
        server.open()
        assertEquals("a new start after the cancel", 2, starts.size)
    }
}
