using System.Collections.ObjectModel;
using System.ComponentModel;
using System.Runtime.CompilerServices;
using System.Windows;
using System.Windows.Media;
using System.Windows.Threading;

namespace Pomofocus.Desktop;

public abstract class Observable : INotifyPropertyChanged
{
    public event PropertyChangedEventHandler? PropertyChanged;
    protected void Raise([CallerMemberName] string? name = null) => PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(name));
    protected void RaiseAll() => PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(string.Empty));
}

/// <summary>A task as shown in lists (main window and widget).</summary>
public sealed class TaskVm(TaskItem t, bool active, Project? project, Color accent) : Observable
{
    public TaskItem Model { get; } = t;
    public long Id => Model.Id;
    public string Title => Model.Title;
    public bool Done => Model.Done;
    public bool Active => active;
    public string Act => Model.Act.ToString();
    public string Est => $"/ {Model.Est}";
    public string Note => Model.Note;
    public bool HasNote => !string.IsNullOrWhiteSpace(Model.Note);
    public bool HasProject => project != null;
    public string ProjectName => project == null ? "" : $"# {project.Name}";
    public Brush ProjectBrush => Theme.Brush(Theme.Parse(project?.Color, Colors.Gray));
    public Brush CheckBrush => Theme.Brush(Done ? accent : Color.FromRgb(223, 223, 223));
    public Brush ActiveBrush => Theme.Brush(Active ? Color.FromRgb(34, 34, 34) : Colors.Transparent);
}

/// <summary>
/// The whole client state, mirrored from the server and kept fresh by its SSE stream.
/// Every window and widget binds to this single instance.
/// </summary>
public sealed class AppState : Observable
{
    public static AppState I { get; } = new();

    public Prefs Prefs { get; } = Prefs.Load();
    public ApiClient? Api { get; private set; }

    public Settings Settings { get; private set; } = new();
    public TimerState Timer { get; private set; } = new();
    public List<TaskItem> Tasks { get; private set; } = [];
    public List<Project> Projects { get; private set; } = [];
    public List<Template> Templates { get; private set; } = [];
    public ObservableCollection<TaskVm> VisibleTasks { get; } = [];

    public bool Loaded { get; private set; }
    public bool Connected { get; private set; }
    public string? Error { get; private set; }
    public int ReportVersion { get; private set; }

    /// <summary>serverNow - local clock.</summary>
    private long _clockOffset;
    private CancellationTokenSource? _listen;
    private string? _seenFinish;
    private bool _firstTimer = true;
    private readonly HashSet<string> _reminded = [];
    private string? _askedFinish;
    private readonly DispatcherTimer _tick = new() { Interval = TimeSpan.FromMilliseconds(250) };

    /// <summary>Fires on every tick and change: widgets redraw from it.</summary>
    public event Action? Updated;
    /// <summary>A round ended (stage that finished, next stage).</summary>
    public event Action<string, string>? RoundFinished;
    public event Action<string>? Notify;

    private AppState()
    {
        _tick.Tick += (_, _) => OnTick();
        _tick.Start();
    }

    // ---------- derived values ----------
    public static long NowMs => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    public long RemainingMs => Timer.Running && Timer.EndsAt is long end ? Math.Max(0, end - (NowMs + _clockOffset)) : Timer.RemainingMs;
    public double Progress => Timer.DurationMs > 0 ? Math.Clamp(1 - (double)RemainingMs / Timer.DurationMs, 0, 1) : 0;
    public string RemainingText => Format.Mmss(RemainingMs);
    public bool Running => Timer.Running;
    public bool NotIdle => !Timer.Idle;
    public string StartText => Timer.Running ? "PAUSE" : "START";
    public string RoundText => $"#{Timer.Round}";
    public TaskItem? CurrentTask => Tasks.FirstOrDefault(t => t.Id == Timer.CurrentTaskId);
    public string Message => Timer.Stage == "pomodoro" ? CurrentTask?.Title ?? "Time to focus!" : "Time for a break!";
    public Color StageColor => Settings.DarkModeWhenRunning && Timer.Running ? Theme.Dark : Theme.Of(Settings.ColorThemes.GetValueOrDefault(Timer.Stage));
    public Brush StageBrush => Theme.Brush(StageColor);
    public string WindowTitle => $"{RemainingText} - {Message}";

    public string FooterPomos
    {
        get
        {
            var v = Tasks.Where(t => !t.Hidden).ToList();
            return $"Pomos: {v.Sum(t => t.Act)} / {v.Sum(t => t.Est)}";
        }
    }

