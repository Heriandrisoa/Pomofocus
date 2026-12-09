using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Effects;
using Path = System.Windows.Shapes.Path;

namespace Pomofocus.Desktop.Tasks;

/// <summary>Small building blocks drawn like the web Tasks app (same icons, chips and buttons).</summary>
public static class TasksUi
{
    // 24-unit line icons, the same shapes as web/src/tasks/icons.tsx.
    public const string Calendar = "M5,6.5 H19 V19 H5 Z M5,10 H19 M9,4.5 V7.5 M15,4.5 V7.5";
    public const string Flag = "M6,20.5 V4.5 M6,4.5 H18.5 V13.5 H6";
    public const string FlagFill = "M6,4.5 H18.5 V13.5 H6 Z";
    public const string Hash = "M10,4 L8,20 M16,4 L14,20 M5,9 H20 M4,15 H19";
    public const string Tag = "M4,12.5 V5 A1,1 0 0 1 5,4 H12.5 L20,11.5 L12.5,19 Z M8,8 h0.01";
    public const string Alarm = "M5,13 a7,7 0 1 0 14,0 a7,7 0 1 0 -14,0 M12,9.5 V13 L14.5,14.5 M4.5,5.5 L7,3.5 M19.5,5.5 L17,3.5";
    public const string Inbox = "M4,13 L6.5,5.5 H17.5 L20,13 V18.5 H4 Z M4,13 H8.5 L10,15.5 H14 L15.5,13 H20";
    public const string Plus = "M12,5 V19 M5,12 H19";
    public const string Check = "M6,12.5 L10,16.5 L18,8";
    public const string Play = "M8,5.5 L18,12 L8,18.5 Z";
    /// <summary>A tomato: round body, stem and two leaves.</summary>
    public const string Tomato = "M4.5,13.5 a7.5,6.5 0 1 0 15,0 a7.5,6.5 0 1 0 -15,0 M12,7 V4 M12,7 L8.5,5.5 M12,7 L15.5,5.5";
    public const string Deadline = "M5,12 a7,7 0 1 0 14,0 a7,7 0 1 0 -14,0 M9,12 a3,3 0 1 0 6,0 a3,3 0 1 0 -6,0";

    public static FrameworkElement Glyph(string data, Color color, double size = 16, double stroke = 1.5, bool filled = false)
    {
        var path = new Path
        {
            Data = Geometry.Parse(data),
            Stroke = new SolidColorBrush(color),
            StrokeThickness = stroke,
            StrokeStartLineCap = PenLineCap.Round,
            StrokeEndLineCap = PenLineCap.Round,
            StrokeLineJoin = PenLineJoin.Round,
            Fill = filled ? new SolidColorBrush(color) : null,
        };
        var canvas = new Canvas { Width = 24, Height = 24, Children = { path } };
        return new Viewbox { Width = size, Height = size, Child = canvas, VerticalAlignment = VerticalAlignment.Center };
    }

    public static Brush B(Color c, byte a = 255) => new SolidColorBrush(Color.FromArgb(a, c.R, c.G, c.B));

    public static TextBlock Text(string s, double size = 13, Color? color = null, FontWeight? weight = null) => new()
    {
        Text = s,
        FontSize = size,
        FontFamily = TasksLook.Font,
        Foreground = B(color ?? TasksLook.Text),
        FontWeight = weight ?? FontWeights.Normal,
        TextTrimming = TextTrimming.CharacterEllipsis,
        VerticalAlignment = VerticalAlignment.Center,
    };

    /// <summary>A chip like the editor's: outlined, icon + text, coloured when set.</summary>
    public static Border Chip(string icon, string text, Color color, bool filledIcon = false)
    {
        var row = new StackPanel { Orientation = Orientation.Horizontal };
        row.Children.Add(Glyph(icon, color, 15, 1.6, filledIcon));
        if (text != "")
        {
            var t = Text(text, 12.5, color);
            t.Margin = new Thickness(5, 0, 0, 1);
            row.Children.Add(t);
        }
        return new Border
        {
            Height = 28,
            Padding = new Thickness(8, 0, 9, 0),
            Margin = new Thickness(0, 0, 6, 6),
            CornerRadius = new CornerRadius(6),
            BorderThickness = new Thickness(1),
            BorderBrush = B(TasksLook.Line),
            Child = row,
        };
    }

