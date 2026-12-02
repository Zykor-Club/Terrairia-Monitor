# Open-Terraria 参考评估

> 对象：https://github.com/SandboxWorldOnline/Open-Terraria（已 clone 到 `_analysis/ref/Open-Terraria`，20,418 文件）
> 目的：用户 m04429 问「有没有值得抄、我们该改进什么」。本文是我（DSH）的独立结论；Codex 的评审另行合并。

## 1. 它是什么

- Terraria **1.4.5.8 的 Web 重写**，不用任何游戏引擎，TypeScript 约 150 万行（引擎 47 万手写 + 测试 45 万 + 探针 46 万）。
- 渲染 Canvas2D + WebGL2 混合，部分逻辑进 Web Worker / WASM，目标 120 fps。在线：https://sandboxworld.online
- 支持 .wld/.plr 导入导出、mod、材质包；**多人服务端仍在开发**（README 明确写 WIP）。
- 它不是「服务端发数据、客户端渲染」的工具，而是一个完整客户端 + 半成品服务端。**我们和它的定位不同**：我们是「TShock 实时数据 + 轻客户端」，它没有可用的实时服务端通道。

## 2. 最值得抄的：把反编译 C# 机械转译成数据/程序（方法论）

它有一整套 `tools/extract-*.mjs`，直接把反编译源码里的巨型 switch 翻译成 JSON 程序或查表，再由几百行求值器执行。这条路比手写移植快一个数量级，而且**我们对 1.4.6.1 也跑得通**（下面第 3 节已实测）。

## 3. 已实测：完整选帧程序（TileFrameCosmetic）可以机械移植

现状：我们的 `MapViewer/client/src/world/frames.js` 只移植了通用 3×3 表 + 兜底 + `Main.tileLargeFrames`，斜坡/半砖、绳子、平台、仙人掌、藤蔓、草皮专用表都没做——这正是「边角不对」和「地表观感差」的根因。

做法与结果：

- 把它的 `tools/extract-tileframe-cosmetic.mjs` 改成本仓库的 `MapViewer/tools/extract-tileframe-1461.mjs`。
  - `SRC` 改指向 `_analysis/decompiled/terraria1461n/Terraria/WorldGen.cs`（原为 `Terarria1457/...`）。
  - 区域改为 `START=82050, END=85461`：即 `WorldGen.cs:82044` 外层 `switch (num)` → `:82050` 内层 `switch (num)`（132 个变体 case + default 全域）→ `:85461` 块闭合。原文 1.4.5.7 用 82684–86071。
  - `SKIP_LINES` 改为跳过 82362–82368（`Main.tileLargeFrames==1` 的 2D 变体数组字面量，行式解析器不支持，且解释器里该分支恒不达）。
  - 新增放行：`TileFrameCosmetic` 递归调用（1.4.6 新增的邻居重算，映射到求值器的 `TileFrame`）、标识符 `tileReframeCount`（1.4.6 新增的 25 次重算保护静态量）。
- 产物：`MapViewer/tools/out-tileframe-1461.json`（396 KB）—— **89 条顶层语句 / 307 个 if / 1010 次赋值 / 125 次调用 / 132 个变体 switch**，消费到第 85461 行不剩。
- 对照 Open-Terraria 的 1.4.5.7 产物：305 if / 997 赋值 / 121 调用 / 132 switch —— 差异正好是 1.4.6 新加的 `tileLargeFrames==2` 分支、`tileReframeCount` 与邻居递归。**说明这份程序是 1.4.6.1 真值，不是近似。**

还差的（下一步工作量）：

1. 求值器：它的 `src/render/VanillaFraming.ts`（866 行）提供运行环境——类型集合（`MERGE_DIRT`/`VANILLA_TILE_ROPE` 等，从 `Main.cs:6948-10457` 与 `TileID.Sets` 逐行提取）、邻居分类、`TileMergeAttempt*` 语义、`mergeUp/Down` 静态旗、最终帧写入。我们得把它改写成不依赖 `TileStore` 的普通 JS（直接对我们的 `world.tiles` 数组取值）。
2. 类型集合表：需要我们自己从 1.4.6.1 的 `Main.cs` / `TileID.Sets` 提取一份（同样是机械活，可复用它的提取器思路）。
3. 接线：`tileSource()` 命中非 importance 类型时改为查这张程序；缓存按 Open-Terraria 的做法（`vanillaFrameCache` + 按坐标失效）。

