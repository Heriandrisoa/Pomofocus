using System.IO;
using System.Windows.Media;

namespace Pomofocus.Desktop;

/// <summary>
/// Synthesised sounds, same recipes as the web client (no audio files shipped).
/// WAVs are rendered once into %LOCALAPPDATA%\Pomofocus\sounds and played with MediaPlayer,
/// which lets the alarm play over the focus sound.
/// </summary>
public static class Sounds
{
    private const int Rate = 44100;
    private static readonly string Dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Pomofocus", "sounds");
    private static readonly List<MediaPlayer> Playing = [];
    private static MediaPlayer? _focus;
    private static string? _focusKind;

    // ---------- synthesis ----------
    private enum Wave { Sine, Square, Triangle }

    private static double Osc(Wave w, double phase) => w switch
    {
        Wave.Square => Math.Sign(Math.Sin(phase)),
        Wave.Triangle => 2 / Math.PI * Math.Asin(Math.Sin(phase)),
        _ => Math.Sin(phase),
    };

    /// <summary>Adds an enveloped note (fast attack, exponential decay) into the buffer.</summary>
    private static void Tone(float[] buf, double at, double freq, double dur, Wave wave = Wave.Sine, double peak = 1, Func<double, double>? sweep = null)
    {
        int start = (int)(at * Rate), n = (int)(dur * Rate);
        double phase = 0;
        for (int i = 0; i < n && start + i < buf.Length; i++)
        {
            double t = (double)i / Rate;
            double f = sweep?.Invoke(t / dur) ?? freq;
            phase += 2 * Math.PI * f / Rate;
            double env = t < 0.01 ? t / 0.01 : Math.Exp(-5 * (t - 0.01) / dur);
            buf[start + i] += (float)(Osc(wave, phase) * env * peak);
        }
    }

    private static float[] Alarm(string kind)
    {
        float[] b;
        switch (kind)
        {
            case "bird":
                b = new float[(int)(1.0 * Rate)];
                for (int i = 0; i < 4; i++)
                    Tone(b, i * 0.18, 0, 0.13, Wave.Sine, 0.5, p => p < 0.55 ? 2200 + 2000 * p / 0.55 : 4200 - 1600 * (p - 0.55) / 0.45);
                break;
            case "digital":
                b = new float[(int)(1.0 * Rate)];
                for (int i = 0; i < 4; i++) Tone(b, i * 0.15, 1046, 0.09, Wave.Square, 0.25);
                break;
            case "kitchen":
                b = new float[(int)(1.2 * Rate)];
                for (int i = 0; i < 14; i++) Tone(b, i * 0.07, i % 2 == 1 ? 1320 : 1480, 0.06, Wave.Triangle, 0.5);
                break;
            case "wood":
                b = new float[(int)(0.8 * Rate)];
                foreach (var dt in new[] { 0, 0.22 })
                {
                    Tone(b, dt, 720, 0.12, Wave.Sine, 0.9);
                    Tone(b, dt, 1450, 0.05, Wave.Triangle, 0.3);
                }
                break;
            default: // bell
                b = new float[(int)(1.7 * Rate)];
                foreach (var (f, p) in new[] { (880.0, 0.6), (1760.0, 0.25), (2640.0, 0.12), (660.0, 0.2) }) Tone(b, 0, f, 1.6, Wave.Sine, p);
                break;
        }
        return b;
    }

    private static float[] Focus(string kind)
    {
        var rnd = new Random(42);
        if (kind is "white" or "brown")
        {
            var b = new float[Rate * 4];
            double last = 0;
            for (int i = 0; i < b.Length; i++)
            {
                double white = rnd.NextDouble() * 2 - 1;
                if (kind == "brown")
                {
                    last = (last + 0.02 * white) / 1.02;
                    b[i] = (float)(last * 3.5 * 0.6);
                }
                else b[i] = (float)(white * 0.15);
            }
            // Cross-fade the ends so the loop has no click.
            int fade = Rate / 10;
            for (int i = 0; i < fade; i++)
            {
                double k = (double)i / fade;
                b[i] = (float)(b[i] * k + b[b.Length - fade + i] * (1 - k));
            }
            return b[..^fade];
        }
        double period = kind == "ticking-fast" ? 0.5 : 1;
        var t = new float[(int)(period * 2 * Rate)];
        Tone(t, 0, 1800, 0.03, Wave.Square, 0.15);
        Tone(t, period, 2200, 0.03, Wave.Square, 0.15);
        return t;
    }

    private static float[] Click()
    {
        var b = new float[(int)(0.1 * Rate)];
        Tone(b, 0, 520, 0.06, Wave.Triangle, 0.6);
        return b;
    }

    private static string Render(string name, Func<float[]> make)
    {
        Directory.CreateDirectory(Dir);
        var path = Path.Combine(Dir, $"v1-{name}.wav");
        if (File.Exists(path)) return path;
        var samples = make();
        using var fs = File.Create(path);
        using var w = new BinaryWriter(fs);
        int bytes = samples.Length * 2;
        w.Write("RIFF"u8); w.Write(36 + bytes); w.Write("WAVE"u8);
        w.Write("fmt "u8); w.Write(16); w.Write((short)1); w.Write((short)1); w.Write(Rate); w.Write(Rate * 2); w.Write((short)2); w.Write((short)16);
        w.Write("data"u8); w.Write(bytes);
        foreach (var s in samples) w.Write((short)(Math.Clamp(s, -1f, 1f) * 32000));
        return path;
    }

    private static MediaPlayer Player(string path, double volume)
    {
        var p = new MediaPlayer { Volume = Math.Clamp(volume / 100, 0, 1) };
        p.Open(new Uri(path));
        return p;
    }

    // ---------- public API ----------
    public static void PlayAlarm(string kind, double volume, int repeat)
    {
        var path = Render($"alarm-{kind}", () => Alarm(kind));
        var p = Player(path, volume);
        int left = Math.Max(1, repeat);
        p.MediaEnded += (_, _) =>
        {
            if (--left > 0) { p.Position = TimeSpan.Zero; p.Play(); }
            else { p.Close(); Playing.Remove(p); }
        };
        Playing.Add(p);
        p.Play();
    }

    public static void PlayClick()
    {
        var p = Player(Render("click", Click), 25);
        p.MediaEnded += (_, _) => { p.Close(); Playing.Remove(p); };
        Playing.Add(p);
        p.Play();
    }

    /// <summary>Background sound while a pomodoro runs ("none" or not playing stops it).</summary>
    public static void SetFocus(string kind, double volume, bool playing)
    {
        if (!playing || kind == "none")
        {
            _focus?.Stop();
            _focus?.Close();
            _focus = null;
            _focusKind = null;
            return;
        }
        if (_focus != null && _focusKind == kind)
        {
            _focus.Volume = Math.Clamp(volume / 100, 0, 1);
            return;
        }
        _focus?.Close();
        var p = Player(Render($"focus-{kind}", () => Focus(kind)), volume);
        p.MediaEnded += (_, _) => { p.Position = TimeSpan.Zero; p.Play(); };
        p.Play();
        _focus = p;
        _focusKind = kind;
    }
}
