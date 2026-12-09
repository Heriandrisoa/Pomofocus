using System.IO;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Pomofocus.Desktop.Tasks;

namespace Pomofocus.Desktop;

public sealed class ApiException(string message) : Exception(message);

/// <summary>Client for the Pomofocus server's REST API and live change stream (SSE).</summary>
public sealed class ApiClient(string baseUrl)
{
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public string BaseUrl { get; } = baseUrl.Trim().TrimEnd('/');

    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(15) };

    private static int Tz => -(int)TimeZoneInfo.Local.GetUtcOffset(DateTime.Now).TotalMinutes;

    private async Task<HttpResponseMessage> Send(HttpMethod method, string path, object? body)
    {
        var req = new HttpRequestMessage(method, BaseUrl + path);
        if (body != null) req.Content = JsonContent.Create(body, body.GetType(), options: Json);
        else if (method != HttpMethod.Get && method != HttpMethod.Delete) req.Content = new StringContent("{}", System.Text.Encoding.UTF8, "application/json");
        var res = await _http.SendAsync(req);
        if (!res.IsSuccessStatusCode)
        {
            string? msg = null;
            try { msg = JsonNode.Parse(await res.Content.ReadAsStringAsync())?["error"]?.GetValue<string>(); } catch { }
            throw new ApiException(msg ?? $"HTTP {(int)res.StatusCode}");
        }
        return res;
    }

    private async Task<T> Call<T>(HttpMethod method, string path, object? body = null)
    {
        using var res = await Send(method, path, body);
        return (await res.Content.ReadFromJsonAsync<T>(Json))!;
    }

    private async Task Call(HttpMethod method, string path, object? body = null)
    {
        using var _ = await Send(method, path, body);
    }

    private static readonly HttpMethod Patch = HttpMethod.Patch;

    public Task<AppSnapshot> State() => Call<AppSnapshot>(HttpMethod.Get, "/api/state");
    public Task<TimerState> Timer() => Call<TimerState>(HttpMethod.Get, "/api/timer");
    public Task<List<TaskItem>> Tasks() => Call<List<TaskItem>>(HttpMethod.Get, "/api/tasks");
    public Task<Settings> Settings() => Call<Settings>(HttpMethod.Get, "/api/settings");
    public Task<List<Project>> Projects() => Call<List<Project>>(HttpMethod.Get, "/api/projects");
    public Task<List<Template>> Templates() => Call<List<Template>>(HttpMethod.Get, "/api/templates");

    public Task<TimerState> Start() => Call<TimerState>(HttpMethod.Post, "/api/timer/start");
    public Task<TimerState> Pause() => Call<TimerState>(HttpMethod.Post, "/api/timer/pause");
    public Task<TimerState> Finish(string roundId) => Call<TimerState>(HttpMethod.Post, "/api/timer/finish", new { roundId });
    public Task<TimerState> SetStage(string stage) => Call<TimerState>(HttpMethod.Post, "/api/timer/stage", new { stage });
    public Task<TimerState> SelectTask(long? taskId) => Call<TimerState>(HttpMethod.Post, "/api/timer/task", new { taskId });
    public Task<TimerState> SetRound(int round) => Call<TimerState>(HttpMethod.Post, "/api/timer/round", new { round });

    public Task<TaskItem> CreateTask(object task) => Call<TaskItem>(HttpMethod.Post, "/api/tasks", task);
    public Task<TaskItem> UpdateTask(long id, object patch) => Call<TaskItem>(Patch, $"/api/tasks/{id}", patch);
    public Task DeleteTask(long id) => Call(HttpMethod.Delete, $"/api/tasks/{id}");
    public Task<List<TaskItem>> ReorderTasks(IEnumerable<long> ids) => Call<List<TaskItem>>(HttpMethod.Post, "/api/tasks/reorder", new { ids });
    public Task<List<TaskItem>> HideTasks(IEnumerable<long> ids, bool hidden) => Call<List<TaskItem>>(HttpMethod.Post, "/api/tasks/hide", new { ids, hidden });
    public Task<List<TaskItem>> UnhideAll() => Call<List<TaskItem>>(HttpMethod.Post, "/api/tasks/unhide-all");
    public Task<List<TaskItem>> ClearFinished() => Call<List<TaskItem>>(HttpMethod.Post, "/api/tasks/clear-finished");
    public Task<List<TaskItem>> ClearAct() => Call<List<TaskItem>>(HttpMethod.Post, "/api/tasks/clear-act");
    public Task<List<TaskItem>> ClearAll() => Call<List<TaskItem>>(HttpMethod.Post, "/api/tasks/clear-all");

    public Task<Project> CreateProject(string name, string color) => Call<Project>(HttpMethod.Post, "/api/projects", new { name, color });
    public Task<Project> UpdateProject(long id, object patch) => Call<Project>(Patch, $"/api/projects/{id}", patch);
    public Task DeleteProject(long id) => Call(HttpMethod.Delete, $"/api/projects/{id}");

    public Task<Template> CreateTemplate(string name, List<TemplateTask> tasks) => Call<Template>(HttpMethod.Post, "/api/templates", new { name, tasks });
    public Task<Template> UpdateTemplate(long id, string name, List<TemplateTask> tasks) => Call<Template>(Patch, $"/api/templates/{id}", new { name, tasks });
    public Task DeleteTemplate(long id) => Call(HttpMethod.Delete, $"/api/templates/{id}");
    public Task<List<TaskItem>> ApplyTemplate(long id) => Call<List<TaskItem>>(HttpMethod.Post, $"/api/templates/{id}/apply");

    public Task<Settings> UpdateSettings(Dictionary<string, object?> patch) => Call<Settings>(Patch, "/api/settings", patch);

    public Task RecordAccess(string day) => Call(HttpMethod.Post, "/api/report/access", new { day });
    public Task<Summary> Summary(string today) => Call<Summary>(HttpMethod.Get, $"/api/report/summary?tz={Tz}&today={today}");
    public Task<ChartData> Chart(long from, long to, string bucket) => Call<ChartData>(HttpMethod.Get, $"/api/report/chart?from={from}&to={to}&bucket={bucket}&tz={Tz}");
    public Task<SessionPage> Sessions(int limit, int offset) => Call<SessionPage>(HttpMethod.Get, $"/api/report/sessions?limit={limit}&offset={offset}");
    public Task<Session> AddSession(object s) => Call<Session>(HttpMethod.Post, "/api/report/sessions", s);
    public Task<Session> UpdateSession(long id, object s) => Call<Session>(Patch, $"/api/report/sessions/{id}", s);
    public Task DeleteSession(long id) => Call(HttpMethod.Delete, $"/api/report/sessions/{id}");

    public async Task<string> Csv(long from, long to, string delimiter)
    {
        using var res = await Send(HttpMethod.Get, $"/api/report/csv?from={from}&to={to}&tz={Tz}&delimiter={Uri.EscapeDataString(delimiter)}", null);
        return await res.Content.ReadAsStringAsync();
    }

    public Task<List<TodoistTask>> TodoistTasks(string scope) => Call<List<TodoistTask>>(HttpMethod.Get, $"/api/todoist/tasks?scope={scope}");
    public Task<List<TaskItem>> TodoistImport(IEnumerable<TodoistTask> tasks) => Call<List<TaskItem>>(HttpMethod.Post, "/api/todoist/import", new { tasks });

    // ---------- Tasks app (/api/t) ----------
    public Task<TState> TasksState() => Call<TState>(HttpMethod.Get, "/api/t/state");
    public Task<TTask> CloseTask(long id) => Call<TTask>(HttpMethod.Post, $"/api/t/tasks/{id}/close");
    public Task<TTask> SnoozeTask(long id, int minutes) => Call<TTask>(HttpMethod.Post, $"/api/t/tasks/{id}/snooze", new { minutes });
    /// <summary>Text read by the server ("Pay rent tomorrow 9am p1"); <paramref name="dryRun"/> only previews it.</summary>
    public Task<QuickAddResult> QuickAdd(string text, bool dryRun, string? dueDate = null) =>
        Call<QuickAddResult>(HttpMethod.Post, "/api/t/quickadd", new { text, dryRun, dueDate });

    public async Task<string> Backup()
    {
        using var res = await Send(HttpMethod.Get, "/api/backup", null);
        return await res.Content.ReadAsStringAsync();
    }

    public async Task Restore(string json)
    {
        var req = new HttpRequestMessage(HttpMethod.Post, BaseUrl + "/api/backup")
        {
            Content = new StringContent(json, System.Text.Encoding.UTF8, "application/json"),
        };
        using var res = await _http.SendAsync(req);
        if (!res.IsSuccessStatusCode) throw new ApiException("Sauvegarde refusée par le serveur");
    }

    /// <summary>Reads the SSE stream until it closes; calls onChange with the changed topics.</summary>
    public async Task ListenAsync(Action onOpen, Action<string[]> onChange, CancellationToken ct, Action<string, string>? onEvent = null)
    {
        using var http = new HttpClient { Timeout = Timeout.InfiniteTimeSpan };
        using var res = await http.GetAsync(BaseUrl + "/api/events", HttpCompletionOption.ResponseHeadersRead, ct);
        res.EnsureSuccessStatusCode();
        onOpen();
        using var reader = new StreamReader(await res.Content.ReadAsStreamAsync(ct));
        string? evt = null;
        while (!ct.IsCancellationRequested)
        {
            var line = await reader.ReadLineAsync(ct);
            if (line == null) break;
            if (line.StartsWith("event:")) evt = line[6..].Trim();
            else if (line.StartsWith("data:") && evt == "change")
            {
                var topics = JsonNode.Parse(line[5..])?["topics"]?.AsArray().Select(n => n!.GetValue<string>()).ToArray();
                if (topics != null) onChange(topics);
            }
            else if (line.StartsWith("data:") && evt != null) onEvent?.Invoke(evt, line[5..].Trim());
            else if (line.Length == 0) evt = null;
        }
    }
}
