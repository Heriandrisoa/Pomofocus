package dev.pomofocus.data

import kotlinx.serialization.Serializable

// Mirrors the JSON of the Node server (server/src). Unknown keys are ignored.

@Serializable
data class Settings(
    val pomodoroMinutes: Double = 25.0,
    val shortBreakMinutes: Double = 5.0,
    val longBreakMinutes: Double = 15.0,
    val autoStartBreaks: Boolean = false,
    val autoStartPomodoros: Boolean = false,
    val longBreakInterval: Int = 4,
    val autoCheckTasks: Boolean = false,
    val autoSwitchTasks: Boolean = true,
    val checkToBottom: Boolean = true,
    val alarmSound: String = "bell",
    val alarmVolume: Double = 50.0,
    val alarmRepeat: Int = 3,
    val focusSound: String = "none",
    val focusVolume: Double = 50.0,
    val colorThemes: Map<String, String> = mapOf("pomodoro" to "pomodoro", "short" to "green", "long" to "blue"),
    val hourFormat: String = "12",
    val darkModeWhenRunning: Boolean = false,
    val reminderType: String = "last",
    val reminderMinutes: Int = 0,
    val weekStart: String = "monday",
    val webhookUrl: String = "",
    val todoistConnected: Boolean = false,
)

@Serializable
data class LastFinish(val stage: String, val at: Long, val nextStage: String, val roundId: String)

@Serializable
data class TimerState(
    val stage: String = "pomodoro",
    val status: String = "idle",
    val durationMs: Long = 25 * 60_000L,
    val remainingMs: Long = 25 * 60_000L,
    val endsAt: Long? = null,
    val roundStartedAt: Long? = null,
    val elapsedMs: Long = 0,
    val round: Int = 1,
    val sinceLongBreak: Int = 0,
    val currentTaskId: Long? = null,
    val roundId: String = "",
    val lastFinish: LastFinish? = null,
    val serverNow: Long = 0,
) {
    val running get() = status == "running"
}

@Serializable
data class Task(
    val id: Long,
    val title: String,
    val note: String = "",
    val projectId: Long? = null,
    val est: Int = 1,
    val act: Int = 0,
    val done: Boolean = false,
    val hidden: Boolean = false,
    val position: Double = 0.0,
    val todoistId: String? = null,
)

@Serializable
data class Project(val id: Long, val name: String, val color: String, val archived: Boolean = false)

@Serializable
data class TemplateTask(val title: String, val note: String = "", val est: Int = 1, val projectId: Long? = null)

@Serializable
data class Template(val id: Long, val name: String, val tasks: List<TemplateTask>)

@Serializable
data class AppStateResponse(
    val settings: Settings,
    val timer: TimerState,
    val tasks: List<Task>,
    val projects: List<Project>,
    val templates: List<Template>,
)

@Serializable
data class Summary(val focusSeconds: Long, val daysAccessed: Int, val dayStreak: Int)

@Serializable
data class Bucket(val seconds: Long, val byProject: Map<String, Long> = emptyMap())

@Serializable
data class ProjectTotal(val projectId: Long? = null, val name: String = "", val seconds: Long)

@Serializable
data class ChartData(
    val buckets: Map<String, Bucket> = emptyMap(),
    val projects: List<ProjectTotal> = emptyList(),
    val totalSeconds: Long = 0,
)

@Serializable
data class ChangeEvent(val topics: List<String>)

@Serializable
data class ErrorBody(val error: String? = null)

/** Background colors per theme id, as in the web client (taken from Pomofocus). */
val THEME_COLORS = mapOf(
    "pomodoro" to 0xFFAF4949,
    "green" to 0xFF297479,
    "blue" to 0xFF2F6A95,
    "brown" to 0xFFA6622A,
    "violet" to 0xFF6C4D89,
    "pink" to 0xFF9F4387,
    "forest_green" to 0xFF4A7950,
    "dark_gray" to 0xFF4F6878,
)

val STAGES = listOf("pomodoro", "short", "long")
val STAGE_LABEL = mapOf("pomodoro" to "Pomodoro", "short" to "Short Break", "long" to "Long Break")
