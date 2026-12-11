package tsp.jetbrains

import com.intellij.openapi.project.Project
import com.redhat.devtools.lsp4ij.LanguageServerEnablementSupport
import com.redhat.devtools.lsp4ij.LanguageServerFactory
import com.redhat.devtools.lsp4ij.server.OSProcessStreamConnectionProvider
import com.redhat.devtools.lsp4ij.server.StreamConnectionProvider
import java.util.concurrent.atomic.AtomicBoolean

const val TSP_SERVER_ID = "tsp"

class TspConnectionProvider(binary: TspBinary, workDir: String?) :
    OSProcessStreamConnectionProvider(binary.languageServer(workDir))

/**
 * Starts `tsp lsp` through LSP4IJ. With no TSP binary the server stays off, highlighting still works,
 * and the first file that asks for it shows one notice with why and how to install.
 */
class TspLanguageServerFactory : LanguageServerFactory, LanguageServerEnablementSupport {
    override fun createConnectionProvider(project: Project): StreamConnectionProvider =
        when (val lookup = TspBinary.lookup()) {
            is TspBinary.Lookup.Found -> TspConnectionProvider(lookup.binary, project.basePath)
            is TspBinary.Lookup.NotFound -> error(lookup.reason)
        }

    override fun isEnabled(project: Project): Boolean {
        if (!TspProjectSettings.getInstance(project).serverEnabled) return false
        val lookup = TspBinary.lookup()
        if (lookup is TspBinary.Lookup.NotFound) {
            if (missingNoticeShown.compareAndSet(false, true)) {
                TspPlugin.notify(project, "TSP language server is off", "${lookup.reason} ${TspPlugin.INSTALL_HINT}")
            }
            return false
        }
        return true
    }

    override fun setEnabled(enabled: Boolean, project: Project) {
        TspProjectSettings.getInstance(project).serverEnabled = enabled
    }

    companion object {
        private val missingNoticeShown = AtomicBoolean(false)

        /** A new binary path in settings: show the notice again if it is wrong too. */
        fun binaryChanged() = missingNoticeShown.set(false)
    }
}