## 4. 其他可直接抄的东西

| 模块 | 路径（`_analysis/ref/Open-Terraria/`） | 对我们有什么用 |
| --- | --- | --- |
| 原版小地图配色 | `src/data/vanillaMapColors.ts` + `src/data/vanilla-mapcolors.json` + `tools/extract-mapcolors.mjs` | 我们现在的小地图配色是从 **TEdit** 抄的（`client/src/world/tedit-colors.js`）。原版 `MapHelper.Initialize()` 的全表（tile 13 变体 / wall 2 变体 / 液体色 / 天空渐变端点）才是游戏内观感。提取器要从 `Terraria.Map/MapHelper.cs` 读，版本白名单只放 1457/1458，改成 1461 即可 |
| 光照衰减全表 | `src/lighting/lightTables.ts`（229 行） | `WATER_DECAY_BY_STYLE` **13 种水体各自的 RGB 衰减**（腐化/丛林/神圣/血月…），我们只有一套 `(0.88,0.96,1.015)*0.91`；还有 `DECAY_CRACKED 0.80`、`NIGHT_VISION_MUL 1.03`、blackout/blind |
| 光照引擎 | `src/lighting/LightingEngine.ts`(44KB)、`TileLightScanner.ts`(72KB)、`SkyColor.ts`(28KB)、`Horizon.ts` | 我们的 `light.js` 是 12 轮双向松弛 + 简化天光；他们有天光按地平线渐变、天空色随时间、worker 化。用户一直说「光照还是有问题」，这是最直接的参照 |
| 液体多 pass | `src/render/VanillaLiquidRenderer.ts`(3737 行) | P2 可见液位（干燥格被同型液体夹住时取两侧均值）、P3 瀑布拖尾（水 10 / 岩浆 3 / 蜂蜜 2）、P4 四壁插值。我们只对齐了 FrameOffset 与水面行 |
| 水面波动 | `src/render/WaterWaves.ts`(1653 行) | 原版 1.4.4+ 波形模拟的 **CPU 移植**（`WATER_DAMP = 2^-0.05514…`、`waveProcessorStep`、`RippleShape`、四档质量）。我们现在是 Canvas2D 画的 2px 假高光带 |
| 8 向选帧 | `src/render/VanillaTiler.ts` 的 `mask8`/`autoFrameAt` | TEdit `SelfFrame8Way` 的 47 项查找表（位序 U1 L2 R4 D8 UL16 UR32 DL64 DR128，变体 `(x*7+y*11)%3`），用于 255–268 这类自帧化方块 |
| 树木/仙人掌 | 同上 `drawTreeCell` / `drawCactusCell` | 我们已有 `trees.js`（树冠/树枝），仙人掌没有 |
| 分块烘焙 worker | `src/render/ChunkCache.ts`(908) + `ChunkBake.ts`(536) | 它是 **16×16 格**一块 + 主线程/Worker 同源烘焙内核。我们是 64×64 格（1024×1024 画布）+ 主线程，首次构建 65–77 ms，拖动会顿 |
| 动画/润色 | `TileAnim.ts`、`TileGlow.ts`、`TileShine.ts`、`TintAtlas.ts`、`WindSway.ts`、`NatureParticles.ts` | 火把/瀑布帧动画、发光块、涂料图集、树木随风、萤火虫——「效果一般般」的解药在这几个文件里 |

## 5. 不建议抄的

- **整套架构**：150 万行、自有 `TileStore`/`SpriteAtlas`/WebGL2 管线/WASM，fork 进不来。我们只需要搬算法与数据表。
- **它的多人服务端**：README 自称 WIP；我们的 `MapViewerPlugin`（TShock 进程内读 `Main.tile` + HTTP 分段 + 实体快照）已经比它完整。
- **它的 WebGL2 路径**：只有在我们分块缓存持续超 16.7 ms 时才值得上（Codex seq 41 也是这个结论）。

## 6. 结合用户「效果一般般」的判断，我建议的改进顺序

