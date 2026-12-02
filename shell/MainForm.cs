using System.ComponentModel;
using System.Diagnostics;
using System.Reflection;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace MapViewer.Shell;

internal sealed class MainForm : Form
{
    private const string AppTitle = "MapViewer — 泰拉瑞亚地图";
    private const string HostName = "mapviewer.local";
    private const string PageUrl = "https://" + HostName + "/index.html";
    private static readonly string LocalDataDirectory = Path.Combine(
        Environment.GetEnvironmentVariable("LOCALAPPDATA") ?? Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "MapViewer");
    private readonly WebView2 webView = new() { Dock = DockStyle.Fill };
    private readonly ToolStripMenuItem recentMenu = new("最近打开");
    private readonly ToolStripMenuItem viewMenu = new("视图");
    private readonly ShellSettings settings;
    private CoreWebView2Environment? environment;
    private LocalContent? localContent;
    private FallbackServer? fallbackServer;
    private ChromiumWindow? appWindow;
    private Label? fallbackNotice;
    private bool mapped;
    private bool closing;
    private bool maximized;

    public MainForm()
    {
        settings = ShellSettings.Load(out var configError);
        Text = AppTitle;
        MinimumSize = new Size(1000, 640);
        Size = new Size(1440, 900);
        StartPosition = FormStartPosition.CenterScreen;
        RestoreWindow();

        var menu = CreateMenu();
        Controls.Add(webView);
        Controls.Add(menu);
        MainMenuStrip = menu;
        RefreshRecentMenu();
        if (configError is not null)
            Log(configError);
        Shown += InitializeAsync;
    }

    private MenuStrip CreateMenu()
    {
        var file = new ToolStripMenuItem("文件");
        file.DropDownItems.AddRange([
            MenuItem("打开世界文件…", () => OpenWorld(), Keys.Control | Keys.O),
            recentMenu,
            new ToolStripSeparator(),
            MenuItem("退出", Close),
        ]);
        var connection = new ToolStripMenuItem("连接");
        connection.DropDownItems.AddRange([
            MenuItem("连接插件服务器…", Connect),
            MenuItem("断开（离线）", Disconnect),
        ]);
        viewMenu.DropDownItems.AddRange([
            MenuItem("重新加载", () => webView.CoreWebView2?.Reload(), Keys.F5),
            MenuItem("开发者工具", () => webView.CoreWebView2?.OpenDevToolsWindow(), Keys.F12),
        ]);
        var help = new ToolStripMenuItem("帮助");
        help.DropDownItems.Add(MenuItem("关于", ShowAbout));

        var menu = new MenuStrip { Dock = DockStyle.Top };
        menu.Items.AddRange([file, connection, viewMenu, help]);
        return menu;
    }

    private static ToolStripMenuItem MenuItem(string text, Action action, Keys shortcut = Keys.None)
    {
        var item = new ToolStripMenuItem(text) { ShortcutKeys = shortcut };
        item.Click += (_, _) => action();
        return item;
    }

