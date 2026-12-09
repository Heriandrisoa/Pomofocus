using System.Globalization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Shapes;
using Pomofocus.Desktop.Tasks;
using static Pomofocus.Desktop.Tasks.TasksUi;
using Path = System.Windows.Shapes.Path;

namespace Pomofocus.Desktop.Widgets;

/// <summary>The Tasks widgets' common look: the app's charcoal instead of the timer's stage colour.</summary>
public abstract class TasksWidgetBase : WidgetWindow
{
    protected static TasksHub H => TasksHub.I;
    private string _key = "";

    protected TasksWidgetBase()
    {
        H.Changed += OnHub;
        Closed += (_, _) => H.Changed -= OnHub;
        Card.BorderBrush = new SolidColorBrush(Color.FromArgb(40, 255, 255, 255));
        var bg = new LinearGradientBrush(Color.FromArgb(244, 0x2c, 0x2c, 0x2c), Color.FromArgb(244, 0x1d, 0x1d, 0x1d), 90);
        bg.Freeze();
        Card.Background = bg;
        if (!H.Loaded) _ = H.Load();
    }

    private void OnHub() { _key = ""; if (IsVisible) Render(); }

    /// <summary>What the widget shows, as text: it is rebuilt only when this changes.</summary>
    protected abstract string Key();
    protected abstract void Build();

    protected override void Render()
    {
        var k = Key();
        if (k == _key) return;
        _key = k;
        Build();
    }

    /// <summary>Keeps a click from starting a window drag.</summary>
    protected static void Clickable(UIElement e, Action onClick)
    {
        e.MouseLeftButtonDown += (_, a) => a.Handled = true;
        e.MouseLeftButtonUp += (_, a) => { a.Handled = true; onClick(); };
    }

    protected static string Today => H.State.Today is { Length: > 0 } t ? t : DateTime.Today.ToString("yyyy-MM-dd");

    protected static TextBlock Round(string s, double size, Color c, double opacity = 1)
    {
        var t = Text(s, size, c, FontWeights.Bold);
        t.FontFamily = (FontFamily)Application.Current.FindResource("RoundFont");
        t.Opacity = opacity;
        return t;
    }

    /// <summary>"in 25 min", "in 1 h 10", "now".</summary>
    protected static string Countdown(TimeSpan d)
    {
        if (d.TotalMinutes < 1) return "now";
        if (d.TotalMinutes < 60) return $"in {(int)Math.Ceiling(d.TotalMinutes)} min";
        var h = (int)d.TotalHours; var m = d.Minutes;
        return m == 0 ? $"in {h} h" : $"in {h} h {m:00}";
    }
}

/// <summary>Today's tasks: tick them off, start a pomodoro on one, add one.</summary>
public sealed class TodayWidget : TasksWidgetBase
{
    public override string Id => "today";
    public override string DisplayName => "Today's tasks";
    private const int MaxRows = 8;
    private readonly StackPanel _root = new();

    public TodayWidget()
    {
        Card.Width = 330;
        Card.Padding = new Thickness(16, 14, 16, 10);
        Card.Child = _root;
        MouseDoubleClick += (_, _) => TasksWindow.ShowTasks("#/today");
    }

    protected override string Key() =>
        string.Join("|", H.Today.Select(t => $"{t.Id}:{t.Content}:{t.Priority}:{t.Due?.Date}{t.Due?.Time}")) +
        $"#{H.DoneToday}#{H.Loaded}#{DateTime.Now:HH:mm}#{S.Timer.CurrentTaskId}{S.Running}";

