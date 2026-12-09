using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;

namespace Pomofocus.Desktop;

/// <summary>The secondary windows: same features as the web client's modals.</summary>
public static class Dialogs
{
    private static AppState S => AppState.I;
    private static readonly Dictionary<Type, Window> Single = [];

    /// <summary>Opens one instance of a window type, or brings the existing one forward.</summary>
    public static void ShowSingle<T>(Window? owner) where T : Window, new()
    {
        if (Single.TryGetValue(typeof(T), out var w) && w.IsLoaded) { w.Activate(); return; }
        w = new T();
        if (owner is { IsVisible: true }) { w.Owner = owner; w.WindowStartupLocation = WindowStartupLocation.CenterOwner; }
        w.Closed += (_, _) => Single.Remove(typeof(T));
        Single[typeof(T)] = w;
        w.Show();
    }

    // ---------- server connection ----------
    /// <summary>Asks for the server URL until it connects; false if the user gives up.</summary>
    public static bool Connect()
    {
        var url = Ui.Field(S.Prefs.ServerUrl, 320);
        var status = Ui.Text(S.Error is { } e ? $"Cannot reach the server: {e}" : "", 13, color: Brushes.Firebrick, top: 8);
        bool ok = false;
        var body = new StackPanel
        {
            Children =
            {
                Ui.Text("Address of your Pomofocus server. The server is started automatically on this PC (port 47615); see scripts\\install-autostart.ps1."),
                Ui.Row(url), status,
            },
        };
        Window? w = null;
        async void TryConnect()
        {
            status.Text = "Connecting…";
            status.Foreground = Ui.Gray;
            if (await S.Connect(url.Text)) { ok = true; w!.Close(); }
            else { status.Text = $"Cannot reach the server: {S.Error}"; status.Foreground = Brushes.Firebrick; }
        }
        w = Ui.Modal("Connect", body, 420, Ui.Footer(Ui.Button("Quit", () => w!.Close(), "TextButton"), Ui.Button("Connect", TryConnect)));
        url.KeyDown += (_, e) => { if (e.Key == System.Windows.Input.Key.Enter) TryConnect(); };
        w.ShowDialog();
        return ok;
    }

    // ---------- pomodoro count ----------
    public static void Round(Window owner)
    {
        var field = Ui.Field(S.Timer.Round.ToString(), 90);
        Window? w = null;
        void Save(int n) { _ = S.SetRound(Math.Max(1, n)); w!.Close(); }
        w = Ui.Modal("Edit Pomodoro Count",
            new StackPanel { Children = { Ui.Text("The count shows which pomodoro of the day you are on. It starts again at #1 every day.", 13, color: Ui.Light), Ui.Row(field) } },
            380,
            Ui.Footer(Ui.Button("Reset to #1", () => Save(1), "TextButton"), Ui.Button("Save", () => Save(int.TryParse(field.Text, out var n) ? n : 1))),
            owner);
        w.ShowDialog();
    }

