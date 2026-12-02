namespace MapViewer.Shell;

internal sealed class LocalContent(string clientDirectory, string hostName)
{
    public string ClientDirectory { get; } = clientDirectory;

    public (string? Path, string? ContentType, bool IsWorld) Resolve(string requestUrl, string worldPath)
    {
        if (!Uri.TryCreate(requestUrl, UriKind.Absolute, out var uri) ||
            uri.Scheme != Uri.UriSchemeHttps || uri.Host != hostName || !uri.IsDefaultPort)
            return default;

        // 使用原始请求目标，以便在 Uri 归一化前识别路径穿越。
        int authority = requestUrl.IndexOf("://", StringComparison.Ordinal) + 3;
        int target = requestUrl.IndexOfAny(['/', '?', '#', '\\'], authority);
        if (target == -1 || requestUrl[target] is '?' or '#')
            return ResolvePath("/", worldPath);
        return ResolvePath(requestUrl[target..], worldPath);
    }

    public (string? Path, string? ContentType, bool IsWorld) ResolvePath(string requestTarget, string worldPath)
    {
        if (!requestTarget.StartsWith('/') || requestTarget.Contains('#'))
            return default;
        int query = requestTarget.IndexOf('?');
        string path = query == -1 ? requestTarget : requestTarget[..query];
        string relative = Uri.UnescapeDataString(path[1..]);

        // 静态响应限于前端目录，拦下编码路径穿越、Windows 分隔符和数据流。
        if (relative.IndexOfAny(['\\', ':', '\0']) >= 0 || relative.Any(char.IsControl) ||
            (relative.Length != 0 && relative.Split('/').Any(part => part.TrimEnd(' ', '.').Length == 0)))
            return default;

        if (relative == "world.wld")
            return (worldPath.Length == 0 ? null : worldPath, "application/octet-stream", true);

        if (relative.Length == 0)
            relative = "index.html";
        if (relative != "index.html" && !relative.StartsWith("src/", StringComparison.Ordinal) &&
            !relative.StartsWith("assets/", StringComparison.Ordinal))
            return default;

        var contentType = Path.GetExtension(relative).ToLowerInvariant() switch
        {
            ".html" => "text/html; charset=utf-8",
            ".js" or ".mjs" => "text/javascript; charset=utf-8",
            ".css" => "text/css; charset=utf-8",
            ".png" => "image/png",
            _ => null,
        };
        return contentType is null ? default : (Path.Combine(ClientDirectory, relative), contentType, false);
    }
}
