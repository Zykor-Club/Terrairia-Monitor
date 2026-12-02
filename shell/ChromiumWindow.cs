using System.Diagnostics;

namespace MapViewer.Shell;

/// <summary>
/// 用本机已安装的 Chromium 内核浏览器（Chrome / Edge / Playwright 自带）以 --app 模式打开前端，
/// 得到无标签栏、无地址栏的独立窗口。这样即使系统 WebView2 运行时损坏也能获得接近内嵌的体验，
/// 且不需要下载或安装任何组件。
/// </summary>
internal sealed class ChromiumWindow : IDisposable
{
    private readonly Process process;

    private ChromiumWindow(Process process) => this.process = process;

    public event EventHandler? Exited;

    public static string? FindExecutable()
    {
        foreach (string candidate in Candidates())
        {
            try
            {
                if (File.Exists(candidate))
                    return candidate;
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                // 探测失败就当这个候选不存在。
            }
        }
        return null;
    }

    public static ChromiumWindow? TryStart(string url, Size size, string profileDirectory)
    {
        Diag("start url=" + url + " local=" + (Environment.GetEnvironmentVariable("LOCALAPPDATA") ?? "<null>") + " profile=" + profileDirectory);

        if (FindExecutable() is not { } executable)
        {
            Diag("no chromium executable found");
            return null;
        }
        Diag("exe=" + executable);

        // 部分环境（受限令牌、安全软件）不允许写 %LOCALAPPDATA%，逐级退到临时目录与程序目录。
        string? working = null;
        foreach (string candidate in new[]
        {
            profileDirectory,
            Path.Combine(Path.GetTempPath(), "MapViewer-chromium"),
            Path.Combine(AppContext.BaseDirectory, "data", "chromium-profile"),
        })
        {
            try
            {
                Directory.CreateDirectory(candidate);
                working = candidate;
                break;
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                Diag("profile dir failed (" + candidate + "): " + ex.GetType().Name);
            }
        }
        if (working is null)
            return null;
        profileDirectory = working;

        // --app 让 Chromium 以「应用窗口」运行：没有标签栏与地址栏，标题与图标取自页面。
        var startInfo = new ProcessStartInfo(executable)
        {
            UseShellExecute = false,
            WorkingDirectory = Path.GetDirectoryName(executable)!,
            Arguments = string.Join(' ',
                $"--app={url}",
                $"--user-data-dir={Quote(profileDirectory)}",
                $"--window-size={(int)size.Width},{(int)size.Height}",
                "--no-first-run",
                "--no-default-browser-check",
                "--disable-sync",
                "--disable-extensions",
                "--disable-features=Translate,MediaRouter",
                "--disable-background-networking",
                // 本机开着系统代理（127.0.0.1:7890），页面全在回环上，绕开代理否则白屏。
                "--no-proxy-server",
                "--proxy-bypass-list=*"),
        };

        try
        {
            if (Process.Start(startInfo) is not { } process)
                return null;
            var window = new ChromiumWindow(process);
            process.EnableRaisingEvents = true;
            process.Exited += (_, _) => window.Exited?.Invoke(window, EventArgs.Empty);
            return window;
        }
        catch (Exception ex)
        {
            Diag("start failed: " + ex);
            return null;
        }
    }

    public void Dispose()
    {
        try
        {
            if (!process.HasExited)
                process.Kill(entireProcessTree: true);
        }
        catch (Exception ex) when (ex is InvalidOperationException or System.ComponentModel.Win32Exception or NotSupportedException)
        {
            // 窗口已自行退出。
        }
        process.Dispose();
    }

    private static IEnumerable<string> Candidates()
    {
        if (Environment.GetEnvironmentVariable("MAPVIEWER_CHROMIUM") is { Length: > 0 } custom)
            yield return custom;

        string local = Environment.GetEnvironmentVariable("LOCALAPPDATA") ?? "";
        string programFiles = Environment.GetEnvironmentVariable("ProgramFiles") ?? @"C:\Program Files";
        string programFilesX86 = Environment.GetEnvironmentVariable("ProgramFiles(x86)") ?? @"C:\Program Files (x86)";

        // Playwright 自带的 Chromium：体积固定、不受系统浏览器升级影响。
        string playwright = Path.Combine(local, "ms-playwright");
        if (Directory.Exists(playwright))
        {
            IEnumerable<string> builds;
            try
            {
                builds = Directory.GetDirectories(playwright, "chromium-*").OrderDescending();
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                builds = [];
            }
            foreach (string build in builds)
            {
                yield return Path.Combine(build, "chrome-win64", "chrome.exe");
                yield return Path.Combine(build, "chrome-win", "chrome.exe");
            }
        }

        yield return Path.Combine(programFiles, "Google", "Chrome", "Application", "chrome.exe");
        yield return Path.Combine(programFilesX86, "Google", "Chrome", "Application", "chrome.exe");
        yield return Path.Combine(programFilesX86, "Microsoft", "Edge", "Application", "msedge.exe");
        yield return Path.Combine(programFiles, "Microsoft", "Edge", "Application", "msedge.exe");
    }

    private static void Diag(string message)
    {
        try
        {
            string path = Path.Combine(AppContext.BaseDirectory, "chromium-attempt.log");
            File.AppendAllText(path, DateTime.Now.ToString("HH:mm:ss.fff") + " " + message + Environment.NewLine);
        }
        catch
        {
        }
    }

    private static string Quote(string value) => value.Contains(' ') ? $"\"{value}\"" : value;
}