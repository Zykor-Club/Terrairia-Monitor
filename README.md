# Terrairia-Monitor — 泰拉服务器地图监视器

一个泰拉服务器的地图与在线玩家监视客户端。

泰拉瑞亚服务端地图的实时可视化：插件从 TShock 内存读取 `Main.tile`，桌面客户端按原版素材 16px/瓦片渲染，支持缩放、平移、实体追踪与远程操作。

## 状态

| 项 | 状态 |
| --- | --- |
| 需求与方案 | ✅ 已定（L2：实时瓦片 + 实体 + 操作） |
| 目标环境 | TShock 6.2.1 / Terraria 1.4.6.1，本地测试优先 |
| 文档 | ✅ 设计方案 / 通信协议 / 界面设计规范 + 实现记录 06–12 |
| 界面 | ✅ 视觉语言定稿（UI Moments 单色令牌），有静态预览 |
| 服务端插件 | ✅ `plugin/`（TShock 插件，HTTP 分段 + 实体快照） |
| 客户端 | ✅ `client/`（离线 .wld 兜底 + 实时通道 + 16px 真实贴图 + 小地图配色） |
| 仍缺 | ⏳ 其它群系的远景层与云、部分专用绘制（绳子/矿车/藤蔓）、`GetTileBaseOption` 的全部 option |

## 文档

| 文档 | 内容 |
| --- | --- |
| [docs/01-设计方案.md](docs/01-设计方案.md) | 调研结论、架构、渲染方案、权限、里程碑、风险 |
| [docs/02-通信协议.md](docs/02-通信协议.md) | 二进制协议逐字段定义、RLE、时序、错误码 |
| [docs/03-界面设计规范.md](docs/03-界面设计规范.md) | 设计令牌、布局、组件映射、动效与中文文案规范 |
| [docs/04-视觉方案对比.md](docs/04-视觉方案对比.md) | 4 套视觉方案对比与主题切换方式 |
| [docs/05-前端外壳与令牌.md](docs/05-前端外壳与令牌.md) | 外壳 HTML、令牌落地、组件状态 |
| [docs/06-离线渲染.md](docs/06-离线渲染.md) | 读 .wld 离线出图（第一版平均色管线） |
| [docs/07-真实贴图渲染.md](docs/07-真实贴图渲染.md) | 真实 16px 贴图、选帧、液体、光照、墙选帧、小地图配色 |
| [docs/08-Codex桥接排查.md](docs/08-Codex桥接排查.md) | Codex 桥为什么投递失败、怎么修、日常命令 |
| [docs/09-Codex后端评审.md](docs/09-Codex后端评审.md) | Codex 对插件线程/容量/背压/安全的评审（seq 41 全文） |
| [docs/10-实时数据服务.md](docs/10-实时数据服务.md) | 插件 HTTP 协议、分段格式、实体快照、客户端接入 |
| [docs/11-OpenTerraria评估.md](docs/11-OpenTerraria评估.md) | Open-Terraria 哪些能抄、改进顺序 |
| [docs/12-油漆模型.md](docs/12-油漆模型.md) | 油漆 = 通道槽重排（对着 TileShader 字节码验证） |
| [docs/13-Codex渲染评审.md](docs/13-Codex渲染评审.md) | 选帧/油漆/光照/性能的评审原文与落地清单 |
| [docs/14-光照审计seq52.md](docs/14-光照审计seq52.md) | 光照 14 条回归的审计原文 |
| [docs/15-时间与天光.md](docs/15-时间与天光.md) | 游戏内时刻换算、天光曲线、时间条与服务器时间同步 |
| [docs/16-REST与插件分工.md](docs/16-REST与插件分工.md) | TShock REST 端点实测清单、缺什么、为什么方块/实体必须留在插件 |
| [docs/17-实体层.md](docs/17-实体层.md) | NPC/弹幕/掉落物的真实贴图、帧数表、绘制锚点与已知差距 |
| [docs/18-桌面客户端.md](docs/18-桌面客户端.md) | C#/WebView2 桌面壳：菜单、虚拟主机、配置、发布 |
| [docs/19-桌面壳验收记录.md](docs/19-桌面壳验收记录.md) | 本机 WebView2 运行时崩溃的实测证据与排查清单 |
| [docs/20-Tauri桌面壳.md](docs/20-Tauri桌面壳.md) | 推荐桌面壳：Tauri 2 原生菜单、窗口状态、回环服务和 NSIS 打包 |
| [docs/21-操作面板.md](docs/21-操作面板.md) | TShock REST 操作面板：同源反代绕 CORS、踢/封/禁言/广播、端点与限制 |
| [docs/22-远景背景.md](docs/22-远景背景.md) | 地表远景层：九种群系样式的远山 + 树线、群系判定投票、三个判定失效的坑 |
| [docs/23-云层.md](docs/23-云层.md) | 三层云（远/中/近）的原版公式、屏幕空间绘制、染色与漂移 |
| [docs/24-树木渲染.md](docs/24-树木渲染.md) | 树干 20×20 群系偏移、树冠样式表、treeX/treeStyle/TreeTops、验证 |
| [docs/25-缩放覆盖与分块对齐.md](docs/25-缩放覆盖与分块对齐.md) | 覆盖率门、缺块逐块垫底、分块像素吸附（Codex ROI 1/2）、4.8× 分割线与 `?dpr=` 复现 |
| [docs/26-液体WebGL2.md](docs/26-液体WebGL2.md) | 液体 GL 实验：程序生成水面轮廓与瀑布条带 |
| [docs/29-微光渲染.md](docs/29-微光渲染.md) | 微光：原版公式表、四角插值、1px 膨胀与分块吸附 |
| [docs/30-瀑布.md](docs/30-瀑布.md) | 瀑布：找源规则、走向、帧时钟、雨幕剔除与实测 |
| [docs/31-资源覆盖盘点.md](docs/31-资源覆盖盘点.md) | 素材/动画/粒子覆盖率盘点与优先级 |
| [docs/27-特殊方块绘制.md](docs/27-特殊方块绘制.md) | 轨道与装饰层、斜坡和半砖液体掩码、岩浆去草、睡莲与香蒲、树冠接点 |
| [docs/33-对账台账.md](docs/33-对账台账.md) | 已知近似/未实现项逐条挂原版行号（借 Open-Terraria 台账格式） |
| [待办.md](待办.md) | 待办清单：按难度 1–5 升序，含归属、依赖与验收方式 |

