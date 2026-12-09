using System.IO;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Shell;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;

namespace Pomofocus.Desktop.Tasks;

/// <summary>
/// The Tasks app in its own window: the web app (served by the local server) in WebView2,
/// under a title bar of our own that continues the page: the sidebar's colour above the
/// sidebar (following it as it opens, closes or is resized), the content's colour elsewhere,
/// and Windows 11 caption buttons (with Snap layouts on the maximize button).
/// </summary>
public sealed class TasksWindow : Window
{
    private const double CaptionHeight = 36;
    private static TasksWindow? _instance;

    private readonly WebView2 _web = new();
    private readonly Border _bar = new();
    private readonly Border _barSidebar = new() { HorizontalAlignment = HorizontalAlignment.Left, Width = 0 };
    private readonly Border _frame = new();
    private readonly CaptionButton _min, _max, _close;
    private string? _pending;
    private bool _darkTheme = true;

    public static void ShowTasks(string? hash = null)
    {
        _instance ??= new TasksWindow();
        var w = _instance;
        w.Show();
        if (w.WindowState == WindowState.Minimized) w.WindowState = WindowState.Normal;
        w.Activate();
        if (hash != null) w.Go(hash);
    }

    private TasksWindow()
    {
        Title = "Tasks";
        Icon = TasksIcon.Image;
        var p = AppState.I.Prefs;
        Width = p.TasksWidth;
        Height = p.TasksHeight;
        MinWidth = 420;
        MinHeight = 400;
        if (double.IsNaN(p.TasksLeft)) WindowStartupLocation = WindowStartupLocation.CenterScreen;
        else { Left = p.TasksLeft; Top = p.TasksTop; }
        if (p.TasksMaximized) WindowState = WindowState.Maximized;
        Background = new SolidColorBrush(TasksLook.Bg);

        // Our own title bar: the window keeps its frame, shadow and rounded corners.
        WindowChrome.SetWindowChrome(this, new WindowChrome
        {
            CaptionHeight = CaptionHeight,
            ResizeBorderThickness = new Thickness(6),
            GlassFrameThickness = new Thickness(0, 0, 0, 1),
            CornerRadius = new CornerRadius(0),
            UseAeroCaptionButtons = false,
        });

        _min = new CaptionButton("", "Minimize", () => WindowState = WindowState.Minimized);
        _max = new CaptionButton("", "Maximize", ToggleMax);
        _close = new CaptionButton("", "Close", Close, isClose: true);
        var buttons = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right, Children = { _min, _max, _close } };
        _bar.Height = CaptionHeight;
        _bar.Background = new SolidColorBrush(TasksLook.Bg);
        _barSidebar.Background = new SolidColorBrush(Color.FromRgb(0x26, 0x26, 0x26));
        var bar = new Grid { Children = { _bar, _barSidebar, buttons } };

        _web.DefaultBackgroundColor = System.Drawing.Color.FromArgb(TasksLook.Bg.R, TasksLook.Bg.G, TasksLook.Bg.B);
        var root = new DockPanel();
        DockPanel.SetDock(bar, Dock.Top);
        root.Children.Add(bar);
        root.Children.Add(_web);
        _frame.Child = root;
        Content = _frame;
        ApplyColors(TasksLook.Bg, Color.FromRgb(0x26, 0x26, 0x26));

