using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Effects;
using System.Windows.Threading;

namespace Pomofocus.Desktop.Widgets;

/// <summary>
/// Base of every floating widget: borderless translucent card that lives on the desktop
/// (under the windows) unless pinned on top, draggable with edge snapping, remembered
/// position, right-click menu.
/// </summary>
public abstract class WidgetWindow : Window
{
    public abstract string Id { get; }
    public abstract string DisplayName { get; }

    protected static AppState S => AppState.I;
    protected WidgetPrefs P => S.Prefs.Widget(Id);
    protected readonly Border Card;
    private readonly DispatcherTimer _saveLater = new() { Interval = TimeSpan.FromMilliseconds(400) };

    /// <summary>Widgets that never take the mouse (e.g. the focus bar) override this.</summary>
    protected virtual bool ClickThrough => false;
    protected virtual bool Snaps => true;
    /// <summary>Always-visible widgets (the pill) override this; the others follow their prefs.</summary>
    protected virtual bool AlwaysOnTop => P.OnTop;
    protected virtual bool CanPinOnTop => true;

    protected WidgetWindow()
    {
        WindowStyle = WindowStyle.None;
        AllowsTransparency = true;
        Background = Brushes.Transparent;
        ShowInTaskbar = false;
        ResizeMode = ResizeMode.NoResize;
        SizeToContent = SizeToContent.WidthAndHeight;
        FontFamily = (FontFamily)Application.Current.FindResource("RoundFont");
        Foreground = Brushes.White;
        Title = "Pomofocus widget";

        Card = new Border
        {
            CornerRadius = new CornerRadius(18),
            Margin = new Thickness(14), // room for the shadow
            BorderThickness = new Thickness(1),
            BorderBrush = new SolidColorBrush(Color.FromArgb(48, 255, 255, 255)),
            Effect = new DropShadowEffect { BlurRadius = 18, ShadowDepth = 4, Direction = 270, Opacity = 0.35 },
        };
        Content = Card;

        MouseLeftButtonDown += (_, e) =>
        {
            if (!P.Locked && e.ButtonState == MouseButtonState.Pressed && e.OriginalSource is not Button) DragMove();
        };
        LocationChanged += (_, _) => { _saveLater.Stop(); _saveLater.Start(); };
        _saveLater.Tick += (_, _) => { _saveLater.Stop(); if (Snaps) Snap(); SavePosition(); };
        ContextMenu = BuildMenu();
        ContextMenuOpening += (_, _) => ContextMenu = BuildMenu();
        SourceInitialized += (_, _) =>
        {
            Native.AddExStyle(this, Native.WS_EX_TOOLWINDOW); // out of Alt+Tab
            Native.OwnByDesktop(this); // survives "Show desktop"
            Native.TrackOwn(this);
        };
        Loaded += (_, _) => OnFirstShow();
        S.Updated += OnUpdated;
        Closed += (_, _) => S.Updated -= OnUpdated;
    }

    private void OnUpdated()
    {
        if (IsVisible) Render();
    }

    /// <summary>Redraw from AppState (called on every tick and change).</summary>
    protected abstract void Render();

    /// <summary>Card background from the current stage color, as a soft gradient.</summary>
    protected Brush GlassBrush(byte alpha = 242)
    {
        var c = S.StageColor;
        var top = Theme.WithAlpha(c, alpha);
        var bottom = Theme.WithAlpha(Theme.Darken(c, 0.78), alpha);
        var b = new LinearGradientBrush(top, bottom, 90);
        b.Freeze();
        return b;
    }

    private void OnFirstShow()
    {
        ApplyLayer();
        Opacity = 0;
        BeginAnimation(OpacityProperty, new DoubleAnimation(P.Opacity, TimeSpan.FromMilliseconds(250)));
        if (double.IsNaN(P.Left) || double.IsNaN(P.Top)) PlaceDefault();
        else { Left = P.Left; Top = P.Top; }
        EnsureOnScreen();
        if (ClickThrough) Native.AddExStyle(this, Native.WS_EX_TRANSPARENT | Native.WS_EX_NOACTIVATE);
        Render();
    }

    /// <summary>On the desktop (under the windows) or above everything.</summary>
    protected void ApplyLayer()
    {
        if (AlwaysOnTop) { Native.Unpin(this); Topmost = true; }
        else Native.PinToDesktop(this);
    }

    /// <summary>Default position: stacked under the other widgets along the right edge of the work area.</summary>
    protected virtual void PlaceDefault()
    {
        var wa = SystemParameters.WorkArea;
        double top = wa.Top + 24;
        foreach (var w in Application.Current.Windows.OfType<WidgetWindow>())
        {
            if (w == this || !w.IsVisible || w is FocusBarWidget or PillWidget || double.IsNaN(w.Top)) continue;
            top = Math.Max(top, w.Top + w.ActualHeight - 14); // the shadow margins overlap
        }
        Left = wa.Right - ActualWidth + 6;
        Top = Math.Min(top, wa.Bottom - ActualHeight);
    }

