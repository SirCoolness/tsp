package tsp.jetbrains

import com.intellij.execution.configurations.GeneralCommandLine
import com.intellij.openapi.util.SystemInfo
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

/**
 * The binary the plugin runs. `tsp` is a common name (TypeSpec, Debian's task-spooler), so a `tsp` is ours only when
 * `tsp --help` exits 0 and says "Type-Safe Prototyping"; nothing else ever runs on one that doesn't.
 * `tsp-lsp` is the standalone server from before the `tsp` binary: it speaks LSP with no arguments and has no other commands.
 */
data class TspBinary(val file: File) {
    val isStandaloneServer: Boolean
        get() = isStandaloneServer(file)

    fun languageServer(workDir: String?): GeneralCommandLine =
        command(if (isStandaloneServer) emptyList() else listOf("lsp"), workDir)

    fun command(args: List<String>, workDir: String?): GeneralCommandLine =
        GeneralCommandLine(listOf(file.absolutePath) + args)
            .withWorkDirectory(workDir)
            .withParentEnvironmentType(GeneralCommandLine.ParentEnvironmentType.CONSOLE)

    sealed interface Lookup {
        data class Found(val binary: TspBinary) : Lookup
        data class NotFound(val reason: String) : Lookup
    }

    companion object {
        const val IDENTITY = "Type-Safe Prototyping"
        private const val PROBE_TIMEOUT_MS = 3_000L

        /** The settings path when set (and only it), else each `tsp` on PATH that identifies as TSP, else `tsp-lsp` on PATH. */
        fun lookup(
            configured: String = TspSettings.getInstance().binaryPath,
            pathEnv: String = System.getenv("PATH").orEmpty(),
        ): Lookup {
            if (configured.isNotBlank()) {
                val file = File(configured)
                return when {
                    !file.isFile || !file.canExecute() ->
                        Lookup.NotFound("The TSP binary set in settings is not an executable file: <code>$configured</code>.")
                    isStandaloneServer(file) || isTsp(file) -> Lookup.Found(TspBinary(file))
                    else -> Lookup.NotFound(
                        "The binary set in settings is not TSP: <code>$configured --help</code> doesn't say \"$IDENTITY\".",
                    )
                }
            }
            val found = onPath("tsp", pathEnv).firstOrNull(::isTsp) ?: onPath("tsp-lsp", pathEnv).firstOrNull()
            return if (found != null) Lookup.Found(TspBinary(found))
            else Lookup.NotFound("No TSP binary on PATH (a <code>tsp</code> whose <code>--help</code> says \"$IDENTITY\", or <code>tsp-lsp</code>).")
        }

        fun resolve(): TspBinary? = (lookup() as? Lookup.Found)?.binary

        private fun isStandaloneServer(file: File) = file.nameWithoutExtension == "tsp-lsp"

        private data class Stamp(val path: String, val modified: Long, val size: Long)

        /** Definite answers only (ours / not ours): a timeout or a failed start is asked again next time. */
        private val probed = ConcurrentHashMap<Stamp, Boolean>()

        /** `<file> --help`, once per version of the file: the lookup runs on every file the IDE opens. */
        private fun isTsp(file: File): Boolean {
            val stamp = Stamp(file.absolutePath, file.lastModified(), file.length())
            probed[stamp]?.let { return it }
            val answer = probe(file) ?: return false
            probed[stamp] = answer
            return answer
        }

        /** True or false when `--help` finished; null when it couldn't start or didn't finish in time. */
        private fun probe(file: File): Boolean? {
            val process = try {
                ProcessBuilder(file.absolutePath, "--help")
                    .redirectErrorStream(true)
                    .redirectInput(ProcessBuilder.Redirect.from(File(if (SystemInfo.isWindows) "NUL" else "/dev/null")))
                    .start()
            } catch (_: java.io.IOException) {
                return null
            }
            val output = process.inputStream.bufferedReader().let { reader ->
                java.util.concurrent.CompletableFuture.supplyAsync { reader.readText() }
            }
            if (!process.waitFor(PROBE_TIMEOUT_MS, TimeUnit.MILLISECONDS)) {
                process.destroyForcibly()
                return null
            }
            if (process.exitValue() != 0) return false
            return try {
                IDENTITY in output.get(PROBE_TIMEOUT_MS, TimeUnit.MILLISECONDS)
            } catch (_: Exception) {
                null
            }
        }

        private fun onPath(name: String, pathEnv: String): List<File> {
            val fileName = if (SystemInfo.isWindows) "$name.exe" else name
            return pathEnv.split(File.pathSeparatorChar)
                .filter { it.isNotBlank() }
                .map { File(it, fileName) }
                .filter { it.isFile && it.canExecute() }
                .distinctBy { it.canonicalPath }
        }
    }
}