    protected override void Build()
    {
        _root.Children.Clear();
        var tasks = H.Today;
        int done = H.DoneToday, total = done + tasks.Count;

        // Header: "Today" and the date, the count at the right, then a thin progress line.
        var title = Round("Today", 16, TasksLook.Text);
        var date = Text(DateTime.Today.ToString("ddd d MMM", CultureInfo.InvariantCulture), 12.5, TasksLook.Muted);
        date.Margin = new Thickness(8, 2, 0, 0);
        var count = Round(total == 0 ? "" : $"{done}/{total}", 12.5, TasksLook.Soft);
        var add = new Border
        {
            Width = 24, Height = 24, CornerRadius = new CornerRadius(12), Margin = new Thickness(10, 0, 0, 0), Cursor = Cursors.Hand,
            Background = B(Colors.White, 18), Child = Glyph(TasksUi.Plus, TasksLook.Text, 14, 1.8), ToolTip = "Add a task for today",
        };
        add.MouseEnter += (_, _) => add.Background = B(TasksLook.Accent);
        add.MouseLeave += (_, _) => add.Background = B(Colors.White, 18);
        Clickable(add, () => QuickAddWindow.Open(Today));
        var head = new DockPanel { LastChildFill = true };
        var right = new StackPanel { Orientation = Orientation.Horizontal, Children = { count, add } };
        DockPanel.SetDock(right, Dock.Right);
        head.Children.Add(right);
        head.Children.Add(new StackPanel { Orientation = Orientation.Horizontal, Children = { title, date } });
        _root.Children.Add(head);

        var track = new Grid { Height = 3, Margin = new Thickness(0, 10, 0, 6) };
        track.Children.Add(new Border { CornerRadius = new CornerRadius(2), Background = B(Colors.White, 26) });
        var fill = new Border { CornerRadius = new CornerRadius(2), Background = B(TasksLook.TodayGreen), HorizontalAlignment = HorizontalAlignment.Left, Width = 0 };
        track.Children.Add(fill);
        _root.Children.Add(track);
        double frac = total == 0 ? 0 : (double)done / total;
        track.Loaded += (_, _) => fill.BeginAnimation(WidthProperty, new DoubleAnimation(track.ActualWidth * frac, TimeSpan.FromMilliseconds(500)) { EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut } });

        if (!H.Loaded)
        {
            _root.Children.Add(Pad(Text("Loading…", 13, TasksLook.Muted)));
            return;
        }
        if (tasks.Count == 0)
        {
            var ok = new Border { Width = 28, Height = 28, CornerRadius = new CornerRadius(14), Background = B(TasksLook.TodayGreen, 40), Child = Glyph(TasksUi.Check, TasksLook.TodayGreen, 16, 2.2) };
            var msg = new StackPanel { Margin = new Thickness(10, 0, 0, 0), Children = { Text(done > 0 ? "All done for today" : "Nothing planned today", 13.5, TasksLook.Text, FontWeights.SemiBold), Text(done > 0 ? $"{done} task{(done > 1 ? "s" : "")} completed. Enjoy!" : "Add a task with +", 12, TasksLook.Muted) } };
            _root.Children.Add(Pad(new StackPanel { Orientation = Orientation.Horizontal, Children = { ok, msg } }));
            return;
        }
        foreach (var t in tasks.Take(MaxRows)) _root.Children.Add(Row(t));
        if (tasks.Count > MaxRows)
        {
            var more = Text($"+ {tasks.Count - MaxRows} more", 12.5, TasksLook.Muted);
            more.Margin = new Thickness(36, 4, 0, 2);
            more.Cursor = Cursors.Hand;
            Clickable(more, () => TasksWindow.ShowTasks("#/today"));
            _root.Children.Add(more);
        }
    }

    private static Border Pad(UIElement e) => new() { Padding = new Thickness(2, 8, 0, 6), Child = e };

    private UIElement Row(TTask t)
    {
        var circle = Circle(t.Priority, 18);
        circle.Margin = new Thickness(0, 1, 12, 0);
        circle.VerticalAlignment = VerticalAlignment.Top;
        circle.ToolTip = "Complete";

        var title = Text(t.Content, 13.5, TasksLook.Text);
        var overdue = string.CompareOrdinal(t.Due!.Date, Today) < 0;
        // The time at the right; on hover, a play button takes its place (focus on it with Pomofocus).
        string? when = overdue ? TasksLook.DueLabel(t.Due, Today) : t.Due.Time is { } tm ? TasksLook.Time(tm) : null;
        var whenText = Text(when ?? "", 12, TasksLook.DueColor(t.Due, Today));
        whenText.HorizontalAlignment = HorizontalAlignment.Right;
        bool focused = S.Timer.CurrentTaskId == t.Id && S.Running;
        var play = new Border
        {
            Width = 22, Height = 22, CornerRadius = new CornerRadius(11), Cursor = Cursors.Hand, HorizontalAlignment = HorizontalAlignment.Right,
            Background = B(TasksLook.Accent), Visibility = focused ? Visibility.Visible : Visibility.Hidden,
            Child = Glyph(focused ? "M8,6 V18 M16,6 V18" : TasksUi.Play, Colors.White, 11, focused ? 2.4 : 1.2, !focused),
            ToolTip = focused ? "Focusing on it" : "Focus on it (start a pomodoro)",
        };
        if (focused) whenText.Visibility = Visibility.Hidden;
        Clickable(play, () => { if (!focused) _ = H.Focus(t.Id); });
        var meta = new Grid { VerticalAlignment = VerticalAlignment.Top, Margin = new Thickness(10, -1, 0, 0), MinHeight = 22, Children = { whenText, play } };

        var dock = new DockPanel();
        DockPanel.SetDock(circle, Dock.Left);
        DockPanel.SetDock(meta, Dock.Right);
        dock.Children.Add(circle);
        dock.Children.Add(meta);
        dock.Children.Add(title);

        var row = new Border
        {
            Padding = new Thickness(8, 8, 8, 8),
            Margin = new Thickness(-8, 0, -8, 0),
            CornerRadius = new CornerRadius(8),
            Background = focused ? B(TasksLook.Accent, 30) : Brushes.Transparent,
            Child = dock,
            Cursor = Cursors.Hand,
            ToolTip = t.Description is { Length: > 0 } d ? d : null,
        };
        row.MouseEnter += (_, _) => { if (focused) return; row.Background = B(Colors.White, 14); play.Visibility = Visibility.Visible; whenText.Visibility = Visibility.Hidden; };
        row.MouseLeave += (_, _) => { if (focused) return; row.Background = Brushes.Transparent; play.Visibility = Visibility.Hidden; whenText.Visibility = Visibility.Visible; };
        Clickable(row, () => TasksWindow.ShowTasks("#/today"));

        Clickable(circle, () =>
        {
            // The moment of completing: fill, strike, fold away; then tell the server.
            MarkDone(circle, t.Priority);
            title.TextDecorations = TextDecorations.Strikethrough;
            title.Foreground = B(TasksLook.Muted);
            Sounds.PlayClick();
            var h = row.ActualHeight;
            var fold = new DoubleAnimation(h, 0, TimeSpan.FromMilliseconds(260)) { BeginTime = TimeSpan.FromMilliseconds(350), EasingFunction = new CubicEase { EasingMode = EasingMode.EaseIn } };
            fold.Completed += (_, _) => _ = H.Complete(t.Id);
            row.BeginAnimation(HeightProperty, fold);
            row.BeginAnimation(OpacityProperty, new DoubleAnimation(0, TimeSpan.FromMilliseconds(260)) { BeginTime = TimeSpan.FromMilliseconds(350) });
        });
        return row;
    }
}

/// <summary>What's next: the next timed task with a countdown, and today's progress as a ring.</summary>
public sealed class UpNextWidget : TasksWidgetBase
{
    public override string Id => "upnext";
    public override string DisplayName => "Up next";
    private const double RingSize = 46, Stroke = 4.5;