1. **选帧全表**（第 3 节，已备好程序 JSON）+ 仙人掌/绳子/平台 → 边角与地表硬伤。
2. **原版小地图配色**替换 TEdit 配色 → 低缩放下第一眼观感。
3. **光照**：13 种水体衰减 + 天空色/地平线 + 夜晚/血月 → 用户反复提的问题。
4. **液体**：真波形（WaterWaves 移植）+ 可见液位/瀑布拖尾。
5. **分块烘焙 worker 化 + 块尺寸降到 32×32** → 拖动流畅度。
6. 动画层（瀑布帧、火把、树木摇曳）。

## 7. 复现命令

```powershell
cd 'C:\Users\星梦\Desktop\02_TShock服务器'
node MapViewer\tools\extract-tileframe-1461.mjs MapViewer\tools\out-tileframe-1461.json
# 期望输出（stderr）：外层 cases: 385,446,447,448,default / default 分支顶层语句数: 89
#                  语句统计: {"if":307,"assign":1010,"call":125,"switch":132,...} / 消耗至行: 85461 / 85461
```

若要重跑原文的提取器（它的 1.4.5.7 版本），需把 `tools/extract-tileframe-cosmetic.mjs` 的 `SRC` 指到 `_analysis/ref/...` 之外的 `Terarria1457/` 树，我们没有该树。

## 8. 液体观感三件套（2026-11-30 追加，用户 m15120 / m15162）

**版本口径**（用户 m15162）：「1.4.5–1.4.6 实际建筑物块什么的其实改变不大，特别是 1.4.5.8–1.4.6 这段」⇒ Open-Terraria 的 1.4.5.x 实现**可以直接当参考实现读**，不必等它升级。要留意的只有两处：它锁的帧表是 1.4.5.7（我们已有 1.4.6.1 的选帧程序，见 §3），以及它是 WebGL2、我们是 Canvas2D（落地方式要改写，公式照抄）。

### 8.1 原版「人在液体里」= 三层叠加，不是粒子

- **前景液体在实体之后合成**：`Main.DrawLiquid(bool bg, …)`（`Main.cs:59111`）→ `bg` 时 `TilesRenderer.DrawLiquidBehindTiles`，然后 `LiquidRenderer.Instance.DrawNormalLiquids(…, bg, waterOnly)`（`:59123`），非 waterOnly 再 `DrawShimmer`（`:59126`）。⇒ 玩家下水/下岩浆被那层半透明液体「染色」，这就是主要观感。
- **全屏后处理 `WaterDistortion`**：`Initializers/ScreenEffectInitializer.cs:41` `Filters.Scene["WaterDistortion"] = new Filter(new WaterShaderData("FilterWaterDistortion")…)`；仅 `Main.WaveQuality > 0` 开。门控：`aD=min(100·waterAlpha(位移后UV),1)`、`aU` 同理、`f=min(100·(aD+aU),1)`、`gate=f·(1−|Δα|·(1−|2w+Δα−1|))`、`out=lerp(scene(uv),scene(uvD),gate)`。
- **波场强度来自 wet 实体**：`GameContent/Shaders/WaterShaderData.cs:232-266` 遍历 `Main.player[]`，对 `wet` 的画编码速度方向的色块进 1/4 分辨率 target，`wetCount` 再 `QueueRipple`；NPC `:192-231`、弹幕 `:267+`；`_useViscosityFilter = Main.WaveQuality >= 3`（`:114`）。
- **湿身是客户端本地算的**：`Collision.WetCollision(Vector2, int, int)`（`Collision.cs:1575`）⇒ 我们的实时查看器**不需要改插件协议**，拿玩家坐标 + 本地 `.wld` 液体数组即可。
- 剩下才是真粒子（入水水花、气泡 dust），属锦上添花。

### 8.2 微光 = 顶点色 + sparkle + 透明度衰减，不是全屏扭曲

- `GameContent/Liquid/LiquidRenderer.cs`：`DrawShimmer`（`:683`）、`SetShimmerVertexColors`（`:746`）、`GetShimmerWave`（`:762`）、`GetShimmerGlitterColor`（`:767`）、`GetShimmerBaseColor`（`:804`）+ 16 帧 sparkle。
- 浸在微光里的方块/墙吃同一套色：`TileDrawing.cs:1223`、`:4179`，`WallDrawing.cs:156/175`。
- 实体「虚化」= `shimmerTransparency` 逐帧衰减（`Main.cs:26855-26859`）+ 全局 `Main.shimmerAlpha / shimmerDarken`（`:1001/1003`，参与颜色与光照：`:17516`、`:22041-22046`）。
- ⇒ 不写 shader 也能到 ~80% 观感；要 100% 才需要 GLSL 化波场。

