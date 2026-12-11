package tsp.jetbrains

import com.intellij.openapi.fileChooser.FileChooserDescriptorFactory
import com.intellij.openapi.options.BoundConfigurable
import com.intellij.openapi.project.ProjectManager
import com.intellij.openapi.ui.DialogPanel
import com.intellij.ui.dsl.builder.AlignX
import com.intellij.ui.dsl.builder.bindText
import com.intellij.ui.dsl.builder.panel
import com.redhat.devtools.lsp4ij.LanguageServerManager

class TspConfigurable : BoundConfigurable("TSP") {
    private val settings = TspSettings.getInstance()

    override fun createPanel(): DialogPanel = panel {
        row("TSP binary:") {
            textFieldWithBrowseButton(FileChooserDescriptorFactory.singleFile().withTitle("TSP Binary"))
                .bindText(settings::binaryPath)
                .align(AlignX.FILL)
                .comment("Blank: <code>tsp</code> on PATH. A <code>tsp-lsp</code> build works too, for the language server only.")
        }
    }

    override fun apply() {
        val before = settings.binaryPath
        super.apply()
        if (settings.binaryPath == before) return
        TspLanguageServerFactory.binaryChanged()
        for (project in ProjectManager.getInstance().openProjects) {
            LanguageServerManager.getInstance(project).stop(TSP_SERVER_ID)
            LanguageServerManager.getInstance(project).start(TSP_SERVER_ID)
        }
    }
}
