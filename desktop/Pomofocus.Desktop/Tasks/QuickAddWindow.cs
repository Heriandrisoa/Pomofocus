using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Threading;
using static Pomofocus.Desktop.Tasks.TasksUi;

namespace Pomofocus.Desktop.Tasks;

/// <summary>
/// Global Quick Add: a small window over everything. Type a task the Todoist way
/// ("Pay rent tomorrow 9am p1 #Home @money !30m ~2"); what the server understands shows as
/// chips while typing. Enter adds, Esc (or clicking elsewhere) closes.
/// </summary>
public sealed class QuickAddWindow : Window
{
    private static QuickAddWindow? _open;

    private readonly TextBox _input = new();
    private readonly TextBlock _placeholder = Text("e.g. Write report tomorrow 9am p1 #Work ~3", 16, TasksLook.Muted);
    private readonly WrapPanel _chips = new() { Margin = new Thickness(0, 10, 0, 0) };
    private readonly TextBlock _where = Text("Inbox", 13, TasksLook.Soft);
    private readonly ContentControl _whereIcon = new() { VerticalAlignment = VerticalAlignment.Center };
    private readonly Button _add;
    private readonly Border _card;
    private readonly Grid _body = new();
    private readonly DispatcherTimer _debounce = new() { Interval = TimeSpan.FromMilliseconds(140) };
    private readonly string? _defaultDate;
    private int _version;
    private bool _busy, _closing;

    /// <param name="defaultDate">A date for tasks typed without one ("today" from the Today widget).</param>
    public static void Open(string? defaultDate = null)
    {
        if (_open != null) { _open.Activate(); return; }
        _open = new QuickAddWindow(defaultDate);
        _open.Closed += (_, _) => _open = null;
        _open.Show();
        _open.Activate();
    }

    private QuickAddWindow(string? defaultDate)
    {
        _defaultDate = defaultDate;
        WindowStyle = WindowStyle.None;
        AllowsTransparency = true;
        Background = Brushes.Transparent;
        ResizeMode = ResizeMode.NoResize;
        ShowInTaskbar = false;
        Topmost = true;
        SizeToContent = SizeToContent.Height;
        Width = 640 + 48;
        Title = "Quick Add";

        _input.Style = InputStyle();
        _input.TextChanged += (_, _) =>
        {
            _placeholder.Visibility = _input.Text.Length == 0 ? Visibility.Visible : Visibility.Collapsed;
            _add!.IsEnabled = _input.Text.Trim().Length > 0;
            _debounce.Stop();
            _debounce.Start();
        };
        _debounce.Tick += async (_, _) => { _debounce.Stop(); await Preview(); };
        _placeholder.IsHitTestVisible = false;
        _placeholder.Margin = new Thickness(2, 0, 0, 0);
        var field = new Grid { Children = { _placeholder, _input } };

        _add = Button("Add task", true, () => _ = Submit());
        _add.IsEnabled = false;
        var esc = Text("Esc", 12, TasksLook.Muted);
        esc.Margin = new Thickness(0, 0, 14, 0);
        var footer = new DockPanel { LastChildFill = true };
        var right = new StackPanel { Orientation = Orientation.Horizontal, Children = { esc, _add } };
        DockPanel.SetDock(right, Dock.Right);
        footer.Children.Add(right);
        var whereRow = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
        whereRow.Children.Add(_whereIcon);
        _where.Margin = new Thickness(6, 0, 0, 0);
        whereRow.Children.Add(_where);
        footer.Children.Add(whereRow);

        var top = new StackPanel { Margin = new Thickness(18, 16, 18, 6), Children = { field, _chips } };
        var bottom = new Border
        {
            BorderThickness = new Thickness(0, 1, 0, 0),
            BorderBrush = B(TasksLook.Line),
            Padding = new Thickness(16, 10, 12, 12),
            Child = footer,
        };
        _body.Children.Add(new StackPanel { Children = { top, bottom } });
        _card = Card(_body, 14);
        Content = _card;

        RenderChips(null);
        Loaded += (_, _) => { Place(); Appear(); _input.Focus(); };
        Deactivated += (_, _) => { if (!_busy) Dismiss(); };
        PreviewKeyDown += (_, e) =>
        {
            if (e.Key == Key.Escape) { e.Handled = true; Dismiss(); }
            else if (e.Key == Key.Enter) { e.Handled = true; _ = Submit(); }
        };
    }

