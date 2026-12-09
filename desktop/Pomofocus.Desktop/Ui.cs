using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;

namespace Pomofocus.Desktop;

/// <summary>Small helpers to build the white "modal" windows in code, styled like Pomofocus' modals.</summary>
public static class Ui
{
    public static readonly Brush Gray = Theme.Brush(Color.FromRgb(0x55, 0x55, 0x55));
    public static readonly Brush Light = Theme.Brush(Color.FromRgb(0xAA, 0xAA, 0xAA));
    public static readonly Brush Line = Theme.Brush(Color.FromRgb(0xEE, 0xEE, 0xEE));

    public static Style Res(string key) => (Style)Application.Current.FindResource(key);

    /// <summary>A modal-like window: uppercase gray title bar, scrolling body, optional footer.</summary>
    public static Window Modal(string title, UIElement body, double width = 440, UIElement? footer = null, Window? owner = null)
    {
        var header = new TextBlock
        {
            Text = title.ToUpperInvariant(), Foreground = Light, FontWeight = FontWeights.Bold, FontSize = 15,
            HorizontalAlignment = HorizontalAlignment.Center, Margin = new Thickness(0, 16, 0, 16),
        };
        var root = new DockPanel { LastChildFill = true };
        var top = new Border { BorderBrush = Line, BorderThickness = new Thickness(0, 0, 0, 1), Child = header };
        DockPanel.SetDock(top, Dock.Top);
        root.Children.Add(top);
        if (footer != null)
        {
            var f = new Border { Background = Theme.Brush(Color.FromRgb(0xF4, 0xF4, 0xF4)), Padding = new Thickness(20, 12, 20, 12), Child = footer };
            DockPanel.SetDock(f, Dock.Bottom);
            root.Children.Add(f);
        }
        root.Children.Add(new ScrollViewer { VerticalScrollBarVisibility = ScrollBarVisibility.Auto, Content = new Border { Padding = new Thickness(23, 16, 23, 20), Child = body } });
        var w = new Window
        {
            Title = $"Pomofocus — {title}", Width = width, SizeToContent = SizeToContent.Height, MaxHeight = SystemParameters.WorkArea.Height - 80,
            Content = root, Background = Brushes.White, Foreground = Gray, ResizeMode = ResizeMode.CanResizeWithGrip,
            FontFamily = (FontFamily)Application.Current.FindResource("RoundFont"),
            WindowStartupLocation = owner != null ? WindowStartupLocation.CenterOwner : WindowStartupLocation.CenterScreen,
            Owner = owner is { IsVisible: true } ? owner : null,
            Icon = new System.Windows.Media.Imaging.BitmapImage(new Uri("pack://application:,,,/Assets/pomofocus.ico")),
        };
        w.KeyDown += (_, e) => { if (e.Key == System.Windows.Input.Key.Escape) w.Close(); };
        return w;
    }

