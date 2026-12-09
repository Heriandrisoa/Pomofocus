using System.Windows;
using System.Windows.Controls;
using Pomofocus.Desktop.Widgets;

namespace Pomofocus.Desktop;

/// <summary>Same sections as Pomofocus' Setting modal, plus the desktop-only options.</summary>
public sealed class SettingsWindow : Window
{
    private static AppState S => AppState.I;
    private readonly StackPanel _body = new();

    public SettingsWindow()
    {
        var w = Ui.Modal("Setting", _body, 560);
        Title = w.Title;
        Width = 560;
        Height = Math.Min(860, SystemParameters.WorkArea.Height - 60);
        var content = w.Content;
        w.Content = null;
        Content = content;
        Background = w.Background;
        Foreground = w.Foreground;
        FontFamily = w.FontFamily;
        Icon = w.Icon;
        WindowStartupLocation = WindowStartupLocation.CenterScreen;
        KeyDown += (_, e) => { if (e.Key == System.Windows.Input.Key.Escape) Close(); };
        Build();
    }

    private static Task Set(string key, object? value) => S.UpdateSetting(key, value);

    private void Build()
    {
        var s = S.Settings;
        _body.Children.Clear();
        void Add(UIElement e) => _body.Children.Add(e);

        Add(Ui.Section("Timer"));
        Add(Ui.Text("Time (minutes)", bold: true));
        var times = new UniformGrid3();
        times.Add("Pomodoro", Ui.Number(s.PomodoroMinutes, 0.1, v => _ = Set("pomodoroMinutes", v), 110));
        times.Add("Short Break", Ui.Number(s.ShortBreakMinutes, 0, v => _ = Set("shortBreakMinutes", v), 110));
        times.Add("Long Break", Ui.Number(s.LongBreakMinutes, 0, v => _ = Set("longBreakMinutes", v), 110));
        Add(times.Panel);
        Add(Ui.Setting("Auto Start Breaks", Ui.Toggle(s.AutoStartBreaks, v => _ = Set("autoStartBreaks", v))));
        Add(Ui.Setting("Auto Start Pomodoros", Ui.Toggle(s.AutoStartPomodoros, v => _ = Set("autoStartPomodoros", v))));
        Add(Ui.Setting("Long Break interval", Ui.Number(s.LongBreakInterval, 1, v => _ = Set("longBreakInterval", (int)v))));

        Add(Ui.Section("Task"));
        Add(Ui.Setting("Auto Check Tasks", Ui.Toggle(s.AutoCheckTasks, v => _ = Set("autoCheckTasks", v)), "Check a task when its act pomodoros reach the estimate"));
        Add(Ui.Setting("Auto Switch Tasks", Ui.Toggle(s.AutoSwitchTasks, v => _ = Set("autoSwitchTasks", v)), "Select the next task when the current one is done"));
        Add(Ui.Setting("Check to Bottom", Ui.Toggle(s.CheckToBottom, v => _ = Set("checkToBottom", v)), "Move checked tasks to the bottom"));

        Add(Ui.Section("Sound"));
        string[] alarms = ["bell", "bird", "digital", "kitchen", "wood"];
        Add(Ui.Setting("Alarm Sound", Ui.Choice(alarms.Select(a => (a, char.ToUpper(a[0]) + a[1..])), s.AlarmSound, v =>
        {
            Sounds.PlayAlarm(v, S.Settings.AlarmVolume, 1);
            _ = Set("alarmSound", v);
        })));
        Add(Ui.Setting("Volume", Slider(s.AlarmVolume, v => _ = Set("alarmVolume", v))));
        Add(Ui.Setting("Repeat", Ui.Number(s.AlarmRepeat, 1, v => _ = Set("alarmRepeat", (int)v))));
        (string, string)[] focus = [("none", "None"), ("ticking-fast", "Ticking Fast"), ("ticking-slow", "Ticking Slow"), ("white", "White Noise"), ("brown", "Brown Noise")];
        Add(Ui.Setting("Focus Sound", Ui.Choice(focus, s.FocusSound, v => _ = Set("focusSound", v)), "Plays while a pomodoro is running"));
        Add(Ui.Setting("Volume", Slider(s.FocusVolume, v => _ = Set("focusVolume", v))));

        Add(Ui.Section("Theme"));
        var swatches = new StackPanel { Orientation = Orientation.Horizontal };
        var picker = new WrapPanel { Visibility = Visibility.Collapsed, Margin = new Thickness(0, 4, 0, 8) };
        var pickerTitle = Ui.Text("", 13, bold: true);
        foreach (var stage in Stages.All)
        {
            swatches.Children.Add(Ui.Swatch(Theme.Of(s.ColorThemes.GetValueOrDefault(stage)), 28, () =>
            {
                pickerTitle.Text = $"Pick a color for {Stages.Label(stage)}";
                picker.Children.Clear();
                picker.Children.Add(new Border { Width = 400, Child = pickerTitle });
                foreach (var (id, c) in Theme.Colors)
                    picker.Children.Add(Ui.Swatch(c, 36, async () =>
                    {
                        var themes = new Dictionary<string, string>(S.Settings.ColorThemes) { [stage] = id };
                        await Set("colorThemes", themes);
                        Build();
                    }, S.Settings.ColorThemes.GetValueOrDefault(stage) == id));
                picker.Visibility = Visibility.Visible;
            }));
        }
        Add(Ui.Setting("Color Themes", swatches));
        Add(picker);
        Add(Ui.Setting("Hour Format", Ui.Choice([("12", "12-hour"), ("24", "24-hour")], s.HourFormat, v => _ = Set("hourFormat", v))));
        Add(Ui.Setting("Dark Mode when running", Ui.Toggle(s.DarkModeWhenRunning, v => _ = Set("darkModeWhenRunning", v))));

        Add(Ui.Section("Notification"));
        var reminder = Ui.Row(
            Ui.Choice([("last", "Last"), ("every", "Every")], s.ReminderType, v => _ = Set("reminderType", v), 90),
            new Border { Width = 8 },
            Ui.Number(s.ReminderMinutes, 0, v => _ = Set("reminderMinutes", (int)v), 60),
            Ui.Text("  min", 13, color: Ui.Light));
        Add(Ui.Setting("Reminder", reminder, "0 to turn off"));
        Add(Ui.Setting("Start of the week", Ui.Choice([("monday", "Monday"), ("sunday", "Sunday")], s.WeekStart, v => _ = Set("weekStart", v))));

        Add(Ui.Section("Integration"));
        if (s.TodoistConnected)
            Add(Ui.Setting("Todoist", Ui.Button("Disconnect", () => _ = Set("todoistToken", "").ContinueWith(_ => Dispatcher.Invoke(Build)), "LightButton"), "Connected with your personal API token"));
        else
        {
            var token = new PasswordBox { Width = 200, Padding = new Thickness(8), BorderThickness = new Thickness(0), Background = Ui.Line };
            Add(Ui.Setting("Todoist", Ui.Row(token, Ui.Button("Connect", async () =>
            {
                if (token.Password.Trim().Length == 0) return;
                await Set("todoistToken", token.Password.Trim());
                Build();
            })), "Personal API token: Todoist → Settings → Integrations → Developer"));
        }
        var hook = Ui.Field(s.WebhookUrl, 260);
        Add(Ui.Setting("Webhook", Ui.Row(hook, Ui.Button("Save", () => _ = Set("webhookUrl", hook.Text.Trim()))), "JSON POST on start, pause and finish"));
        Add(Ui.Setting("Backup", Ui.Row(Ui.Button("Export", () => Dialogs.Backup(this, false), "LightButton"), Ui.Button("Restore…", () => Dialogs.Backup(this, true), "LightButton")), "All your data, as JSON"));

        // ---------- desktop only ----------
        Add(Ui.Section("Desktop"));
        Add(Ui.Setting("Widgets", Ui.Button("Choose…", () =>
        {
            var m = WidgetManager.I.BuildMenu();
            m.IsOpen = true;
        }, "LightButton"), "Floating mini timer, progress ring, tasks, stats and focus bar"));
        Add(Ui.Setting("Start with Windows", Ui.Toggle(Prefs.StartWithWindows, v => Prefs.StartWithWindows = v), "Starts minimized in the notification area"));
        Add(Ui.Setting("Close to tray", Ui.Toggle(S.Prefs.CloseToTray, v => { S.Prefs.CloseToTray = v; S.Prefs.Save(); }), "Closing the window keeps the timer and widgets running"));
        Add(Ui.Setting("Global shortcuts", Ui.Toggle(S.Prefs.GlobalHotkeys, v => { S.Prefs.GlobalHotkeys = v; S.Prefs.Save(); }), "Ctrl+Alt+Space, Ctrl+Alt+W, Ctrl+Alt+P (after restart)"));
        var url = Ui.Field(S.Prefs.ServerUrl, 220);
        Add(Ui.Setting("Server", Ui.Row(url, Ui.Button("Connect", async () =>
        {
            if (!await S.Connect(url.Text)) MessageBox.Show(this, $"Cannot reach the server: {S.Error}", "Pomofocus");
        }, "LightButton")), S.Connected ? "Connected" : "Not connected"));
    }