    private void EnsureOnScreen()
    {
        double vl = SystemParameters.VirtualScreenLeft, vt = SystemParameters.VirtualScreenTop;
        double vr = vl + SystemParameters.VirtualScreenWidth, vb = vt + SystemParameters.VirtualScreenHeight;
        if (Left + ActualWidth < vl + 40 || Left > vr - 40 || Top < vt - 10 || Top > vb - 40) PlaceDefault();
    }

    /// <summary>Snap to the work area's edges when dropped close to them.</summary>
    private void Snap()
    {
        const double d = 24, m = 14; // m: the card's shadow margin
        var wa = SystemParameters.WorkArea;
        if (Math.Abs(Left + m - wa.Left) < d) Left = wa.Left - m + 8;
        if (Math.Abs(Left + ActualWidth - m - wa.Right) < d) Left = wa.Right - ActualWidth + m - 8;
        if (Math.Abs(Top + m - wa.Top) < d) Top = wa.Top - m + 8;
        if (Math.Abs(Top + ActualHeight - m - wa.Bottom) < d) Top = wa.Bottom - ActualHeight + m - 8;
    }

    private void SavePosition()
    {
        P.Left = Left;
        P.Top = Top;
        S.Prefs.Save();
    }

    public ContextMenu BuildMenu()
    {
        var m = new ContextMenu();
        MenuItem Item(string header, Action a, bool? check = null)
        {
            var i = new MenuItem { Header = header };
            if (check != null) { i.IsCheckable = true; i.IsChecked = check.Value; }
            i.Click += (_, _) => a();
            m.Items.Add(i);
            return i;
        }
        Item(S.Running ? "Pause" : "Start", () => _ = S.Toggle());
        Item("Open Pomofocus", App.ShowMain);
        m.Items.Add(new Separator());
        var opacity = new MenuItem { Header = "Opacity" };
        foreach (var o in new[] { 1.0, 0.9, 0.8, 0.65, 0.5 })
        {
            var i = new MenuItem { Header = $"{o:P0}", IsCheckable = true, IsChecked = Math.Abs(P.Opacity - o) < 0.01 };
            i.Click += (_, _) => { P.Opacity = o; BeginAnimation(OpacityProperty, null); Opacity = o; S.Prefs.Save(); };
            opacity.Items.Add(i);
        }
        m.Items.Add(opacity);
        if (!ClickThrough)
        {
            Item("Lock position", () => { P.Locked = !P.Locked; S.Prefs.Save(); }, P.Locked);
        }
        if (CanPinOnTop)
            Item("Keep above windows", () => { P.OnTop = !P.OnTop; S.Prefs.Save(); ApplyLayer(); }, P.OnTop);
        m.Items.Add(new Separator());
        Item($"Close {DisplayName}", () => WidgetManager.I.Hide(Id));
        return m;
    }

    // ---------- small building blocks ----------
    protected static TextBlock Label(string text, double size, FontWeight? weight = null, double opacity = 1) => new()
    {
        Text = text,
        FontSize = size,
        FontWeight = weight ?? FontWeights.Normal,
        Opacity = opacity,
        TextTrimming = TextTrimming.CharacterEllipsis,
    };

    /// <summary>Round icon button that shows on hover.</summary>
    protected static Button IconButton(string pathData, double size, Action onClick, string tip)
    {
        var b = new Button
        {
            Style = (Style)Application.Current.FindResource("Flat"),
            Width = size + 14,
            Height = size + 14,
            Background = new SolidColorBrush(Color.FromArgb(46, 255, 255, 255)),
            ToolTip = tip,
            Content = new System.Windows.Shapes.Path { Data = Geometry.Parse(pathData), Fill = Brushes.White, Width = size, Height = size, Stretch = Stretch.Uniform },
        };
        b.Click += (_, _) => onClick();
        b.Template = RoundTemplate();
        return b;
    }

    private static ControlTemplate RoundTemplate()
    {
        var t = new ControlTemplate(typeof(Button));
        var bd = new FrameworkElementFactory(typeof(Border));
        bd.SetValue(Border.CornerRadiusProperty, new CornerRadius(999));
        bd.SetBinding(Border.BackgroundProperty, new System.Windows.Data.Binding("Background") { RelativeSource = System.Windows.Data.RelativeSource.TemplatedParent });
        var cp = new FrameworkElementFactory(typeof(ContentPresenter));
        cp.SetValue(HorizontalAlignmentProperty, HorizontalAlignment.Center);
        cp.SetValue(VerticalAlignmentProperty, VerticalAlignment.Center);
        bd.AppendChild(cp);
        t.VisualTree = bd;
        return t;
    }

    public const string PlayIcon = "M8,5L19,12L8,19Z";
    public const string PauseIcon = "M6,5H10V19H6ZM14,5H18V19H14Z";
    public const string SkipIcon = "M5,4.5L5,19.5L16,12ZM17,4L20,4L20,20L17,20Z";
}