    /// <summary>A rounded, flat button (primary: the app's red).</summary>
    public static Button Button(string label, bool primary, Action onClick)
    {
        var bg = primary ? TasksLook.Accent : Color.FromRgb(0x33, 0x33, 0x33);
        var hover = primary ? Color.FromRgb(0xc3, 0x39, 0x2c) : Color.FromRgb(0x3d, 0x3d, 0x3d);
        var bd = new FrameworkElementFactory(typeof(Border), "Bd");
        bd.SetValue(Border.CornerRadiusProperty, new CornerRadius(6));
        bd.SetValue(Border.BackgroundProperty, B(bg));
        bd.SetValue(Border.PaddingProperty, new Thickness(12, 0, 12, 0));
        var cp = new FrameworkElementFactory(typeof(ContentPresenter));
        cp.SetValue(FrameworkElement.VerticalAlignmentProperty, VerticalAlignment.Center);
        cp.SetValue(FrameworkElement.HorizontalAlignmentProperty, HorizontalAlignment.Center);
        bd.AppendChild(cp);
        var t = new ControlTemplate(typeof(Button)) { VisualTree = bd };
        var over = new Trigger { Property = UIElement.IsMouseOverProperty, Value = true };
        over.Setters.Add(new Setter(Border.BackgroundProperty, B(hover), "Bd"));
        var off = new Trigger { Property = UIElement.IsEnabledProperty, Value = false };
        off.Setters.Add(new Setter(UIElement.OpacityProperty, 0.45, "Bd"));
        t.Triggers.Add(over);
        t.Triggers.Add(off);
        var b = new Button
        {
            Template = t,
            Height = 32,
            Cursor = Cursors.Hand,
            FocusVisualStyle = null,
            Content = Text(label, 13, Colors.White, FontWeights.SemiBold),
        };
        b.Click += (_, _) => onClick();
        return b;
    }

    /// <summary>The card every Tasks surface sits on: dark, rounded, hairline border, soft shadow.</summary>
    public static Border Card(UIElement child, double radius = 12) => new()
    {
        Background = B(TasksLook.Surface),
        CornerRadius = new CornerRadius(radius),
        BorderThickness = new Thickness(1),
        BorderBrush = B(TasksLook.Line),
        Margin = new Thickness(24),
        Effect = new DropShadowEffect { BlurRadius = 28, ShadowDepth = 8, Direction = 270, Opacity = 0.45 },
        Child = child,
    };

    /// <summary>A Todoist-style checkbox: a ring in the priority colour, tinted inside; a tick on hover.</summary>
    public static Grid Circle(int priority, double size = 18)
    {
        var c = TasksLook.Priority(priority);
        var ring = new System.Windows.Shapes.Ellipse
        {
            Width = size, Height = size,
            Stroke = B(c),
            StrokeThickness = priority > 1 ? 1.6 : 1.1,
            Fill = priority > 1 ? B(c, 30) : Brushes.Transparent,
        };
        var tick = Glyph(Check, c, size * 0.62, 2.2);
        tick.Opacity = 0;
        tick.HorizontalAlignment = HorizontalAlignment.Center;
        var g = new Grid { Width = size, Height = size, Cursor = Cursors.Hand, Background = Brushes.Transparent, Children = { ring, tick } };
        g.MouseEnter += (_, _) => tick.Opacity = 1;
        g.MouseLeave += (_, _) => { if (g.Tag is not true) tick.Opacity = 0; };
        return g;
    }

    /// <summary>Fills a circle and shows the tick: the "done" moment before the row leaves.</summary>
    public static void MarkDone(Grid circle, int priority)
    {
        circle.Tag = true;
        var c = TasksLook.Priority(priority == 1 ? 2 : priority);
        if (circle.Children[0] is System.Windows.Shapes.Ellipse e) { e.Fill = B(c); e.Stroke = B(c); }
        circle.Children[1] = Glyph(Check, Colors.White, circle.Width * 0.62, 2.4);
        ((FrameworkElement)circle.Children[1]).HorizontalAlignment = HorizontalAlignment.Center;
    }
}
