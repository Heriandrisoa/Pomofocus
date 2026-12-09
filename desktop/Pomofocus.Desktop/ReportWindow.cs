using System.Globalization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Shapes;

namespace Pomofocus.Desktop;

/// <summary>Report: activity summary, focus hours (week / month / year) per project, editable detail, CSV.</summary>
public sealed class ReportWindow : Window
{
    private static AppState S => AppState.I;
    private static readonly Color NoProject = Color.FromRgb(200, 200, 200);
    private readonly StackPanel _body = new();
    private string _tab = "summary", _unit = "week";
    private int _offset, _page, _version;

    public ReportWindow()
    {
        var w = Ui.Modal("Report", _body, 680);
        Title = w.Title;
        Width = 680;
        Height = Math.Min(820, SystemParameters.WorkArea.Height - 60);
        var content = w.Content;
        w.Content = null;
        Content = content;
        Background = Brushes.White;
        Foreground = Ui.Gray;
        FontFamily = w.FontFamily;
        Icon = w.Icon;
        WindowStartupLocation = WindowStartupLocation.CenterScreen;
        KeyDown += (_, e) => { if (e.Key == System.Windows.Input.Key.Escape) Close(); };
        _version = S.ReportVersion;
        S.Updated += OnUpdated;
        Closed += (_, _) => S.Updated -= OnUpdated;
        Render();
    }

    private void OnUpdated()
    {
        if (S.ReportVersion == _version) return;
        _version = S.ReportVersion;
        Render();
    }

    private Button Tab(string id, string label, string current, Action<string> set)
    {
        var accent = S.StageColor;
        var b = new Button
        {
            Content = label, Style = Ui.Res("Flat"), Padding = new Thickness(16, 8, 16, 8), FontSize = 14,
            Background = id == current ? Theme.Brush(accent) : Brushes.White, Foreground = id == current ? Brushes.White : Theme.Brush(Color.FromRgb(0x88, 0x88, 0x88)),
        };
        b.Click += (_, _) => set(id);
        return b;
    }

    private async void Render()
    {
        _body.Children.Clear();
        var tabs = new UniformGridRow(Tab("summary", "Summary", _tab, t => { _tab = t; Render(); }), Tab("detail", "Detail", _tab, t => { _tab = t; _page = 0; Render(); }));
        _body.Children.Add(tabs.Panel);
        if (_tab == "summary") await RenderSummary();
        else await RenderDetail();
    }

    // ---------- summary ----------
    private (DateTime From, DateTime To) Range()
    {
        var today = DateTime.Today;
        if (_unit == "week")
        {
            int start = S.Settings.WeekStart == "sunday" ? 0 : 1;
            var from = today.AddDays(-(((int)today.DayOfWeek - start + 7) % 7) + _offset * 7);
            return (from, from.AddDays(7));
        }
        if (_unit == "month")
        {
            var from = new DateTime(today.Year, today.Month, 1).AddMonths(_offset);
            return (from, from.AddMonths(1));
        }
        var y = new DateTime(today.Year + _offset, 1, 1);
        return (y, y.AddYears(1));
    }

    private static long Ms(DateTime d) => new DateTimeOffset(d).ToUnixTimeMilliseconds();