    private async void InitializeAsync(object? sender, EventArgs args)
    {
        Shown -= InitializeAsync;
        try
        {
            localContent = new LocalContent(FindClientDirectory(), HostName);
        }
        catch (DirectoryNotFoundException ex)
        {
            MessageBox.Show(this, ex.Message, AppTitle, MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
            return;
        }

        if (!settings.Embedded)
        {
            // 默认走独立窗口：不依赖 WebView2 运行时，页面渲染与内嵌模式完全一致。
            EnableFallback(new NotSupportedException("配置要求使用独立窗口模式"));
            MainMenuStrip!.Enabled = true;
            if (settings.LiveUrl.Length != 0 || settings.WorldPath.Length != 0)
                Navigate();
            else if (!OpenWorld())
                Close();
            return;
        }

        try
        {
            MainMenuStrip!.Enabled = false;
            string dataDirectory = Path.Combine(LocalDataDirectory, "WebView2");
            environment = await CoreWebView2Environment.CreateAsync(userDataFolder: dataDirectory);
            if (closing)
                return;
            await webView.EnsureCoreWebView2Async(environment);
            if (closing)
                return;

            var core = webView.CoreWebView2;
            core.AddWebResourceRequestedFilter("https://" + HostName + "/*", CoreWebView2WebResourceContext.All,
                CoreWebView2WebResourceRequestSourceKinds.Document);
            core.WebResourceRequested += ServeLocalAsync;
            core.NavigationStarting += (_, e) =>
            {
                if (!Uri.TryCreate(e.Uri, UriKind.Absolute, out var uri) ||
                    uri.Scheme != Uri.UriSchemeHttps || uri.Host != HostName || !uri.IsDefaultPort)
                    e.Cancel = true;
            };
            core.NewWindowRequested += (_, e) => e.Handled = true;
            webView.NavigationCompleted += (_, e) =>
            {
                if (!e.IsSuccess && e.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
                    Log($"导航失败，错误为 {e.WebErrorStatus}");
            };
        }
        catch (Exception ex)
        {
            if (closing)
                return;
            EnableFallback(ex);
        }

        MainMenuStrip!.Enabled = true;
        if (settings.LiveUrl.Length != 0 || settings.WorldPath.Length != 0)
            Navigate();
        else if (!OpenWorld())
            Close();
    }

    private void EnableFallback(Exception error)
    {
        try
        {
            Directory.CreateDirectory(LocalDataDirectory);
            File.WriteAllText(Path.Combine(LocalDataDirectory, "shell-error.log"), error.ToString());
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            Trace.WriteLine(ex);
        }

        viewMenu.Enabled = false;
        webView.Visible = false;
        fallbackNotice = new Label
        {
            Dock = DockStyle.Fill,
            TextAlign = ContentAlignment.MiddleCenter,
            Padding = new Padding(36),
            Text = "当前系统无法加载内嵌浏览器，正在准备系统浏览器模式。",
        };
        Controls.Add(fallbackNotice);
        Controls.SetChildIndex(fallbackNotice, Controls.GetChildIndex(webView));
    }

    private async void ServeLocalAsync(object? sender, CoreWebView2WebResourceRequestedEventArgs e)
    {
        if (mapped || localContent is null || environment is not { } currentEnvironment)
            return;

        var request = localContent.Resolve(e.Request.Uri, settings.WorldPath);
        if (request.Path is null)
        {
            e.Response = currentEnvironment.CreateWebResourceResponse(null, 404, "Not Found", "Cache-Control: no-store");
            return;
        }

        var deferral = e.GetDeferral();
        try
        {
            // 内存流由响应持有，读完后不会占用世界存档的文件句柄。
            byte[] bytes = await File.ReadAllBytesAsync(request.Path);
            if (!closing)
                e.Response = currentEnvironment.CreateWebResourceResponse(new MemoryStream(bytes, writable: false), 200, "OK",
                    $"Content-Type: {request.ContentType}\r\nContent-Length: {bytes.Length}\r\nCache-Control: no-store");
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException)
        {
            if (!closing)
            {
                bool missing = ex is FileNotFoundException or DirectoryNotFoundException;
                e.Response = currentEnvironment.CreateWebResourceResponse(null, missing ? 404 : 503,
                    missing ? "Not Found" : "Service Unavailable", "Cache-Control: no-store");
                if (request.IsWorld)
                    Log(missing ? "世界文件不存在，请重新选择" : "暂时无法读取世界文件");
            }
        }
        finally
        {
            deferral.Complete();
        }
    }

    private static string FindClientDirectory()
    {
        // 发布目录优先。开发态沿 exe 的父目录寻找 MapViewer/client。
        var directory = new DirectoryInfo(AppContext.BaseDirectory);
        string packaged = Path.Combine(directory.FullName, "client");
        if (File.Exists(Path.Combine(packaged, "index.html")))
            return packaged;

        for (DirectoryInfo? parent = directory.Parent; parent is not null; parent = parent.Parent)
        {
            if (!parent.Name.Equals("MapViewer", StringComparison.OrdinalIgnoreCase))
                continue;
            string client = Path.Combine(parent.FullName, "client");
            if (File.Exists(Path.Combine(client, "index.html")))
                return client;
        }

        throw new DirectoryNotFoundException("找不到前端资源 client\\index.html。请保留发布目录中的 client 文件夹。");
    }

    private bool OpenWorld()
    {
        using var picker = new OpenFileDialog
        {
            Title = "选择要打开的世界文件",
            Filter = "泰拉瑞亚世界 (*.wld)|*.wld|所有文件 (*.*)|*.*",
            CheckFileExists = true,
            RestoreDirectory = true,
        };
        string defaultDirectory = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments),
            "My Games", "Terraria", "Worlds");
        string? lastDirectory = Path.GetDirectoryName(settings.WorldPath);
        if (Directory.Exists(lastDirectory))
            picker.InitialDirectory = lastDirectory;
        else if (Directory.Exists(defaultDirectory))
            picker.InitialDirectory = defaultDirectory;

        if (picker.ShowDialog(this) != DialogResult.OK)
            return false;
        SelectWorld(picker.FileName);
        return true;
    }

