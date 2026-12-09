using System.Runtime.InteropServices;
using System.Text;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;

namespace Pomofocus.Desktop;

/// <summary>Win32 helpers: tinted title bar, desktop-level windows, fullscreen detection.</summary>
public static class Native
{
    // ---------- title bar color (Windows 11) ----------
    [DllImport("dwmapi.dll")] private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);

    private const int DWMWA_USE_IMMERSIVE_DARK_MODE = 20, DWMWA_BORDER_COLOR = 34, DWMWA_CAPTION_COLOR = 35, DWMWA_TEXT_COLOR = 36;
    private static int ColorRef(Color c) => c.R | c.G << 8 | c.B << 16;

    /// <summary>Paints the native caption with <paramref name="c"/> and white text (ignored before Windows 11).</summary>
    public static void TintTitleBar(Window w, Color c)
    {
        var h = new WindowInteropHelper(w).Handle;
        if (h == IntPtr.Zero) return;
        int dark = 1, caption = ColorRef(c), text = ColorRef(Colors.White);
        DwmSetWindowAttribute(h, DWMWA_USE_IMMERSIVE_DARK_MODE, ref dark, 4); // white caption buttons
        DwmSetWindowAttribute(h, DWMWA_CAPTION_COLOR, ref caption, 4);
        DwmSetWindowAttribute(h, DWMWA_BORDER_COLOR, ref caption, 4);
        DwmSetWindowAttribute(h, DWMWA_TEXT_COLOR, ref text, 4);
    }

    /// <summary>Paints the caption with <paramref name="c"/>; dark or light caption text and buttons to match it.</summary>
    public static void TintTitleBarAuto(Window w, Color c)
    {
        var h = new WindowInteropHelper(w).Handle;
        if (h == IntPtr.Zero) return;
        bool darkBg = 0.2126 * c.R + 0.7152 * c.G + 0.0722 * c.B < 140;
        int dark = darkBg ? 1 : 0, caption = ColorRef(c), text = ColorRef(darkBg ? Colors.White : Color.FromRgb(32, 32, 32));
        DwmSetWindowAttribute(h, DWMWA_USE_IMMERSIVE_DARK_MODE, ref dark, 4);
        DwmSetWindowAttribute(h, DWMWA_CAPTION_COLOR, ref caption, 4);
        DwmSetWindowAttribute(h, DWMWA_BORDER_COLOR, ref caption, 4);
        DwmSetWindowAttribute(h, DWMWA_TEXT_COLOR, ref text, 4);
    }

    /// <summary>Windows 11's rounded corners on a window that draws its own title bar.</summary>
    public static void RoundCorners(Window w)
    {
        var h = new WindowInteropHelper(w).Handle;
        if (h == IntPtr.Zero) return;
        int round = 2; // DWMWCP_ROUND
        DwmSetWindowAttribute(h, 33, ref round, 4); // DWMWA_WINDOW_CORNER_PREFERENCE
    }

    // ---------- taskbar identity ----------
    [StructLayout(LayoutKind.Sequential, Pack = 4)]
    private struct PropertyKey { public Guid fmtid; public uint pid; }

    [StructLayout(LayoutKind.Explicit)]
    private struct PropVariant
    {
        [FieldOffset(0)] public ushort vt;
        [FieldOffset(8)] public IntPtr p;
    }

    [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IPropertyStore
    {
        void GetCount(out uint c);
        void GetAt(uint i, out PropertyKey k);
        void GetValue(ref PropertyKey k, out PropVariant v);
        void SetValue(ref PropertyKey k, ref PropVariant v);
        void Commit();
    }

    [DllImport("shell32.dll")]
    private static extern int SHGetPropertyStoreForWindow(IntPtr hwnd, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IPropertyStore store);

    /// <summary>
    /// Gives a window its own taskbar button and group (its icon, not the app's), as a
    /// separate app would have. Call it once the window has a handle.
    /// </summary>
    public static void SetAppId(Window w, string appId)
    {
        var h = new WindowInteropHelper(w).Handle;
        if (h == IntPtr.Zero) return;
        var iid = new Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99");
        if (SHGetPropertyStoreForWindow(h, ref iid, out var store) != 0) return;
        var key = new PropertyKey { fmtid = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), pid = 5 }; // System.AppUserModel.ID
        var v = new PropVariant { vt = 31, p = Marshal.StringToCoTaskMemUni(appId) }; // VT_LPWSTR
        try { store.SetValue(ref key, ref v); store.Commit(); }
        finally { Marshal.FreeCoTaskMem(v.p); Marshal.ReleaseComObject(store); }
    }

    // ---------- window styles ----------
    [DllImport("user32.dll")] private static extern int GetWindowLong(IntPtr hwnd, int index);
    [DllImport("user32.dll")] private static extern int SetWindowLong(IntPtr hwnd, int index, int value);
    private const int GWL_EXSTYLE = -20;
    public const int WS_EX_TRANSPARENT = 0x20, WS_EX_TOOLWINDOW = 0x80, WS_EX_NOACTIVATE = 0x08000000;

    public static void AddExStyle(Window w, int style)
    {
        var h = new WindowInteropHelper(w).Handle;
        SetWindowLong(h, GWL_EXSTYLE, GetWindowLong(h, GWL_EXSTYLE) | style);
    }

    // ---------- owner ----------
    [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")] private static extern IntPtr SetWindowLongPtr(IntPtr hwnd, int index, IntPtr value);
    private const int GWLP_HWNDPARENT = -8;

    /// <summary>
    /// Makes the desktop (Progman) own <paramref name="w"/>. "Show desktop" (the taskbar corner,
    /// Win+D) hides every window except the ones the desktop owns, so the widget stays.
    /// Caveat: if Explorer restarts, owned windows are destroyed with it; the widget manager re-creates them.
    /// </summary>
    public static void OwnByDesktop(Window w)
    {
        var shell = GetShellWindow();
        if (shell != IntPtr.Zero) SetWindowLongPtr(new WindowInteropHelper(w).Handle, GWLP_HWNDPARENT, shell);
    }

    // ---------- z-order ----------
    [DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
    private static readonly IntPtr HWND_TOP = 0, HWND_BOTTOM = 1;
    private const uint SWP_NOSIZE = 0x1, SWP_NOMOVE = 0x2, SWP_NOZORDER = 0x4, SWP_NOACTIVATE = 0x10;

    // ---------- foreground tracking ----------
    private delegate void WinEventProc(IntPtr hook, uint ev, IntPtr hwnd, int obj, int child, uint thread, uint time);
    [DllImport("user32.dll")] private static extern IntPtr SetWinEventHook(uint min, uint max, IntPtr mod, WinEventProc proc, uint pid, uint tid, uint flags);
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr hwnd, StringBuilder name, int max);
    [DllImport("user32.dll")] private static extern IntPtr GetShellWindow();
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr hwnd, out RECT r);
    [DllImport("user32.dll")] private static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint flags);
    [DllImport("user32.dll")] private static extern bool GetMonitorInfo(IntPtr mon, ref MONITORINFO info);

    [StructLayout(LayoutKind.Sequential)] private struct RECT { public int L, T, R, B; }
    [StructLayout(LayoutKind.Sequential)] private struct MONITORINFO { public int Size; public RECT Monitor, Work; public uint Flags; }
    [StructLayout(LayoutKind.Sequential)] private struct WINDOWPOS { public IntPtr Hwnd, After; public int X, Y, Cx, Cy; public uint Flags; }

    private const uint EVENT_SYSTEM_FOREGROUND = 3, WINEVENT_OUTOFCONTEXT = 0;
    private static WinEventProc? _proc; // kept alive: the hook calls it from native code
    private static readonly HashSet<IntPtr> DesktopWindows = [];
    private static readonly HashSet<IntPtr> OwnWindows = [];

    /// <summary>True while the desktop itself has the focus (e.g. after Win+D): desktop widgets come forward.</summary>
    public static bool DesktopShown { get; private set; }

    /// <summary>True while another app covers a whole monitor (video, game, presentation).</summary>
    public static bool FullscreenApp { get; private set; }

    public static event Action? ForegroundChanged;

    private static void EnsureHook()
    {
        if (_proc != null) return;
        _proc = (_, _, hwnd, _, _, _, _) => OnForeground(hwnd);
        SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, IntPtr.Zero, _proc, 0, 0, WINEVENT_OUTOFCONTEXT);
    }

    private static bool IsDesktop(IntPtr h)
    {
        if (h == GetShellWindow()) return true;
        var sb = new StringBuilder(64);
        GetClassName(h, sb, sb.Capacity);
        return sb.ToString() is "Progman" or "WorkerW";
    }

    private static bool CoversMonitor(IntPtr h)
    {
        if (!GetWindowRect(h, out var r)) return false;
        var info = new MONITORINFO { Size = Marshal.SizeOf<MONITORINFO>() };
        if (!GetMonitorInfo(MonitorFromWindow(h, 2), ref info)) return false;
        var m = info.Monitor;
        return r.L <= m.L && r.T <= m.T && r.R >= m.R && r.B >= m.B;
    }

    private static void OnForeground(IntPtr fg)
    {
        if (OwnWindows.Contains(fg)) return; // clicking a widget changes nothing
        bool desktop = IsDesktop(fg);
        FullscreenApp = !desktop && !IsOwnProcess(fg) && CoversMonitor(fg);
        if (desktop != DesktopShown)
        {
            DesktopShown = desktop;
            foreach (var h in DesktopWindows) SetWindowPos(h, desktop ? HWND_TOP : HWND_BOTTOM, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        }
        ForegroundChanged?.Invoke();
    }

    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    private static bool IsOwnProcess(IntPtr h)
    {
        GetWindowThreadProcessId(h, out var pid);
        return pid == Environment.ProcessId;
    }

    /// <summary>Registers a window of ours so that focusing it does not count as leaving the desktop.</summary>
    public static void TrackOwn(Window w)
    {
        EnsureHook();
        var h = new WindowInteropHelper(w).Handle;
        OwnWindows.Add(h);
        w.Closed += (_, _) => { OwnWindows.Remove(h); DesktopWindows.Remove(h); };
    }

    /// <summary>
    /// Keeps <paramref name="w"/> at the bottom of the z-order, just above the wallpaper, like a desktop
    /// gadget: other windows cover it. It comes forward while the desktop is shown.
    /// </summary>
    public static void PinToDesktop(Window w)
    {
        var src = (HwndSource)PresentationSource.FromVisual(w);
        var h = src.Handle;
        if (!DesktopWindows.Add(h)) return;
        w.Topmost = false;
        src.AddHook(KeepAtBottom);
        DesktopShown = IsDesktop(GetForegroundWindow());
        SetWindowPos(h, DesktopShown ? HWND_TOP : HWND_BOTTOM, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
    }

    public static void Unpin(Window w)
    {
        var src = (HwndSource)PresentationSource.FromVisual(w);
        if (DesktopWindows.Remove(src.Handle)) src.RemoveHook(KeepAtBottom);
    }

    private static IntPtr KeepAtBottom(IntPtr hwnd, int msg, IntPtr wParam, IntPtr lParam, ref bool handled)
    {
        const int WM_WINDOWPOSCHANGING = 0x46;
        if (msg != WM_WINDOWPOSCHANGING || DesktopShown || !DesktopWindows.Contains(hwnd)) return IntPtr.Zero;
        var pos = Marshal.PtrToStructure<WINDOWPOS>(lParam);
        if ((pos.Flags & SWP_NOZORDER) != 0) return IntPtr.Zero;
        pos.After = HWND_BOTTOM;
        Marshal.StructureToPtr(pos, lParam, false);
        return IntPtr.Zero;
    }
}
