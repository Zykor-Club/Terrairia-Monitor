using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using Terraria;
using TShockAPI;

namespace MapViewerPlugin;

/// <summary>
/// 只读的世界数据服务：监听 127.0.0.1，把 Main.tile 现场编码成分段二进制。
///
/// 传输：极简 HTTP/1.1（回环）。之所以不用裸 TCP：客户端跑在 WebView2/浏览器里，拿不到 socket，
/// HTTP 让网页可以直接 fetch，不需要先写 .NET 壳。
/// 之所以不用 HttpListener：TShock 进程里 HttpListener.Start() 会抛"句柄无效"（http.sys 需要
/// 进程有有效会话句柄），改用 TcpListener 自己解析请求行，零依赖、行为可控。
///
/// GET /hello                       -> JSON 世界信息
/// GET /section?sx=&sy=&token=      -> 二进制分段
/// GET /info?x=&y=                  -> JSON 单格（调试）
///
/// 分段二进制（小端）见 EncodeSection。
/// </summary>
public sealed class WorldServer
{
    private readonly MvConfig _cfg;
    private TcpListener _listener;
    private Thread _thread;
    private volatile bool _running;

    // 段版本号：懒计算 + 短 TTL 缓存。客户端每轮只拉 /versions（4 字节/段），
    // 只有版本真的变了才去 /section 下载 420 KB —— 这是远程链路能不能用的关键。
    private uint[] _verCache;
    private long[] _verAt;
    private int _nsx, _nsy;
    private readonly object _verLock = new object();
    private long _verMs;          // 最近一次 /versions 的计算耗时
    private int _verComputed;

    public const int RecordBytes = 15;

    public WorldServer(MvConfig cfg) { _cfg = cfg; }

    public string Uri => "http://127.0.0.1:" + _cfg.Port + "/";

    public void Start()
    {
        try
        {
            _listener = new TcpListener(IPAddress.Loopback, _cfg.Port);
            _listener.Start();
            _running = true;
            _thread = new Thread(Loop) { IsBackground = true, Name = "MapViewerHttp" };
            _thread.Start();
            TShock.Log.ConsoleInfo("[MapViewer] listening on " + Uri);
        }
        catch (Exception ex)
        {
            TShock.Log.ConsoleError("[MapViewer] start failed: " + ex.Message);
            _running = false;
        }
    }

    public void Stop()
    {
        _running = false;
        try { _listener?.Stop(); } catch { }
        _listener = null;
    }

    private void Loop()
    {
        while (_running)
        {
            TcpClient client;
            try { client = _listener.AcceptTcpClient(); }
            catch { break; }
            var th = new Thread(() => Serve(client)) { IsBackground = true, Name = "MapViewerConn" };
            th.Start();
        }
    }

    private void Serve(TcpClient client)
    {
        try
        {
            client.NoDelay = true;
            using var stream = client.GetStream();
            stream.ReadTimeout = 15000;
            stream.WriteTimeout = 15000;
            var reader = new RequestReader(stream);

            while (_running)
            {
                var req = reader.ReadRequest();
                if (req == null) break;
                if (!Handle(req, stream)) break;
                if (req.Close) break;
            }
        }
        catch { }
        finally { try { client.Close(); } catch { } }
    }

    private bool Handle(Request req, NetworkStream stream)
    {
        if (req.Method == "OPTIONS")
        {
            WriteEmpty(stream, 204);
            return true;
        }
        if (!Auth(req))
        {
            WriteText(stream, 403, "forbidden");
            return true;
        }

        switch (req.Path)
        {
            case "/hello": WriteHello(stream); return true;
            case "/section": return WriteSection(req, stream);
            case "/info": return WriteInfo(req, stream);
            case "/entities": return WriteEntities(stream);
            case "/versions": return WriteVersions(req, stream);
            // 调试写格（config.Debug 打开才可用）：只是把动作排到主线程队列，
            // 真正的写入由 Plugin 的 GameUpdate 钩子执行——顺带验证「世界变更 → 客户端刷新」这条链路。
            case "/debug/set": return DebugSet(req, stream);
            default: WriteText(stream, 404, "not found"); return true;
        }
    }