    // ---------- shortcuts ----------
    public static void Shortcuts(Window owner)
    {
        var groups = new (string, (string, string)[])[]
        {
            ("Timer", [("Start/Pause timer", "Space"), ("Switch to Pomodoro", "1"), ("Switch to Short Break", "2"), ("Switch to Long Break", "3")]),
            ("On task form", [("Focus on task name", "Ctrl + T"), ("Increase task estimate", "Ctrl + I"), ("Decrease task estimate", "Ctrl + D"),
                ("Add note", "Ctrl + N"), ("Add project", "Ctrl + P"), ("Save", "Enter"), ("Cancel", "Esc")]),
            ("General", [("Add new task", "T"), ("Open Report", "R"), ("Open Setting", "S"), ("Toggle mini timer widget", "Ctrl + W")]),
            ("Anywhere in Windows", [("Start/Pause timer", "Ctrl + Alt + Space"), ("Show/Hide widgets", "Ctrl + Alt + W"), ("Open Pomofocus", "Ctrl + Alt + P")]),
        };
        var body = new StackPanel();
        foreach (var (cat, items) in groups)
        {
            body.Children.Add(Ui.Section(cat));
            var grid = new Grid();
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(3, GridUnitType.Star) });
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(2, GridUnitType.Star) });
            for (int i = 0; i < items.Length; i++)
            {
                grid.RowDefinitions.Add(new RowDefinition());
                var a = Ui.Text(items[i].Item1, 14);
                a.Margin = new Thickness(0, 3, 0, 3);
                var k = new Border
                {
                    Background = Theme.Brush(Color.FromRgb(0xEB, 0xEB, 0xEB)), CornerRadius = new CornerRadius(6), Padding = new Thickness(8, 2, 8, 2),
                    HorizontalAlignment = HorizontalAlignment.Left, Margin = new Thickness(0, 3, 0, 3),
                    Child = Ui.Text(items[i].Item2, 12, bold: true, color: Theme.Brush(Color.FromRgb(0x77, 0x77, 0x77))),
                };
                Grid.SetRow(a, i); Grid.SetRow(k, i); Grid.SetColumn(k, 1);
                grid.Children.Add(a);
                grid.Children.Add(k);
            }
            body.Children.Add(grid);
        }
        Ui.Modal("Keyboard Shortcuts", body, 480, owner: owner).ShowDialog();
    }

    // ---------- templates ----------
    public static void Templates(Window owner)
    {
        var body = new StackPanel();
        Window? w = null;
        void Fill()
        {
            body.Children.Clear();
            body.Children.Add(Ui.Button("+ Save current tasks as a template", () => EditTemplate(w!, null, Fill), "LightButton", 0));
            if (S.Templates.Count == 0) body.Children.Add(Ui.Text("No template yet. Save your daily routine to add it in one click.", 13, color: Ui.Light, top: 12));
            foreach (var t in S.Templates)
            {
                var apply = new Button { Style = Ui.Res("LightButton"), HorizontalContentAlignment = HorizontalAlignment.Left, Width = 250 };
                apply.Content = new StackPanel { Children = { Ui.Text(t.Name, 14, bold: true), Ui.Text($"{t.Tasks.Count} tasks · {t.Tasks.Sum(x => x.Est)} pomos", 12, color: Ui.Light) } };
                apply.Click += async (_, _) => { await S.SetTasks(a => a.ApplyTemplate(t.Id)); w!.Close(); };
                body.Children.Add(Ui.Row(apply,
                    Ui.Button("Edit", () => EditTemplate(w!, t, Fill), "TextButton"),
                    Ui.Button("Delete", async () =>
                    {
                        if (MessageBox.Show(w!, $"Delete \"{t.Name}\"?", "Pomofocus", MessageBoxButton.OKCancel) != MessageBoxResult.OK) return;
                        await S.Run(a => a.DeleteTemplate(t.Id));
                        await S.Refetch("templates");
                        Fill();
                    }, "TextButton")));
            }
        }
        w = Ui.Modal("Templates", body, 460, owner: owner);
        Fill();
        w.ShowDialog();
    }

    private static void EditTemplate(Window owner, Template? t, Action done)
    {
        var name = Ui.Field(t?.Name ?? "", 360);
        var rows = new StackPanel();
        var items = t?.Tasks.Select(x => new TemplateTask { Title = x.Title, Note = x.Note, Est = x.Est, ProjectId = x.ProjectId }).ToList()
            ?? S.Tasks.Where(x => !x.Done && !x.Hidden).Select(x => new TemplateTask { Title = x.Title, Note = x.Note, Est = x.Est, ProjectId = x.ProjectId }).ToList();
        void Fill()
        {
            rows.Children.Clear();
            foreach (var it in items.ToList())
            {
                var title = Ui.Field(it.Title, 210);
                title.TextChanged += (_, _) => it.Title = title.Text;
                var est = Ui.Field(it.Est.ToString(), 50);
                est.TextChanged += (_, _) => it.Est = int.TryParse(est.Text, out var n) ? Math.Max(0, n) : 1;
                rows.Children.Add(Ui.Row(title, new Border { Width = 6 }, est, Ui.Button("✕", () => { items.Remove(it); Fill(); }, "TextButton")));
            }
        }
        Fill();
        Window? w = null;
        async void Save()
        {
            var clean = items.Where(x => !string.IsNullOrWhiteSpace(x.Title)).ToList();
            if (string.IsNullOrWhiteSpace(name.Text) || clean.Count == 0) { MessageBox.Show(w!, "A template needs a name and at least one task."); return; }
            await S.Run(async a => { if (t == null) await a.CreateTemplate(name.Text.Trim(), clean); else await a.UpdateTemplate(t.Id, name.Text.Trim(), clean); });
            await S.Refetch("templates");
            w!.Close();
            done();
        }
        w = Ui.Modal(t == null ? "New Template" : "Edit Template",
            new StackPanel { Children = { Ui.Text("Name", bold: true), Ui.Row(name), Ui.Text("Tasks (title, est pomodoros)", bold: true, top: 10), rows,
                Ui.Button("+ Add task", () => { items.Add(new TemplateTask()); Fill(); }, "TextButton", 0) } },
            460, Ui.Footer(Ui.Button("Cancel", () => w!.Close(), "TextButton"), Ui.Button("Save", Save)), owner);
        w.ShowDialog();
    }

    // ---------- projects ----------
    private static readonly string[] ProjectColors = ["#ba4949", "#38858a", "#397097", "#a4652b", "#7d53a2", "#af4e91", "#518a58", "#545764", "#e2a03f", "#2b9e8f"];

    public static void Projects(Window owner)
    {
        var body = new StackPanel();
        Window? w = null;
        string newColor = ProjectColors[S.Projects.Count % ProjectColors.Length];
        void Fill()
        {
            body.Children.Clear();
            var name = Ui.Field("", 220);
            var colors = new WrapPanel { Margin = new Thickness(0, 6, 0, 6) };
            foreach (var c in ProjectColors)
                colors.Children.Add(Ui.Swatch(Theme.Parse(c, Colors.Gray), 22, () => { newColor = c; Fill(); }, c == newColor));
            async void Add()
            {
                if (string.IsNullOrWhiteSpace(name.Text)) return;
                await S.Run(a => a.CreateProject(name.Text.Trim(), newColor));
                await S.Refetch("projects");
                newColor = ProjectColors[S.Projects.Count % ProjectColors.Length];
                Fill();
            }
            name.KeyDown += (_, e) => { if (e.Key == System.Windows.Input.Key.Enter) Add(); };
            body.Children.Add(Ui.Text("New project", bold: true));
            body.Children.Add(Ui.Row(name, Ui.Button("Add", Add)));
            body.Children.Add(colors);
            if (S.Projects.Count == 0) body.Children.Add(Ui.Text("Group tasks by project to see where your time goes in the report.", 13, color: Ui.Light, top: 8));
            foreach (var p in S.Projects)
            {
                var pn = Ui.Field(p.Name, 190);
                pn.LostFocus += async (_, _) =>
                {
                    if (pn.Text.Trim() is { Length: > 0 } n && n != p.Name) { await S.Run(a => a.UpdateProject(p.Id, new { name = n })); await S.Refetch("projects", "tasks"); }
                };
                var dot = new Border { Width = 14, Height = 14, CornerRadius = new CornerRadius(7), Background = Theme.Brush(Theme.Parse(p.Color, Colors.Gray)), Margin = new Thickness(0, 0, 8, 0), VerticalAlignment = VerticalAlignment.Center };
                var row = Ui.Row(dot, pn,
                    Ui.Button(p.Archived ? "Unarchive" : "Archive", async () => { await S.Run(a => a.UpdateProject(p.Id, new { archived = !p.Archived })); await S.Refetch("projects"); Fill(); }, "TextButton"),
                    Ui.Button("Delete", async () =>
                    {
                        if (MessageBox.Show(w!, $"Delete \"{p.Name}\"? Tasks keep existing without a project; reports keep the name.", "Pomofocus", MessageBoxButton.OKCancel) != MessageBoxResult.OK) return;
                        await S.Run(a => a.DeleteProject(p.Id));
                        await S.Refetch("projects", "tasks");
                        Fill();
                    }, "TextButton"));
                row.Opacity = p.Archived ? 0.5 : 1;
                body.Children.Add(row);
            }
        }
        w = Ui.Modal("Projects", body, 480, owner: owner);
        Fill();
        w.ShowDialog();
    }

    // ---------- hide tasks ----------
    public static void HideTasks(Window owner)
    {
        var boxes = S.Tasks.Select(t => new CheckBox { Content = t.Title, IsChecked = t.Hidden, Tag = t.Id, Margin = new Thickness(0, 6, 0, 6), FontSize = 14 }).ToList();
        var body = new StackPanel();
        body.Children.Add(Ui.Text("Hidden tasks stay in your list but are left out of the view and of the “Finish At” estimate.", 13, color: Ui.Light));
        foreach (var b in boxes) body.Children.Add(b);
        Window? w = null;
        async void Save()
        {
            var hide = boxes.Where(b => b.IsChecked == true).Select(b => (long)b.Tag).ToList();
            var show = boxes.Where(b => b.IsChecked != true).Select(b => (long)b.Tag).ToList();
            await S.Run(a => a.HideTasks(show, false));
            await S.SetTasks(a => a.HideTasks(hide, true));
            w!.Close();
        }
        w = Ui.Modal("Choose Tasks to Hide", body, 420,
            Ui.Footer(Ui.Button("Clear Selection", () => boxes.ForEach(b => b.IsChecked = false), "TextButton"), Ui.Button("Hide Tasks", Save)), owner);
        w.ShowDialog();
    }

    // ---------- Todoist ----------
    public static void Todoist(Window owner)
    {
        if (!S.Settings.TodoistConnected)
        {
            MessageBox.Show(owner, "Connect Todoist first: paste your personal API token in Setting → Integration.", "Pomofocus");
            ShowSingle<SettingsWindow>(owner);
            return;
        }
        var list = new StackPanel();
        var boxes = new List<(CheckBox Box, TodoistTask Task)>();
        string scope = "today";
        Window? w = null;
        async void Load()
        {
            list.Children.Clear();
            boxes.Clear();
            list.Children.Add(Ui.Text("Loading…", color: Ui.Light));
            try
            {
                var items = await S.Api!.TodoistTasks(scope);
                list.Children.Clear();
                if (items.Count == 0) list.Children.Add(Ui.Text("Nothing to import.", color: Ui.Light));
                foreach (var t in items)
                {
                    var b = new CheckBox { Content = t.Content + (t.Due != null ? $"   ({t.Due})" : "") + (t.Imported ? "   — imported" : ""), IsEnabled = !t.Imported, Margin = new Thickness(0, 6, 0, 6), FontSize = 14 };
                    boxes.Add((b, t));
                    list.Children.Add(b);
                }
            }
            catch (Exception e) { list.Children.Clear(); list.Children.Add(Ui.Text(e.Message, color: Brushes.Firebrick)); }
        }
        var scopeChoice = Ui.Choice([("today", "Today & overdue"), ("all", "All")], scope, v => { scope = v; Load(); }, 180);
        async void Import()
        {
            var picked = boxes.Where(b => b.Box.IsChecked == true).Select(b => b.Task).ToList();
            if (picked.Count == 0) return;
            await S.SetTasks(a => a.TodoistImport(picked));
            w!.Close();
        }
        w = Ui.Modal("Import Tasks", new StackPanel { Children = { scopeChoice, list } }, 480,
            Ui.Footer(Ui.Button("Clear Selection", () => boxes.ForEach(b => b.Box.IsChecked = false), "TextButton"), Ui.Button("Import", Import)), owner);
        Load();
        w.ShowDialog();
    }

    // ---------- backup ----------
    public static async void Backup(Window owner, bool restore)
    {
        try
        {
            if (!restore)
            {
                var d = new Microsoft.Win32.SaveFileDialog { FileName = $"pomofocus-backup-{Format.Day(DateTime.Now)}.json", Filter = "JSON|*.json" };
                if (d.ShowDialog(owner) != true) return;
                await System.IO.File.WriteAllTextAsync(d.FileName, await S.Api!.Backup());
                MessageBox.Show(owner, "Backup saved.", "Pomofocus");
            }
            else
            {
                var d = new Microsoft.Win32.OpenFileDialog { Filter = "JSON|*.json" };
                if (d.ShowDialog(owner) != true) return;
                if (MessageBox.Show(owner, "Replace ALL current data with this backup?", "Pomofocus", MessageBoxButton.OKCancel, MessageBoxImage.Warning) != MessageBoxResult.OK) return;
                await S.Api!.Restore(await System.IO.File.ReadAllTextAsync(d.FileName));
                await S.Refetch("settings", "timer", "tasks", "projects", "templates", "report");
            }
        }
        catch (Exception e) { S.ShowError(e); }
    }
}
