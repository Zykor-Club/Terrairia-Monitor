# REST API 与插件分工

> 用户 2026-11-29 提出：能不能尽量走 TShock 自带的 REST API，插件只做 REST 给不了的部分，别把插件做臃肿。
> 这一节是实测结论：REST 能干什么、不能干什么、我们最终怎么分工。

## 1. 实测环境

- 测试服：`AIAgent-v2/_testserver`，TShock 6.2.1 / Terraria 1.4.5.8，世界 `PixelArt_Large` 8400×2400。
- REST 配置（`tshock/config.json`）：`RestApiEnabled: true`、`RestApiPort: 7878`、`EnableTokenEndpointAuthentication: false`、`ApplicationRestTokens: { "v2test": { UserGroupName: "superadmin", Username: "v2test" } }`。
- **令牌走查询串**：`?token=v2test`。用 `Authorization: Bearer` 会 401（`未授权。指定的 API 终结点需要一个令牌。`）。

## 2. REST 端点清单（从 `TShockAPI.dll` 反编译得出）

反编译产物：`_analysis/ref/tshock-rest/TShockAPI.RestManager.decompiled.cs`（`Rest.Register(...)` 全表）。

| 类别 | 端点 | 用途 |
| --- | --- | --- |
| 状态 | `GET /v2/server/status` | 世界名、在线数、上限、TShock/ Terraria 版本、端口、uptime |
| 状态 | `GET /v3/server/motd`、`/v3/server/rules` | 公告 / 规则 |
| 玩家 | `GET /v2/players/list` | 在线玩家昵称列表（**无坐标/血量**） |
| 玩家 | `GET /v3/players/read`、`/v4/players/read` | 单个玩家：昵称、用户名、组、IP、`position: "x,y"`（**格坐标**）、背包/装备/染料/存钱罐、buff、是否禁言 |
| 玩家 | `POST /v2/players/kick|kill|mute|unmute|ban` | 管理动作 |
| 用户 | `/v2/users/*`、`/v2/groups/*` | 账号与权限组增删改查 |
| 封禁 | `/v3/bans/*` | 封禁列表 |
| 世界 | `POST /v2/world/save`、`/v3/world/autosave`、`/v3/world/bloodmoon`、`/v2/world/butcher` | 存档 / 自动存档 / 事件 / 清怪 |
| 服务器 | `POST /v2/server/broadcast`、`/v3/server/rawcmd`、`/v3/server/reload`、`/v2/server/off` | 广播 / 执行命令 / 重载 / 关服 |

### 实测回包

```json
GET /v2/server/status?token=v2test
{ "status":"200", "name":"", "serverversion":"v1.4.5.8", "tshockversion":"6.2.1.0",
  "port":7777, "playercount":0, "maxplayers":8, "world":"PixelArt_Large",
  "uptime":"0.00:39:17", "serverpassword":false }
```

```json
GET /v2/players/list?token=v2test
{ "status":"200", "players":[] }
```

## 3. REST 给不了的东西（这是插件留下的理由）

| 缺什么 | 证据 |
| --- | --- |
| **方块/墙体数据完全拿不到** | `GET /v2/world/read?x=&y=` → `404 指定的API端点不存在`；`/v2/world/rect` 同样 404。6.2.1 根本没有 world 读端点 |
| NPC / 掉落物列表 | 端点表里没有任何 npc / item 路由 |
| 世界时间（`Main.time` / `Main.dayTime`） | `/v2/server/status` 只给 uptime；没有昼夜时间字段 |
| 玩家血量/魔力 | `/v4/players/read` 字段只有 `nickname/username/ip/group/registered/muted/position/items/buffs`，**没有 statLife/statMana** |
| 玩家坐标批量获取 | `players/list` 不带坐标；要坐标得按名字逐个 `players/read`，200 人服就是 200 次 HTTP/轮 |

带宽量级对比（同一份数据）：

| 方案 | 一次视口刷新 |
| --- | --- |
| REST 逐格读 | 不存在该端点；即便有，30,000 格 × JSON 至少几 MB |
| 插件 `/section` | 一段 30,000 格 = 100–129 KB（RLE 二进制，15 字节/格） |
| 插件 `/versions` | 16 段 = **136 字节**；没变就一个字节都不用下 |

限流：`config.json` 里有 `RESTMaximumRequestsPerInterval: 5` / `RESTRequestBucketDecreaseIntervalMinutes: 1`，
但 6.2.1 实测连发 8 次 `/v2/server/status` 全部 200（`Rests.Rest` 里只有 `tokenBucket` 自减，`OnRequest` 没查到拦截逻辑）。
即便如此，REST 是「一请求一份 JSON」的形状，天然不适合 1–10 Hz 的高频采样。

## 4. 最终分工

```
┌─────────────────────────────┐        ┌──────────────────────────────┐
│ TShock REST :7878           │        │ MapViewer 插件 :7788         │
│ 状态 / 玩家资料 / 管理动作   │        │ 只做高频、二进制、REST 没有的 │
│ （将来的操作面板全走这里）   │        │ /hello /versions /section    │
│                             │        │ /entities（NPC/掉落物/时间）  │
└─────────────────────────────┘        └──────────────────────────────┘
```

- **插件保持薄**：目前 4 条只读路由 + 1 条调试写格（`Debug` 开关默认关）+ 1 条调试读格。业务逻辑只有「把 `Main.tile` 编成 15 字节记录」和「把实体快照成一段 JSON」，没有权限、没有账号、没有命令，这些全交给 TShock 本体。
- **REST 负责「人和服务器」**：在线列表、单玩家详情、踢/杀/禁言/封禁、广播、存档、清怪、执行命令 —— 也就是用户后面要的「操作面板」。
- **插件负责「世界和实体」**：只有它能给出方块数据、NPC/掉落物、游戏内时间。
- 客户端当前的在线人数、玩家坐标来自插件 `/entities`（1 次请求拿全量 10 Hz）。若以后要分权，可改成：人数/名单走 REST（低频），坐标/血量走插件（高频）。

## 5. 复现

```powershell
# REST（令牌走查询串）
Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:7878/v2/server/status?token=v2test' | Select -Expand Content
Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:7878/v2/world/read?x=2100&y=600&token=v2test'   # 期望 404

# 插件
Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:7788/hello' | Select -Expand Content
Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:7788/versions?sx0=8&sy0=3&sx1=11&sy1=6' | Select RawContentLength
```

## 6. 结论

走 REST 的方向是对的，但能走的只有「人和服务器」这一半；方块与实体必须留在插件里，否则等于放弃实时画面。
插件的正确做法不是「功能多」，而是「一条通道传最多数据」——现在的 `/section`(100 KB/段) + `/versions`(136 B/16 段) 就是这个思路。
真正的臃肿风险是将来把权限、命令、存档都塞进插件，这部分全部拒绝，改用 REST。