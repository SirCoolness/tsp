package tsp.jetbrains

import com.intellij.notification.Notification
import com.intellij.notification.NotificationType
import com.intellij.openapi.project.Project

object TspPlugin {
    const val NOTIFICATION_GROUP = "TSP"
    const val INSTALL_HINT =
        "Build it from the TSP repo (<code>go build ./cmd/tsp</code>) and put it on PATH, " +
            "or set its path in Settings | Languages &amp; Frameworks | TSP."

    fun notify(project: Project?, title: String, content: String, type: NotificationType = NotificationType.WARNING) {
        Notification(NOTIFICATION_GROUP, title, content, type).notify(project)
    }
}
