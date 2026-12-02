using System.Net;
using System.Net.Sockets;
using System.Text;

namespace MapViewer.Shell;

internal sealed class FallbackServer : IDisposable
{
    private const int WorkerCount = 12;
    private const int MaxHeaderSize = 8192;
    private static readonly TimeSpan RequestTimeout = TimeSpan.FromSeconds(15);
    private readonly TcpListener listener = new(IPAddress.Loopback, 0);
    private readonly CancellationTokenSource shutdown = new();
    private readonly LocalContent content;
    private readonly string authority;
    private readonly Task workers;
    private string worldPath;
    private int stopped;

    private FallbackServer(LocalContent content, string worldPath)
    {
        this.content = content;
        this.worldPath = worldPath;
        try
        {
            // 由操作系统直接分配空闲端口，避免先探测端口再绑定的竞争。
            listener.ExclusiveAddressUse = true;
            listener.Start(backlog: 32);
        }
        catch
        {
            listener.Stop();
            shutdown.Dispose();
            throw;
        }

        authority = $"127.0.0.1:{((IPEndPoint)listener.LocalEndpoint).Port}";
        BaseUrl = "http://" + authority + "/";
        var token = shutdown.Token;
        workers = Task.Run(() => Task.WhenAll(Enumerable.Range(0, WorkerCount).Select(_ => ListenAsync(token))));
    }

    public string BaseUrl { get; }

    public static FallbackServer Start(LocalContent content, string worldPath) => new(content, worldPath);

    public void SetWorldPath(string path) => Volatile.Write(ref worldPath, path);

    public void Stop()
    {
        if (Interlocked.Exchange(ref stopped, 1) != 0)
            return;

        shutdown.Cancel();
        listener.Stop();
        // 待工作线程退出后再释放取消源，避免请求正在创建关联令牌。
        _ = DisposeCancellationAsync();
    }

    public void Dispose() => Stop();

    private async Task DisposeCancellationAsync()
    {
        try { await workers.ConfigureAwait(false); }
        finally { shutdown.Dispose(); }
    }

    private async Task ListenAsync(CancellationToken stopToken)
    {
        while (!stopToken.IsCancellationRequested)
        {
            try
            {
                using TcpClient client = await listener.AcceptTcpClientAsync(stopToken).ConfigureAwait(false);
                using var request = CancellationTokenSource.CreateLinkedTokenSource(stopToken);
                request.CancelAfter(RequestTimeout);
                await ServeAsync(client.GetStream(), request.Token).ConfigureAwait(false);
            }
            catch (Exception ex) when (ex is OperationCanceledException or ObjectDisposedException or IOException or SocketException)
            {
                // 请求超时、浏览器断开、监听停止都只结束当前连接。
            }
            catch (InvalidOperationException) when (stopToken.IsCancellationRequested)
            {
                // 停止监听可能与进入 Accept 的最后一次循环交叉。
            }
        }
    }

    private async Task ServeAsync(NetworkStream stream, CancellationToken token)
    {
        string? header = await ReadHeaderAsync(stream, token).ConfigureAwait(false);
        if (header is null)
            return;

        string[] lines = header.Split("\r\n", StringSplitOptions.None);
        string[] request = lines[0].Split(' ');
        if (request.Length != 3 || request[2] is not ("HTTP/1.1" or "HTTP/1.0"))
        {
            await WriteResponseAsync(stream, 400, "Bad Request", token).ConfigureAwait(false);
            return;
        }

        // 即使重绑定域名解析到了回环地址，也只接受浏览器打开的准确 Host。
        var hosts = lines.Skip(1).Where(line => line.StartsWith("Host:", StringComparison.OrdinalIgnoreCase));
        if (!hosts.Select(line => line[5..].Trim()).SequenceEqual([authority], StringComparer.OrdinalIgnoreCase))
        {
            await WriteResponseAsync(stream, 400, "Bad Request", token).ConfigureAwait(false);
            return;
        }

        if (request[0] is not ("GET" or "HEAD"))
        {
            await WriteResponseAsync(stream, 405, "Method Not Allowed", token, extraHeader: "Allow: GET, HEAD\r\n").ConfigureAwait(false);
            return;
        }

        var resolved = content.ResolvePath(request[1], Volatile.Read(ref worldPath));
        if (resolved.Path is null)
        {
            await WriteResponseAsync(stream, 404, "Not Found", token).ConfigureAwait(false);
            return;
        }

        byte[] bytes;
        try
        {
            // 先读入内存再响应，浏览器接收期间不持有世界存档句柄。
            bytes = await File.ReadAllBytesAsync(resolved.Path, token).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException)
        {
            bool missing = ex is FileNotFoundException or DirectoryNotFoundException;
            await WriteResponseAsync(stream, missing ? 404 : 503, missing ? "Not Found" : "Service Unavailable", token)
                .ConfigureAwait(false);
            return;
        }

        await WriteResponseAsync(stream, 200, "OK", token, bytes, resolved.ContentType!, request[0] == "HEAD")
            .ConfigureAwait(false);
    }

    private static async Task<string?> ReadHeaderAsync(NetworkStream stream, CancellationToken token)
    {
        var buffer = new byte[MaxHeaderSize];
        int length = 0;
        while (length < buffer.Length)
        {
            int count = await stream.ReadAsync(buffer.AsMemory(length), token).ConfigureAwait(false);
            if (count == 0)
                return null;

            // 同时检查跨两次读取的结束符。
            int end = buffer.AsSpan(Math.Max(0, length - 3), Math.Min(length, 3) + count).IndexOf("\r\n\r\n"u8);
            if (end >= 0)
                return Encoding.Latin1.GetString(buffer, 0, Math.Max(0, length - 3) + end);
            length += count;
        }
        return null;
    }

    private static async Task WriteResponseAsync(NetworkStream stream, int status, string reason, CancellationToken token,
        byte[]? bytes = null, string type = "text/plain; charset=utf-8", bool head = false, string extraHeader = "")
    {
        string header = $"HTTP/1.1 {status} {reason}\r\nContent-Type: {type}\r\nContent-Length: {bytes?.Length ?? 0}\r\n" +
            "Cache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nX-Content-Type-Options: nosniff\r\n" +
            extraHeader + "Connection: close\r\n\r\n";
        await stream.WriteAsync(Encoding.ASCII.GetBytes(header), token).ConfigureAwait(false);
        if (!head && bytes is not null)
            await stream.WriteAsync(bytes, token).ConfigureAwait(false);
    }
}