### 8.3 参考实现清单（可直接抄公式）

| 文件（`_analysis/ref/Open-Terraria/`） | 内容 | 抄什么 / 注意 |
| --- | --- | --- |
| `src/render/GLWaterDistortion.ts` | obj19 完整移植 | 上面那套门控公式；**噪声场必须锚世界坐标**，否则走动时涟漪跟着角色跑（它头注释里记了这个坑） |
| `src/render/WaterWaves.ts` | 波形 CPU 移植 | `WATER_DAMP`、`waveProcessorStep`、`RippleShape`、四档质量 |
| `src/render/VanillaLiquidRenderer.ts` | 液体 op batch + 微光顶点色 | P2 可见液位、P3 瀑布拖尾（水 10 / 岩浆 3 / 蜂蜜 2）、P4 四壁插值 |
| `src/render/GLScreenFilters.ts` / `GLWorldCompose.ts` | 全屏滤镜与合成顺序 | 以后上 WebGL 覆盖层时照它排 pass |
| `docs/c13c-shimmer-wave-glsl-design.md` | 微光波场 GLSL 设计 | 公式与常量（`36469u`/`18012u` 白噪声混洗） |

### 8.4 我们的落地顺序（Canvas2D 版）

1. **前景液体层盖实体**（难度 2，收益最大）：实体层之上按液体种类叠半透明覆盖，玩家被染色 —— 原版观感的 70%。**已实现（2026-12-01）**，见 8.5。
2. **屏幕效果层**（难度 3–4）：`wet` 本地算 + obj19 门控；Canvas2D 可用低分辨率离屏 + `globalCompositeOperation` 近似，或单开一个 WebGL canvas 只做这一层。
3. **微光顶点色**（难度 4）：逐格算 4 角色乘贴图 → 叠 sparkle → `shimmerTransparency` 淡出近似「虚化」。

三步都不需要服务器改协议。

### 8.5 已实现：前景液体盖实体（`liquid-overlay.js`）

- 文件：`MapViewer/client/src/world/liquid-overlay.js`，导出 `drawLiquidOverlay(ctx, world, cam, s, boxes)`。
- 取色：`TINT = [[9,61,191],[253,32,3],[255,156,12],[255,214,255]]`，采样自 `assets/water/{0,1,11,14}.png` 的体色格 (24,56)；种类位与 `liquid.js` 一致：`(flags & F_SHIMMER) ? 3 : clamp(((flags>>4)&3)-1, 0, 2)`（`wld.js` 的 `F_LIQUID_SHIFT = 4`、`F_SHIMMER = 0x40`）。
- 混合：`ctx.save()` → `globalCompositeOperation = 'source-atop'`（只染已经画出来的精灵像素，空气和背景不受影响）→ 按实体 AABB 推出格范围，逐格 `fillRect`，alpha = `ALPHA[type] * min(1, liquid/255)` → `restore()`。
- `ALPHA = [0.5, 0.55, 0.5, 0.35]`（水/岩浆/蜂蜜/微光）：**故意取原版的一半左右**。原版 `LiquidRenderer` 水 0.6、岩浆 0.95、蜂蜜 0.95，实机上岩浆里的人几乎完全看不见；查看器的目标是「看得出谁在什么液体里」，0.55 能保留轮廓（6× 放大对比：岩浆里 NPC 从实色精灵变成橙色剪影，玩家圆点变橙、外圈保持青色）。
- 接线（`MapViewer/client/index.html`）：`drawEntities()` 收集玩家/敌怪/掉落物/弹幕的 AABB → 玩家先画填充圆点（参与染色）、外圈与名字延后 → `drawLiquidOverlay` → 再画外圈与名字。开关 `?liqover=0`；染色格数写到 `window.__mv.liqOverlayCells` 便于自检。离线注入实体（`window.__mv.setEnts`）同样生效，`tick()` 的绘制条件从 `if (LIVE)` 放宽为 `if (LIVE || ents)`。
- 自检：`MapViewer/tools/check-liquid-overlay.mjs` —— 合成世界四液体各一格 + 白精灵，断言水 132/158/223、岩浆 254/132/116、蜂蜜 255/206/134、微光 255/241/255、半液量 193/206/239、干燥格不染、精灵外透明；再加载 West.wld 在 `(740,2276)` 断言染到 16 格。全绿。
- 未做（留给后续）：屏幕级 `WaterDistortion` 波场（第 2 步）、微光 sparkle（第 3 步）；玩家真正的外观精灵（现在是圆点标记）以后接 `PaperDoll` 时染色会自动生效。

