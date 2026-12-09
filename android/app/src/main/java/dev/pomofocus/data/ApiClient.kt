package dev.pomofocus.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.sse.EventSource
import okhttp3.sse.EventSourceListener
import okhttp3.sse.EventSources
import java.io.IOException
import java.util.TimeZone
import java.util.concurrent.TimeUnit

class ApiException(message: String) : IOException(message)

val json = Json {
    ignoreUnknownKeys = true
    explicitNulls = false
    encodeDefaults = true
}

/** Thin client for the Pomofocus server's REST API. */
class ApiClient(baseUrl: String) {
    val baseUrl = baseUrl.trim().trimEnd('/')

    private val http = OkHttpClient.Builder()
        .connectTimeout(5, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .build()

    // SSE needs a connection without read timeout.
    private val sseHttp = http.newBuilder().readTimeout(0, TimeUnit.MILLISECONDS).build()

    private val jsonType = "application/json".toMediaType()

    private suspend fun call(method: String, path: String, body: JsonElement? = null): String = withContext(Dispatchers.IO) {
        val reqBody = when {
            body != null -> json.encodeToString(JsonElement.serializer(), body).toRequestBody(jsonType)
            method == "GET" || method == "DELETE" -> null
            else -> "{}".toRequestBody(jsonType)
        }
        val req = Request.Builder().url(baseUrl + path).method(method, reqBody).build()
        http.newCall(req).execute().use { res ->
            val text = res.body?.string().orEmpty()
            if (!res.isSuccessful) {
                val msg = runCatching { json.decodeFromString(ErrorBody.serializer(), text).error }.getOrNull()
                throw ApiException(msg ?: "HTTP ${res.code}")
            }
            text
        }
    }

    private suspend inline fun <reified T> get(path: String): T = json.decodeFromString(call("GET", path))
    private suspend inline fun <reified T> send(method: String, path: String, body: JsonElement? = null): T =
        json.decodeFromString(call(method, path, body))

    private fun tz() = -TimeZone.getDefault().getOffset(System.currentTimeMillis()) / 60_000

    suspend fun state(): AppStateResponse = get("/api/state")
    suspend fun timer(): TimerState = get("/api/timer")
    suspend fun tasks(): List<Task> = get("/api/tasks")
    suspend fun settings(): Settings = get("/api/settings")
    suspend fun projects(): List<Project> = get("/api/projects")
    suspend fun templates(): List<Template> = get("/api/templates")

    suspend fun start(): TimerState = send("POST", "/api/timer/start")
    suspend fun pause(): TimerState = send("POST", "/api/timer/pause")
    suspend fun finish(roundId: String): TimerState = send("POST", "/api/timer/finish", buildJsonObject { put("roundId", roundId) })
    suspend fun setStage(stage: String): TimerState = send("POST", "/api/timer/stage", buildJsonObject { put("stage", stage) })
    suspend fun selectTask(id: Long?): TimerState = send("POST", "/api/timer/task", buildJsonObject { put("taskId", id) })
    suspend fun setRound(round: Int): TimerState = send("POST", "/api/timer/round", buildJsonObject { put("round", round) })

    suspend fun createTask(title: String, est: Int, note: String, projectId: Long?): Task =
        send("POST", "/api/tasks", buildJsonObject {
            put("title", title); put("est", est); put("note", note); put("projectId", projectId)
        })

    suspend fun updateTask(id: Long, patch: JsonObject): Task = send("PATCH", "/api/tasks/$id", patch)
    suspend fun deleteTask(id: Long) { call("DELETE", "/api/tasks/$id") }
    suspend fun clearFinished(): List<Task> = send("POST", "/api/tasks/clear-finished")
    suspend fun clearAct(): List<Task> = send("POST", "/api/tasks/clear-act")
    suspend fun clearAll(): List<Task> = send("POST", "/api/tasks/clear-all")
    suspend fun unhideAll(): List<Task> = send("POST", "/api/tasks/unhide-all")
    suspend fun applyTemplate(id: Long): List<Task> = send("POST", "/api/templates/$id/apply")

    suspend fun updateSettings(patch: JsonObject): Settings = send("PATCH", "/api/settings", patch)

    suspend fun recordAccess(day: String) { call("POST", "/api/report/access", buildJsonObject { put("day", day) }) }
    suspend fun summary(today: String): Summary = get("/api/report/summary?tz=${tz()}&today=$today")
    suspend fun chart(from: Long, to: Long, bucket: String): ChartData =
        get("/api/report/chart?from=$from&to=$to&bucket=$bucket&tz=${tz()}")

    /** Opens the live change stream; `onChange` gets the topics that changed. */
    fun events(onOpen: () -> Unit, onChange: (List<String>) -> Unit, onFailure: () -> Unit): EventSource {
        val req = Request.Builder().url("$baseUrl/api/events").build()
        return EventSources.createFactory(sseHttp).newEventSource(req, object : EventSourceListener() {
            override fun onOpen(eventSource: EventSource, response: okhttp3.Response) = onOpen()
            override fun onEvent(eventSource: EventSource, id: String?, type: String?, data: String) {
                if (type == "change") {
                    runCatching { json.decodeFromString(ChangeEvent.serializer(), data).topics }.getOrNull()?.let(onChange)
                }
            }
            override fun onClosed(eventSource: EventSource) = onFailure()
            override fun onFailure(eventSource: EventSource, t: Throwable?, response: okhttp3.Response?) = onFailure()
        })
    }
}

fun patchOf(vararg pairs: Pair<String, Any?>): JsonObject = JsonObject(pairs.associate { (k, v) ->
    k to when (v) {
        null -> JsonNull
        is Boolean -> JsonPrimitive(v)
        is Number -> JsonPrimitive(v)
        is String -> JsonPrimitive(v)
        is JsonElement -> v
        else -> error("Unsupported value for $k")
    }
})