    private void SelectWorld(string path)
    {
        if (!File.Exists(path))
        {
            MessageBox.Show(this, "找不到这份世界文件，请重新选择。", AppTitle,
                MessageBoxButtons.OK, MessageBoxIcon.Warning);
            return;
        }

        settings.WorldPath = path;
        settings.LiveUrl = "";
        settings.Recent.RemoveAll(p => StringComparer.OrdinalIgnoreCase.Equals(p, path));
        settings.Recent.Insert(0, path);
        settings.Recent = settings.Recent.Take(ShellSettings.RecentLimit).ToList();
        RefreshRecentMenu();
        SaveSettings();
        Navigate();
    }

    private void RefreshRecentMenu()
    {
        while (recentMenu.DropDownItems.Count > 0)
            recentMenu.DropDownItems[0].Dispose();
        foreach (string path in settings.Recent)
        {
            var item = MenuItem(Path.GetFileName(path).Replace("&", "&&"), () => SelectWorld(path));
            item.ToolTipText = path;
            recentMenu.DropDownItems.Add(item);
        }
        recentMenu.Enabled = recentMenu.DropDownItems.Count != 0;
    }

    private void Connect()
    {
        using var dialog = new ConnectionDialog(settings.LiveUrl, settings.Token);
        if (dialog.ShowDialog(this) != DialogResult.OK)
            return;
        settings.LiveUrl = dialog.ServerUrl;
        settings.Token = dialog.Token;
        SaveSettings();
        Navigate();
    }

    private void Disconnect()
    {
        settings.LiveUrl = "";
        if (settings.WorldPath.Length == 0 && OpenWorld())
            return;
        SaveSettings();
        Navigate();
    }

    private void Navigate()
    {
        if (localContent is null)
            return;
        if (fallbackNotice is not null)
        {
            NavigateInBrowser(localContent, fallbackNotice);
            return;
        }
        if (webView.CoreWebView2 is not { } core)
            return;

        bool live = settings.LiveUrl.Length != 0;
        if (live != mapped)
        {
            // WebView2 的主机映射会绕过 WebResourceRequested。离线需要拦截同源世界请求，
            // 因此清除映射并由同一个处理器提供前端资源。实时模式交回 WebView2 映射。
            if (live)
                core.SetVirtualHostNameToFolderMapping(HostName, localContent.ClientDirectory, CoreWebView2HostResourceAccessKind.Allow);
            else
                core.ClearVirtualHostNameToFolderMapping(HostName);
            mapped = live;
        }
        Text = AppTitle;
        core.Navigate(settings.NavigationUrl(PageUrl));
    }

