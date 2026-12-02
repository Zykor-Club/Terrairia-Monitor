using System;
using System.IO;
using System.Text.Json;
using Terraria;
using TerrariaApi.Server;
using TShockAPI;

namespace MapViewerPlugin;

public sealed class MvConfig
{
    /// <summary>监听端口（只绑 127.0.0.1）。</summary>
    public int Port { get; set; } = 7788;
    /// <summary>访问令牌，空 = 不校验（仅回环，仍不建议留空）。</summary>
    public string Token { get; set; } = "";
    /// <summary>分段尺寸（格）。与客户端的段划分必须一致。</summary>
    public int SectionWidth { get; set; } = 200;
    public int SectionHeight { get; set; } = 150;
    /// <summary>调试写格（/debug/set）。只在本地开发时打开。</summary>
    public bool Debug { get; set; }
}

[ApiVersion(2, 1)]
public class Plugin : TerrariaPlugin
{
    public override string Name => "MapViewer";
    public override string Author => "星梦";
    public override Version Version => new Version(0, 1, 0);
    public override string Description => "把服务端世界实时喂给地图查看器客户端（只读，回环 HTTP）";

    public static Plugin Instance;
    public static MvConfig Config = new();

    private WorldServer _server;

    public static string DataDir => Path.Combine(TShock.SavePath, "MapViewer");
    public static string ConfigFile => Path.Combine(DataDir, "config.json");

    public Plugin(Main game) : base(game) { }

    public override void Initialize()
    {
        Instance = this;
        Directory.CreateDirectory(DataDir);
        LoadConfig();

        _server = new WorldServer(Config);
        _server.Start();

        ServerApi.Hooks.GamePostInitialize.Register(this, OnWorldLoaded);
        TShock.Log.ConsoleInfo("[MapViewer] GamePostUpdate/GameUpdate 在本 TShock 版本不触发（见 AIAgent GomokuLoop 注释），不依赖每帧钩子");
        Commands.ChatCommands.Add(new Command("mapviewer.info", OnCommand, "mv")
        {
            AllowServer = true,
            HelpText = "/mv — 查看地图查看器服务状态与连接地址"
        });
    }

    private static void OnWorldLoaded(EventArgs args)
    {
        TShock.Log.Info("[MapViewer] world loaded: " + Main.worldName + " " + Main.maxTilesX + "x" + Main.maxTilesY);
    }

    private static void OnCommand(CommandArgs args)
    {
        var it = Plugin.Instance?._server;
        if (it == null) { args.Player?.SendErrorMessage("MapViewer 服务未启动"); return; }
        args.Player?.SendSuccessMessage("MapViewer 监听 " + it.Uri + "，段 " + Config.SectionWidth + "x" + Config.SectionHeight);
    }

    private static void LoadConfig()
    {
        try
        {
            if (File.Exists(ConfigFile))
            {
                Config = JsonSerializer.Deserialize<MvConfig>(File.ReadAllText(ConfigFile)) ?? new MvConfig();
            }
            else
            {
                Config = new MvConfig();
                File.WriteAllText(ConfigFile, JsonSerializer.Serialize(Config, new JsonSerializerOptions { WriteIndented = true }));
            }
        }
        catch (Exception ex)
        {
            TShock.Log.ConsoleError("[MapViewer] config load failed: " + ex.Message);
            Config = new MvConfig();
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _server?.Stop();
            _server = null;
        }
        base.Dispose(disposing);
    }
}
