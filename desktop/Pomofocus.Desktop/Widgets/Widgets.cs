using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Shapes;
using Path = System.Windows.Shapes.Path;

namespace Pomofocus.Desktop.Widgets;

/// <summary>Compact timer: stage, big time, task, play/pause and skip on hover, thin progress line.</summary>
public sealed class TimerWidget : WidgetWindow
{
    public override string Id => "timer";
    public override string DisplayName => "Mini timer";

    private readonly TextBlock _stage = Label("", 12, FontWeights.Bold, 0.85);
    private readonly TextBlock _time = Label("", 46, FontWeights.Bold);
    private readonly TextBlock _task = Label("", 13, opacity: 0.9);
    private readonly Border _fill = new() { Height = 3, HorizontalAlignment = HorizontalAlignment.Left, Background = Brushes.White, CornerRadius = new CornerRadius(2) };
    private readonly Button _play;
    private readonly StackPanel _buttons;

    public TimerWidget()
    {
        _play = IconButton(PlayIcon, 16, () => _ = S.Toggle(), "Start / Pause");
        var skip = IconButton(SkipIcon, 14, () => _ = S.ConfirmSkip(), "Finish the round");
        skip.Margin = new Thickness(8, 0, 0, 0);
        _buttons = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center, Opacity = 0.35, Children = { _play, skip } };

        var top = new DockPanel { LastChildFill = true };
        DockPanel.SetDock(_buttons, Dock.Right);
        top.Children.Add(_buttons);
        top.Children.Add(new StackPanel { Children = { _stage, _time } });

        var track = new Grid { Height = 3, Margin = new Thickness(0, 10, 0, 0), Children = { new Border { Background = new SolidColorBrush(Color.FromArgb(50, 255, 255, 255)), CornerRadius = new CornerRadius(2) }, _fill } };
        Card.Padding = new Thickness(18, 12, 18, 14);
        Card.Width = 260;
        Card.Child = new StackPanel { Children = { top, _task, track } };

        // Controls fade in on hover, like a native mini player.
        MouseEnter += (_, _) => _buttons.BeginAnimation(OpacityProperty, new DoubleAnimation(1, TimeSpan.FromMilliseconds(150)));
        MouseLeave += (_, _) => _buttons.BeginAnimation(OpacityProperty, new DoubleAnimation(0.35, TimeSpan.FromMilliseconds(300)));
        MouseDoubleClick += (_, _) => App.ShowMain();
    }

    protected override void Render()
    {
        Card.Background = GlassBrush();
        _stage.Text = $"{Stages.Label(S.Timer.Stage).ToUpperInvariant()}  ·  {S.RoundText}";
        _time.Text = S.RemainingText;
        _task.Text = S.Message;
        _fill.Width = Math.Max(0, (Card.Width - 36) * S.Progress);
        ((Path)_play.Content).Data = Geometry.Parse(S.Running ? PauseIcon : PlayIcon);
    }
}

/// <summary>Circular progress ring with the time inside; click to start/pause.</summary>
public sealed class RingWidget : WidgetWindow
{
    public override string Id => "ring";
    public override string DisplayName => "Progress ring";

    private const double Size = 150, Stroke = 10;
    private readonly Path _arc = new() { StrokeThickness = Stroke, StrokeStartLineCap = PenLineCap.Round, StrokeEndLineCap = PenLineCap.Round, Stroke = Brushes.White };
    private readonly Ellipse _track = new() { Width = Size, Height = Size, StrokeThickness = Stroke, Stroke = new SolidColorBrush(Color.FromArgb(55, 255, 255, 255)) };
    private readonly TextBlock _time = Label("", 32, FontWeights.Bold);
    private readonly TextBlock _sub = Label("", 12, opacity: 0.8);

    public RingWidget()
    {
        Card.CornerRadius = new CornerRadius(999);
        Card.Padding = new Thickness(14);
        var center = new StackPanel { VerticalAlignment = VerticalAlignment.Center, HorizontalAlignment = HorizontalAlignment.Center, Children = { _time, _sub } };
        _time.HorizontalAlignment = _sub.HorizontalAlignment = HorizontalAlignment.Center;
        Card.Child = new Grid { Width = Size, Height = Size, Children = { _track, _arc, center } };
        Card.MouseLeftButtonUp += (_, e) => { if (e.ClickCount == 1 && !_dragged) _ = S.Toggle(); };
        PreviewMouseLeftButtonDown += (_, _) => { _dragged = false; _start = new Point(Left, Top); };
        LocationChanged += (_, _) => { if (Math.Abs(Left - _start.X) + Math.Abs(Top - _start.Y) > 3) _dragged = true; };
        ToolTip = "Click: start / pause · drag to move";
    }