        SourceInitialized += (_, _) =>
        {
            Native.RoundCorners(this);
            Native.SetAppId(this, "Pomofocus.Tasks"); // its own taskbar button, with the Tasks icon
            HwndSource.FromHwnd(new WindowInteropHelper(this).Handle)?.AddHook(SnapLayoutsHook);
        };
        StateChanged += (_, _) => OnStateChanged();
        // Caption glyphs dim while the window is in the background, as Windows does.
        Activated += (_, _) => { foreach (var b in new[] { _min, _max, _close }) b.SetTheme(_darkTheme); };
        Deactivated += (_, _) => { foreach (var b in new[] { _min, _max, _close }) b.SetTheme(_darkTheme); };
        OnStateChanged();
        Loaded += async (_, _) => await Init();
        Closing += (_, e) =>
        {
            SaveBounds();
            // Kept alive in the tray: reopening is instant and the page keeps its place.
            if (!App.Quitting) { e.Cancel = true; Hide(); }
        };
    }

    private void ToggleMax() => WindowState = WindowState == WindowState.Maximized ? WindowState.Normal : WindowState.Maximized;

    private void OnStateChanged()
    {
        bool max = WindowState == WindowState.Maximized;
        _max.Glyph = max ? "" : "";
        _max.ToolTip = max ? "Restore down" : "Maximize";
        // A maximized window hangs over the screen edges by its resize border: keep the content inside.
        var b = SystemParameters.WindowResizeBorderThickness;
        _frame.Padding = max ? new Thickness(b.Left + 4, b.Top + 4, b.Right + 4, b.Bottom + 4) : new Thickness(0);
    }

    private async Task Init()
    {
        try
        {
            var data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Pomofocus", "WebView2");
            var env = await CoreWebView2Environment.CreateAsync(null, data);
            await _web.EnsureCoreWebView2Async(env);
            var core = _web.CoreWebView2;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsZoomControlEnabled = true;
            // Links to other sites open in the browser, not in this window.
            core.NewWindowRequested += (_, e) => { e.Handled = true; OpenExternal(e.Uri); };
            core.NavigationStarting += (_, e) =>
            {
                if (!e.Uri.StartsWith(AppState.I.Prefs.ServerUrl, StringComparison.OrdinalIgnoreCase)) { e.Cancel = true; OpenExternal(e.Uri); }
            };
            core.DocumentTitleChanged += (_, _) => Title = core.DocumentTitle is { Length: > 0 } t ? t : "Tasks";
            core.WebMessageReceived += (_, e) => OnPageMessage(e.TryGetWebMessageAsString());
            // The page tells where its sidebar ends and which colours it uses, as they change.
            await core.AddScriptToExecuteOnDocumentCreatedAsync("""
                (() => {
                  const bgOf = (el) => {
                    for (; el; el = el.parentElement) {
                      const c = getComputedStyle(el).backgroundColor;
                      if (c && c !== 'transparent' && !c.startsWith('rgba(0, 0, 0, 0')) return c;
                    }
                    return getComputedStyle(document.body).backgroundColor;
                  };
                  let last = '';
                  const tick = () => {
                    const sb = document.querySelector('.sidebar');
                    const main = document.querySelector('.content') || document.body;
                    const msg = JSON.stringify({
                      sidebar: sb ? Math.max(0, sb.getBoundingClientRect().right) : 0,
                      sidebarBg: sb ? bgOf(sb) : '',
                      bg: bgOf(main),
                    });
                    if (msg !== last) { last = msg; window.chrome.webview.postMessage('layout:' + msg); }
                    requestAnimationFrame(tick);
                  };
                  addEventListener('DOMContentLoaded', () => requestAnimationFrame(tick));
                })();
                """);
            core.Navigate(AppState.I.Prefs.ServerUrl + "/tasks" + (_pending ?? ""));
            _pending = null;
        }
        catch (WebView2RuntimeNotFoundException)
        {
            MessageBox.Show(this, "The Microsoft Edge WebView2 Runtime is needed for the Tasks window.", "Tasks", MessageBoxButton.OK, MessageBoxImage.Warning);
            OpenExternal(AppState.I.Prefs.ServerUrl + "/tasks");
        }
        catch (Exception e) { App.Log(e); AppState.I.ShowError(e); }
    }

    private sealed record Layout(double Sidebar, string SidebarBg, string Bg);

    private void OnPageMessage(string? msg)
    {
        if (msg?.StartsWith("layout:") != true) return;
        try
        {
            var l = JsonSerializer.Deserialize<Layout>(msg[7..], ApiClient.Json);
            if (l == null) return;
            var bg = ParseCss(l.Bg) ?? TasksLook.Bg;
            ApplyColors(bg, ParseCss(l.SidebarBg) ?? bg);
            _barSidebar.Width = Math.Max(0, l.Sidebar);
        }
        catch (Exception e) { App.Log(e); }
    }

    private void ApplyColors(Color bg, Color sidebar)
    {
        ((SolidColorBrush)_bar.Background).Color = bg;
        ((SolidColorBrush)_barSidebar.Background).Color = sidebar;
        Background = new SolidColorBrush(bg);
        _darkTheme = 0.2126 * bg.R + 0.7152 * bg.G + 0.0722 * bg.B < 140;
        foreach (var b in new[] { _min, _max, _close }) b.SetTheme(_darkTheme);
        Native.TintTitleBarAuto(this, bg); // the 1 px frame and Alt+Tab caption
    }

    private static Color? ParseCss(string css)
    {
        var n = System.Text.RegularExpressions.Regex.Matches(css ?? "", @"\d+(\.\d+)?").Select(m => double.Parse(m.Value, System.Globalization.CultureInfo.InvariantCulture)).ToArray();
        return n.Length >= 3 ? Color.FromRgb((byte)n[0], (byte)n[1], (byte)n[2]) : null;
    }

    private void Go(string hash)
    {
        if (_web.CoreWebView2 == null) { _pending = hash; return; }
        _ = _web.CoreWebView2.ExecuteScriptAsync($"location.hash = {JsonSerializer.Serialize(hash)}");
    }

    private void SaveBounds()
    {
        var p = AppState.I.Prefs;
        p.TasksMaximized = WindowState == WindowState.Maximized;
        var b = WindowState == WindowState.Normal ? new Rect(Left, Top, Width, Height) : RestoreBounds;
        if (!b.IsEmpty) { p.TasksLeft = b.Left; p.TasksTop = b.Top; p.TasksWidth = b.Width; p.TasksHeight = b.Height; }
        p.Save();
    }

    private static void OpenExternal(string url)
    {
        try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(url) { UseShellExecute = true }); }
        catch (Exception e) { App.Log(e); }
    }

    // ---------- Snap layouts: Windows shows them when the maximize button answers HTMAXBUTTON ----------
    private const int WM_NCHITTEST = 0x84, WM_NCLBUTTONDOWN = 0xA1, WM_NCLBUTTONUP = 0xA2, WM_NCMOUSELEAVE = 0x2A2, WM_NCMOUSEMOVE = 0xA0, HTMAXBUTTON = 9;

    private IntPtr SnapLayoutsHook(IntPtr hwnd, int msg, IntPtr wParam, IntPtr lParam, ref bool handled)
    {
        switch (msg)
        {
            case WM_NCHITTEST:
                if (OverMax(lParam)) { _max.SetHover(true); handled = true; return HTMAXBUTTON; }
                _max.SetHover(false);
                break;
            case WM_NCLBUTTONDOWN when wParam.ToInt32() == HTMAXBUTTON:
                _max.SetPressed(true);
                handled = true;
                break;
            case WM_NCLBUTTONUP when wParam.ToInt32() == HTMAXBUTTON:
                _max.SetPressed(false);
                ToggleMax();
                handled = true;
                break;
            case WM_NCMOUSELEAVE:
            case WM_NCMOUSEMOVE when wParam.ToInt32() != HTMAXBUTTON:
                _max.SetHover(false);
                _max.SetPressed(false);
                break;
        }
        return IntPtr.Zero;
    }

    private bool OverMax(IntPtr lParam)
    {
        if (!_max.IsVisible) return false;
        int x = (short)(lParam.ToInt64() & 0xFFFF), y = (short)((lParam.ToInt64() >> 16) & 0xFFFF);
        try
        {
            var pt = _max.PointFromScreen(new Point(x, y));
            return pt.X >= 0 && pt.Y >= 0 && pt.X < _max.ActualWidth && pt.Y < _max.ActualHeight;
        }
        catch { return false; }
    }
}