    private bool DebugSet(Request req, NetworkStream stream)
    {
        if (!_cfg.Debug) { WriteText(stream, 403, "debug disabled"); return true; }
        int x = req.QueryInt("x"), y = req.QueryInt("y");
        if (x < 0 || y < 0 || x >= Main.maxTilesX || y >= Main.maxTilesY) { WriteText(stream, 400, "out of range"); return true; }
        int type = req.QueryInt("type", -2), wall = req.QueryInt("wall", -2);
        int liquid = req.QueryInt("liquid", -1), paint = req.QueryInt("paint", -1);
        int slope = req.QueryInt("slope", -1), wire = req.QueryInt("wire", -1);
        // 注意：这个 TShock 版本里 Main.Update 系列的 ServerApi 钩子（GameUpdate/GamePostUpdate）实测完全不触发，
        // 所以没有「主线程回调」可用，调试写格只能在本 HTTP 线程直接改 —— 与主线程的网格更新存在理论竞态，
        // 仅限本地调试（config.Debug）。正式的操作接口要等找到真正的每帧挂点再做。
        Run(() =>
        {
            var t = Main.tile[x, y];
            if (type >= 0) { t.active(type > 0); if (type > 0) t.type = (ushort)type; }
            else if (type == -1) t.active(false);
            if (wall >= 0) t.wall = (ushort)wall;
            if (liquid >= 0) t.liquid = (byte)liquid;
            if (paint >= 0) t.color((byte)paint);
            if (slope >= 0) t.slope((byte)Math.Min(4, slope));
            if (wire >= 0) { t.wire((wire & 1) != 0); t.wire2((wire & 2) != 0); t.wire3((wire & 4) != 0); t.wire4((wire & 8) != 0); }
            TShock.Log.ConsoleInfo("[MapViewer] debug set " + x + "," + y + " readback type=" + Main.tile[x, y].type + " wall=" + Main.tile[x, y].wall + " paint=" + Main.tile[x, y].color());
            if (Main.netMode != 0) NetMessage.SendTileSquare(-1, x, y, 1, 1);
        });
        WriteText(stream, 200, "queued " + x + "," + y);
        return true;
    }

    private static void Run(Action a)
    {
        try { a(); } catch (Exception ex) { TShock.Log.ConsoleError("[MapViewer] debug action failed: " + ex.Message); }
    }

    private bool Auth(Request req)
    {
        if (string.IsNullOrEmpty(_cfg.Token)) return true;
        if (req.Query("token") == _cfg.Token) return true;
        if (req.Header("x-mapviewer-token") == _cfg.Token) return true;
        return false;
    }

    private static void WriteHeaders(NetworkStream s, int code, string contentType, int length)
    {
        var sb = new StringBuilder();
        sb.Append("HTTP/1.1 ").Append(code).Append(' ').Append(code == 200 ? "OK" : code == 204 ? "No Content" : code == 400 ? "Bad Request" : code == 403 ? "Forbidden" : code == 404 ? "Not Found" : "Error").Append("\r\n");
        sb.Append("Access-Control-Allow-Origin: *\r\n");
        sb.Append("Access-Control-Allow-Headers: X-MapViewer-Token\r\n");
        sb.Append("Cache-Control: no-store\r\n");
        if (contentType != null) sb.Append("Content-Type: ").Append(contentType).Append("\r\n");
        sb.Append("Content-Length: ").Append(length).Append("\r\n");
        sb.Append("Connection: keep-alive\r\n\r\n");
        var b = Encoding.ASCII.GetBytes(sb.ToString());
        s.Write(b, 0, b.Length);
    }

    private static void WriteText(NetworkStream s, int code, string body)
    {
        var b = Encoding.UTF8.GetBytes(body);
        WriteHeaders(s, code, "text/plain; charset=utf-8", b.Length);
        s.Write(b, 0, b.Length);
    }

    private static void WriteEmpty(NetworkStream s, int code)
    {
        WriteHeaders(s, code, null, 0);
    }

    private static void WriteBytes(NetworkStream s, string contentType, byte[] body)
    {
        WriteHeaders(s, 200, contentType, body.Length);
        s.Write(body, 0, body.Length);
    }

    private static string Escape(string v) => (v ?? "").Replace("\\", "\\\\").Replace("\"", "\\\"");