    /// <summary>"Finish At" with the breaks in between, as Pomofocus computes it.</summary>
    public string FooterFinish
    {
        get
        {
            int left = Tasks.Where(t => !t.Hidden && !t.Done).Sum(t => Math.Max(0, t.Est - t.Act));
            if (left == 0) return "";
            double minutes = 0;
            int since = Timer.SinceLongBreak;
            for (int i = 0; i < left; i++)
            {
                minutes += Settings.PomodoroMinutes;
                if (i == left - 1) continue;
                if (++since >= Settings.LongBreakInterval) { minutes += Settings.LongBreakMinutes; since = 0; }
                else minutes += Settings.ShortBreakMinutes;
            }
            return $"Finish At: {Format.Clock(DateTime.Now.AddMinutes(minutes), Settings.HourFormat)} ({minutes / 60:0.0}h)";
        }
    }

    public bool HasTasks => Tasks.Any(t => !t.Hidden);
    public int HiddenCount => Tasks.Count(t => t.Hidden);

    // ---------- connection ----------
    public async Task<bool> Connect(string url)
    {
        url = url.Trim().TrimEnd('/');
        if (!url.StartsWith("http")) url = "http://" + url;
        Prefs.ServerUrl = url;
        Prefs.Save();
        Api = new ApiClient(url);
        _listen?.Cancel();
        if (!await LoadAll()) return false;
        _ = Api.RecordAccess(Format.Day(DateTime.Now)).ContinueWith(_ => { });
        _listen = new CancellationTokenSource();
        _ = ListenLoop(_listen.Token);
        _ = Pomofocus.Desktop.Tasks.TasksHub.I.Load();
        return true;
    }

    private async Task<bool> LoadAll()
    {
        if (Api == null) return false;
        try
        {
            var s = await Api.State();
            Settings = s.Settings;
            Projects = s.Projects;
            Templates = s.Templates;
            Tasks = s.Tasks;
            SetTimer(s.Timer);
            Loaded = Connected = true;
            Error = null;
            Changed();
            return true;
        }
        catch (Exception e)
        {
            Connected = false;
            Error = e.Message;
            Changed();
            return false;
        }
    }

    private async Task ListenLoop(CancellationToken ct)
    {
        var api = Api!;
        bool wasDown = false;
        while (!ct.IsCancellationRequested)
        {
            try
            {
                await api.ListenAsync(
                    onOpen: () => Ui(async () =>
                    {
                        Connected = true;
                        if (wasDown) await LoadAll();
                        wasDown = false;
                        Changed();
                    }),
                    onChange: topics => Ui(() => { Pomofocus.Desktop.Tasks.TasksHub.I.OnTopics(topics); return Refetch(topics); }),
                    ct,
                    onEvent: (evt, json) => Ui(() => Pomofocus.Desktop.Tasks.TasksHub.I.OnEvent(evt, json)));
            }
            catch when (!ct.IsCancellationRequested) { }
            if (ct.IsCancellationRequested) break;
            wasDown = true;
            Ui(() => { Connected = false; Changed(); });
            await Task.Delay(3000, ct).ContinueWith(_ => { });
        }
    }

    private static void Ui(Action a) => Application.Current?.Dispatcher.BeginInvoke(a);
    private static void Ui(Func<Task> a) => Application.Current?.Dispatcher.BeginInvoke(a);

    public async Task Refetch(params string[] topics)
    {
        if (Api == null) return;
        try
        {
            foreach (var t in topics)
            {
                switch (t)
                {
                    case "timer": SetTimer(await Api.Timer()); break;
                    case "tasks": Tasks = await Api.Tasks(); break;
                    case "settings": Settings = await Api.Settings(); break;
                    case "projects": Projects = await Api.Projects(); break;
                    case "templates": Templates = await Api.Templates(); break;
                    case "report": ReportVersion++; break;
                }
            }
            Changed();
        }
        catch (Exception e) { ShowError(e); }
    }

    private void SetTimer(TimerState t)
    {
        Timer = t;
        _clockOffset = t.ServerNow - NowMs;
        DetectFinish();
    }

    /// <summary>Alarm when a round ends, whoever ended it (server, web, phone or this app).</summary>
    private void DetectFinish()
    {
        var f = Timer.LastFinish;
        if (_firstTimer)
        {
            _firstTimer = false;
            _seenFinish = f?.RoundId;
            return;
        }
        if (f == null || f.RoundId == _seenFinish) return;
        _seenFinish = f.RoundId;
        if (NowMs + _clockOffset - f.At > 120_000) return;
        Sounds.PlayAlarm(Settings.AlarmSound, Settings.AlarmVolume, Settings.AlarmRepeat);
        RoundFinished?.Invoke(f.Stage, f.NextStage);
    }

    public void ShowError(Exception e)
    {
        Error = e.Message;
        Changed();
        var msg = e.Message;
        _ = Task.Delay(4000).ContinueWith(_ => Ui(() => { if (Error == msg) { Error = null; Changed(); } }));
    }