    private bool _dragged;
    private Point _start;

    protected override void Render()
    {
        Card.Background = GlassBrush(235);
        _time.Text = S.RemainingText;
        _sub.Text = S.Running ? $"{Stages.Label(S.Timer.Stage)} {S.RoundText}" : "click to start";
        _arc.Data = Arc(S.Progress);
    }

    private static Geometry Arc(double p)
    {
        double r = (Size - Stroke) / 2, c = Size / 2;
        if (p <= 0.0001) return Geometry.Empty;
        if (p >= 0.9999) return new EllipseGeometry(new Point(c, c), r, r);
        double a = p * 2 * Math.PI;
        var start = new Point(c, c - r);
        var end = new Point(c + r * Math.Sin(a), c - r * Math.Cos(a));
        var fig = new PathFigure { StartPoint = start, IsClosed = false };
        fig.Segments.Add(new ArcSegment(end, new Size(r, r), 0, p > 0.5, SweepDirection.Clockwise, true));
        var g = new PathGeometry([fig]);
        g.Freeze();
        return g;
    }
}

/// <summary>Today's tasks: check them off, click one to make it current.</summary>
public sealed class TasksWidget : WidgetWindow
{
    public override string Id => "tasks";
    public override string DisplayName => "Pomodoro tasks";

    private readonly StackPanel _list = new();
    private readonly TextBlock _header = Label("TASKS", 12, FontWeights.Bold, 0.85);
    private readonly TextBlock _footer = Label("", 12, opacity: 0.85);
    private string _lastKey = "";

    public TasksWidget()
    {
        Card.Width = 290;
        Card.Padding = new Thickness(16, 12, 16, 12);
        Card.Child = new StackPanel { Children = { _header, new Border { Height = 1, Background = new SolidColorBrush(Color.FromArgb(70, 255, 255, 255)), Margin = new Thickness(0, 8, 0, 4) }, _list, _footer } };
        _footer.Margin = new Thickness(0, 8, 0, 0);
    }

    protected override void Render()
    {
        Card.Background = GlassBrush();
        var tasks = S.Tasks.Where(t => !t.Hidden).ToList();
        _header.Text = $"TASKS  ·  {tasks.Count(t => t.Done)}/{tasks.Count}";
        _footer.Text = string.Join("   ", new[] { S.FooterPomos, S.FooterFinish }.Where(s => s != ""));
        // Rebuild the rows only when something they show changed.
        var key = string.Join("|", tasks.Select(t => $"{t.Id}:{t.Title}:{t.Done}:{t.Act}/{t.Est}")) + $"#{S.Timer.CurrentTaskId}#{S.StageColor}";
        if (key == _lastKey) return;
        _lastKey = key;
        _list.Children.Clear();
        if (tasks.Count == 0) _list.Children.Add(Label("No task yet — add one in Pomofocus.", 13, opacity: 0.8));
        foreach (var t in tasks.Take(8)) _list.Children.Add(Row(t));
        if (tasks.Count > 8) _list.Children.Add(Label($"+ {tasks.Count - 8} more", 12, opacity: 0.7));
    }