    private void WriteHello(NetworkStream stream)
    {
        var sb = new StringBuilder();
        sb.Append('{');
        sb.Append("\"ok\":true,");
        sb.Append("\"name\":\"").Append(Escape(Main.worldName)).Append("\",");
        sb.Append("\"w\":").Append(Main.maxTilesX).Append(',');
        sb.Append("\"h\":").Append(Main.maxTilesY).Append(',');
        sb.Append("\"surface\":").Append((int)Main.worldSurface).Append(',');
        sb.Append("\"rock\":").Append((int)Main.rockLayer).Append(',');
        sb.Append("\"sectionW\":").Append(_cfg.SectionWidth).Append(',');
        sb.Append("\"sectionH\":").Append(_cfg.SectionHeight).Append(',');
        sb.Append("\"nsx\":").Append((Main.maxTilesX + _cfg.SectionWidth - 1) / _cfg.SectionWidth).Append(',');
        sb.Append("\"nsy\":").Append((Main.maxTilesY + _cfg.SectionHeight - 1) / _cfg.SectionHeight).Append(',');
        sb.Append("\"versions\":true,");
        sb.Append("\"versionWire\":\"MVV1\",");
        sb.Append("\"recordBytes\":").Append(RecordBytes).Append(',');
        // 森林树冠变体（对应存档头 treeX[3]/treeStyle[4]，见 IO/WorldFile.cs:2077-2083）
        sb.Append("\"treeX\":[").Append(Main.treeX[0]).Append(',').Append(Main.treeX[1]).Append(',').Append(Main.treeX[2]).Append("],");
        sb.Append("\"treeStyle\":[").Append(Main.treeStyle[0]).Append(',').Append(Main.treeStyle[1]).Append(',').Append(Main.treeStyle[2]).Append(',').Append(Main.treeStyle[3]).Append("],");
        sb.Append("\"version\":\"0.1.0\"");
        sb.Append('}');
        WriteBytes(stream, "application/json; charset=utf-8", Encoding.UTF8.GetBytes(sb.ToString()));
    }

    private bool WriteInfo(Request req, NetworkStream stream)
    {
        int x, y;
        if (!int.TryParse(req.Query("x"), out x) || !int.TryParse(req.Query("y"), out y)) { WriteText(stream, 400, "x/y required"); return true; }
        if (x < 0 || y < 0 || x >= Main.maxTilesX || y >= Main.maxTilesY) { WriteText(stream, 400, "bad coords"); return true; }
        var t = Main.tile[x, y];
        byte coat = 0;
        if (t.invisibleBlock()) coat |= 2;
        if (t.invisibleWall()) coat |= 4;
        if (t.fullbrightBlock()) coat |= 8;
        if (t.fullbrightWall()) coat |= 16;
        var body = "{\"type\":" + t.type + ",\"wall\":" + t.wall + ",\"active\":" + (t.active() ? "true" : "false") + ",\"liquid\":" + t.liquid + ",\"coat\":" + coat + "}";
        WriteText(stream, 200, body);
        return true;
    }

