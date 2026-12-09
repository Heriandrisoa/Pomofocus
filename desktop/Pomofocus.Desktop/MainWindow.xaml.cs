using System.ComponentModel;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;

namespace Pomofocus.Desktop;

public partial class MainWindow : Window
{
    private static AppState S => AppState.I;
    private TaskItem? _editing;
    private bool _editorOpen;
    private Point _dragStart;

    public MainWindow()
    {
        InitializeComponent();
        DataContext = S;
        S.Updated += Refresh;
        S.PropertyChanged += (_, _) => Refresh();
        BuildStageTabs();
        SourceInitialized += (_, _) => { _titleColor = null; TintTitle(); };
        Refresh();
        PreviewKeyDown += OnKey;
        Closing += OnClosing;
    }

    private void OnClosing(object? sender, CancelEventArgs e)
    {
        if (App.Quitting || !S.Prefs.CloseToTray) return;
        e.Cancel = true;
        Hide();
    }

    private void BuildStageTabs()
    {
        foreach (var stage in Stages.All)
        {
            var b = new Button { Style = (Style)FindResource("Flat"), Padding = new Thickness(12, 4, 12, 4), Margin = new Thickness(2, 0, 2, 0), Tag = stage, FontSize = 16 };
            b.Content = new TextBlock { Text = Stages.Label(stage) };
            b.Click += async (_, _) => await S.SwitchStage(stage);
            StageTabs.Children.Add(b);
        }
    }

    private Color? _titleColor;

    /// <summary>The native title bar takes the stage color instead of staying white.</summary>
    private void TintTitle()
    {
        if (_titleColor == S.StageColor) return;
        _titleColor = S.StageColor;
        Native.TintTitleBar(this, S.StageColor);
    }

    private void Refresh()
    {
        TintTitle();
        ProgressFill.Width = Math.Max(0, ((FrameworkElement)ProgressFill.Parent).ActualWidth * S.Progress);
        foreach (Button b in StageTabs.Children)
        {
            bool sel = (string)b.Tag == S.Timer.Stage;
            b.Background = sel ? new SolidColorBrush(Color.FromArgb(38, 0, 0, 0)) : Brushes.Transparent;
            ((TextBlock)b.Content).FontWeight = sel ? FontWeights.Bold : FontWeights.Normal;
        }
        var hidden = S.HiddenCount;
        HiddenNote.Visibility = hidden > 0 ? Visibility.Visible : Visibility.Collapsed;
        HiddenNote.Content = new TextBlock { Text = $"{hidden} hidden task{(hidden > 1 ? "s" : "")} · show", Foreground = new SolidColorBrush(Color.FromArgb(204, 255, 255, 255)), TextDecorations = TextDecorations.Underline };
        if (S.Error is { } err)
        {
            ToastText.Text = err;
            Toast.Visibility = Visibility.Visible;
        }
        else Toast.Visibility = Visibility.Collapsed;
    }

    // ---------- keyboard (same shortcuts as the web client) ----------
    private async void OnKey(object sender, KeyEventArgs e)
    {
        if (Keyboard.FocusedElement is TextBox or ComboBox)
        {
            if (_editorOpen) EditorKey(e);
            return;
        }
        var ctrl = Keyboard.Modifiers.HasFlag(ModifierKeys.Control);
        switch (e.Key)
        {
            case Key.Space when !ctrl: e.Handled = true; await S.Toggle(); break;
            case Key.D1 or Key.NumPad1: await S.SwitchStage("pomodoro"); break;
            case Key.D2 or Key.NumPad2: await S.SwitchStage("short"); break;
            case Key.D3 or Key.NumPad3: await S.SwitchStage("long"); break;
            case Key.T when !ctrl: e.Handled = true; OpenEditor(null); break;
            case Key.R: Report_Click(this, new RoutedEventArgs()); break;
            case Key.S: Settings_Click(this, new RoutedEventArgs()); break;
            case Key.W when ctrl: App.Widgets.Toggle("timer"); break;
        }
    }