/// <summary>A Windows 11 caption button (Segoe Fluent Icons glyph, 46 × 36).</summary>
internal sealed class CaptionButton : Border
{
    private readonly TextBlock _glyph;
    private readonly bool _isClose;
    private bool _dark = true, _hover, _pressed;

    public string Glyph { set => _glyph.Text = value; }

    public CaptionButton(string glyph, string tip, Action onClick, bool isClose = false)
    {
        _isClose = isClose;
        Width = 46;
        Height = 36;
        ToolTip = tip;
        _glyph = new TextBlock
        {
            Text = glyph,
            FontFamily = new FontFamily("Segoe Fluent Icons, Segoe MDL2 Assets"),
            FontSize = 10,
            HorizontalAlignment = HorizontalAlignment.Center,
            VerticalAlignment = VerticalAlignment.Center,
        };
        Child = _glyph;
        WindowChrome.SetIsHitTestVisibleInChrome(this, true);
        MouseEnter += (_, _) => SetHover(true);
        MouseLeave += (_, _) => { SetHover(false); SetPressed(false); };
        MouseLeftButtonDown += (_, e) => { SetPressed(true); e.Handled = true; };
        MouseLeftButtonUp += (_, e) => { if (_pressed) { SetPressed(false); onClick(); } e.Handled = true; };
        Paint();
    }

    public void SetTheme(bool dark) { _dark = dark; Paint(); }
    public void SetHover(bool on) { if (_hover == on) return; _hover = on; Paint(); }
    public void SetPressed(bool on) { if (_pressed == on) return; _pressed = on; Paint(); }

    private void Paint()
    {
        Color fg = _dark ? Colors.White : Color.FromRgb(0x1a, 0x1a, 0x1a);
        Color bg = Colors.Transparent;
        if (_isClose && (_hover || _pressed)) { bg = _pressed ? Color.FromRgb(0xc4, 0x2b, 0x1c) : Color.FromRgb(0xe8, 0x11, 0x23); fg = Colors.White; }
        else if (_hover || _pressed) bg = _dark ? Color.FromArgb((byte)(_pressed ? 20 : 15), 255, 255, 255) : Color.FromArgb((byte)(_pressed ? 14 : 10), 0, 0, 0);
        Background = new SolidColorBrush(bg);
        _glyph.Foreground = new SolidColorBrush(fg);
        _glyph.Opacity = IsActiveWindow() ? 1 : 0.55;
    }

    private bool IsActiveWindow() => Window.GetWindow(this)?.IsActive ?? true;
}