    private UIElement Row(TaskItem t)
    {
        bool active = t.Id == S.Timer.CurrentTaskId;
        var check = new Path
        {
            Data = Geometry.Parse("M12,2A10,10 0 1 1 12,22A10,10 0 1 1 12,2M7.5,12.5L10.5,15.5L16.5,9"),
            Stroke = t.Done ? Brushes.White : new SolidColorBrush(Color.FromArgb(120, 255, 255, 255)),
            Fill = t.Done ? new SolidColorBrush(Color.FromArgb(60, 255, 255, 255)) : Brushes.Transparent,
            StrokeThickness = 2, Width = 18, Height = 18, Stretch = Stretch.Uniform, Cursor = Cursors.Hand,
            ToolTip = t.Done ? "Mark as not done" : "Mark as done",
        };
        check.MouseLeftButtonUp += (_, e) => { e.Handled = true; _ = S.ToggleDone(t); };
        var title = Label(t.Title, 14, active ? FontWeights.Bold : FontWeights.Normal, t.Done ? 0.55 : 1);
        if (t.Done) title.TextDecorations = TextDecorations.Strikethrough;
        title.Margin = new Thickness(10, 0, 8, 0);
        title.VerticalAlignment = VerticalAlignment.Center;
        var count = Label($"{t.Act}/{t.Est}", 12, FontWeights.Bold, 0.75);
        count.VerticalAlignment = VerticalAlignment.Center;
        var dock = new DockPanel { Children = { check, count, title } };
        DockPanel.SetDock(check, Dock.Left);
        DockPanel.SetDock(count, Dock.Right);
        var row = new Border
        {
            Padding = new Thickness(8, 6, 8, 6),
            Margin = new Thickness(0, 2, 0, 0),
            CornerRadius = new CornerRadius(8),
            Background = active ? new SolidColorBrush(Color.FromArgb(45, 255, 255, 255)) : Brushes.Transparent,
            Cursor = Cursors.Hand,
            Child = dock,
        };
        row.MouseEnter += (_, _) => { if (!active) row.Background = new SolidColorBrush(Color.FromArgb(25, 255, 255, 255)); };
        row.MouseLeave += (_, _) => { if (!active) row.Background = Brushes.Transparent; };
        row.MouseLeftButtonUp += (_, _) => _ = S.SelectTask(t.Id);
        return row;
    }
}

/// <summary>Today at a glance: focus time, pomodoros, streak and the last 7 days.</summary>
public sealed class StatsWidget : WidgetWindow
{
    public override string Id => "stats";
    public override string DisplayName => "Today's stats";

    private readonly TextBlock _focus = Label("--", 30, FontWeights.Bold);
    private readonly TextBlock _detail = Label("", 12, opacity: 0.85);
    private readonly Canvas _bars = new() { Height = 44, Width = 220, Margin = new Thickness(0, 10, 0, 0) };
    private readonly StackPanel _days = new() { Orientation = Orientation.Horizontal };
    private int _version = -1;
    private DateTime _loadedAt;
    private ChartData? _week;
    private Summary? _summary;

    public StatsWidget()
    {
        Card.Padding = new Thickness(18, 12, 18, 12);
        Card.Child = new StackPanel
        {
            Children = { Label("TODAY", 12, FontWeights.Bold, 0.85), _focus, _detail, _bars, _days },
        };
        MouseDoubleClick += (_, _) => Dialogs.ShowSingle<ReportWindow>(null);
    }

    protected override async void Render()
    {
        Card.Background = GlassBrush();
        if (S.Api == null) return;
        if (_version == S.ReportVersion && DateTime.Now - _loadedAt < TimeSpan.FromMinutes(5)) return;
        _version = S.ReportVersion;
        _loadedAt = DateTime.Now;
        try
        {
            var today = DateTime.Today;
            var from = new DateTimeOffset(today.AddDays(-6)).ToUnixTimeMilliseconds();
            var to = new DateTimeOffset(today.AddDays(1)).ToUnixTimeMilliseconds();
            _week = await S.Api.Chart(from, to, "day");
            _summary = await S.Api.Summary(Format.Day(today));
            Draw();
        }
        catch { _loadedAt = DateTime.MinValue; }
    }

    private void Draw()
    {
        if (_week == null) return;
        var today = DateTime.Today;
        long sec = _week.Buckets.TryGetValue(Format.Day(today), out var b) ? b.Seconds : 0;
        _focus.Text = sec >= 3600 ? $"{sec / 3600}h {sec % 3600 / 60:00}m" : $"{sec / 60} min";
        int pomos = (int)Math.Round(sec / 60.0 / Math.Max(1, S.Settings.PomodoroMinutes));
        _detail.Text = $"≈ {pomos} pomodoro{(pomos > 1 ? "s" : "")}  ·  {_summary?.DayStreak ?? 0}-day streak";

        _bars.Children.Clear();
        _days.Children.Clear();
        var values = Enumerable.Range(0, 7).Select(i => _week.Buckets.TryGetValue(Format.Day(today.AddDays(i - 6)), out var x) ? x.Seconds : 0).ToArray();
        double max = Math.Max(1, values.Max());
        double w = _bars.Width / 7;
        for (int i = 0; i < 7; i++)
        {
            double h = Math.Max(3, values[i] / max * _bars.Height);
            var r = new Rectangle
            {
                Width = w * 0.55, Height = h, RadiusX = 3, RadiusY = 3,
                Fill = new SolidColorBrush(Color.FromArgb((byte)(i == 6 ? 255 : 120), 255, 255, 255)),
                ToolTip = $"{today.AddDays(i - 6):ddd d}: {Format.Hhmm(values[i])}",
            };
            Canvas.SetLeft(r, i * w + w * 0.22);
            Canvas.SetTop(r, _bars.Height - h);
            _bars.Children.Add(r);
            var d = Label(today.AddDays(i - 6).ToString("ddd")[..1], 10, opacity: 0.7);
            d.Width = w;
            d.TextAlignment = TextAlignment.Center;
            _days.Children.Add(d);
        }
    }
}