    private void EditorKey(KeyEventArgs e)
    {
        var ctrl = Keyboard.Modifiers.HasFlag(ModifierKeys.Control);
        if (e.Key == Key.Escape) { CloseEditor(); e.Handled = true; }
        else if (e.Key == Key.Enter && Keyboard.FocusedElement != EdNote) { EdSave_Click(this, new RoutedEventArgs()); e.Handled = true; }
        else if (ctrl && e.Key == Key.T) { EdTitle.Focus(); e.Handled = true; }
        else if (ctrl && e.Key == Key.I) { EstUp_Click(this, new RoutedEventArgs()); e.Handled = true; }
        else if (ctrl && e.Key == Key.D) { EstDown_Click(this, new RoutedEventArgs()); e.Handled = true; }
        else if (ctrl && e.Key == Key.N) { EdNote.Focus(); e.Handled = true; }
        else if (ctrl && e.Key == Key.P) { EdProject.Focus(); EdProject.IsDropDownOpen = true; e.Handled = true; }
    }

    // ---------- timer ----------
    private async void Start_Click(object sender, RoutedEventArgs e) => await S.Toggle();
    private async void Skip_Click(object sender, RoutedEventArgs e) => await S.ConfirmSkip();
    private void Round_Click(object sender, RoutedEventArgs e) => Dialogs.Round(this);

    // ---------- header ----------
    private void Report_Click(object sender, RoutedEventArgs e) => Dialogs.ShowSingle<ReportWindow>(this);
    private void Settings_Click(object sender, RoutedEventArgs e) => Dialogs.ShowSingle<SettingsWindow>(this);
    private void Shortcuts_Click(object sender, RoutedEventArgs e) => Dialogs.Shortcuts(this);

    private void Widgets_Click(object sender, RoutedEventArgs e)
    {
        var menu = App.Widgets.BuildMenu();
        menu.PlacementTarget = (UIElement)sender;
        menu.IsOpen = true;
    }

    // ---------- tasks ----------
    private static TaskVm Vm(object sender) => (TaskVm)((FrameworkElement)sender).Tag;

    private async void Task_Click(object sender, MouseButtonEventArgs e)
    {
        if (e.OriginalSource is DependencyObject d && FindParent<Button>(d) != null) return;
        await S.SelectTask(Vm(sender).Id);
    }

    private async void Check_Click(object sender, RoutedEventArgs e) => await S.ToggleDone(Vm(sender).Model);
    private void Edit_Click(object sender, RoutedEventArgs e) => OpenEditor(Vm(sender).Model);
    private async void Unhide_Click(object sender, RoutedEventArgs e) => await S.SetTasks(a => a.UnhideAll());

    private void Task_MouseMove(object sender, MouseEventArgs e)
    {
        if (e.LeftButton != MouseButtonState.Pressed) { _dragStart = e.GetPosition(this); return; }
        var p = e.GetPosition(this);
        if (Math.Abs(p.Y - _dragStart.Y) < 8) return;
        DragDrop.DoDragDrop((DependencyObject)sender, Vm(sender), DragDropEffects.Move);
    }

    private async void Task_Drop(object sender, DragEventArgs e)
    {
        if (e.Data.GetData(typeof(TaskVm)) is not TaskVm dragged) return;
        var target = Vm(sender);
        if (dragged.Id == target.Id) return;
        var ids = S.VisibleTasks.Select(t => t.Id).ToList();
        int from = ids.IndexOf(dragged.Id), to = ids.IndexOf(target.Id);
        ids.RemoveAt(from);
        ids.Insert(to, dragged.Id);
        ids.AddRange(S.Tasks.Where(t => t.Hidden).Select(t => t.Id));
        await S.Reorder(ids);
    }

