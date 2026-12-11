package tsp.jetbrains

import java.io.File
import java.nio.file.Files

/** Executable shell scripts standing in for binaries, each in its own folder so a folder can go on a test PATH. */
object Scripts {
    const val OURS_HELP = "tsp: the Type-Safe Prototyping language"

    fun write(name: String, body: String): File {
        val dir = Files.createTempDirectory("bin").toFile()
        return File(dir, name).apply {
            writeText("#!/bin/sh\n$body\n")
            setExecutable(true)
        }
    }

    /** A `tsp` from another tool: exits 0 on --help but isn't TSP; leaves a mark if anything else runs it. */
    fun foreignTsp(mark: File) = write("tsp", "if [ \"\$1\" = --help ]; then echo 'TypeSpec compiler v1'; exit 0; fi\ntouch '${mark.absolutePath}'")

    /** Our `tsp`: the help line, and `site serve` printing a URL, then serving until SIGTERM, which it records. */
    fun ourTsp(termMark: File, url: String = "http://127.0.0.1:47123") = write(
        "tsp",
        """
        if [ "${'$'}1" = --help ]; then echo '$OURS_HELP'; exit 0; fi
        if [ "${'$'}1" = site ]; then
            trap "touch '${termMark.absolutePath}'; exit 0" TERM
            echo '$url'
            while :; do sleep 0.1; done
        fi
        exit 2
        """.trimIndent(),
    )
}