## 关键事实（供后续开发对照）

- 瓦片结构 14 字节：`Terraria\Tile.cs:8-24`；世界数组 `Main.tile`：`Terraria\Main.cs:1715`。
- 分块 200×150：`Terraria\Main.cs:1099-1101`；帧化已在服务端完成：`WorldGen.TileFrame`（`WorldGen.cs:81971`）、`Framing.WallFrame`（`Framing.cs:326`）。
- 1.4.5.8 与 1.4.6.1 的 TileID/WallID/ItemID/NPCID 完全一致，1.4.6.1 素材可直接用。
- **参考实现**：Open-Terraria（1.4.5.8 的 Web 重写）可直接当视觉/算法参考——用户认可 1.4.5.8→1.4.6 的方块与贴图数据变化极小。液体/微光/扭曲的具体对照见 `docs/11` §8。
- 素材：`<Terraria>/Content/Images`（15134 个 xnb / 30MB），用 `node tools/build-assets.mjs` 一键转成 `client/assets/`。**仓库不附带游戏素材**（版权属 Re-Logic）。

## 快速开始

```bat
:: 1. 生成贴图（只需一次；换成自己的 Terraria 安装路径）
node tools/build-assets.mjs "D:/Steam/steamapps/common/Terraria/Content/Images"

:: 2. 启动网页客户端（离线读一个 .wld）
node client/dev-server.mjs 7800 "C:/Users/me/Documents/My Games/Terraria/Worlds/World.wld"

:: 3. 或者编译桌面版
cd tauri && cargo build --release
```

实时模式需要先编译 `plugin/` 并放进 TShock 的 `ServerPlugins/`，客户端用 `?live=127.0.0.1:7788` 连；协议见 `docs/02`、`docs/10`。

## 目录结构

```
client/         网页客户端（原生 ES modules + Canvas2D，无构建步骤）
  src/world/    世界解析、选帧、贴图分块、光照、液体、背景、实体
  assets/       从本机 Terraria 生成的 PNG（不入库，见 assets/README.md）
plugin/         TShock 插件（C#，HTTP 分段 + 实体快照）
tools/          素材导出、代码生成、逐项自检（check-*.mjs）
tauri/          Tauri 2 桌面壳
shell/          C#/WebView2 桌面壳（历史方案，见 docs/18/19）
docs/           设计与实现记录
```

## 工具

| 工具 | 用途 |
| --- | --- |
| [启动 MapViewer (Tauri).cmd](<启动 MapViewer (Tauri).cmd>) | 启动已构建的桌面版，可带一个 `.wld` 路径 |
| `tauri/` | `cargo build --release` 编译桌面壳，`cargo tauri build --bundles nsis` 打包安装器 |
| `tools/build-assets.mjs` | **一键**跑下面全部素材导出脚本（读 `TERRARIA_IMAGES` 或第一个参数） |
| `tools/build-sprites.cjs` | xnb → `client/assets/{tiles,walls,treetops,...}`（753 方块图集 + 366 墙图集 + 树） |
| `tools/build-entity-sprites.cjs` | 实体 xnb → `client/assets/{npc,projectile,item}/<type>.png`（697 + 1137 + 6134 张） |
| `tools/build-liquids.cjs` | `Liquid_*` / `LiquidSlope_*` xnb → `client/assets/{liquid,liquid-slope}/<style>.png`（斜坡背后的水层） |
| `tools/build-backgrounds.cjs` | 远景层 xnb → `client/assets/background/<id>.png`（九种群的远山与树线） |
| `tools/build-clouds.cjs` | 云 xnb → `client/assets/cloud/<n>.png`（42 张） |
| `tools/render-minimap.mjs` | 离线整世界小地图 PNG（原版 MapHelper 配色 + 光照下限） |
| `tools/verify-paint-shader.mjs` | 30 种油漆与 `TileShader.xnb` 字节码对拍 |
| `tools/compare-framing-rig.mjs` | 选帧解释器与 Open-Terraria 金标对拍（需 FTW 世界） |
| `tools/bench-framing.mjs` | 选帧性能基准（µs/格） |
| `tools/gen-map-colors.mjs` | 把 `MapHelper.Initialize()` 转译成 `client/src/world/map-colors.js` |
| `tools/check-light.mjs` | 光照回归测试（14 条，对照原版 Color 语义，容差 ±2） |
| `tools/check-framing-merge.mjs` | 选帧合并自检（泥土/石块 `mergeX` 静态语义、泥土口袋取内部帧） |
| `tools/check-chunk-seam.mjs` | 分块接缝自检（分数缩放 × 非整数 DPR，统计半透明边界像素，并输出 before/after 对比图） |
| `tools/gen-map-options.mjs` / `check-map-options.mjs` | 小地图配色 option 表（GetTileBaseOption/GetWallBaseOption）生成与自检 |
| `client/dev-server.mjs` | 本地静态服：`node dev-server.mjs [端口] [世界.wld]` |