    private async Task RenderSummary()
    {
        var api = S.Api!;
        var (from, to) = Range();
        Summary summary;
        ChartData data;
        try
        {
            summary = await api.Summary(Format.Day(DateTime.Today));
            data = await api.Chart(Ms(from), Ms(to), _unit == "year" ? "month" : "day");
        }
        catch (Exception e) { _body.Children.Add(Ui.Text(e.Message, color: Brushes.Firebrick, top: 12)); return; }
        var accent = S.StageColor;

        _body.Children.Add(Ui.Text("Activity Summary", 18, bold: true, top: 16));
        var cards = new System.Windows.Controls.Primitives.UniformGrid { Columns = 3, Margin = new Thickness(0, 10, 0, 0) };
        foreach (var (v, l) in new[] { ((summary.FocusSeconds / 3600.0).ToString("0.0"), "hours focused"), (summary.DaysAccessed.ToString(), "days accessed"), (summary.DayStreak.ToString(), "day streak") })
        {
            cards.Children.Add(new Border
            {
                Background = Theme.Brush(Theme.WithAlpha(accent, 26)), CornerRadius = new CornerRadius(8), Padding = new Thickness(14), Margin = new Thickness(0, 0, 10, 0),
                Child = new StackPanel { HorizontalAlignment = HorizontalAlignment.Right, Children = { Ui.Text(v, 26, bold: true, color: Theme.Brush(accent)), Ui.Text(l, 12, color: Ui.Light) } },
            });
        }
        _body.Children.Add(cards);

        _body.Children.Add(Ui.Text("Focus Hours", 18, bold: true, top: 20));
        var units = Ui.Row(Tab("week", "Week", _unit, u => { _unit = u; _offset = 0; Render(); }), Tab("month", "Month", _unit, u => { _unit = u; _offset = 0; Render(); }), Tab("year", "Year", _unit, u => { _unit = u; _offset = 0; Render(); }));
        string title = _offset == 0 ? $"This {_unit}" : _unit switch
        {
            "week" => $"{from:d} – {to.AddDays(-1):d}",
            "month" => from.ToString("MMMM yyyy", CultureInfo.InvariantCulture),
            _ => from.Year.ToString(),
        };
        var prev = Ui.Button("‹", () => { _offset--; Render(); }, "LightButton", 0);
        var next = Ui.Button("›", () => { _offset++; Render(); }, "LightButton", 8);
        next.IsEnabled = _offset < 0;
        var nav = Ui.Row(prev, new TextBlock { Text = title, FontWeight = FontWeights.Bold, Margin = new Thickness(10, 0, 2, 0), VerticalAlignment = VerticalAlignment.Center }, next);
        var bar = new DockPanel { Margin = new Thickness(0, 10, 0, 0) };
        DockPanel.SetDock(nav, Dock.Right);
        bar.Children.Add(nav);
        bar.Children.Add(units);
        _body.Children.Add(bar);
        _body.Children.Add(Chart(data, from, to));

        var totals = new StackPanel { Margin = new Thickness(0, 12, 0, 0) };
        totals.Children.Add(TotalRow("PROJECT", "TIME(HH:MM)", null, header: true));
        if (data.Projects.Count == 0) totals.Children.Add(Ui.Text("No focus time in this period.", color: Ui.Light, top: 10));
        foreach (var p in data.Projects)
            totals.Children.Add(TotalRow(p.Name.Length > 0 ? p.Name : "No project", Format.Hhmm(p.Seconds), ColorOf(p.ProjectId?.ToString() ?? "0")));
        if (data.Projects.Count > 0) totals.Children.Add(TotalRow("Total", Format.Hhmm(data.TotalSeconds), null, bold: true));
        _body.Children.Add(totals);
    }

    private static Color ColorOf(string pid) => pid == "0" ? NoProject : Theme.Parse(S.Projects.FirstOrDefault(p => p.Id.ToString() == pid)?.Color, NoProject);

    private static DockPanel TotalRow(string left, string right, Color? dot, bool header = false, bool bold = false)
    {
        var d = new DockPanel { Margin = new Thickness(0, 6, 0, 6) };
        var r = Ui.Text(right, header ? 12 : 14, bold: header || bold, color: header ? Ui.Light : Ui.Gray);
        DockPanel.SetDock(r, Dock.Right);
        d.Children.Add(r);
        var l = Ui.Row();
        l.Margin = new Thickness(0);
        if (dot is Color c) l.Children.Add(new Ellipse { Width = 10, Height = 10, Fill = Theme.Brush(c), Margin = new Thickness(0, 0, 8, 0), VerticalAlignment = VerticalAlignment.Center });
        l.Children.Add(Ui.Text(left, header ? 12 : 14, bold: header || bold, color: header ? Ui.Light : Ui.Gray));
        d.Children.Add(l);
        return d;
    }