    private void TasksMenu_Click(object sender, RoutedEventArgs e)
    {
        var m = new ContextMenu { PlacementTarget = TasksMenuButton };
        void Add(string text, Action a) { var i = new MenuItem { Header = text }; i.Click += (_, _) => a(); m.Items.Add(i); }
        Add("Clear finished tasks", () => _ = S.SetTasks(a => a.ClearFinished()));
        Add("Clear act pomodoros", () => _ = S.SetTasks(a => a.ClearAct()));
        m.Items.Add(new Separator());
        Add("Templates…", () => Dialogs.Templates(this));
        Add("Import from Todoist…", () => Dialogs.Todoist(this));
        Add("Manage projects…", () => Dialogs.Projects(this));
        Add("Hide tasks…", () => Dialogs.HideTasks(this));
        if (S.HiddenCount > 0) Add("Show hidden tasks", () => _ = S.SetTasks(a => a.UnhideAll()));
        m.Items.Add(new Separator());
        Add("Clear all tasks", () =>
        {
            if (MessageBox.Show(this, "Delete all tasks?", "Pomofocus", MessageBoxButton.OKCancel) == MessageBoxResult.OK)
                _ = S.SetTasks(a => a.ClearAll());
        });
        m.IsOpen = true;
    }

    // ---------- editor ----------
    private void AddTask_Click(object sender, RoutedEventArgs e) => OpenEditor(null);

    private void OpenEditor(TaskItem? t)
    {
        _editing = t;
        _editorOpen = true;
        EdTitle.Text = t?.Title ?? "";
        EdEst.Text = (t?.Est ?? 1).ToString();
        EdAct.Text = (t?.Act ?? 0).ToString();
        EdNote.Text = t?.Note ?? "";
        var none = new Project { Id = 0, Name = "No project" };
        EdProject.ItemsSource = new[] { none }.Concat(S.Projects.Where(p => !p.Archived || p.Id == t?.ProjectId)).ToList();
        EdProject.SelectedItem = ((IEnumerable<Project>)EdProject.ItemsSource).FirstOrDefault(p => p.Id == (t?.ProjectId ?? 0)) ?? none;
        var edit = t != null ? Visibility.Visible : Visibility.Collapsed;
        EdAct.Visibility = EdSlash.Visibility = EdDelete.Visibility = edit;
        EdEstLabel.Text = t != null ? "Act / Est Pomodoros" : "Est Pomodoros";
        Editor.Visibility = Visibility.Visible;
        AddTaskButton.Visibility = Visibility.Collapsed;
        EdTitle.Focus();
        EdTitle.SelectAll();
        Editor.BringIntoView();
    }

    private void CloseEditor()
    {
        _editorOpen = false;
        Editor.Visibility = Visibility.Collapsed;
        AddTaskButton.Visibility = Visibility.Visible;
        Keyboard.ClearFocus();
        Focus();
    }

    private static int ParseInt(string s) => int.TryParse(s, out var n) ? Math.Clamp(n, 0, 999) : 0;
    private void EstUp_Click(object sender, RoutedEventArgs e) => EdEst.Text = Math.Min(999, ParseInt(EdEst.Text) + 1).ToString();
    private void EstDown_Click(object sender, RoutedEventArgs e) => EdEst.Text = Math.Max(0, ParseInt(EdEst.Text) - 1).ToString();
    private void EdCancel_Click(object sender, RoutedEventArgs e) => CloseEditor();

    private async void EdSave_Click(object sender, RoutedEventArgs e)
    {
        if (string.IsNullOrWhiteSpace(EdTitle.Text)) { EdTitle.Focus(); return; }
        var project = EdProject.SelectedItem as Project;
        var editing = _editing;
        CloseEditor();
        await S.SaveTask(editing, EdTitle.Text.Trim(), ParseInt(EdEst.Text), ParseInt(EdAct.Text), EdNote.Text, project is { Id: > 0 } ? project.Id : null);
    }

    private async void EdDelete_Click(object sender, RoutedEventArgs e)
    {
        if (_editing == null) return;
        var id = _editing.Id;
        CloseEditor();
        await S.DeleteTask(id);
    }

    private static T? FindParent<T>(DependencyObject? d) where T : DependencyObject
    {
        while (d != null && d is not T) d = VisualTreeHelper.GetParent(d);
        return d as T;
    }
}