/// <summary>A thin progress line across the top of the screen. Clicks go through it.</summary>
public sealed class FocusBarWidget : WidgetWindow
{
    public override string Id => "bar";
    public override string DisplayName => "Focus bar";
    protected override bool ClickThrough => true;
    protected override bool Snaps => false;

    private readonly Border _fill = new() { HorizontalAlignment = HorizontalAlignment.Left, Height = 4 };

    public FocusBarWidget()
    {
        SizeToContent = SizeToContent.Manual;
        Card.Margin = new Thickness(0);
        Card.CornerRadius = new CornerRadius(0);
        Card.BorderThickness = new Thickness(0);
        Card.Effect = null;
        Card.Child = new Grid { Children = { _fill } };
        Height = 4;
    }

    protected override void PlaceDefault()
    {
        var wa = SystemParameters.WorkArea;
        Left = wa.Left;
        Top = wa.Top;
        Width = wa.Width;
    }

    protected override void Render()
    {
        PlaceDefault();
        Card.Background = new SolidColorBrush(Color.FromArgb(40, 0, 0, 0));
        _fill.Background = new SolidColorBrush(S.Running ? S.StageColor : Color.FromArgb(0, 0, 0, 0));
        _fill.Width = Width * S.Progress;
        Visibility = S.NotIdle ? Visibility.Visible : Visibility.Hidden;
    }
}

/// <summary>
/// Tiny always-visible tomato with the remaining time inside. Red while focusing, green
/// (unripe) during breaks; it ripens from the bottom as the round progresses. Stays above
/// every window except fullscreen apps. Click: start/pause, double-click: open Pomofocus.
/// </summary>
public sealed class PillWidget : WidgetWindow
{
    public override string Id => "pill";
    public override string DisplayName => "Mini tomato";
    protected override bool AlwaysOnTop => true;
    protected override bool CanPinOnTop => false;

    private const double W = 66, H = 62;
    private static readonly Geometry BodyShape = Freeze(Geometry.Parse(
        "M33,15 C24,8 3,11 3,35 C3,52 17,61 33,61 C49,61 63,52 63,35 C63,11 42,8 33,15 Z"));
    private static readonly Geometry LeavesShape = Freeze(Geometry.Parse(
        "M33,16 C29,16 23,17 18,14 C23,12 26,12 28,12 C26,9 25,6 26,3 C29,6 31,8 33,10 C35,8 37,6 40,3 C41,6 40,9 38,12 C40,12 43,12 48,14 C43,17 37,16 33,16 Z"));

    private readonly Path _body = new() { Data = BodyShape };
    private readonly Rectangle _ripe = new() { VerticalAlignment = VerticalAlignment.Bottom, Width = W };
    private readonly Path _leaves = new() { Data = LeavesShape, StrokeThickness = 1 };
    private readonly Path _stem = new() { Data = Geometry.Parse("M33,11 C33,7 34,4 37,2"), StrokeThickness = 2.4, StrokeStartLineCap = PenLineCap.Round, StrokeEndLineCap = PenLineCap.Round };
    private readonly TextBlock _time = Label("", 14, FontWeights.Bold);
    private readonly Grid _tomato;
    private bool _dragged;
    private Point _start;
    private string _palette = "";

