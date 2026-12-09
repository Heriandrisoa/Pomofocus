using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Threading;
using static Pomofocus.Desktop.Tasks.TasksUi;

namespace Pomofocus.Desktop.Tasks;

/// <summary>
/// A reminder going off: a card in the corner of the screen, above everything, with
/// Complete and Snooze. Several stack up; each leaves after a minute if untouched.
/// </summary>
public sealed class ReminderToast : Window
{
    private static readonly List<ReminderToast> Open = [];
    private readonly FiredReminder _r;
    private readonly Border _card;
    private bool _closing, _placed;

    public static void Show(FiredReminder r)
    {
        if (Open.Any(t => t._r.ReminderId == r.ReminderId)) return;
        var s = AppState.I.Settings;
        Sounds.PlayAlarm(s.AlarmSound == "none" ? "bell" : s.AlarmSound, Math.Max(30, s.AlarmVolume), 1);
        var t = new ReminderToast(r);
        Open.Add(t);
        t.Closed += (_, _) => { Open.Remove(t); Restack(); };
        t.Show();
    }

    private ReminderToast(FiredReminder r)
    {
        _r = r;
        WindowStyle = WindowStyle.None;
        AllowsTransparency = true;
        Background = Brushes.Transparent;
        ResizeMode = ResizeMode.NoResize;
        ShowInTaskbar = false;
        Topmost = true;
        ShowActivated = false;
        SizeToContent = SizeToContent.Height;
        Width = 380 + 48;
        Title = "Reminder";

        var bell = Glyph(TasksUi.Alarm, TasksLook.Accent, 20, 1.7);
        var swing = new RotateTransform(0, 10, 4);
        bell.RenderTransform = swing;
        var icon = new Border
        {
            Width = 38, Height = 38, CornerRadius = new CornerRadius(19), VerticalAlignment = VerticalAlignment.Top,
            Background = B(TasksLook.Accent, 36), Child = bell,
        };
        // The bell rings twice.
        var ring = new DoubleAnimationUsingKeyFrames { RepeatBehavior = new RepeatBehavior(2), BeginTime = TimeSpan.FromMilliseconds(200) };
        foreach (var (ms, deg) in new[] { (0, 0.0), (90, 16.0), (180, -14.0), (270, 10.0), (360, -6.0), (450, 2.0), (560, 0.0) })
            ring.KeyFrames.Add(new EasingDoubleKeyFrame(deg, KeyTime.FromTimeSpan(TimeSpan.FromMilliseconds(ms))));
        swing.BeginAnimation(RotateTransform.AngleProperty, ring);

        var title = Text(r.Content, 14.5, TasksLook.Text, FontWeights.SemiBold);
        title.Cursor = Cursors.Hand;
        title.ToolTip = "Open in Tasks";
        title.MouseLeftButtonUp += (_, _) => { TasksWindow.ShowTasks(); Leave(); };
        var today = TasksHub.I.State.Today is { Length: > 0 } t ? t : DateTime.Today.ToString("yyyy-MM-dd");
        var sub = Text(r.Due != null ? $"Reminder · {TasksLook.DueLabel(r.Due, today)}" : "Reminder", 12.5, TasksLook.Soft);
        sub.Margin = new Thickness(0, 2, 0, 0);
        var complete = Button("Complete", true, () => { _ = TasksHub.I.Complete(r.TaskId); Leave(); });
        var snooze = Button("Snooze 10 min", false, () => { _ = TasksHub.I.Snooze(r.TaskId, 10); Leave(); });
        snooze.Margin = new Thickness(8, 0, 0, 0);
        var buttons = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 12, 0, 0), Children = { complete, snooze } };
        var words = new StackPanel { Margin = new Thickness(12, 1, 22, 0), Children = { title, sub, buttons } };

        var close = new Border
        {
            Width = 24, Height = 24, CornerRadius = new CornerRadius(6), Cursor = Cursors.Hand, Background = Brushes.Transparent,
            HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Top, Margin = new Thickness(0, -6, -8, 0),
            Child = Glyph("M7,7 L17,17 M17,7 L7,17", TasksLook.Soft, 14, 1.6), ToolTip = "Dismiss",
        };
        close.MouseEnter += (_, _) => close.Background = B(Colors.White, 20);
        close.MouseLeave += (_, _) => close.Background = Brushes.Transparent;
        close.MouseLeftButtonUp += (_, _) => Leave();

        var row = new DockPanel { Margin = new Thickness(16, 16, 16, 16) };
        DockPanel.SetDock(icon, Dock.Left);
        row.Children.Add(icon);
        var grid = new Grid { Children = { words, close } };
        row.Children.Add(grid);
        _card = Card(row, 14);
        Content = _card;

        Loaded += (_, _) => { Restack(); Enter(); };
        var life = new DispatcherTimer { Interval = TimeSpan.FromSeconds(60) };
        life.Tick += (_, _) => { life.Stop(); if (!IsMouseOver) Leave(); else life.Start(); };
        life.Start();
    }

    /// <summary>Newest at the bottom right, the others above it.</summary>
    private static void Restack()
    {
        var wa = SystemParameters.WorkArea;
        double bottom = wa.Bottom + 10; // the card's shadow margin hangs below
        foreach (var t in Open)
        {
            if (!t.IsLoaded) continue;
            var top = bottom - t.ActualHeight + 14;
            t.Left = wa.Right - t.ActualWidth + 10;
            if (!t._placed) { t.Top = top; t._placed = true; }
            else t.BeginAnimation(TopProperty, new DoubleAnimation(top, TimeSpan.FromMilliseconds(200)) { EasingFunction = new CubicEase() });
            bottom = top + 14;
        }
    }

    private void Enter()
    {
        var slide = new TranslateTransform(40, 0);
        _card.RenderTransform = slide;
        var ease = new CubicEase { EasingMode = EasingMode.EaseOut };
        slide.BeginAnimation(TranslateTransform.XProperty, new DoubleAnimation(40, 0, TimeSpan.FromMilliseconds(260)) { EasingFunction = ease });
        BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(200)));
    }

    private void Leave()
    {
        if (_closing) return;
        _closing = true;
        if (_card.RenderTransform is TranslateTransform slide)
            slide.BeginAnimation(TranslateTransform.XProperty, new DoubleAnimation(40, TimeSpan.FromMilliseconds(180)));
        var fade = new DoubleAnimation(0, TimeSpan.FromMilliseconds(180));
        fade.Completed += (_, _) => Close();
        BeginAnimation(OpacityProperty, fade);
    }
}