    private static StackPanel Slider(double value, Action<double> onCommit)
    {
        var label = Ui.Text(((int)value).ToString(), 12, color: Ui.Light);
        label.Width = 28;
        var sl = new System.Windows.Controls.Slider { Minimum = 0, Maximum = 100, Value = value, Width = 160, IsMoveToPointEnabled = true };
        sl.ValueChanged += (_, e) => label.Text = ((int)e.NewValue).ToString();
        sl.PreviewMouseUp += (_, _) => onCommit(Math.Round(sl.Value));
        sl.KeyUp += (_, _) => onCommit(Math.Round(sl.Value));
        var p = Ui.Row(sl, label);
        label.Margin = new Thickness(6, 0, 0, 0);
        return p;
    }

    /// <summary>Three labelled fields side by side (the "Time (minutes)" row).</summary>
    private sealed class UniformGrid3
    {
        public readonly System.Windows.Controls.Primitives.UniformGrid Panel = new() { Columns = 3, Margin = new Thickness(0, 8, 0, 8) };

        public void Add(string label, TextBox field)
        {
            Panel.Children.Add(new StackPanel { Children = { Ui.Text(label, 13, bold: true, color: Ui.Light), field } });
            field.Margin = new Thickness(0, 6, 10, 0);
            field.HorizontalAlignment = HorizontalAlignment.Stretch;
            field.Width = double.NaN;
        }
    }
}
