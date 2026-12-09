using System.Globalization;
using System.Windows;
using System.Windows.Data;
using System.Windows.Media;

namespace Pomofocus.Desktop;

public static class Theme
{
    // Values from Pomofocus' bundle (THEME constant), same as web/src/api.ts.
    public static readonly Dictionary<string, Color> Colors = new()
    {
        ["pomodoro"] = Color.FromRgb(175, 73, 73),
        ["green"] = Color.FromRgb(41, 116, 121),
        ["blue"] = Color.FromRgb(47, 106, 149),
        ["brown"] = Color.FromRgb(166, 98, 42),
        ["violet"] = Color.FromRgb(108, 77, 137),
        ["pink"] = Color.FromRgb(159, 67, 135),
        ["forest_green"] = Color.FromRgb(74, 121, 80),
        ["dark_gray"] = Color.FromRgb(79, 104, 120),
    };

    public static readonly Color Dark = Color.FromRgb(34, 34, 34);

    public static Color Of(string? id) => id != null && Colors.TryGetValue(id, out var c) ? c : Colors["pomodoro"];

    public static Color Parse(string? hex, Color fallback)
    {
        try { return hex == null ? fallback : (Color)ColorConverter.ConvertFromString(hex); }
        catch { return fallback; }
    }

    public static SolidColorBrush Brush(Color c) { var b = new SolidColorBrush(c); b.Freeze(); return b; }
    public static Color WithAlpha(Color c, byte a) => Color.FromArgb(a, c.R, c.G, c.B);
    public static Color Darken(Color c, double k) => Color.FromRgb((byte)(c.R * k), (byte)(c.G * k), (byte)(c.B * k));
}

public sealed class BoolToVisibility : IValueConverter
{
    public bool Invert { get; set; }
    public object Convert(object value, Type t, object p, CultureInfo c) => (value is true) ^ Invert ? Visibility.Visible : Visibility.Collapsed;
    public object ConvertBack(object value, Type t, object p, CultureInfo c) => throw new NotSupportedException();
}

public static class Format
{
    public static string Mmss(long ms)
    {
        var total = (long)Math.Ceiling(ms / 1000.0);
        return $"{total / 60:00}:{total % 60:00}";
    }

    public static string Clock(DateTime t, string hourFormat) => hourFormat == "24" ? t.ToString("HH:mm") : t.ToString("hh:mm");

    public static string Hhmm(long seconds)
    {
        var m = (long)Math.Round(seconds / 60.0);
        return $"{m / 60:00}:{m % 60:00}";
    }

    public static string Day(DateTime d) => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
}