    /// <summary>
    /// 实体快照（10 Hz 覆盖式）：玩家 / NPC / 掉落物。
    /// 坐标单位是像素，客户端除以 16 得格。
    /// </summary>
    private bool WriteEntities(NetworkStream stream)
    {
        var sb = new StringBuilder(4096);
        sb.Append("{\"ok\":true,\"tick\":").Append((uint)Main.GameUpdateCount).Append(',');
        sb.Append("\"players\":[");
        bool first = true;
        for (int i = 0; i < Main.player.Length; i++)
        {
            var p = Main.player[i];
            if (p == null || !p.active) continue;
            if (!first) sb.Append(',');
            first = false;
            sb.Append("{\"i\":").Append(i)
              .Append(",\"name\":\"").Append(Escape(p.name)).Append('"')
              .Append(",\"x\":").Append(F(p.position.X))
              .Append(",\"y\":").Append(F(p.position.Y))
              .Append(",\"hp\":").Append(p.statLife)
              .Append(",\"max\":").Append(p.statLifeMax2)
              .Append(",\"mana\":").Append(p.statMana)
              .Append(",\"team\":").Append(p.team)
              .Append(",\"dead\":").Append(p.dead ? "true" : "false")
              .Append(",\"pvp\":").Append(p.hostile ? "true" : "false")
              .Append('}');
        }
        sb.Append("],\"npc\":[");
        first = true;
        for (int i = 0; i < Main.npc.Length; i++)
        {
            var n = Main.npc[i];
            if (n == null || !n.active) continue;
            if (!first) sb.Append(',');
            first = false;
            sb.Append("{\"i\":").Append(i)
              .Append(",\"type\":").Append(n.type)
              .Append(",\"name\":\"").Append(Escape(n.FullName)).Append('"')
              .Append(",\"x\":").Append(F(n.position.X))
              .Append(",\"y\":").Append(F(n.position.Y))
              .Append(",\"w\":").Append(n.width)
              .Append(",\"h\":").Append(n.height)
              .Append(",\"hp\":").Append(n.life)
              .Append(",\"max\":").Append(n.lifeMax)
              .Append(",\"boss\":").Append(n.boss ? "true" : "false")
              .Append(",\"friendly\":").Append(n.friendly ? "true" : "false")
              .Append(",\"town\":").Append(n.townNPC ? "true" : "false")
              .Append('}');
        }
        sb.Append("],\"items\":[");
        first = true;
        for (int i = 0; i < Main.item.Length; i++)
        {
            var it = Main.item[i];
            if (it == null || !it.active) continue;
            if (!first) sb.Append(',');
            first = false;
            sb.Append("{\"i\":").Append(i)
              .Append(",\"type\":").Append(it.type)
              .Append(",\"stack\":").Append(it.stack)
              .Append(",\"name\":\"").Append(Escape(it.Name)).Append('"')
              .Append(",\"x\":").Append(F(it.position.X))
              .Append(",\"y\":").Append(F(it.position.Y))
              .Append('}');
        }
        sb.Append("],\"projectiles\":[");
        first = true;
        for (int i = 0; i < Main.projectile.Length; i++)
        {
            var pr = Main.projectile[i];
            if (pr == null || !pr.active) continue;
            if (!first) sb.Append(',');
            first = false;
            sb.Append("{\"i\":").Append(i)
              .Append(",\"type\":").Append(pr.type)
              .Append(",\"name\":\"").Append(Escape(pr.Name)).Append('"')
              .Append(",\"x\":").Append(F(pr.position.X))
              .Append(",\"y\":").Append(F(pr.position.Y))
              .Append(",\"w\":").Append(pr.width)
              .Append(",\"h\":").Append(pr.height)
              .Append(",\"hostile\":").Append(pr.hostile ? "true" : "false")
              .Append(",\"friendly\":").Append(pr.friendly ? "true" : "false")
              .Append('}');
        }
        int online = 0;
        foreach (var pl in TShock.Players) if (pl != null && pl.Active) online++;
        sb.Append("],\"online\":").Append(online)
          .Append(",\"capacity\":").Append(TShock.Config.Settings.MaxSlots)
          .Append(",\"dayTime\":").Append(Main.dayTime ? "true" : "false")
          .Append(",\"time\":").Append(Main.time.ToString("0.#", CultureInfo.InvariantCulture))
          .Append('}');
        WriteBytes(stream, "application/json; charset=utf-8", Encoding.UTF8.GetBytes(sb.ToString()));
        return true;
    }

    private static string F(float v) => v.ToString("0.#", System.Globalization.CultureInfo.InvariantCulture);