    public PillWidget()
    {
        // No card: the tomato is the whole widget.
        Card.Margin = new Thickness(8);
        Card.CornerRadius = new CornerRadius(0);
        Card.BorderThickness = new Thickness(0);
        Card.Background = null;
        Card.Effect = new System.Windows.Media.Effects.DropShadowEffect { BlurRadius = 10, ShadowDepth = 2, Direction = 270, Opacity = 0.35 };

        var shine = new Ellipse { Width = 13, Height = 7, Fill = new SolidColorBrush(Color.FromArgb(90, 255, 255, 255)), RenderTransform = new RotateTransform(-32) };
        Canvas.SetLeft(shine, 11); Canvas.SetTop(shine, 24);
        var ripeLayer = new Grid { Width = W, Height = H, Clip = BodyShape, Children = { _ripe } };
        _time.HorizontalAlignment = HorizontalAlignment.Center;
        _time.VerticalAlignment = VerticalAlignment.Top;
        _time.Margin = new Thickness(0, 28, 0, 0);
        _time.Effect = new System.Windows.Media.Effects.DropShadowEffect { BlurRadius = 3, ShadowDepth = 1, Direction = 270, Opacity = 0.45 };
        _tomato = new Grid
        {
            Width = W, Height = H, Background = Brushes.Transparent,
            Children = { _body, ripeLayer, new Canvas { Children = { shine } }, _stem, _leaves, _time },
        };
        Card.Child = _tomato;

        Card.MouseLeftButtonUp += (_, e) => { if (e.ClickCount == 1 && !_dragged) _ = S.Toggle(); };
        PreviewMouseLeftButtonDown += (_, _) => { _dragged = false; _start = new Point(Left, Top); };
        LocationChanged += (_, _) => { if (Math.Abs(Left - _start.X) + Math.Abs(Top - _start.Y) > 3) _dragged = true; };
        MouseDoubleClick += (_, _) => App.ShowMain();
        MouseEnter += (_, _) => _tomato.RenderTransform = new ScaleTransform(1.06, 1.06, W / 2, H / 2);
        MouseLeave += (_, _) => _tomato.RenderTransform = null;
        ToolTip = "Click: start / pause · double-click: open · drag to move";
        Native.ForegroundChanged += OnForeground;
        Closed += (_, _) => Native.ForegroundChanged -= OnForeground;
    }

    private static Geometry Freeze(Geometry g) { g.Freeze(); return g; }

    // A video or a game in fullscreen should not carry a timer over it.
    private void OnForeground() => Dispatcher.BeginInvoke(() => Visibility = Native.FullscreenApp ? Visibility.Hidden : Visibility.Visible);

    protected override void PlaceDefault()
    {
        var wa = SystemParameters.WorkArea;
        Left = wa.Right - ActualWidth - 6;
        Top = wa.Bottom - ActualHeight - 6;
    }

    private static Brush Vertical(Color top, Color bottom)
    {
        var b = new LinearGradientBrush(top, bottom, 90);
        b.Freeze();
        return b;
    }

    private void Paint(bool focus)
    {
        var key = focus ? "red" : "green";
        if (key == _palette) return;
        _palette = key;
        if (focus)
        {
            _body.Fill = Vertical(Color.FromRgb(0xF2, 0x5C, 0x4C), Color.FromRgb(0xC2, 0x2E, 0x22));
            _ripe.Fill = new SolidColorBrush(Color.FromArgb(70, 0xFF, 0xB0, 0x90));
        }
        else
        {
            _body.Fill = Vertical(Color.FromRgb(0x9C, 0xCC, 0x5A), Color.FromRgb(0x5E, 0x93, 0x2E));
            _ripe.Fill = new SolidColorBrush(Color.FromArgb(80, 0xFF, 0xE0, 0x80));
        }
        _leaves.Fill = Vertical(Color.FromRgb(0x5D, 0xB0, 0x4A), Color.FromRgb(0x2E, 0x7D, 0x32));
        _leaves.Stroke = new SolidColorBrush(Color.FromRgb(0x25, 0x66, 0x28));
        _stem.Stroke = new SolidColorBrush(Color.FromRgb(0x3B, 0x7A, 0x2E));
    }

    protected override void Render()
    {
        Paint(S.Timer.Stage == "pomodoro");
        _time.Text = S.RemainingText;
        _ripe.Height = H * S.Progress;
        _body.Opacity = S.Running ? 1 : 0.85;
        _time.Opacity = S.Running ? 1 : 0.8;
    }
}