    private void RebuildTaskVms()
    {
        var accent = StageColor;
        VisibleTasks.Clear();
        foreach (var t in Tasks.Where(t => !t.Hidden))
            VisibleTasks.Add(new TaskVm(t, t.Id == Timer.CurrentTaskId, Projects.FirstOrDefault(p => p.Id == t.ProjectId), accent));
    }

    private void Changed()
    {
        RebuildTaskVms();
        Sounds.SetFocus(Settings.FocusSound, Settings.FocusVolume, Timer.Running && Timer.Stage == "pomodoro");
        RaiseAll();
        Updated?.Invoke();
    }

    private void OnTick()
    {
        if (!Loaded) return;
        if (Timer.Running)
        {
            Raise(nameof(RemainingText));
            Raise(nameof(Progress));
            Raise(nameof(WindowTitle));
            CheckReminder();
            // Safety net if the server's own timer didn't fire (e.g. it restarted).
            if (RemainingMs == 0 && Api != null && _askedFinish != Timer.RoundId)
            {
                _askedFinish = Timer.RoundId;
                _ = Task.Delay(1500).ContinueWith(_ => Ui(() => Refetch("timer")));
            }
        }
        Updated?.Invoke();
    }

    private void CheckReminder()
    {
        if (Settings.ReminderMinutes <= 0) return;
        long n = Settings.ReminderMinutes * 60_000L, left = RemainingMs;
        string? key = null;
        if (Settings.ReminderType == "last" && left <= n && left > n - 5000) key = $"{Timer.RoundId}:last";
        if (Settings.ReminderType == "every")
        {
            long elapsed = Timer.DurationMs - left, k = elapsed / n;
            if (k > 0 && elapsed - k * n < 5000 && left > 5000) key = $"{Timer.RoundId}:{k}";
        }
        if (key != null && _reminded.Add(key))
        {
            Sounds.PlayAlarm(Settings.AlarmSound, Settings.AlarmVolume * 0.6, 1);
            Notify?.Invoke($"{Math.Ceiling(left / 60000.0)} min left");
        }
    }

    // ---------- actions ----------
    public async Task Run(Func<ApiClient, Task> action)
    {
        if (Api == null) return;
        try { await action(Api); }
        catch (Exception e) { ShowError(e); }
    }

    private Task RunTimer(Func<ApiClient, Task<TimerState>> action) => Run(async a => { SetTimer(await action(a)); Changed(); });

    public Task Toggle()
    {
        Sounds.PlayClick();
        return RunTimer(a => Timer.Running ? a.Pause() : a.Start());
    }

    public Task Skip() => RunTimer(a => a.Finish(Timer.RoundId));

    public async Task SwitchStage(string stage)
    {
        if (stage == Timer.Stage) return;
        if (!Timer.Idle && MessageBox.Show("The timer is still running, are you sure you want to switch?", "Pomofocus",
                MessageBoxButton.OKCancel, MessageBoxImage.Question) != MessageBoxResult.OK) return;
        await RunTimer(a => a.SetStage(stage));
    }

    public Task ConfirmSkip()
    {
        if (Timer.Stage == "pomodoro" && MessageBox.Show(
                "Are you sure you want to finish the round early? (The remaining time will not be counted in the report.)",
                "Pomofocus", MessageBoxButton.OKCancel, MessageBoxImage.Question) != MessageBoxResult.OK) return Task.CompletedTask;
        return Skip();
    }

    public Task SelectTask(long id) => RunTimer(a => a.SelectTask(id));
    public Task SetRound(int n) => RunTimer(a => a.SetRound(n));

    public Task ToggleDone(TaskItem t) => Run(async a => { await a.UpdateTask(t.Id, new { done = !t.Done }); await Refetch("tasks", "timer"); });

    public Task SaveTask(TaskItem? existing, string title, int est, int act, string note, long? projectId) => Run(async a =>
    {
        if (existing == null) await a.CreateTask(new { title, est, note, projectId });
        else await a.UpdateTask(existing.Id, new { title, est, act, note, projectId });
        await Refetch("tasks", "timer");
    });

    public Task DeleteTask(long id) => Run(async a => { await a.DeleteTask(id); await Refetch("tasks", "timer"); });
    public Task Reorder(IEnumerable<long> ids) => Run(async a => { Tasks = await a.ReorderTasks(ids); Changed(); });
    public Task SetTasks(Func<ApiClient, Task<List<TaskItem>>> f) => Run(async a => { Tasks = await f(a); await Refetch("timer"); });

    public Task UpdateSettings(Dictionary<string, object?> patch) => Run(async a =>
    {
        Settings = await a.UpdateSettings(patch);
        Changed();
    });

    public Task UpdateSetting(string key, object? value) => UpdateSettings(new() { [key] = value });
}