    /// <summary>
    /// 段版本快照：GET /versions?sx0=&sy0=&sx1=&sy1=（段索引闭区间）。
    /// 返回 MVV1 + u16 段数 + 每段 (u16 sx, u16 sy, u32 ver)。ver==0 表示还没算出来。
    /// 单次请求有 300 ms 预算：超预算的段先回缓存里的旧版本，剩下的留给下一轮。
    /// </summary>
    private bool WriteVersions(Request req, NetworkStream stream)
    {
        int sx0, sy0, sx1, sy1;
        if (!int.TryParse(req.Query("sx0"), out sx0) || !int.TryParse(req.Query("sy0"), out sy0) ||
            !int.TryParse(req.Query("sx1"), out sx1) || !int.TryParse(req.Query("sy1"), out sy1))
        {
            WriteText(stream, 400, "sx0/sy0/sx1/sy1 required");
            return true;
        }
        EnsureVerBuffers();
        if (sx0 < 0) sx0 = 0; if (sy0 < 0) sy0 = 0;
        if (sx1 >= _nsx) sx1 = _nsx - 1; if (sy1 >= _nsy) sy1 = _nsy - 1;
        if (sx0 > sx1 || sy0 > sy1) { WriteText(stream, 400, "empty range"); return true; }

        var t0 = Environment.TickCount64;
        var ver = new uint[(sx1 - sx0 + 1) * (sy1 - sy0 + 1)];
        int n = 0, computed = 0;
        for (int sy = sy0; sy <= sy1; sy++)
        {
            for (int sx = sx0; sx <= sx1; sx++)
            {
                int idx = sy * _nsx + sx;
                uint v;
                if (Environment.TickCount64 - t0 < 300)
                {
                    v = ComputeVersion(idx);
                    computed++;
                }
                else
                {
                    v = _verCache[idx];   // 预算用完：回旧值，客户端下轮再来
                }
                ver[n++] = v;
            }
        }
        _verMs = Environment.TickCount64 - t0;
        _verComputed = computed;

        var body = new byte[8 + n * 8];
        body[0] = (byte)'M'; body[1] = (byte)'V'; body[2] = (byte)'V'; body[3] = (byte)'1';
        body[4] = (byte)(n & 0xFF); body[5] = (byte)((n >> 8) & 0xFF);
        body[6] = 0; body[7] = 0;
        int o = 8;
        for (int sy = sy0; sy <= sy1; sy++)
        {
            for (int sx = sx0; sx <= sx1; sx++)
            {
                body[o++] = (byte)(sx & 0xFF);
                body[o++] = (byte)((sx >> 8) & 0xFF);
                body[o++] = (byte)(sy & 0xFF);
                body[o++] = (byte)((sy >> 8) & 0xFF);
                uint v = ver[(sy - sy0) * (sx1 - sx0 + 1) + (sx - sx0)];
                body[o++] = (byte)(v & 0xFF);
                body[o++] = (byte)((v >> 8) & 0xFF);
                body[o++] = (byte)((v >> 16) & 0xFF);
                body[o++] = (byte)((v >> 24) & 0xFF);
            }
        }
        WriteBytes(stream, "application/octet-stream", body);
        return true;
    }

    private void EnsureVerBuffers()
    {
        int nsx = (Main.maxTilesX + _cfg.SectionWidth - 1) / _cfg.SectionWidth;
        int nsy = (Main.maxTilesY + _cfg.SectionHeight - 1) / _cfg.SectionHeight;
        lock (_verLock)
        {
            if (_verCache != null && _nsx == nsx && _nsy == nsy) return;
            _nsx = nsx; _nsy = nsy;
            _verCache = new uint[nsx * nsy];
            _verAt = new long[nsx * nsy];
        }
    }

    /// <summary>FNV-1a over the same 15-byte record /section ships. 0 保留给「未知」。</summary>
    private uint ComputeVersion(int idx)
    {
        lock (_verLock)
        {
            long now = Environment.TickCount64;
            if (_verAt[idx] != 0 && now - _verAt[idx] < 400) return _verCache[idx];
        }
        int sx = idx % _nsx, sy = idx / _nsx;
        int x0 = sx * _cfg.SectionWidth, y0 = sy * _cfg.SectionHeight;
        int w = Math.Min(_cfg.SectionWidth, Main.maxTilesX - x0);
        int h = Math.Min(_cfg.SectionHeight, Main.maxTilesY - y0);
        uint hash = 2166136261u;
        var rec = new byte[RecordBytes];
        for (int y = y0; y < y0 + h; y++)
        {
            for (int x = x0; x < x0 + w; x++)
            {
                WriteRecord(rec, Main.tile[x, y]);
                for (int i = 0; i < RecordBytes; i++) { hash ^= rec[i]; hash *= 16777619u; }
            }
        }
        if (hash == 0) hash = 1;
        lock (_verLock)
        {
            _verCache[idx] = hash;
            _verAt[idx] = Environment.TickCount64;
        }
        return hash;
    }