    public static TextBlock Text(string text, double size = 14, bool bold = false, Brush? color = null, double top = 0) => new()
    {
        Text = text, FontSize = size, FontWeight = bold ? FontWeights.Bold : FontWeights.Normal,
        Foreground = color ?? Gray, TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, top, 0, 0),
    };

    public static TextBlock Section(string text) => new()
    {
        Text = text.ToUpperInvariant(), Foreground = Light, FontWeight = FontWeights.Bold, Margin = new Thickness(0, 16, 0, 8),
    };

    public static Button Button(string text, Action onClick, string style = "DarkButton", double left = 8)
    {
        var b = new Button { Content = text, Style = Res(style), Margin = new Thickness(left, 0, 0, 0) };
        b.Click += (_, _) => onClick();
        return b;
    }

    public static TextBox Field(string text = "", double width = double.NaN) => new() { Text = text, Style = Res("Field"), Width = width };

    public static StackPanel Row(params UIElement[] children)
    {
        var p = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 4, 0, 4) };
        foreach (var c in children) p.Children.Add(c);
        return p;
    }

    public static StackPanel Footer(params UIElement[] children)
    {
        var p = Row(children);
        p.HorizontalAlignment = HorizontalAlignment.Right;
        p.Margin = new Thickness(0);
        return p;
    }

    /// <summary>Label on the left, control on the right, like the Setting modal rows.</summary>
    public static DockPanel Setting(string label, UIElement control, string? hint = null)
    {
        var left = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
        left.Children.Add(Text(label, 14, bold: true));
        if (hint != null) left.Children.Add(Text(hint, 12, color: Light));
        var d = new DockPanel { Margin = new Thickness(0, 7, 0, 7) };
        if (control is FrameworkElement fe) { fe.VerticalAlignment = VerticalAlignment.Center; fe.Margin = new Thickness(12, 0, 0, 0); }
        DockPanel.SetDock(control, Dock.Right);
        d.Children.Add(control);
        d.Children.Add(left);
        return d;
    }

    /// <summary>iOS-like switch, green when on (Pomofocus' toggle).</summary>
    public static CheckBox Toggle(bool value, Action<bool> onChange)
    {
        var cb = new CheckBox { IsChecked = value, Cursor = System.Windows.Input.Cursors.Hand, Template = ToggleTemplate() };
        cb.Click += (_, _) => onChange(cb.IsChecked == true);
        return cb;
    }

    private static ControlTemplate? _toggle;

    private static ControlTemplate ToggleTemplate()
    {
        if (_toggle != null) return _toggle;
        const string xaml = """
            <ControlTemplate xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" TargetType="CheckBox">
              <Border x:Name="Track" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" Width="56" Height="30" CornerRadius="15" Background="#CCC" Padding="2">
                <Border x:Name="Knob" Width="26" Height="26" CornerRadius="13" Background="White" HorizontalAlignment="Left" />
              </Border>
              <ControlTemplate.Triggers>
                <Trigger Property="IsChecked" Value="True">
                  <Setter TargetName="Track" Property="Background" Value="#84C733" />
                  <Setter TargetName="Knob" Property="HorizontalAlignment" Value="Right" />
                </Trigger>
              </ControlTemplate.Triggers>
            </ControlTemplate>
            """;
        _toggle = (ControlTemplate)System.Windows.Markup.XamlReader.Parse(xaml);
        return _toggle;
    }

    public static ComboBox Choice<T>(IEnumerable<(T Value, string Label)> options, T selected, Action<T> onChange, double width = 150)
    {
        var list = options.ToList();
        var c = new ComboBox { Width = width, ItemsSource = list.Select(o => o.Label).ToList(), SelectedIndex = Math.Max(0, list.FindIndex(o => Equals(o.Value, selected))) };
        c.SelectionChanged += (_, _) => { if (c.SelectedIndex >= 0) onChange(list[c.SelectedIndex].Value); };
        return c;
    }

    /// <summary>Numeric field that commits on Enter or focus loss when the value is valid.</summary>
    public static TextBox Number(double value, double min, Action<double> onCommit, double width = 80)
    {
        var t = Field(value.ToString(System.Globalization.CultureInfo.InvariantCulture), width);
        void Commit()
        {
            var s = t.Text.Replace(',', '.');
            if (double.TryParse(s, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var v) && v >= min) { if (v != value) { value = v; onCommit(v); } }
            else t.Text = value.ToString(System.Globalization.CultureInfo.InvariantCulture);
        }
        t.LostFocus += (_, _) => Commit();
        t.KeyDown += (_, e) => { if (e.Key == System.Windows.Input.Key.Enter) Commit(); };
        return t;
    }

    public static Border Swatch(Color c, double size, Action onClick, bool selected = false)
    {
        var b = new Border
        {
            Width = size, Height = size, CornerRadius = new CornerRadius(8), Background = Theme.Brush(c), Cursor = System.Windows.Input.Cursors.Hand,
            BorderBrush = Gray, BorderThickness = new Thickness(selected ? 3 : 0), Margin = new Thickness(0, 0, 10, 0),
        };
        b.MouseLeftButtonUp += (_, _) => onClick();
        return b;
    }
}
