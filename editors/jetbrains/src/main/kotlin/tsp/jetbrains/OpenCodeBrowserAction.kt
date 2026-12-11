package tsp.jetbrains

import com.intellij.ide.BrowserUtil
import com.intellij.notification.NotificationType
import com.intellij.openapi.Disposable
import com.intellij.openapi.actionSystem.ActionUpdateThread
import com.intellij.openapi.actionSystem.AnAction
import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.components.Service
import com.intellij.openapi.components.service
import com.intellij.openapi.progress.ProgressIndicator
import com.intellij.openapi.progress.Task
import com.intellij.openapi.project.Project
import java.io.File
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

/** "TSP: Open code browser": `tsp site serve <project root> --port 0`, then the browser on the URL it prints. */
class OpenCodeBrowserAction : AnAction() {
    override fun getActionUpdateThread() = ActionUpdateThread.BGT

    override fun update(e: AnActionEvent) {
        e.presentation.isEnabled = e.project?.basePath != null
    }

    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        project.service<CodeBrowserServer>().open()
    }
}

/**
 * One `tsp site serve` per project. Idle → Pending (finding the binary, off the UI thread) → Starting (waiting for its
 * URL) → Running. Only one start at a time: a click while one is pending does nothing; a click while it runs opens its URL
 * again. Cancelling the start, a failed start and closing the project stop the child: SIGTERM first, which lets it remove
 * its temporary site, and a forced kill only if it is still there after [STOP_GRACE_MS].
 */
@Service(Service.Level.PROJECT)
class CodeBrowserServer(private val project: Project) : Disposable {
    /** The browser; tests swap it. */
    internal var openUrl: (String) -> Unit = { BrowserUtil.browse(it) }

    /** Runs the start off the UI thread with a cancellable progress; tests swap it. */
    internal var runInBackground: (body: (isCanceled: () -> Boolean) -> Unit) -> Unit = { body ->
        object : Task.Backgroundable(project, "Starting the TSP code browser", true) {
            override fun run(indicator: ProgressIndicator) = body { indicator.isCanceled }
        }.queue()
    }

    internal class Child(val process: Process) {
        val url = CompletableFuture<String>()
        private val output = StringBuilder()

        fun tail(): String = synchronized(output) { output.toString().trim().takeLast(800) }

        /** Reads the child's output to its end, so its pipe never fills; the first `http://` line is its URL. */
        fun pump() = Thread({
            process.inputStream.bufferedReader().forEachLine { line ->
                synchronized(output) { output.appendLine(line) }
                if (line.startsWith("http://") || line.startsWith("https://")) url.complete(line.trim())
            }
            url.completeExceptionally(IllegalStateException("exited before printing its URL"))
        }, "tsp site serve output").apply { isDaemon = true }.start()
    }

    private sealed interface State {
        data object Idle : State
        data object Pending : State
        class Starting(val child: Child) : State
        class Running(val child: Child, val url: String) : State
    }

    private var state: State = State.Idle
    private var disposed = false

    fun open() {
        val running = synchronized(this) {
            when (val s = state) {
                State.Pending, is State.Starting -> return
                is State.Running -> if (s.child.process.isAlive) s.url else null.also { state = State.Pending }
                State.Idle -> null.also { state = State.Pending }
            }
        }
        if (running != null) return openUrl(running)
        val root = project.basePath ?: return clearPending()
        runInBackground { isCanceled -> start(root, isCanceled) }
    }

    /** The pending start: finds the binary (a `--help` probe can take seconds), launches the child, waits for its URL. */
    internal fun start(root: String, isCanceled: () -> Boolean): String? {
        val lookup = TspBinary.lookup()
        if (isCanceled()) return null.also { clearPending() }
        val binary = when (lookup) {
            is TspBinary.Lookup.Found -> lookup.binary
            is TspBinary.Lookup.NotFound -> {
                clearPending()
                TspPlugin.notify(project, "TSP code browser", "${lookup.reason} ${TspPlugin.INSTALL_HINT}")
                return null
            }
        }
        if (binary.isStandaloneServer) {
            clearPending()
            TspPlugin.notify(
                project, "TSP code browser",
                "<code>tsp-lsp</code> has no code browser; it needs the <code>tsp</code> binary. ${TspPlugin.INSTALL_HINT}",
            )
            return null
        }
        val child = launch(binary, root) ?: return null.also { clearPending() }
        return awaitStart(child, isCanceled = isCanceled)
    }