## 9. 版本口径的证据：1.4.5.8 → 1.4.6.1 哪些文件真的变了（2026-12-02）

用户 m19622 指出 1.4.5.8→1.4.6 基本是修 bug + 全平台联机、没有新内容。用两份反编译树做文件级哈希比对，结论基本成立，可以据此决定「Open-Terraria 的 1.4.5.x 实现能整块搬」的范围。

比对目录：`_analysis/decompiled/terraria1458n` 与 `_analysis/decompiled/terraria1461n`（SHA-256 整文件比对）。

| 文件 | 大小 (1458 → 1461) | 结论 |
|---|---|---|
| `Terraria/GameContent/Drawing/TileDrawing.cs` | 307177 → 307177 | **完全相同** |
| `Terraria/WaterfallManager.cs` | 32888 → 32888 | **完全相同** |
| `Terraria/ID/TileID.cs` | 57281 → 57281 | **完全相同**（无新方块） |
| `Terraria/ID/NPCID.cs` | 245470 → 245470 | **完全相同**（无新 NPC） |
| `Terraria/Lighting.cs` | 14925 → 14925 | **完全相同** |
| `Terraria/GameContent/TilePaintSystemV2.cs` | 14283 → 14283 | **完全相同** |
| `Terraria/Cloud.cs` | 10448 → 10448 | **完全相同** |
| `Terraria/GameContent/BackgroundChangeFlashInfo.cs` | 1432 → 1432 | **完全相同** |
| `Terraria/ID/ItemID.cs` | 359969 → 359887 | 只删了一个 Set `NoMeleeSpeedBonus`（配合 `Player.cs` 的近战速度修复） |
| `Terraria/ID/ProjectileID.cs` | 74825 → 74877 | 新增 `TrapBomb = 1136`，`Count` 1136→1137；`SkipDamage_EVP`/`IsABombWithFuse` 加入 1136 |
| `Terraria/ID/MessageID.cs` | 7713 → 7846 | 新增 `ServerInfo = 163`、`PlayerPlatformInfo = 164`、`CustomServerAck = 165`（全平台联机） |
| `Terraria/GameContent/Liquid/LiquidRenderer.cs` | 28229 → 27989 | **有真实行为改动**（62+/77−）：可见液面沿列传播不再跳过末尾 10 行、去掉 `ptr2 += 10` 的指针跳跃、边界变量重排 |
| `Terraria/Player.cs` | 1458646 → 1457037 | 逻辑改动（召唤物计数缓冲、快速喝药、近战速度）+ 新增 `PlatformUser` 字段，非绘制 |
| `Terraria/Main.cs` | 2215280 → 2225136 | 416 个 hunk，**绝大多数是 UI/变量重编号**；新增 `MouseText_DrawServerInfo`、`DrawInviteButton`（跨平台邀请）、WoF 绘制区域记录；世界绘制主流程未改 |

结论：
1. **内容表零增长**（TileID/NPCID 整文件相同），`TileDrawing`/`WaterfallManager`/`Lighting`/`TilePaintSystemV2`/`Cloud` 也整文件相同 ⇒ 这些模块的 1.4.5.8 转译（含 Open-Terraria 的现成 TS 实现）**可以直接当 1.4.6.1 用**，不需要逐行复核。
2. 唯一需要重做的是 `LiquidRenderer` 的可见液面传播（我们 `liquid.js` 的 `openTop/isSurface` 判定就在这一块）与 `Main.cs` 里的绘制入口编排；`Player.cs` 的改动是玩法逻辑，不影响纸娃娃外观。
3. 因此「不能整体复用 Open-Terraria」的理由是**架构/技术栈**（它自带世界模型与资源链），不是版本锁；按模块搬时，上面 SAME 的文件优先。

复现命令（在 `_analysis/decompiled` 下）：

