package dev.pomofocus

import android.app.Application
import android.content.Context
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import dev.pomofocus.data.ApiClient
import dev.pomofocus.data.ChartData
import dev.pomofocus.data.Project
import dev.pomofocus.data.Settings
import dev.pomofocus.data.Summary
import dev.pomofocus.data.Task
import dev.pomofocus.data.Template
import dev.pomofocus.data.TimerState
import dev.pomofocus.data.patchOf
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import okhttp3.sse.EventSource
import java.time.LocalDate

enum class Screen { Timer, Settings, Report }

data class UiState(
    val serverUrl: String = "",
    val connected: Boolean = false,
    val loaded: Boolean = false,
    val error: String? = null,
    val settings: Settings = Settings(),
    val timer: TimerState = TimerState(),
    /** serverNow - local clock, to read the server's endsAt with the phone's clock. */
    val clockOffset: Long = 0,
    val tasks: List<Task> = emptyList(),
    val projects: List<Project> = emptyList(),
    val templates: List<Template> = emptyList(),
    val screen: Screen = Screen.Timer,
    val summary: Summary? = null,
    val week: ChartData? = null,
    val reportVersion: Int = 0,
) {
    val currentTask get() = tasks.firstOrNull { it.id == timer.currentTaskId }
    fun remainingMs(now: Long = System.currentTimeMillis()): Long {
        val end = timer.endsAt
        return if (timer.running && end != null) maxOf(0, end - (now + clockOffset)) else timer.remainingMs
    }
}

class AppViewModel(app: Application) : AndroidViewModel(app) {
    private val prefs = app.getSharedPreferences("pomofocus", Context.MODE_PRIVATE)
    private val _state = MutableStateFlow(UiState(serverUrl = prefs.getString("serverUrl", "") ?: ""))
    val state: StateFlow<UiState> = _state

    private var api: ApiClient? = null
    private var events: EventSource? = null
    private var reconnectJob: Job? = null

    init {
        if (_state.value.serverUrl.isNotBlank()) connect(_state.value.serverUrl)
    }

    private val ctx get() = getApplication<Application>()

    fun connect(url: String) {
        val clean = url.trim().trimEnd('/').let { if (it.startsWith("http")) it else "http://$it" }
        prefs.edit().putString("serverUrl", clean).apply()
        _state.update { it.copy(serverUrl = clean, error = null) }
        events?.cancel()
        api = ApiClient(clean)
        viewModelScope.launch {
            if (loadAll()) {
                runCatching { api?.recordAccess(LocalDate.now().toString()) }
                listen()
            }
        }
    }

    fun disconnect() {
        events?.cancel()
        reconnectJob?.cancel()
        api = null
        prefs.edit().remove("serverUrl").apply()
        _state.value = UiState()
    }

    private suspend fun loadAll(): Boolean {
        val a = api ?: return false
        return try {
            val s = a.state()
            _state.update {
                it.copy(
                    settings = s.settings, tasks = s.tasks, projects = s.projects, templates = s.templates,
                    loaded = true, connected = true, error = null,
                )
            }
            setTimer(s.timer)
            true
        } catch (e: Exception) {
            _state.update { it.copy(connected = false, error = e.message ?: "Server unreachable") }
            false
        }
    }

    private fun listen() {
        val a = api ?: return
        events?.cancel()
        events = a.events(
            onOpen = { _state.update { it.copy(connected = true) } },
            onChange = { topics -> viewModelScope.launch { refetch(topics) } },
            onFailure = {
                _state.update { it.copy(connected = false) }
                scheduleReconnect()
            },
        )
    }

    private fun scheduleReconnect() {
        if (reconnectJob?.isActive == true || api == null) return
        reconnectJob = viewModelScope.launch {
            delay(3_000)
            if (loadAll()) listen() else {
                reconnectJob = null
                scheduleReconnect()
            }
        }
    }

    /** Called when the app comes back to the foreground: the stream may have died while asleep. */
    fun onResume() {
        if (api != null) viewModelScope.launch { if (loadAll()) listen() }
    }