    private fun clearPending() = synchronized(this) {
        if (state == State.Pending) state = State.Idle
    }

    /** Starts the child as the one start (from Idle, or the Pending start open() reserved); null if another is under way. */
    internal fun launch(binary: TspBinary, root: String): Child? = synchronized(this) {
        if (disposed || (state != State.Idle && state != State.Pending)) return null
        val process = try {
            binary.command(listOf("site", "serve", root, "--port", "0"), root.takeIf { File(it).isDirectory })
                .toProcessBuilder()
                .redirectErrorStream(true)
                .redirectInput(ProcessBuilder.Redirect.from(File(if (File.separatorChar == '\\') "NUL" else "/dev/null")))
                .start()
        } catch (e: java.io.IOException) {
            state = State.Idle
            TspPlugin.notify(project, "TSP code browser didn't start", e.message.orEmpty().escapeHtml(), NotificationType.ERROR)
            return null
        }
        Child(process).also {
            it.pump()
            state = State.Starting(it)
        }
    }

    /**
     * Waits for the child's URL and opens it. Cancelled (also when the URL arrives as the cancel lands), failed or too
     * slow: stops the child, opens nothing, and goes back to Idle.
     */
    internal fun awaitStart(child: Child, deadlineMs: Long = START_TIMEOUT_MS, isCanceled: () -> Boolean): String? {
        val until = System.currentTimeMillis() + deadlineMs
        var problem: String? = null
        while (problem == null) {
            if (isCanceled()) return null.also { stop(child) }
            if (System.currentTimeMillis() > until) {
                problem = "didn't print its URL within ${deadlineMs / 1000} s"
                break
            }
            val url = try {
                child.url.get(150, TimeUnit.MILLISECONDS)
            } catch (_: TimeoutException) {
                continue
            } catch (_: Exception) {
                problem = "exited"
                break
            }
            val accepted = synchronized(this) {
                val s = state
                (!isCanceled() && s is State.Starting && s.child === child).also { if (it) state = State.Running(child, url) }
            }
            if (!accepted) return null.also { stop(child) }
            openUrl(url)
            return url
        }
        stop(child)
        val tail = child.tail()
        TspPlugin.notify(
            project, "TSP code browser didn't start",
            "<code>tsp site serve</code> $problem." + if (tail.isEmpty()) "" else "<pre>${tail.escapeHtml()}</pre>",
            NotificationType.ERROR,
        )
        return null
    }

    /** SIGTERM now; a forced kill later, off this thread, if the child outlives the grace period. */
    internal fun stop(child: Child) {
        synchronized(this) {
            val s = state
            if ((s is State.Starting && s.child === child) || (s is State.Running && s.child === child)) state = State.Idle
        }
        val process = child.process
        if (!process.isAlive) return
        process.destroy()
        Thread({
            if (!process.waitFor(STOP_GRACE_MS, TimeUnit.MILLISECONDS)) process.destroyForcibly()
        }, "tsp site serve stop").apply { isDaemon = true }.start()
    }

    internal val isIdle: Boolean
        get() = synchronized(this) { state == State.Idle }

    override fun dispose() {
        val child = synchronized(this) {
            disposed = true
            when (val s = state) {
                is State.Starting -> s.child
                is State.Running -> s.child
                State.Idle, State.Pending -> null.also { state = State.Idle }
            }
        }
        child?.let(::stop)
    }

    internal companion object {
        const val START_TIMEOUT_MS = 30_000L
        const val STOP_GRACE_MS = 5_000L

        fun String.escapeHtml() = replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    }
}
