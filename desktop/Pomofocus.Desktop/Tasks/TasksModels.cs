using System.Globalization;
using System.Windows.Media;

namespace Pomofocus.Desktop.Tasks;

// Mirrors the Tasks API (server/src/tasks, /api/t/...).

public sealed class TDue
{
    public string Date { get; set; } = "";
    public string? Time { get; set; }
    public string String { get; set; } = "";
    public bool IsRecurring { get; set; }
}

public sealed class TTask
{
    public long Id { get; set; }
    public string Content { get; set; } = "";
    public string Description { get; set; } = "";
    public long ProjectId { get; set; }
    public long? ParentId { get; set; }
    /// <summary>4 = p1 … 1 = p4.</summary>
    public int Priority { get; set; } = 1;
    public TDue? Due { get; set; }
    public string? Deadline { get; set; }
    public List<string> Labels { get; set; } = [];
    public double DayOrder { get; set; }
    public bool Checked { get; set; }
}

public sealed class TProject
{
    public long Id { get; set; }
    public string Name { get; set; } = "";
    public string Color { get; set; } = "#808080";
    public bool IsInbox { get; set; }
}

public sealed class TState
{
    public List<TTask> Tasks { get; set; } = [];
    public List<TProject> Projects { get; set; } = [];
    public string Today { get; set; } = "";
    public int DoneToday { get; set; }
}

public sealed class FiredReminder
{
    public long ReminderId { get; set; }
    public long TaskId { get; set; }
    public string Content { get; set; } = "";
    public TDue? Due { get; set; }
}

public sealed class QuickAddPreview
{
    public string Content { get; set; } = "";
    public TDue? Due { get; set; }
    public int Priority { get; set; } = 1;
    public string? Project { get; set; }
    public string? ProjectColor { get; set; }
    public List<string> Labels { get; set; } = [];
    public int Reminders { get; set; }
    public string? Deadline { get; set; }
    public int? DurationMinutes { get; set; }
    public int? Pomodoros { get; set; }
}

public sealed class QuickAddResult
{
    public TTask? Task { get; set; }
    public QuickAddPreview Preview { get; set; } = new();
}

/// <summary>The Tasks app's look, shared by its window, Quick Add, toasts and widgets.</summary>
public static class TasksLook
{
    // Dark theme values of web/src/tasks/tasks.css (measured on Todoist).
    public static readonly Color Bg = Color.FromRgb(0x1f, 0x1f, 0x1f);
    public static readonly Color Surface = Color.FromRgb(0x28, 0x28, 0x28);
    public static readonly Color Line = Color.FromRgb(0x3d, 0x3d, 0x3d);
    public static readonly Color Text = Colors.White;
    public static readonly Color Soft = Color.FromRgb(0xb3, 0xb3, 0xb3);
    public static readonly Color Muted = Color.FromRgb(0x80, 0x80, 0x80);
    public static readonly Color Accent = Color.FromRgb(0xde, 0x4c, 0x4a);
    public static readonly Color TodayGreen = Color.FromRgb(0x25, 0xb8, 0x4c);
    public static readonly Color Tomorrow = Color.FromRgb(0xff, 0x9a, 0x14);
    public static readonly Color Overdue = Color.FromRgb(0xff, 0x70, 0x66);
    public static readonly Color Week = Color.FromRgb(0xa9, 0x7f, 0xff);

    public static Color Priority(int p) => p switch
    {
        4 => Color.FromRgb(0xff, 0x70, 0x66),
        3 => Color.FromRgb(0xff, 0x9a, 0x14),
        2 => Color.FromRgb(0x52, 0x97, 0xff),
        _ => Color.FromRgb(0xa9, 0xa9, 0xa9),
    };

    public static readonly System.Windows.Media.FontFamily Font = new("Segoe UI Variable Text, Segoe UI");

    public static DateTime ParseDay(string iso) => DateTime.ParseExact(iso, "yyyy-MM-dd", CultureInfo.InvariantCulture);

    /// <summary>"3 PM", "3:30 PM".</summary>
    public static string Time(string hhmm)
    {
        var t = DateTime.ParseExact(hhmm, "HH:mm", CultureInfo.InvariantCulture);
        return t.ToString(t.Minute == 0 ? "h tt" : "h:mm tt", CultureInfo.InvariantCulture);
    }

    /// <summary>"Today 3 PM", "Tomorrow", "Yesterday", "Friday", "Dec 12" — as on the web.</summary>
    public static string DueLabel(TDue d, string today)
    {
        var day = ParseDay(d.Date);
        var t0 = ParseDay(today);
        int diff = (day - t0).Days;
        string date = diff switch
        {
            0 => "Today",
            1 => "Tomorrow",
            -1 => "Yesterday",
            > 1 and < 7 => day.ToString("dddd", CultureInfo.InvariantCulture),
            _ => day.ToString(day.Year == t0.Year ? "MMM d" : "MMM d yyyy", CultureInfo.InvariantCulture),
        };
        return d.Time is { } t ? $"{date} {Time(t)}" : date;
    }

    public static Color DueColor(TDue d, string today)
    {
        int diff = (ParseDay(d.Date) - ParseDay(today)).Days;
        if (diff < 0) return Overdue;
        if (diff == 0)
        {
            if (d.Time is { } t && DateTime.Today.Add(TimeSpan.Parse(t)) < DateTime.Now) return Overdue;
            return TodayGreen;
        }
        if (diff == 1) return Tomorrow;
        return diff < 7 ? Week : Soft;
    }
}
