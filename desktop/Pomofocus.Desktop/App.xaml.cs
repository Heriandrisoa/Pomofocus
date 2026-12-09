using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Interop;
using Pomofocus.Desktop.Tasks;
using Pomofocus.Desktop.Widgets;
using Forms = System.Windows.Forms;

namespace Pomofocus.Desktop;

public partial class App : Application
{
    private const string InstanceName = "Pomofocus.Desktop.SingleInstance";
    private static Mutex? _mutex;
    private static Forms.NotifyIcon? _tray;
    private static HwndSource? _hotkeys;
    private static MainWindow? _main;

    public static bool Quitting { get; private set; }
    public static WidgetManager Widgets => WidgetManager.I;

    protected override async void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);
        _mutex = new Mutex(true, InstanceName, out bool first);
        if (!first)
        {
            // Already running: ask it to show itself, then leave.
            try
            {
                using var c = new NamedPipeClientStream(".", InstanceName, PipeDirection.Out);
                c.Connect(1000);
                c.WriteByte((byte)(e.Args.Contains("--quickadd") ? 3 : e.Args.Contains("--tasks") ? 2 : 1));
            }
            catch { }
            Shutdown();
            return;
        }
        _ = ListenForSecondInstance();

        DispatcherUnhandledException += (_, ex) =>
        {
            Log(ex.Exception);
            AppState.I.ShowError(ex.Exception);
            ex.Handled = true;
        };
        AppDomain.CurrentDomain.UnhandledException += (_, ex) => Log(ex.ExceptionObject as Exception);
        TaskScheduler.UnobservedTaskException += (_, ex) => { Log(ex.Exception); ex.SetObserved(); };

        SetupTray();
        var s = AppState.I;
        s.RoundFinished += (stage, next) => Balloon(stage == "pomodoro" ? "Pomodoro finished" : "Break is over",
            next == "pomodoro" ? "Time to focus!" : $"Time for a {Stages.Label(next).ToLowerInvariant()}!");
        s.Notify += msg => Balloon("Pomofocus", msg);
        s.Updated += UpdateTray;

        bool minimized = e.Args.Contains("--minimized");
        bool tasks = e.Args.Contains("--tasks");
        TasksHub.I.Reminder += ReminderToast.Show;
        if (!await s.Connect(s.Prefs.ServerUrl) && !Dialogs.Connect())
        {
            Quit();
            return;
        }
        _main = new MainWindow();
        if (tasks) TasksWindow.ShowTasks();
        else if (e.Args.Contains("--quickadd")) QuickAddWindow.Open();
        else if (!minimized) _main.Show();
        Widgets.RestoreVisible();
        RegisterHotkeys();
    }

    public static readonly string LogFile = System.IO.Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Pomofocus", "desktop.log");

    public static void Log(Exception? e)
    {
        try
        {
            System.IO.Directory.CreateDirectory(System.IO.Path.GetDirectoryName(LogFile)!);
            System.IO.File.AppendAllText(LogFile, $"[{DateTime.Now:O}] {e}\n");
        }
        catch { }
    }

    public static void ShowMain()
    {
        _main ??= new MainWindow();
        _main.Show();
        if (_main.WindowState == WindowState.Minimized) _main.WindowState = WindowState.Normal;
        _main.Activate();
    }

    public static void Quit()
    {
        Quitting = true;
        Sounds.SetFocus("none", 0, false);
        if (_tray != null) { _tray.Visible = false; _tray.Dispose(); }
        _hotkeys?.Dispose();
        Current.Shutdown();
    }

    private async Task ListenForSecondInstance()
    {
        while (true)
        {
            try
            {
                using var server = new NamedPipeServerStream(InstanceName, PipeDirection.In);
                await server.WaitForConnectionAsync();
                int what = server.ReadByte();
                Dispatcher.Invoke(what switch
                {
                    2 => () => TasksWindow.ShowTasks(),
                    3 => () => QuickAddWindow.Open(),
                    _ => ShowMain,
                });
            }
            catch { await Task.Delay(1000); }
        }
    }

    // ---------- tray ----------
    private static void SetupTray()
    {
        var iconStream = GetResourceStream(new Uri("pack://application:,,,/Assets/pomofocus.ico"))!.Stream;
        _tray = new Forms.NotifyIcon { Icon = new System.Drawing.Icon(iconStream), Text = "Pomofocus", Visible = true };
        _tray.MouseClick += (_, e) =>
        {
            if (e.Button == Forms.MouseButtons.Left) Current.Dispatcher.Invoke(ShowMain);
        };
        _tray.MouseUp += (_, e) =>
        {
            if (e.Button != Forms.MouseButtons.Right) return;
            Current.Dispatcher.Invoke(() =>
            {
                var m = TrayMenu();
                m.IsOpen = true;
                // Bring the hidden owner forward so the menu closes when clicking elsewhere.
                if (PresentationSource.FromVisual(m) is HwndSource src) SetForegroundWindow(src.Handle);
            });
        };
    }

    private static System.Windows.Controls.ContextMenu TrayMenu()
    {
        var s = AppState.I;
        var m = new System.Windows.Controls.ContextMenu();
        void Add(string header, Action a)
        {
            var i = new System.Windows.Controls.MenuItem { Header = header };
            i.Click += (_, _) => a();
            m.Items.Add(i);
        }
        Add($"{(s.Running ? "Pause" : "Start")}  ({s.RemainingText})", () => _ = s.Toggle());
        if (s.NotIdle) Add("Finish the round", () => _ = s.ConfirmSkip());
        m.Items.Add(new System.Windows.Controls.Separator());
        Add("Open Pomofocus", ShowMain);
        Add("Open Tasks", () => TasksWindow.ShowTasks());
        Add("Quick Add task…", () => QuickAddWindow.Open());
        var widgets = new System.Windows.Controls.MenuItem { Header = "Widgets" };
        var built = Widgets.BuildMenu();
        while (built.Items.Count > 0)
        {
            var it = built.Items[0];
            built.Items.RemoveAt(0);
            widgets.Items.Add(it);
        }
        m.Items.Add(widgets);
        Add("Report", () => Dialogs.ShowSingle<ReportWindow>(null));
        Add("Setting", () => Dialogs.ShowSingle<SettingsWindow>(null));
        m.Items.Add(new System.Windows.Controls.Separator());
        Add("Quit", Quit);
        return m;
    }

    private static string _lastTip = "";

    private static void UpdateTray()
    {
        if (_tray == null) return;
        var s = AppState.I;
        var tip = $"Pomofocus · {Stages.Label(s.Timer.Stage)} {s.RemainingText}{(s.Running ? "" : " (paused)")}";
        if (s.Timer.Idle) tip = $"Pomofocus · {Stages.Label(s.Timer.Stage)} {s.RemainingText}";
        if (tip.Length > 63) tip = tip[..63];
        if (tip == _lastTip) return;
        _lastTip = tip;
        _tray.Text = tip;
    }

    private static void Balloon(string title, string text)
    {
        _tray?.ShowBalloonTip(5000, title, text, Forms.ToolTipIcon.None);
    }

    // ---------- global hotkeys ----------
    [DllImport("user32.dll")] private static extern bool RegisterHotKey(IntPtr hWnd, int id, uint modifiers, uint vk);
    [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr hWnd);

    private const uint MOD_ALT = 1, MOD_CONTROL = 2, MOD_NOREPEAT = 0x4000;

    private static void RegisterHotkeys()
    {
        if (!AppState.I.Prefs.GlobalHotkeys) return;
        _hotkeys = new HwndSource(new HwndSourceParameters("PomofocusHotkeys") { Width = 0, Height = 0, WindowStyle = 0 });
        _hotkeys.AddHook((IntPtr hwnd, int msg, IntPtr wParam, IntPtr lParam, ref bool handled) =>
        {
            const int WM_HOTKEY = 0x0312;
            if (msg != WM_HOTKEY) return IntPtr.Zero;
            switch (wParam.ToInt32())
            {
                case 1: _ = AppState.I.Toggle(); break;
                case 2:
                    if (WidgetManager.Ids.Any(Widgets.IsOpen)) Widgets.CloseKeepingPrefs();
                    else if (WidgetManager.Ids.Any(id => AppState.I.Prefs.Widget(id).Visible)) Widgets.RestoreVisible();
                    else Widgets.Show("timer");
                    break;
                case 3: ShowMain(); break;
                case 4: QuickAddWindow.Open(); break;
                case 5: TasksWindow.ShowTasks(); break;
            }
            handled = true;
            return IntPtr.Zero;
        });
        var h = _hotkeys.Handle;
        RegisterHotKey(h, 1, MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, 0x20); // Ctrl+Alt+Space: start/pause
        RegisterHotKey(h, 2, MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, 0x57); // Ctrl+Alt+W: widgets
        RegisterHotKey(h, 3, MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, 0x50); // Ctrl+Alt+P: open Pomofocus
        if (!RegisterHotKey(h, 4, MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, 0x51)) // Ctrl+Alt+Q: Quick Add a task
            Log(new Exception("Ctrl+Alt+Q is taken by another app: Quick Add has no global shortcut"));
        if (!RegisterHotKey(h, 5, MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, 0x54)) // Ctrl+Alt+T: open Tasks
            Log(new Exception("Ctrl+Alt+T is taken by another app: Tasks has no global shortcut"));
    }
}