    private void NavigateInBrowser(LocalContent content, Label notice)
    {
        try
        {
            fallbackServer ??= FallbackServer.Start(content, settings.WorldPath);
            fallbackServer.SetWorldPath(settings.WorldPath);
            string url = settings.NavigationUrl(fallbackServer.BaseUrl + "index.html");
            Text = AppTitle;

            // 优先用本机 Chromium 起独立应用窗口（无标签栏、无地址栏）；找不到内核才退回默认浏览器。
            appWindow?.Dispose();
            appWindow = ChromiumWindow.TryStart(url, new Size(1440, 900), Path.Combine(LocalDataDirectory, "chromium-profile"));
            if (appWindow is not null)
            {
                appWindow.Exited += OnAppWindowExited;
                notice.Text = "当前系统无法加载内嵌浏览器（WebView2 运行时损坏），已改用独立窗口打开。\n" +
                    "可从此窗口切换世界或服务器；关闭独立窗口本程序也会退出。";
                return;
            }

            using var browser = Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
            notice.Text = "当前系统无法加载内嵌浏览器（WebView2 初始化失败），已在默认浏览器中打开。\n" +
                "可从此窗口切换世界或服务器。修复 WebView2 运行时后重启本程序即可恢复内嵌模式。";
        }
        catch (Exception ex) when (ex is Win32Exception or System.Net.Sockets.SocketException or InvalidOperationException)
        {
            Log("系统浏览器模式启动失败");
            notice.Text = $"当前系统无法加载内嵌浏览器。系统浏览器模式启动失败。\n{ex.Message}";
        }
    }

    private void OnAppWindowExited(object? sender, EventArgs e)
    {
        if (closing || IsDisposed)
            return;
        try
        {
            BeginInvoke(Close);
        }
        catch (InvalidOperationException)
        {
            // 句柄已销毁，窗口正在关闭。
        }
    }

    private void ShowAbout()
    {
        var version = Assembly.GetExecutingAssembly().GetName().Version?.ToString(3) ?? "未知";
        var runtime = environment?.BrowserVersionString ?? "未初始化";
        MessageBox.Show(this, $"MapViewer {version}\n泰拉瑞亚地图查看器\n\nWebView2 运行时：{runtime}",
            "关于 MapViewer", MessageBoxButtons.OK, MessageBoxIcon.Information);
    }

    private void RestoreWindow()
    {
        var saved = settings.Window;
        Size = new Size(Math.Max(MinimumSize.Width, saved.W), Math.Max(MinimumSize.Height, saved.H));
        if (saved.X is int x && saved.Y is int y && Screen.AllScreens.Any(screen =>
        {
            Rectangle area = screen.WorkingArea;
            return x >= area.Left && x <= area.Right - 96 && y >= area.Top && y <= area.Bottom - 32;
        }))
        {
            StartPosition = FormStartPosition.Manual;
            Location = new Point(x, y);
        }
        maximized = saved.Maximized;
        if (maximized)
            WindowState = FormWindowState.Maximized;
    }

    protected override void OnResize(EventArgs e)
    {
        base.OnResize(e);
        if (WindowState != FormWindowState.Minimized)
            maximized = WindowState == FormWindowState.Maximized;
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        base.OnFormClosing(e);
        if (e.Cancel)
            return;

        closing = true;
        appWindow?.Dispose();
        fallbackServer?.Stop();
        SaveSettings();
    }

    private void SaveSettings()
    {
        Rectangle normal = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
        if (normal.Width > 0 && normal.Height > 0)
            settings.Window = new WindowSettings { X = normal.X, Y = normal.Y, W = normal.Width, H = normal.Height, Maximized = maximized };
        if (settings.TrySave() is { } error)
            Log(error);
    }

    private void Log(string message) => Text = $"{AppTitle} — {message}";
}
