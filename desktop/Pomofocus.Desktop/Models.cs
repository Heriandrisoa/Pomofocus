using System.Text.Json.Serialization;

namespace Pomofocus.Desktop;

// Mirrors the JSON of the Node server (server/src).

public sealed class Settings
{
    public double PomodoroMinutes { get; set; } = 25;
    public double ShortBreakMinutes { get; set; } = 5;
    public double LongBreakMinutes { get; set; } = 15;
    public bool AutoStartBreaks { get; set; }
    public bool AutoStartPomodoros { get; set; }
    public int LongBreakInterval { get; set; } = 4;
    public bool AutoCheckTasks { get; set; }
    public bool AutoSwitchTasks { get; set; } = true;
    public bool CheckToBottom { get; set; } = true;
    public string AlarmSound { get; set; } = "bell";
    public double AlarmVolume { get; set; } = 50;
    public int AlarmRepeat { get; set; } = 3;
    public string FocusSound { get; set; } = "none";
    public double FocusVolume { get; set; } = 50;
    public Dictionary<string, string> ColorThemes { get; set; } = new() { ["pomodoro"] = "pomodoro", ["short"] = "green", ["long"] = "blue" };
    public string HourFormat { get; set; } = "12";
    public bool DarkModeWhenRunning { get; set; }
    public string ReminderType { get; set; } = "last";
    public int ReminderMinutes { get; set; }
    public string WeekStart { get; set; } = "monday";
    public string WebhookUrl { get; set; } = "";
    public bool TodoistConnected { get; set; }

    public double MinutesFor(string stage) => stage switch
    {
        "short" => ShortBreakMinutes,
        "long" => LongBreakMinutes,
        _ => PomodoroMinutes,
    };
}

public sealed record LastFinish(string Stage, long At, string NextStage, string RoundId);

public sealed class TimerState
{
    public string Stage { get; set; } = "pomodoro";
    public string Status { get; set; } = "idle";
    public long DurationMs { get; set; } = 25 * 60_000;
    public long RemainingMs { get; set; } = 25 * 60_000;
    public long? EndsAt { get; set; }
    public long ElapsedMs { get; set; }
    public int Round { get; set; } = 1;
    public int SinceLongBreak { get; set; }
    public long? CurrentTaskId { get; set; }
    public string RoundId { get; set; } = "";
    public LastFinish? LastFinish { get; set; }
    public long ServerNow { get; set; }

    [JsonIgnore] public bool Running => Status == "running";
    [JsonIgnore] public bool Idle => Status == "idle";
}

public sealed class TaskItem
{
    public long Id { get; set; }
    public string Title { get; set; } = "";
    public string Note { get; set; } = "";
    public long? ProjectId { get; set; }
    public int Est { get; set; } = 1;
    public int Act { get; set; }
    public bool Done { get; set; }
    public bool Hidden { get; set; }
    public double Position { get; set; }
    public string? TodoistId { get; set; }
}

public sealed class Project
{
    public long Id { get; set; }
    public string Name { get; set; } = "";
    public string Color { get; set; } = "#ba4949";
    public bool Archived { get; set; }
}

public sealed class TemplateTask
{
    public string Title { get; set; } = "";
    public string Note { get; set; } = "";
    public int Est { get; set; } = 1;
    public long? ProjectId { get; set; }
}

public sealed class Template
{
    public long Id { get; set; }
    public string Name { get; set; } = "";
    public List<TemplateTask> Tasks { get; set; } = [];
}

public sealed class AppSnapshot
{
    public Settings Settings { get; set; } = new();
    public TimerState Timer { get; set; } = new();
    public List<TaskItem> Tasks { get; set; } = [];
    public List<Project> Projects { get; set; } = [];
    public List<Template> Templates { get; set; } = [];
}

public sealed record Summary(long FocusSeconds, int DaysAccessed, int DayStreak);

public sealed class Bucket
{
    public long Seconds { get; set; }
    public Dictionary<string, long> ByProject { get; set; } = [];
}

public sealed record ProjectTotal(long? ProjectId, string Name, long Seconds);

public sealed class ChartData
{
    public Dictionary<string, Bucket> Buckets { get; set; } = [];
    public List<ProjectTotal> Projects { get; set; } = [];
    public long TotalSeconds { get; set; }
}

public sealed class Session
{
    public long Id { get; set; }
    public long StartedAt { get; set; }
    public long Seconds { get; set; }
    public string TaskTitle { get; set; } = "";
    public long? ProjectId { get; set; }
    public string ProjectName { get; set; } = "";
    public bool Manual { get; set; }
}

public sealed record SessionPage(List<Session> Items, int Total);

public sealed class TodoistTask
{
    public string Id { get; set; } = "";
    public string Content { get; set; } = "";
    public string Description { get; set; } = "";
    public string? Due { get; set; }
    public bool Imported { get; set; }
}

public static class Stages
{
    public static readonly string[] All = ["pomodoro", "short", "long"];

    public static string Label(string stage) => stage switch
    {
        "short" => "Short Break",
        "long" => "Long Break",
        _ => "Pomodoro",
    };
}
