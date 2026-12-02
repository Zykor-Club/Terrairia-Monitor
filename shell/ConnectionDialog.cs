using System.Net.Http;
using System.Text.Json;

namespace MapViewer.Shell;

internal sealed class ConnectionDialog : Form
{
    private const string DefaultUrl = "http://127.0.0.1:7788/";
    private static readonly HttpClient Client = new(new HttpClientHandler { AllowAutoRedirect = false })
        { Timeout = TimeSpan.FromSeconds(8) };
    private static readonly JsonSerializerOptions JsonOptions = new() { WriteIndented = true };
    private readonly TextBox urlBox = new() { Dock = DockStyle.Fill, AccessibleName = "服务器 URL" };
    private readonly TextBox tokenBox = new() { Dock = DockStyle.Fill, UseSystemPasswordChar = true, AccessibleName = "连接令牌" };
    private readonly TextBox resultBox = new()
    {
        Dock = DockStyle.Fill, Multiline = true, ReadOnly = true, ScrollBars = ScrollBars.Both,
        WordWrap = false, AccessibleName = "连接测试结果",
    };
    private readonly Button testButton = new() { Text = "测试连接", AutoSize = true };
    private CancellationTokenSource? connectionTest;

    public ConnectionDialog(string url, string token)
    {
        Text = "连接插件服务器";
        StartPosition = FormStartPosition.CenterParent;
        ShowInTaskbar = false;
        MinimizeBox = false;
        MaximizeBox = false;
        ClientSize = new Size(560, 340);
        MinimumSize = new Size(440, 280);
        urlBox.Text = url.Length == 0 ? DefaultUrl : url;
        tokenBox.Text = token;

        var accept = new Button { Text = "确定", AutoSize = true };
        var cancel = new Button { Text = "取消", AutoSize = true, DialogResult = DialogResult.Cancel };
        accept.Click += (_, _) => AcceptConnection();
        testButton.Click += TestConnectionAsync;
        AcceptButton = accept;
        CancelButton = cancel;

        var actions = new FlowLayoutPanel { AutoSize = true, Dock = DockStyle.Fill, FlowDirection = FlowDirection.RightToLeft };
        actions.Controls.AddRange([cancel, accept, testButton]);
        var layout = new TableLayoutPanel { ColumnCount = 2, RowCount = 4, Dock = DockStyle.Fill, Padding = new Padding(12) };
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent, 100));
        layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.Controls.Add(new Label { Text = "服务器 URL", AutoSize = true, Anchor = AnchorStyles.Left }, 0, 0);
        layout.Controls.Add(urlBox, 1, 0);
        layout.Controls.Add(new Label { Text = "令牌（可空）", AutoSize = true, Anchor = AnchorStyles.Left }, 0, 1);
        layout.Controls.Add(tokenBox, 1, 1);
        layout.Controls.Add(resultBox, 0, 2);
        layout.SetColumnSpan(resultBox, 2);
        layout.Controls.Add(actions, 0, 3);
        layout.SetColumnSpan(actions, 2);
        Controls.Add(layout);
    }

    public string ServerUrl { get; private set; } = "";
    public string Token { get; private set; } = "";

    private bool ReadServerUrl(out Uri? server)
    {
        if (Uri.TryCreate(urlBox.Text.Trim(), UriKind.Absolute, out var uri) &&
            (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps) &&
            uri.Host.Length != 0 && uri.UserInfo.Length == 0 && uri.Query.Length == 0 && uri.Fragment.Length == 0)
        {
            server = new Uri(uri.AbsoluteUri.TrimEnd('/') + "/");
            return true;
        }
        server = null;
        resultBox.Text = "请输入有效的 HTTP 或 HTTPS 根地址，地址中不要包含用户名、查询参数或锚点。";
        urlBox.Focus();
        return false;
    }

    private void AcceptConnection()
    {
        if (!ReadServerUrl(out var server))
            return;
        ServerUrl = server!.AbsoluteUri;
        Token = tokenBox.Text;
        DialogResult = DialogResult.OK;
    }

    private async void TestConnectionAsync(object? sender, EventArgs e)
    {
        if (connectionTest is not null || !ReadServerUrl(out var server))
            return;

        using var test = new CancellationTokenSource();
        connectionTest = test;
        testButton.Enabled = false;
        resultBox.Text = "正在测试连接…";

        string token = tokenBox.Text;
        var endpoint = new Uri(server!, token.Length == 0 ? "hello" : "hello?token=" + Uri.EscapeDataString(token));
        try
        {
            using var response = await Client.GetAsync(endpoint, test.Token);
            string body = await response.Content.ReadAsStringAsync(test.Token);
            if (IsDisposed)
                return;
            if (!response.IsSuccessStatusCode)
            {
                resultBox.Text = $"连接失败，HTTP {(int)response.StatusCode}\r\n{body}";
                return;
            }
            using var json = JsonDocument.Parse(body);
            resultBox.Text = JsonSerializer.Serialize(json.RootElement, JsonOptions).ReplaceLineEndings("\r\n");
        }
        catch (Exception ex) when (ex is HttpRequestException or OperationCanceledException or JsonException)
        {
            if (IsDisposed || test.IsCancellationRequested)
                return;
            resultBox.Text = ex switch
            {
                OperationCanceledException => "连接超时。",
                JsonException => "服务端响应不是有效的 JSON。",
                _ => "请求失败，请检查服务器地址、端口与连接状态。",
            };
        }
        finally
        {
            connectionTest = null;
            if (!IsDisposed)
                testButton.Enabled = true;
        }
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        connectionTest?.Cancel();
        base.OnFormClosed(e);
    }
}
