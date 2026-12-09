using System.Text.Json;
using System.Windows;

namespace Pomofocus.Desktop.Tasks;

/// <summary>
/// The Tasks app's data on the desktop: today's tasks for the widgets, kept fresh by the
/// server's change stream, and reminders as they go off.
/// </summary>
public sealed class TasksHub
{
    public static TasksHub I { get; } = new();

    public TState State { get; private set; } = new();
    public bool Loaded { get; private set; }
    /// <summary>Open tasks due today or before, in Today's order.</summary>
    public List<TTask> Today { get; private set; } = [];
    public int DoneToday => State.DoneToday;

    public event Action? Changed;
    public event Action<FiredReminder>? Reminder;

    private ApiClient? Api => AppState.I.Api;
    private readonly HashSet<long> _completing = [];

    public async Task Load()
    {
        if (Api == null) return;
        try
        {
            State = await Api.TasksState();
            Loaded = true;
            Today = State.Tasks
                .Where(t => !t.Checked && t.Due != null && string.CompareOrdinal(t.Due.Date, State.Today) <= 0 && !_completing.Contains(t.Id))
                // Overdue first, then timed tasks by time, then priority, then the user's order.
                .OrderBy(t => string.CompareOrdinal(t.Due!.Date, State.Today) < 0 ? 0 : 1)
                .ThenBy(t => t.Due!.Time == null ? 1 : 0)
                .ThenBy(t => t.Due!.Time)
                .ThenByDescending(t => t.Priority)
                .ThenBy(t => t.DayOrder)
                .ToList();
            Changed?.Invoke();
        }
        catch (Exception e) { App.Log(e); }
    }

    public TProject? Project(long id) => State.Projects.FirstOrDefault(p => p.Id == id);

    /// <summary>The next task with a time still ahead today.</summary>
    public TTask? Next => Today
        .Where(t => t.Due!.Date == State.Today && t.Due.Time != null && DateTime.Today.Add(TimeSpan.Parse(t.Due.Time)) >= DateTime.Now.AddMinutes(-1))
        .OrderBy(t => t.Due!.Time)
        .FirstOrDefault();

    public void OnTopics(string[] topics)
    {
        if (topics.Any(t => t is "tasks" or "projects" or "completed")) _ = Load();
    }

    public void OnEvent(string evt, string json)
    {
        if (evt != "reminder") return;
        try
        {
            var r = JsonSerializer.Deserialize<FiredReminder>(json, ApiClient.Json);
            if (r != null) Reminder?.Invoke(r);
        }
        catch (Exception e) { App.Log(e); }
    }

    /// <summary>Completes a task (the row has already played its animation).</summary>
    public async Task Complete(long id)
    {
        if (Api == null) return;
        _completing.Add(id);
        try { await Api.CloseTask(id); }
        catch (Exception e) { AppState.I.ShowError(e); }
        finally { _completing.Remove(id); await Load(); }
    }

    public async Task Snooze(long id, int minutes = 10)
    {
        if (Api == null) return;
        try { await Api.SnoozeTask(id, minutes); }
        catch (Exception e) { AppState.I.ShowError(e); }
    }

    /// <summary>Puts a task on Pomofocus' timer and starts focusing on it.</summary>
    public async Task Focus(long id)
    {
        var s = AppState.I;
        try
        {
            if (s.Tasks.All(t => t.Id != id)) await s.Refetch("tasks");
            if (s.Tasks.Any(t => t.Id == id)) await s.SelectTask(id);
            if (!s.Running) await s.Toggle();
        }
        catch (Exception e) { s.ShowError(e); }
    }
}