    private UIElement Chart(ChartData data, DateTime from, DateTime to)
    {
        var cols = new List<(string Key, string Label)>();
        if (_unit == "year")
            for (int m = 1; m <= 12; m++) cols.Add(($"{from.Year}-{m:00}", CultureInfo.InvariantCulture.DateTimeFormat.GetAbbreviatedMonthName(m)));
        else
            for (var d = from; d < to; d = d.AddDays(1))
                cols.Add((Format.Day(d), _unit == "week" ? $"{d:ddd}\n{d.Day}" : (d.Day % 2 == 1 ? d.Day.ToString() : "")));

        const double W = 620, H = 220, L = 30, B = 34, T = 10;
        var canvas = new Canvas { Width = W, Height = H, Margin = new Thickness(0, 12, 0, 0) };
        double maxH = Math.Max(1, cols.Max(c => data.Buckets.TryGetValue(c.Key, out var b) ? b.Seconds / 3600.0 : 0));
        int top = (int)Math.Ceiling(maxH);
        double Y(double h) => T + (H - T - B) * (1 - h / top);
        for (int i = 0; i <= top; i++)
        {
            canvas.Children.Add(new Line { X1 = L, X2 = W, Y1 = Y(i), Y2 = Y(i), Stroke = Ui.Line, StrokeThickness = 1 });
            var t = Ui.Text(i.ToString(), 11, color: Ui.Light);
            Canvas.SetLeft(t, L - 18); Canvas.SetTop(t, Y(i) - 8);
            canvas.Children.Add(t);
        }
        double bw = (W - L) / cols.Count;
        for (int i = 0; i < cols.Count; i++)
        {
            double x = L + i * bw + bw * 0.18, acc = 0;
            if (data.Buckets.TryGetValue(cols[i].Key, out var b))
            {
                foreach (var (pid, sec) in b.ByProject)
                {
                    double h0 = acc;
                    acc += sec / 3600.0;
                    var r = new Rectangle { Width = bw * 0.64, Height = Math.Max(0, Y(h0) - Y(acc)), Fill = Theme.Brush(ColorOf(pid)), RadiusX = 2, RadiusY = 2, ToolTip = $"{cols[i].Label.Replace('\n', ' ')}: {Format.Hhmm(sec)}" };
                    Canvas.SetLeft(r, x); Canvas.SetTop(r, Y(acc));
                    canvas.Children.Add(r);
                }
            }
            var label = Ui.Text(cols[i].Label, 11, color: Ui.Light);
            label.TextAlignment = TextAlignment.Center;
            label.Width = bw;
            Canvas.SetLeft(label, L + i * bw); Canvas.SetTop(label, H - B + 4);
            canvas.Children.Add(label);
        }
        return new Viewbox { Child = canvas, Stretch = Stretch.Uniform, StretchDirection = StretchDirection.DownOnly };
    }

    // ---------- detail ----------
    private const int Page = 30;