    private suspend fun refetch(topics: List<String>) {
        val a = api ?: return
        runCatching {
            for (t in topics) when (t) {
                "timer" -> setTimer(a.timer())
                "tasks" -> _state.update { it.copy(tasks = a.tasks()) }
                "settings" -> _state.update { it.copy(settings = a.settings()) }
                "projects" -> _state.update { it.copy(projects = a.projects()) }
                "templates" -> _state.update { it.copy(templates = a.templates()) }
                "report" -> _state.update { it.copy(reportVersion = it.reportVersion + 1) }
            }
            if ("tasks" in topics) syncAlarm()
        }.onFailure { showError(it) }
    }

    private fun setTimer(t: TimerState) {
        _state.update { it.copy(timer = t, clockOffset = t.serverNow - System.currentTimeMillis()) }
        syncAlarm()
    }

    private fun syncAlarm() {
        val s = _state.value
        TimerAlarm.sync(ctx, s.timer, s.clockOffset, s.currentTask?.title, s.serverUrl)
    }

    private fun showError(e: Throwable) {
        _state.update { it.copy(error = e.message ?: "Error") }
        viewModelScope.launch {
            delay(4_000)
            _state.update { it.copy(error = null) }
        }
    }

    private fun run(block: suspend (ApiClient) -> Unit) {
        val a = api ?: return
        viewModelScope.launch { runCatching { block(a) }.onFailure { showError(it) } }
    }

    fun go(screen: Screen) {
        _state.update { it.copy(screen = screen) }
        if (screen == Screen.Report) loadReport()
    }

    // ---------- timer ----------
    fun toggle() = run { a -> setTimer(if (_state.value.timer.running) a.pause() else a.start()) }
    fun skip() = run { a -> setTimer(a.finish(_state.value.timer.roundId)) }
    fun setStage(stage: String) = run { a -> setTimer(a.setStage(stage)) }
    fun selectTask(id: Long) = run { a -> setTimer(a.selectTask(id)) }
    fun setRound(n: Int) = run { a -> setTimer(a.setRound(n)) }

    // ---------- tasks ----------
    fun addTask(title: String, est: Int, note: String, projectId: Long?) = run { a ->
        a.createTask(title, est, note, projectId)
        refetch(listOf("tasks", "timer"))
    }

    fun updateTask(id: Long, vararg patch: Pair<String, Any?>) = run { a ->
        a.updateTask(id, patchOf(*patch))
        refetch(listOf("tasks", "timer"))
    }

    fun deleteTask(id: Long) = run { a ->
        a.deleteTask(id)
        refetch(listOf("tasks", "timer"))
    }

    fun clearFinished() = run { a -> _state.update { it.copy(tasks = a.clearFinished()) } }
    fun clearAct() = run { a -> _state.update { it.copy(tasks = a.clearAct()) } }
    fun clearAll() = run { a -> _state.update { it.copy(tasks = a.clearAll()) }; refetch(listOf("timer")) }
    fun unhideAll() = run { a -> _state.update { it.copy(tasks = a.unhideAll()) } }
    fun applyTemplate(id: Long) = run { a -> _state.update { it.copy(tasks = a.applyTemplate(id)) }; refetch(listOf("timer")) }

    // ---------- settings ----------
    fun updateSettings(vararg patch: Pair<String, Any?>) = updateSettings(patchOf(*patch))
    fun updateSettings(patch: JsonObject) = run { a -> _state.update { it.copy(settings = a.updateSettings(patch)) } }

    // ---------- report ----------
    fun loadReport() = run { a ->
        val today = LocalDate.now()
        val start = if (_state.value.settings.weekStart == "sunday") today.minusDays((today.dayOfWeek.value % 7).toLong())
        else today.minusDays((today.dayOfWeek.value - 1).toLong())
        val zone = java.time.ZoneId.systemDefault()
        val from = start.atStartOfDay(zone).toInstant().toEpochMilli()
        val to = start.plusDays(7).atStartOfDay(zone).toInstant().toEpochMilli()
        val summary = a.summary(today.toString())
        val week = a.chart(from, to, "day")
        _state.update { it.copy(summary = summary, week = week) }
    }
}