    public UpNextWidget()
    {
        Card.Width = 300;
        Card.Padding = new Thickness(16, 14, 16, 14);
        MouseDoubleClick += (_, _) => TasksWindow.ShowTasks("#/today");
    }

    protected override string Key()
    {
        var n = H.Next ?? H.Today.FirstOrDefault();
        return $"{n?.Id}:{n?.Content}:{n?.Due?.Time}#{H.Today.Count}#{H.DoneToday}#{H.Loaded}#{DateTime.Now:HH:mm}";
    }

    protected override void Build()
    {
        var next = H.Next;
        var task = next ?? H.Today.FirstOrDefault();
        int done = H.DoneToday, total = done + H.Today.Count;

        var label = Round(next != null ? "UP NEXT" : "TODAY", 11, TasksLook.Accent);
        var words = new StackPanel { VerticalAlignment = VerticalAlignment.Center, Children = { label } };
        if (task == null)
        {
            words.Children.Add(Spaced(Text(total > 0 ? "All done for today" : "Nothing planned", 15, TasksLook.Text, FontWeights.SemiBold)));
            words.Children.Add(Text(total > 0 ? "Nice work." : "Enjoy the free time.", 12.5, TasksLook.Muted));
        }
        else
        {
            var name = Text(task.Content, 15, TasksLook.Text, FontWeights.SemiBold);
            words.Children.Add(Spaced(name));
            string sub;
            if (next?.Due?.Time is { } tm)
                sub = $"{TasksLook.Time(tm)} · {Countdown(DateTime.Today.Add(TimeSpan.Parse(tm)) - DateTime.Now)}";
            else
                sub = H.Today.Count == 1 ? "Last task of the day" : $"{H.Today.Count} tasks left today";
            var subText = Text(sub, 12.5, next != null ? TasksLook.TodayGreen : TasksLook.Muted);
            words.Children.Add(subText);
        }

        var dock = new DockPanel();
        var ring = Ring(done, total);
        DockPanel.SetDock(ring, Dock.Right);
        ring.Margin = new Thickness(12, 0, 0, 0);
        dock.Children.Add(ring);
        dock.Children.Add(words);
        Card.Child = dock;
    }

    private static TextBlock Spaced(TextBlock t) { t.Margin = new Thickness(0, 4, 0, 2); return t; }

    /// <summary>Today's progress: an arc that fills as tasks get done, "3/7" inside.</summary>
    private static Grid Ring(int done, int total)
    {
        double frac = total == 0 ? 0 : Math.Min(1, (double)done / total);
        var track = new Ellipse { Width = RingSize, Height = RingSize, Stroke = B(Colors.White, 30), StrokeThickness = Stroke };
        var g = new Grid { Width = RingSize, Height = RingSize, VerticalAlignment = VerticalAlignment.Center, Children = { track } };
        if (frac > 0)
        {
            double r = (RingSize - Stroke) / 2, c = RingSize / 2;
            Geometry geo;
            if (frac >= 0.999) geo = new EllipseGeometry(new Point(c, c), r, r);
            else
            {
                double a = frac * 2 * Math.PI;
                var end = new Point(c + r * Math.Sin(a), c - r * Math.Cos(a));
                geo = Geometry.Parse(string.Format(CultureInfo.InvariantCulture, "M{0},{1} A{2},{2} 0 {3} 1 {4},{5}", c, c - r, r, frac > 0.5 ? 1 : 0, end.X, end.Y));
            }
            g.Children.Add(new Path { Data = geo, Stroke = B(TasksLook.TodayGreen), StrokeThickness = Stroke, StrokeStartLineCap = PenLineCap.Round, StrokeEndLineCap = PenLineCap.Round });
        }
        var txt = Round(total == 0 ? "–" : $"{done}/{total}", 11.5, TasksLook.Text);
        txt.HorizontalAlignment = HorizontalAlignment.Center;
        g.Children.Add(txt);
        return g;
    }
}