    private async Task RenderDetail()
    {
        var api = S.Api!;
        SessionPage page;
        try { page = await api.Sessions(Page, _page * Page); }
        catch (Exception e) { _body.Children.Add(Ui.Text(e.Message, color: Brushes.Firebrick, top: 12)); return; }

        var tools = new DockPanel { Margin = new Thickness(0, 16, 0, 8) };
        var buttons = Ui.Row(Ui.Button("+ Insert", () => EditSession(null), "LightButton"), Ui.Button("Download CSV", ExportCsv, "LightButton"));
        DockPanel.SetDock(buttons, Dock.Right);
        tools.Children.Add(buttons);
        tools.Children.Add(Ui.Text("Focus Time Detail", 18, bold: true));
        _body.Children.Add(tools);

        var grid = new Grid();
        foreach (var w in new[] { 1.2, 2.2, 0.8, 1.0 }) grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(w, GridUnitType.Star) });
        void Cell(UIElement e, int row, int col) { Grid.SetRow(e, row); Grid.SetColumn(e, col); grid.Children.Add(e); }
        grid.RowDefinitions.Add(new RowDefinition());
        string[] heads = ["DATE", "PROJECT / TASK", "MINUTES", ""];
        for (int c = 0; c < 4; c++) Cell(Ui.Text(heads[c], 12, bold: true, color: Ui.Light), 0, c);
        int r = 1;
        foreach (var s in page.Items)
        {
            grid.RowDefinitions.Add(new RowDefinition());
            var at = DateTimeOffset.FromUnixTimeMilliseconds(s.StartedAt).LocalDateTime;
            Cell(new StackPanel { Margin = new Thickness(0, 6, 0, 6), Children = { Ui.Text(at.ToString("d"), 13), Ui.Text(at.ToString("t"), 11, color: Ui.Light) } }, r, 0);
            var what = new StackPanel { Margin = new Thickness(0, 6, 8, 6) };
            if (s.ProjectName.Length > 0) what.Children.Add(Ui.Text(s.ProjectName, 11, bold: true, color: Ui.Light));
            what.Children.Add(Ui.Text((s.TaskTitle.Length > 0 ? s.TaskTitle : "—") + (s.Manual ? "  (manual)" : ""), 13));
            Cell(what, r, 1);
            Cell(Ui.Text(Math.Round(s.Seconds / 60.0).ToString(), 13, top: 6), r, 2);
            var session = s;
            Cell(Ui.Row(Ui.Button("Edit", () => EditSession(session), "TextButton", 0), Ui.Button("Delete", async () =>
            {
                if (MessageBox.Show(this, "Delete this record?", "Pomofocus", MessageBoxButton.OKCancel) != MessageBoxResult.OK) return;
                await S.Run(a => a.DeleteSession(session.Id));
                Render();
            }, "TextButton", 0)), r, 3);
            r++;
        }
        _body.Children.Add(grid);
        if (page.Items.Count == 0) _body.Children.Add(Ui.Text("No focus time recorded yet.", color: Ui.Light, top: 10));
        if (page.Total > Page)
        {
            var older = Ui.Button("Older ›", () => { _page++; Render(); }, "LightButton");
            older.IsEnabled = (_page + 1) * Page < page.Total;
            var newer = Ui.Button("‹ Newer", () => { _page--; Render(); }, "LightButton", 0);
            newer.IsEnabled = _page > 0;
            var pager = Ui.Row(newer, Ui.Text($"  {_page + 1} / {(page.Total + Page - 1) / Page}  "), older);
            pager.HorizontalAlignment = HorizontalAlignment.Center;
            _body.Children.Add(pager);
        }
    }

    private void EditSession(Session? s)
    {
        var at = s == null ? DateTime.Now.AddMinutes(-25) : DateTimeOffset.FromUnixTimeMilliseconds(s.StartedAt).LocalDateTime;
        var date = new DatePicker { SelectedDate = at.Date, Width = 140 };
        var time = Ui.Field(at.ToString("HH:mm"), 70);
        var minutes = Ui.Field(s == null ? "25" : Math.Max(1, Math.Round(s.Seconds / 60.0)).ToString(), 70);
        var task = Ui.Field(s?.TaskTitle ?? "", 300);
        var projects = new List<(long, string)> { (0, "No project") };
        projects.AddRange(S.Projects.Select(p => (p.Id, p.Name)));
        long projectId = s?.ProjectId ?? 0;
        var project = Ui.Choice(projects, projectId, v => projectId = v, 200);
        Window? w = null;
        async void Save()
        {
            if (date.SelectedDate is not DateTime d || !TimeSpan.TryParse(time.Text, out var tod) || !int.TryParse(minutes.Text, out var min) || min < 1)
            {
                MessageBox.Show(w!, "Check the date, time (HH:mm) and minutes.");
                return;
            }
            var body = new { startedAt = Ms(d.Date + tod), minutes = min, taskTitle = task.Text.Trim(), projectId = projectId == 0 ? (long?)null : projectId };
            await S.Run(async a => { if (s == null) await a.AddSession(body); else await a.UpdateSession(s.Id, body); });
            w!.Close();
            Render();
        }
        w = Ui.Modal(s == null ? "Insert Focus Time" : "Edit Focus Time",
            new StackPanel { Children = { Ui.Text("Date and time", bold: true), Ui.Row(date, new Border { Width = 8 }, time),
                Ui.Text("Minutes", bold: true, top: 8), Ui.Row(minutes), Ui.Text("Project", bold: true, top: 8), Ui.Row(project),
                Ui.Text("Task", bold: true, top: 8), Ui.Row(task) } },
            420, Ui.Footer(Ui.Button("Cancel", () => w!.Close(), "TextButton"), Ui.Button("Save", Save)), this);
        w.ShowDialog();
    }

    private async void ExportCsv()
    {
        var today = DateTime.Today;
        var from = new DatePicker { SelectedDate = new DateTime(today.Year, today.Month, 1), Width = 140 };
        var to = new DatePicker { SelectedDate = today, Width = 140 };
        string delimiter = ",";
        var delim = Ui.Choice([(",", "Comma"), (";", "Semicolon"), ("tab", "Tab")], ",", v => delimiter = v, 140);
        bool go = false;
        Window? w = null;
        w = Ui.Modal("Download Report",
            new StackPanel { Children = { Ui.Text("From / To", bold: true), Ui.Row(from, new Border { Width = 8 }, to), Ui.Text("Delimiter", bold: true, top: 8), Ui.Row(delim) } },
            380, Ui.Footer(Ui.Button("Cancel", () => w!.Close(), "TextButton"), Ui.Button("Download", () => { go = true; w!.Close(); })), this);
        w.ShowDialog();
        if (!go || from.SelectedDate is not DateTime f || to.SelectedDate is not DateTime t) return;
        var save = new Microsoft.Win32.SaveFileDialog { FileName = "pomofocus-report.csv", Filter = "CSV|*.csv" };
        if (save.ShowDialog(this) != true) return;
        await S.Run(async a => await System.IO.File.WriteAllTextAsync(save.FileName, await a.Csv(Ms(f), Ms(t.AddDays(1)), delimiter), new System.Text.UTF8Encoding(true)));
    }

    private sealed class UniformGridRow
    {
        public readonly System.Windows.Controls.Primitives.UniformGrid Panel = new() { Rows = 1 };
        public UniformGridRow(params UIElement[] items) { foreach (var i in items) Panel.Children.Add(i); }
    }
}
