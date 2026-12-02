using System.Text.Json;

namespace MapViewer.Shell;

internal sealed class ShellSettings
{
    public const int RecentLimit = 5;
    private static readonly string ConfigPath = Path.Combine(
        Environment.GetEnvironmentVariable("APPDATA") ?? Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
        "MapViewer", "shell.json");
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web) { WriteIndented = true };

    public string WorldPath { get; set; } = "";
    public string LiveUrl { get; set; } = "";
    public string Token { get; set; } = "";
    /// <summary>true = 尝试内嵌 WebView2；false（默认）= 直接用本机 Chromium 起独立应用窗口。</summary>
    public bool Embedded { get; set; }
    public List<string> Recent { get; set; } = [];
    public WindowSettings Window { get; set; } = new();

    public string NavigationUrl(string indexUrl)
    {
        if (LiveUrl.Length == 0)
            return indexUrl;
        string url = indexUrl + "?live=" + Uri.EscapeDataString(LiveUrl);
        return Token.Length == 0 ? url : url + "&token=" + Uri.EscapeDataString(Token);
    }

    public static ShellSettings Load(out string? error)
    {
        error = null;
        try
        {
            if (!File.Exists(ConfigPath))
                return new();

            var settings = JsonSerializer.Deserialize<ShellSettings>(File.ReadAllText(ConfigPath), JsonOptions) ?? new();
            settings.WorldPath ??= "";
            settings.LiveUrl ??= "";
            settings.Token ??= "";
            settings.Window ??= new();
            settings.Recent = (settings.Recent ?? []).Where(p => !string.IsNullOrWhiteSpace(p))
                .Distinct(StringComparer.OrdinalIgnoreCase).Take(RecentLimit).ToList();
            return settings;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException)
        {
            error = "读取配置失败，已使用默认设置";
            return new();
        }
    }

    public string? TrySave()
    {
        string temporary = ConfigPath + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            // 先写同目录临时文件，完整写入后替换，避免留下半份配置。
            Directory.CreateDirectory(Path.GetDirectoryName(ConfigPath)!);
            File.WriteAllText(temporary, JsonSerializer.Serialize(this, JsonOptions));
            File.Move(temporary, ConfigPath, overwrite: true);
            return null;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            try { File.Delete(temporary); }
            catch (Exception cleanup) when (cleanup is IOException or UnauthorizedAccessException) { }
            return "无法保存配置";
        }
    }
}

internal sealed class WindowSettings
{
    public int? X { get; set; }
    public int? Y { get; set; }
    public int W { get; set; } = 1440;
    public int H { get; set; } = 900;
    public bool Maximized { get; set; }
}