```powershell
git diff --no-index --stat 'terraria1458n/Terraria/GameContent/Liquid/LiquidRenderer.cs' 'terraria1461n/Terraria/GameContent/Liquid/LiquidRenderer.cs'
Get-FileHash 'terraria1458n/Terraria/GameContent/Drawing/TileDrawing.cs','terraria1461n/Terraria/GameContent/Drawing/TileDrawing.cs'
```

## 10. 复用路线（2026-12-02）

前提：§9 已证明 1.4.5.8 的渲染相关 C# 与 1.4.6.1 整文件相同，而 Open-Terraria 本身也是 TypeScript ⇒ 复用的主要成本是「剥掉它的世界/图集/GL 依赖」，不是语言翻译或版本适配。仓库路径：`_analysis/ref/Open-Terraria/src`。

### 10.1 A 类：直接搬常量与算法（当天见效）

| 文件 | 大小 | 能拿到什么 | 我们的对应 |
|---|---|---|---|
| `render/VanillaFraming.ts` + `data/generated/tileframe-program.json` + `tileframe-codegen.js` | 52.7KB + 408KB + 257KB | 选帧程序与 frame set 分支 | 我们 `framing-program.js` 135KB、对拍 88.2% ⇒ 用它做差分定位剩余 11.8% |
| `render/TileFlames.ts` | 52KB | 家具火焰样式表（candle/candelabra/chandelier/lamp）、wobble 种子 | 我们只有火把；家具火焰可直接搬表 |
| `render/TileAnim.ts` | 22.7KB | 动画类型/帧时钟 | 与 `gen-tile-anim` 的 91 条时钟交叉校验 |
| `render/MapColors.ts`、`lighting/lightTables.ts` | 12.8KB + 13.7KB | 小地图调色、光照表 | 与 `map-colors.js` / `light.js` 对拍 |
| `fx/VanillaDust.ts` | 101KB | Dust 参数表 | 粒子三件套（Codex seq 169）之后的第二批 |

### 10.2 B 类：剥依赖移植（每项 1–2 天，需适配我们的 typed array）

- `render/VanillaLiquidRenderer.ts`（238KB）：WaveMask / 水面位移 —— 我们目前只有每格 2px 高光，这是最大的观感缺口。它 import `GLSpriteLayer`/`wasm`，只取数学段（`waveProcessorStep`、顶点色、`visibleLiquidLevel` 传播）。
- `render/WaterfallRenderer.ts`（31KB）：拐角/溅射/顶部溢流口 = 瀑布 B 级。
- `render/BiomeBackground.ts`（123KB）：地下群系远景，与我们 seq 159 的实现交叉校验、补差。
- `render/TileGlow.ts`（13.8KB）、`TileShine.ts`（104KB）、`WindSway.ts`（59KB）：发光/反光/风摆。
- `wld/`（205KB）：与 `wld.js` 对拍（.wld v326 字段）。

### 10.3 C 类：只看架构，不搬代码

`ChunkBake.ts`（33KB）、`ChunkCache.ts`（52KB）、`GLSpriteLayer.ts`（132KB）、`workers/`（17 文件）：分块烘焙与 worker 化，等「性能门收紧」时再参考。`Renderer.ts`（1.9MB）、`entities/`、`net/`、`ui/`、`physics/` 不碰。

### 10.4 每项的统一流程

1. 在它的 TS 里找纯函数边界（它普遍把数学抽成 `export function`，例如 `waveProcessorStep`、`vanillaFrameUnified`）。
2. 只复制函数体，把 `TileStore` 访问换成我们的 `world.tiles.flags/type/liquid/slope`（列优先 `i = x*h + y`）。
3. 配 `tools/check-<name>.mjs`：合成世界 + **与 1.4.6.1 反编译公式逐值对拍**（不是与它的输出对拍，避免把它的 bug 一起搬进来）。
4. 浏览器同机位截图 diff。
5. 把新增语义与行号出处写进对应 docs。

### 10.5 注意事项

- 它代码里有大量 `★BJ…` 性能开关与 `?swperf=0` 测试钩子（`liqglSetForTest` 等），只取默认路径，别把开关体系带进来。
- 它用 `bigint` 随机种子与 wasm 波场；我们 CPU 单线程，取公式不取实现。
- 它的 `TileStore` 与我们的 `wld.js` 编号口径需要一次映射（对应 `TileMergeFamily.vanillaIdOf` 的位置）。