    private bool WriteSection(Request req, NetworkStream stream)
    {
        int sx, sy;
        if (!int.TryParse(req.Query("sx"), out sx) || !int.TryParse(req.Query("sy"), out sy))
        {
            WriteText(stream, 400, "sx/sy required");
            return true;
        }
        int x0 = sx * _cfg.SectionWidth, y0 = sy * _cfg.SectionHeight;
        int sw = Math.Min(_cfg.SectionWidth, Main.maxTilesX - x0);
        int sh = Math.Min(_cfg.SectionHeight, Main.maxTilesY - y0);
        if (x0 < 0 || y0 < 0 || sw <= 0 || sh <= 0)
        {
            WriteText(stream, 400, "out of range");
            return true;
        }
        var payload = EncodeSection(x0, y0, sw, sh, sx, sy);
        WriteBytes(stream, "application/octet-stream", payload);
        return true;
    }

    /// <summary>极简请求行/头解析，支持 keep-alive。</summary>
    private sealed class Request
    {
        public string Method = "GET";
        public string Path = "/";
        public bool Close = false;
        private readonly Dictionary<string, string> _headers = new(StringComparer.OrdinalIgnoreCase);
        private readonly Dictionary<string, string> _query = new(StringComparer.OrdinalIgnoreCase);

        public string Header(string k) => _headers.TryGetValue(k, out var v) ? v : null;

        public string Query(string k) => _query.TryGetValue(k, out var v) ? v : null;
        public int QueryInt(string k, int def = 0)
        {
            var v = Query(k);
            return v != null && int.TryParse(v, out var n) ? n : def;
        }

        public static Request Parse(string requestLine, List<string> headerLines)
        {
            var r = new Request();
            var parts = requestLine.Split(' ');
            if (parts.Length >= 2) { r.Method = parts[0]; var target = parts[1]; }
            else return null;
            var target2 = parts[1];
            var q = target2.IndexOf('?');
            var path = q >= 0 ? target2.Substring(0, q) : target2;
            r.Path = path.TrimEnd('/');
            if (r.Path.Length == 0) r.Path = "/";
            if (q >= 0)
            {
                foreach (var kv in target2.Substring(q + 1).Split('&'))
                {
                    if (kv.Length == 0) continue;
                    var eq = kv.IndexOf('=');
                    var k = eq >= 0 ? kv.Substring(0, eq) : kv;
                    var v = eq >= 0 ? kv.Substring(eq + 1) : "";
                    r._query[System.Uri.UnescapeDataString(k)] = System.Uri.UnescapeDataString(v);
                }
            }
            foreach (var line in headerLines)
            {
                var c = line.IndexOf(':');
                if (c <= 0) continue;
                r._headers[line.Substring(0, c).Trim()] = line.Substring(c + 1).Trim();
            }
            if (string.Equals(r.Header("connection"), "close", StringComparison.OrdinalIgnoreCase)) r.Close = true;
            return r;
        }
    }

    private sealed class RequestReader
    {
        private readonly NetworkStream _s;
        private readonly byte[] _buf = new byte[8192];
        private int _len;
        private int _pos;

        public RequestReader(NetworkStream s) { _s = s; }

        private bool Fill()
        {
            if (_pos < _len) return true;
            _pos = 0;
            _len = _s.Read(_buf, 0, _buf.Length);
            return _len > 0;
        }

        public Request ReadRequest()
        {
            var sb = new StringBuilder();
            string requestLine = null;
            var headers = new List<string>();
            while (true)
            {
                if (!Fill()) return null;
                char ch = (char)_buf[_pos++];
                if (ch == '\n')
                {
                    var line = sb.ToString();
                    if (line.EndsWith("\r")) line = line.Substring(0, line.Length - 1);
                    sb.Clear();
                    if (requestLine == null)
                    {
                        if (line.Length == 0) continue;
                        requestLine = line;
                    }
                    else if (line.Length == 0)
                    {
                        return Request.Parse(requestLine, headers);
                    }
                    else headers.Add(line);
                }
                else sb.Append(ch);
            }
        }
    }