/// <summary>Creates, shows and remembers the widgets.</summary>
public sealed class WidgetManager
{
    public static WidgetManager I { get; } = new();
    public static readonly string[] Ids = ["pill", "timer", "ring", "tasks", "stats", "bar", "today", "upnext"];
    private readonly Dictionary<string, WidgetWindow> _open = [];
    private readonly HashSet<WidgetWindow> _closingOnPurpose = [];

    private static WidgetWindow Create(string id) => id switch
    {
        "ring" => new RingWidget(),
        "tasks" => new TasksWidget(),
        "stats" => new StatsWidget(),
        "bar" => new FocusBarWidget(),
        "pill" => new PillWidget(),
        "today" => new TodayWidget(),
        "upnext" => new UpNextWidget(),
        _ => new TimerWidget(),
    };

    public static string NameOf(string id) => id switch
    {
        "ring" => "Progress ring",
        "tasks" => "Pomodoro tasks",
        "stats" => "Today's stats",
        "bar" => "Focus bar (top of screen)",
        "pill" => "Mini tomato (always visible)",
        "today" => "Today's tasks",
        "upnext" => "Up next",
        _ => "Mini timer",
    };

    public bool IsOpen(string id) => _open.ContainsKey(id);

    public void Show(string id)
    {
        if (!_open.TryGetValue(id, out var w))
        {
            w = Create(id);
            var created = w;
            w.Closed += (_, _) =>
            {
                if (_open.TryGetValue(id, out var cur) && cur == created) _open.Remove(id);
                // Not closed by us: Explorer restarted and took its owned windows along. Bring it back.
                if (!_closingOnPurpose.Remove(created) && AppState.I.Prefs.Widget(id).Visible && !App.Quitting)
                    ReopenLater(id);
            };
            _open[id] = w;
        }
        w.Show();
        AppState.I.Prefs.Widget(id).Visible = true;
        AppState.I.Prefs.Save();
    }

    private void ReopenLater(string id)
    {
        var t = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromSeconds(3) };
        t.Tick += (_, _) =>
        {
            t.Stop();
            if (!IsOpen(id) && AppState.I.Prefs.Widget(id).Visible) Show(id);
        };
        t.Start();
    }

    private void CloseOnPurpose(WidgetWindow w)
    {
        _closingOnPurpose.Add(w);
        w.Close();
    }

    public void Hide(string id)
    {
        if (_open.Remove(id, out var w)) CloseOnPurpose(w);
        AppState.I.Prefs.Widget(id).Visible = false;
        AppState.I.Prefs.Save();
    }

    public void Toggle(string id)
    {
        if (IsOpen(id)) Hide(id);
        else Show(id);
    }

    public void RestoreVisible()
    {
        // The pill is new: show it once, the user can close it like any other widget.
        if (!AppState.I.Prefs.Widgets.ContainsKey("pill")) Show("pill");
        foreach (var id in Ids)
            if (AppState.I.Prefs.Widget(id).Visible) Show(id);
    }

    /// <summary>Closes the open widgets but remembers them, so they come back together.</summary>
    public void CloseKeepingPrefs()
    {
        foreach (var w in _open.Values.ToList()) CloseOnPurpose(w);
    }

    public void ShowAll() { foreach (var id in Ids) Show(id); }
    public void HideAll() { foreach (var id in Ids) Hide(id); }

    /// <summary>Restore position defaults (e.g. after changing monitors).</summary>
    public void ResetPositions()
    {
        foreach (var id in Ids)
        {
            var p = AppState.I.Prefs.Widget(id);
            p.Left = p.Top = double.NaN;
            if (IsOpen(id)) { Hide(id); Show(id); }
        }
    }

    public ContextMenu BuildMenu()
    {
        var m = new ContextMenu();
        foreach (var id in Ids)
        {
            var i = new MenuItem { Header = NameOf(id), IsCheckable = true, IsChecked = IsOpen(id) };
            i.Click += (_, _) => Toggle(id);
            m.Items.Add(i);
        }
        m.Items.Add(new Separator());
        var all = new MenuItem { Header = "Show all" };
        all.Click += (_, _) => ShowAll();
        var none = new MenuItem { Header = "Hide all" };
        none.Click += (_, _) => HideAll();
        var reset = new MenuItem { Header = "Reset positions" };
        reset.Click += (_, _) => ResetPositions();
        m.Items.Add(all);
        m.Items.Add(none);
        m.Items.Add(reset);
        return m;
    }
}
