package tsp.jetbrains

import com.intellij.openapi.components.BaseState
import com.intellij.openapi.components.Service
import com.intellij.openapi.components.SimplePersistentStateComponent
import com.intellij.openapi.components.State
import com.intellij.openapi.components.Storage
import com.intellij.openapi.components.StoragePathMacros
import com.intellij.openapi.components.service
import com.intellij.openapi.project.Project

class TspSettingsState : BaseState() {
    /** Absolute path to the `tsp` binary (or a `tsp-lsp` build). Blank: look on PATH. */
    var binaryPath by string("")
}

@Service(Service.Level.APP)
@State(name = "TspSettings", storages = [Storage("tsp.xml")])
class TspSettings : SimplePersistentStateComponent<TspSettingsState>(TspSettingsState()) {
    var binaryPath: String
        get() = state.binaryPath.orEmpty()
        set(value) {
            state.binaryPath = value.trim()
        }

    companion object {
        fun getInstance(): TspSettings = service()
    }
}

class TspProjectState : BaseState() {
    /** Off when the user disables the server in LSP4IJ's Language Servers view. */
    var serverEnabled by property(true)
}

@Service(Service.Level.PROJECT)
@State(name = "TspProject", storages = [Storage(StoragePathMacros.WORKSPACE_FILE)])
class TspProjectSettings : SimplePersistentStateComponent<TspProjectState>(TspProjectState()) {
    var serverEnabled: Boolean
        get() = state.serverEnabled
        set(value) {
            state.serverEnabled = value
        }

    companion object {
        fun getInstance(project: Project): TspProjectSettings = project.service()
    }
}
