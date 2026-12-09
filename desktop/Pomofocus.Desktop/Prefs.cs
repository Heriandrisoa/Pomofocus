using System.IO;
using System.Text.Json;
using Microsoft.Win32;

namespace Pomofocus.Desktop;

public sealed class WidgetPrefs
{
    public bool Visible { get; set; }
    public double Left { get; set; } = double.NaN;
    public double Top { get; set; } = double.NaN;
    public double Opacity { get; set; } = 1.0;
    public bool Locked { get; set; }
    /// <summary>Above all windows; otherwise the widget lives on the desktop, under the windows.</summary>
    public bool OnTop { get; set; }
}

/// <summary>Desktop-only preferences, saved in %APPDATA%\Pomofocus\desktop.json.</summary>
public sealed class Prefs
{
    // Unplaced widgets have NaN positions: allow them in the file.
    private static readonly JsonSerializerOptions Options = new()
    {
        WriteIndented = true,
        NumberHandling = System.Text.Json.Serialization.JsonNumberHandling.AllowNamedFloatingPointLiterals,
    };

    private static readonly string File_ = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Pomofocus", "desktop.json");

    public string ServerUrl { get; set; } = "http://localhost:47615";
    public bool CloseToTray { get; set; } = true;
    public bool GlobalHotkeys { get; set; } = true;
    public Dictionary<string, WidgetPrefs> Widgets { get; set; } = [];
    /// <summary>The Tasks window's last size and place (NaN: centred).</summary>
    public double TasksLeft { get; set; } = double.NaN;
    public double TasksTop { get; set; } = double.NaN;
    public double TasksWidth { get; set; } = 1180;
    public double TasksHeight { get; set; } = 780;
    public bool TasksMaximized { get; set; }

    public WidgetPrefs Widget(string id) => Widgets.TryGetValue(id, out var w) ? w : Widgets[id] = new WidgetPrefs();

    public static Prefs Load()
    {
        try
        {
            if (File.Exists(File_)) return JsonSerializer.Deserialize<Prefs>(File.ReadAllText(File_), Options) ?? new Prefs();
        }
        catch { /* corrupt file: start fresh */ }
        return new Prefs();
    }

    public void Save()
    {
        Directory.CreateDirectory(Path.GetDirectoryName(File_)!);
        File.WriteAllText(File_, JsonSerializer.Serialize(this, Options));
    }

    // ---------- start with Windows (HKCU Run key, no admin needed) ----------
    private const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";

    public static bool StartWithWindows
    {
        get
        {
            using var k = Registry.CurrentUser.OpenSubKey(RunKey);
            return k?.GetValue("Pomofocus") != null;
        }
        set
        {
            using var k = Registry.CurrentUser.OpenSubKey(RunKey, writable: true) ?? Registry.CurrentUser.CreateSubKey(RunKey);
            if (value) k.SetValue("Pomofocus", $"\"{Environment.ProcessPath}\" --minimized");
            else k.DeleteValue("Pomofocus", throwOnMissingValue: false);
        }
    }
}
