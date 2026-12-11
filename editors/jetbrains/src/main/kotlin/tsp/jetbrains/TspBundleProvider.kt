package tsp.jetbrains

import com.intellij.openapi.application.PathManager
import org.jetbrains.plugins.textmate.api.TextMateBundleProvider
import org.jetbrains.plugins.textmate.api.TextMateBundleProvider.PluginBundle
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.StandardCopyOption

/** Hands the TextMate plugin the TSP grammars, unpacked from the plugin jar into the IDE's system folder. */
class TspBundleProvider : TextMateBundleProvider {
    override fun getBundles(): List<PluginBundle> = listOf(PluginBundle("TSP", unpackedBundle))

    companion object {
        private const val RESOURCE_ROOT = "textmate/tsp"
        private val FILES = listOf(
            "package.json",
            "language-configuration.json",
            "syntaxes/tsp.tmLanguage.json",
            "syntaxes/tsp-template.tmLanguage.json",
        )

        /** Written again on every IDE start, so an upgraded plugin never reads the grammars an older one unpacked. */
        val unpackedBundle: Path by lazy {
            val target = Path.of(PathManager.getSystemPath(), "tsp-textmate")
            for (file in FILES) {
                val dest = target.resolve(file)
                Files.createDirectories(dest.parent)
                val source = TspBundleProvider::class.java.classLoader.getResourceAsStream("$RESOURCE_ROOT/$file")
                    ?: error("missing bundle resource $RESOURCE_ROOT/$file")
                source.use { Files.copy(it, dest, StandardCopyOption.REPLACE_EXISTING) }
            }
            target
        }
    }
}