    /// <summary>Centred on the screen under the mouse, in its upper third (like Todoist).</summary>
    private void Place()
    {
        var mouse = System.Windows.Forms.Control.MousePosition;
        var screen = System.Windows.Forms.Screen.FromPoint(mouse).WorkingArea;
        var src = PresentationSource.FromVisual(this);
        double k = src?.CompositionTarget?.TransformFromDevice.M11 ?? 1;
        Left = screen.Left * k + (screen.Width * k - ActualWidth) / 2;
        Top = screen.Top * k + screen.Height * k * 0.2;
    }

    private void Appear()
    {
        var ease = new CubicEase { EasingMode = EasingMode.EaseOut };
        BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(140)));
        var shift = new TranslateTransform(0, -10);
        _card.RenderTransform = shift;
        shift.BeginAnimation(TranslateTransform.YProperty, new DoubleAnimation(-10, 0, TimeSpan.FromMilliseconds(180)) { EasingFunction = ease });
    }

    private void Dismiss()
    {
        if (_closing) return;
        _closing = true;
        var a = new DoubleAnimation(0, TimeSpan.FromMilliseconds(110));
        a.Completed += (_, _) => Close();
        BeginAnimation(OpacityProperty, a);
    }

    private async Task Preview()
    {
        var text = _input.Text;
        int v = ++_version;
        if (text.Trim().Length == 0 || AppState.I.Api == null) { RenderChips(null); return; }
        try
        {
            var r = await AppState.I.Api.QuickAdd(text, dryRun: true);
            if (v == _version) RenderChips(r.Preview);
        }
        catch { /* server away: no preview */ }
    }

    /// <summary>What will be set: typed values in colour, the rest as plain icons.</summary>
    private void RenderChips(QuickAddPreview? p)
    {
        _chips.Children.Clear();
        var today = TasksHub.I.State.Today is { Length: > 0 } t ? t : DateTime.Today.ToString("yyyy-MM-dd");
        var due = p?.Due ?? (_defaultDate != null ? new TDue { Date = _defaultDate } : null);
        _chips.Children.Add(due != null
            ? Chip(TasksUi.Calendar, TasksLook.DueLabel(due, today) + (due.IsRecurring ? "  ↻" : ""), TasksLook.DueColor(due, today))
            : Chip(TasksUi.Calendar, "Date", TasksLook.Soft));
        int prio = p?.Priority ?? 1;
        _chips.Children.Add(prio > 1 ? Chip(TasksUi.FlagFill, $"P{5 - prio}", TasksLook.Priority(prio), true) : Chip(TasksUi.Flag, "", TasksLook.Soft));
        if (p?.Labels.Count > 0) _chips.Children.Add(Chip(TasksUi.Tag, string.Join(", ", p.Labels), TasksLook.Soft));
        if (p?.Reminders > 0) _chips.Children.Add(Chip(TasksUi.Alarm, p.Reminders.ToString(), TasksLook.Soft));
        if (p?.Pomodoros > 0) _chips.Children.Add(Chip(TasksUi.Tomato, p.Pomodoros == 1 ? "1 pomodoro" : $"{p.Pomodoros} pomodoros", TasksLook.Accent, true));
        if (p?.Deadline != null) _chips.Children.Add(Chip(TasksUi.Deadline, TasksLook.DueLabel(new TDue { Date = p.Deadline }, today), TasksLook.Soft));
        // Inbox, or "# Project" in the project's colour (a new project keeps the neutral grey).
        bool inbox = p?.Project == null || p.Project.Equals("Inbox", StringComparison.OrdinalIgnoreCase);
        _where.Text = inbox ? "Inbox" : p!.Project;
        _where.Foreground = B(TasksLook.Soft);
        _whereIcon.Content = inbox
            ? Glyph(TasksUi.Inbox, TasksLook.Soft, 16)
            : Glyph(TasksUi.Hash, p!.ProjectColor != null ? Theme.Parse(p.ProjectColor, TasksLook.Soft) : TasksLook.Soft, 16, 1.6);
    }

    private async Task Submit()
    {
        var text = _input.Text.Trim();
        if (text.Length == 0 || _busy || AppState.I.Api == null) return;
        _busy = true;
        _add.IsEnabled = false;
        try
        {
            var r = await AppState.I.Api.QuickAdd(text, dryRun: false, dueDate: _defaultDate);
            if (r.Task == null) { _busy = false; _add.IsEnabled = true; return; }
            ShowAdded(r);
        }
        catch (Exception e)
        {
            _busy = false;
            _add.IsEnabled = true;
            AppState.I.ShowError(e);
        }
    }

    /// <summary>A short "added" moment, then the window goes away.</summary>
    private void ShowAdded(QuickAddResult r)
    {
        var today = TasksHub.I.State.Today is { Length: > 0 } t ? t : DateTime.Today.ToString("yyyy-MM-dd");
        var tick = new Border
        {
            Width = 26, Height = 26, CornerRadius = new CornerRadius(13), Background = B(TasksLook.TodayGreen),
            Child = Glyph(TasksUi.Check, Colors.White, 16, 2.4),
        };
        var title = Text(r.Task!.Content, 15, TasksLook.Text, FontWeights.SemiBold);
        var where = r.Preview.Project ?? "Inbox";
        var details = $"Added to {where}";
        if (r.Task.Due != null) details += $" · {TasksLook.DueLabel(r.Task.Due, today)}";
        if (r.Preview.Pomodoros > 0) details += $" · {r.Preview.Pomodoros} 🍅";
        var sub = Text(details, 12.5, TasksLook.Soft);
        var words = new StackPanel { Margin = new Thickness(12, 0, 0, 0), Children = { title, sub } };
        var row = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(18, 18, 18, 18), Children = { tick, words } };
        _body.Children.Clear();
        _body.Children.Add(row);
        var pop = new ScaleTransform(0.6, 0.6, 13, 13);
        tick.RenderTransform = pop;
        var spring = new ElasticEase { Oscillations = 1, Springiness = 5, EasingMode = EasingMode.EaseOut };
        pop.BeginAnimation(ScaleTransform.ScaleXProperty, new DoubleAnimation(1, TimeSpan.FromMilliseconds(380)) { EasingFunction = spring });
        pop.BeginAnimation(ScaleTransform.ScaleYProperty, new DoubleAnimation(1, TimeSpan.FromMilliseconds(380)) { EasingFunction = spring });
        var wait = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(900) };
        wait.Tick += (_, _) => { wait.Stop(); Dismiss(); };
        wait.Start();
    }

    /// <summary>A bare text field: no border, white caret, the editor's 16 px.</summary>
    private static Style InputStyle()
    {
        var s = new Style(typeof(TextBox));
        s.Setters.Add(new Setter(Control.BackgroundProperty, Brushes.Transparent));
        s.Setters.Add(new Setter(Control.BorderThicknessProperty, new Thickness(0)));
        s.Setters.Add(new Setter(Control.ForegroundProperty, B(TasksLook.Text)));
        s.Setters.Add(new Setter(System.Windows.Controls.Primitives.TextBoxBase.CaretBrushProperty, B(TasksLook.Text)));
        s.Setters.Add(new Setter(System.Windows.Controls.Primitives.TextBoxBase.SelectionBrushProperty, B(Color.FromRgb(0x24, 0x6f, 0xe0))));
        s.Setters.Add(new Setter(Control.FontSizeProperty, 16.0));
        s.Setters.Add(new Setter(Control.FontFamilyProperty, TasksLook.Font));
        s.Setters.Add(new Setter(Control.PaddingProperty, new Thickness(0)));
        s.Setters.Add(new Setter(FrameworkElement.FocusVisualStyleProperty, null));
        var tpl = new ControlTemplate(typeof(TextBox));
        var host = new FrameworkElementFactory(typeof(ScrollViewer), "PART_ContentHost");
        host.SetValue(ScrollViewer.HorizontalScrollBarVisibilityProperty, ScrollBarVisibility.Hidden);
        host.SetValue(ScrollViewer.VerticalScrollBarVisibilityProperty, ScrollBarVisibility.Hidden);
        tpl.VisualTree = host;
        s.Setters.Add(new Setter(Control.TemplateProperty, tpl));
        return s;
    }
}