    private static byte[] EncodeSection(int x0, int y0, int w, int h, int sx, int sy)
    {
        var ms = new MemoryStream(1024 * 64);
        var bw = new BinaryWriter(ms);
        bw.Write(new byte[] { (byte)'M', (byte)'V', (byte)'S', (byte)'1' });
        bw.Write((ushort)sx);
        bw.Write((ushort)sy);
        bw.Write((ushort)w);
        bw.Write((ushort)h);
        bw.Write((uint)0); // runCount 占位

        var rec = new byte[RecordBytes];
        var prev = new byte[RecordBytes];
        bool hasPrev = false;
        int run = 0;
        int runs = 0;

        for (int y = y0; y < y0 + h; y++)
        {
            for (int x = x0; x < x0 + w; x++)
            {
                var t = Main.tile[x, y];
                WriteRecord(rec, t);
                if (hasPrev && SameRecord(rec, prev))
                {
                    if (run < ushort.MaxValue) { run++; continue; }
                    bw.Write((ushort)run);
                    bw.Write(prev);
                    runs++;
                }
                else if (hasPrev)
                {
                    bw.Write((ushort)run);
                    bw.Write(prev);
                    runs++;
                }
                Buffer.BlockCopy(rec, 0, prev, 0, RecordBytes);
                hasPrev = true;
                run = 1;
            }
        }
        if (hasPrev)
        {
            bw.Write((ushort)run);
            bw.Write(prev);
            runs++;
        }

        bw.Flush();
        var data = ms.ToArray();
        // 回填 runCount（偏移 4+2+2+2+2 = 12）
        data[12] = (byte)(runs & 0xFF);
        data[13] = (byte)((runs >> 8) & 0xFF);
        data[14] = (byte)((runs >> 16) & 0xFF);
        data[15] = (byte)((runs >> 24) & 0xFF);
        return data;
    }

    private static bool SameRecord(byte[] a, byte[] b)
    {
        for (int i = 0; i < RecordBytes; i++) if (a[i] != b[i]) return false;
        return true;
    }

    private static void WriteRecord(byte[] rec, ITile t)
    {
        ushort type = t.type;
        ushort wall = t.wall;
        byte flags1 = 0;
        if (t.active()) flags1 |= 0x01;
        if (t.inActive()) flags1 |= 0x02;
        int lt = t.liquidType(); // 0 water, 1 lava, 2 honey, 3 shimmer
        if (lt < 0) lt = 0;
        if (lt > 3) lt = 3;
        flags1 |= (byte)((lt & 3) << 2);
        if (t.wire()) flags1 |= 0x10;
        if (t.wire2()) flags1 |= 0x20;
        if (t.wire3()) flags1 |= 0x40;
        if (t.wire4()) flags1 |= 0x80;

        // misc: bit0-2 slope(0..4) / bit3 halfBrick / bit4-5 frameNumber / bit6-7 wallFrameNumber
        // 微光不再占位：liquidType()==3 已经表达了微光液体。
        byte misc = 0;
        misc |= (byte)(t.slope() & 0x07);
        if (t.halfBrick()) misc |= 0x08;
        misc |= (byte)((t.frameNumber() & 3) << 4);
        misc |= (byte)((t.wallFrameNumber() & 3) << 6);

        // 涂层（14→15 字节版新增）：位值与 .wld 一致，见 Tile.cs:528-577 / :718-733
        //   2 = 回声方块(invisibleBlock) 4 = 回声墙(invisibleWall)
        //   8 = 发光方块(fullbrightBlock) 16 = 发光墙(fullbrightWall)
        byte coat = 0;
        if (t.invisibleBlock()) coat |= 2;
        if (t.invisibleWall()) coat |= 4;
        if (t.fullbrightBlock()) coat |= 8;
        if (t.fullbrightWall()) coat |= 16;

        int wfx = t.wallFrameX() / 36;
        int wfy = t.wallFrameY() / 36;
        if (wfx < 0) wfx = 0; if (wfx > 15) wfx = 15;
        if (wfy < 0) wfy = 0; if (wfy > 7) wfy = 7;

        rec[0] = (byte)(type & 0xFF);
        rec[1] = (byte)((type >> 8) & 0xFF);
        rec[2] = (byte)(wall & 0xFF);
        rec[3] = (byte)((wall >> 8) & 0xFF);
        rec[4] = t.liquid;
        rec[5] = flags1;
        rec[6] = misc;
        rec[7] = (byte)(t.frameX & 0xFF);
        rec[8] = (byte)((t.frameX >> 8) & 0xFF);
        rec[9] = (byte)(t.frameY & 0xFF);
        rec[10] = (byte)((t.frameY >> 8) & 0xFF);
        rec[11] = (byte)((wfx & 0x0F) | ((wfy & 0x07) << 4));
        rec[12] = t.color();
        rec[13] = t.wallColor();
        rec[14] = coat;
    }
}