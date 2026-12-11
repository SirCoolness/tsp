package tsp.jetbrains

import com.intellij.testFramework.fixtures.BasePlatformTestCase
import java.io.File
import java.nio.file.Files

class BinaryLookupTest : BasePlatformTestCase() {
    private val mark: File by lazy { Files.createTempDirectory("mark").resolve("ran").toFile() }

    private fun found(lookup: TspBinary.Lookup) = (lookup as? TspBinary.Lookup.Found)?.binary?.file

    fun testAForeignTspFirstOnPathIsSkippedForOurs() {
        val foreign = Scripts.foreignTsp(mark)
        val ours = Scripts.ourTsp(mark)
        val path = listOf(foreign.parent, ours.parent).joinToString(File.pathSeparator)
        assertEquals(ours, found(TspBinary.lookup(configured = "", pathEnv = path)))
        assertFalse("nothing but --help ran on the foreign tsp", mark.exists())
    }

    fun testAForeignTspAloneFallsBackToTspLsp() {
        val foreign = Scripts.foreignTsp(mark)
        val server = Scripts.write("tsp-lsp", "exit 0")
        val path = listOf(foreign.parent, server.parent).joinToString(File.pathSeparator)
        assertEquals(server, found(TspBinary.lookup(configured = "", pathEnv = path)))
    }

    fun testOnlyAForeignTspIsNotFound() {
        val foreign = Scripts.foreignTsp(mark)
        val lookup = TspBinary.lookup(configured = "", pathEnv = foreign.parent)
        assertInstanceOf(lookup, TspBinary.Lookup.NotFound::class.java)
    }

    fun testAForeignTspInSettingsIsRefusedWithWhy() {
        val foreign = Scripts.foreignTsp(mark)
        val lookup = TspBinary.lookup(configured = foreign.path, pathEnv = Scripts.ourTsp(mark).parent)
        assertTrue((lookup as TspBinary.Lookup.NotFound).reason, lookup.reason.contains("is not TSP"))
        assertFalse(mark.exists())
    }

    fun testOurTspInSettingsIsFound() {
        val ours = Scripts.ourTsp(mark)
        assertEquals(ours, found(TspBinary.lookup(configured = ours.path, pathEnv = "")))
    }

    fun testAHelpThatHangsIsNotOurs() {
        val slow = Scripts.write("tsp", "sleep 20; echo '${Scripts.OURS_HELP}'")
        val started = System.currentTimeMillis()
        assertInstanceOf(TspBinary.lookup(configured = slow.path, pathEnv = ""), TspBinary.Lookup.NotFound::class.java)
        assertTrue("probe gave up within its timeout", System.currentTimeMillis() - started < 10_000)
    }

    fun testATimedOutProbeIsAskedAgain() {
        val warm = Files.createTempDirectory("mark").resolve("warm").toFile()
        val cold = Scripts.write("tsp", "if [ ! -e '${warm.absolutePath}' ]; then sleep 20; fi\necho '${Scripts.OURS_HELP}'")
        assertInstanceOf(TspBinary.lookup(configured = cold.path, pathEnv = ""), TspBinary.Lookup.NotFound::class.java)
        warm.createNewFile()
        assertEquals("the slow first answer wasn't kept", cold, found(TspBinary.lookup(configured = cold.path, pathEnv = "")))
    }

    fun testADefiniteNotOursIsAskedOnce() {
        val count = Files.createTempDirectory("mark").resolve("count").toFile()
        val counted = Scripts.write("tsp", "echo x >> '${count.absolutePath}'\necho 'TypeSpec compiler'")
        repeat(2) { TspBinary.lookup(configured = counted.path, pathEnv = "") }
        assertEquals(1, count.readLines().size)
    }

    fun testDisablingTheServerIsKeptPerProject() {
        val factory = TspLanguageServerFactory()
        factory.setEnabled(false, project)
        try {
            assertFalse(TspProjectSettings.getInstance(project).serverEnabled)
            assertFalse(factory.isEnabled(project))
        } finally {
            factory.setEnabled(true, project)
        }
    }
}
