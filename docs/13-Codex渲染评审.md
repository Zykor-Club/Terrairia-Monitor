# 13 · Codex 渲染实现评审（seq 47）

- 提问：用户 m06216「你去问一下GPT你的方法有没有问题，有没有需要优化的地方」
- 模型：GPT-6.2-Sol（通过 dsh-codex-bridge 投递，thread `01a225b4-2fa3-7f91-a657-86c020481cf9`）
- 时间：2026-11-29 13:08–13:15
- 说明：这次 worker 走 `--new`，而当时 `workerMain` 的 argv 少了 `-o`，答案只进了 JSONL 管道被丢弃；本条是从 `~/.codex/sessions/2026/11/29/rollout-2026-11-29T13-08-17-01a225b4-….jsonl` 里恢复出来的原文（`-o` 与「回复回投 bus」已补进 codex-push.mjs）。

## 已在收到评审后立刻修掉的三处（commit 前手工验证）

1. **变体恒为 0**（`client/src/world/framing.js`）：`VR()` 原来读 `sc.num6`，而程序第一条就 `num6 = 0`（WorldGen.cs:82348）→ 所有实心块都取 (18,18)。改为独立字段 `sc.VARIANT`，`VNUM()` 读 `sc.FNUM`；递归用 `variantAt(i,j)` 取目标格变体。验证：同一格 fnum 0/1/2 现在得到 (36,18)/(36,18)/(54,18)。
2. **失效坐标传成宽高**（`tex.js`）：`framing.invalidate(gx0-1, gy0-1, gw+2, gh+2)` → 签名是 (x0,y0,x1,y1)，已改 `(gx0-1, gy0-1, gx0+gw, gy0+gh)`。
3. **负相漆多乘了 alpha**（`tex.js` 方块/墙/树三处）：`paintColor(30)[3]=150` 被当整体透明度，原版烘焙只画 `Color.White`（TilePaintSystemV2.cs:34）。已去掉该乘法。

## 之后又修的一批（同一轮）

4. **光照亮度采样步进错**（`client/src/world/light.js`）：`cell` 原来按 `Math.ceil(w/16)` 建，再让 `tex.js:327` 用格坐标直接索引。但 `compute()` 的 `w/h` 单位本来就是「格」（一格一像素），等于把 16 格当一格，水面/岩浆高光整片串味。改成逐像素 `max(r,g,b)`，`cw=w`、`chh=h`。
5. **世界头偏移写死 102**（`client/src/world/wld.js`）：`worldSurface`/`rockLayer` 的位置依赖版本（`WorldFile.cs:2007-2097` LoadWorldFlags）。现在按版本累加：v<209 的 GameMode 字节 + 222/227/238/239/241/249/266/267/302 九个旗标 + v>=141 CreationTime(8) + v>=284 LastPlayed(8) + 固定 77。实测 v279/v319/v326 全部读出合理值：West 649/967、Secret 561/933、Big3 649/937、Starter v279 493/679。
6. **每 15 秒无条件清空分块**（`tex.js`）：`refreshSky()` 里 `chunks.clear()` 让静止画面周期性全量重建（84 块 ≈ 1.5–2 s 的活）。改成先取一次天际线签名，`skyY` 没变就不清。
7. **贴图预取**（`tex.js` + `index.html`）：新增 `tex.prefetch(x,y,w,h)`，`pullVisible()` 先用视口外扩 32 格预解码图集，再作废/重建分块。
8. **强制解码**（`tex.js`）：`img.onload` 只代表数据到了，解码可能拖到第一次 `drawImage`；改用 `img.decode()` 后再 resolve。
9. **把「累计等待」换成真成本**（`tex.js`）：新增 `stats().sheets` —— 唯一贴图的 `requested/loaded/decodeMs/bytes`。实时 4200×1200 视口实测：**302 张唯一图集、解码累计 99 s（并发 4，不是墙钟）、RGBA 位图约 100 MiB**；`phase.load 13.2 s` 是 84 块累计等待，多块等同一张图重复计入，不能当 CPU 成本。这也验证了评审说的「全量 1119 张 ≈ 330 MiB」，预载全部不可取。

10. **可见区域共用光照网格**（Codex ROI ④，`tex.js`）：分块各算一遍时，每块 64×64 都要带 48 格边距算 112×112 = 12,544 格，84 块就是 105 万格；现在按 192×192 格分块计算并 LRU 缓存最近 8 块，相邻块直接命中同一份光（`field.hits`），既省算力也不会在接缝上出现亮度差。低缩放（>25 万格）自动回退到按块算。
11. **只重建「已经缓存过」的块**（`tex.js` 的 `invalidate`）：首轮拉 9 个 200×150 分段会覆盖 600×450 格，原来无条件按块排队 = 80 个块、十几秒的活；改成只给当前缓存里的块标 `stale` 并入队，屏幕外的块等真的滚进视野时由 `drawWorld` 再排。
12. **一屏块数上限**（`tex.js`，`MAX_BUILD_CHUNKS = 40`）：缩得很远时一屏可能上百块，建完也没人看（低缩放本来就走 mapstyle 位图），超过上限直接不建，并清空待建队列。

### 优化前后（实时 PixelArt，z=16，同一机位）

| 指标 | 优化前 | 优化后 |
|---|---|---|
| 贴图块 / 累计建块 | 64 / 80 | **4 / 8** |
| 累计建块耗时 | 16,388 ms | **1,783 ms** |
| 光照累计 | 921 ms | **52 ms** |
| 唯一图集 / 位图 | 302 张 / 100 MiB | **190 张 / 63 MiB** |
| failed | 0 | 0 |

截图 `MapViewer/mockups/opt-after-live.png`（优化后实时画面，与优化前目视无差别）。

## 原文

最先修三处：**选帧变体被解释器清零、实时更新的缓存失效坐标传错、光照在图层合成后统一相乘。** 性能上先调整贴图加载和分块调度。现有计时无法证明 PNG 解码用了 11.7 秒，也无法证明 4 个并发把单块构建摊成了 36 ms。

## 1. 选帧：转译可以保留，当前执行语义有错

- **实际运行的变体恒为 0。** 生成程序在 82348 把 `num6` 置零，随后走 `resetFrame=true`，而 `VR()` 读的正是刚被清零的 `sc.num6`。我用实心石块做了最小复现，输入变体 0、1、2、3 全部返回 `(18,18)`。修这一步后还要修两件事：`if (v)` 会把实时包里合法的 0 当缺失，递归则沿用父格的 `env.variant`。实时用明确有效的服务端值，离线用显式缺失值，递归按目标格取变体。另一个漏项是 `tileLargeFrames == 1` 的 4×3 坐标表，生成程序只剩两个取模赋值。 [解释器](<C:/Users/星梦/Desktop/02_TShock服务器/MapViewer/client/src/world/framing.js:378>) · [原版变体规则](<C:/Users/星梦/Desktop/02_TShock服务器/_analysis/decompiled/terraria1461n/Terraria/WorldGen.cs:82348>)
- **88.2% 可以复现，但它衡量的是错误的比较口径。** `fx - 18 * fn` 假定所有变体都横向移动，原版也有沿 Y 轴变化的帧。我用本地 FTW 原世界复跑，原脚本命中 **1,707/1,935**，直接比较原始坐标只命中 **633/1,935**。在内存中改为逐坐标注入金标变体，并按参考测试排除仙人掌后，原始坐标命中 **1,824/1,932（94.4%）**，剩余 **108 格全是泥土**。这批金标来自 1.4.5.8，解释器目标是 1.4.6.1，泥土差异还需用同版金标定位。 [现有对拍脚本](<C:/Users/星梦/Desktop/02_TShock服务器/MapViewer/tools/compare-framing-rig.mjs:18>) · [金标注入方式](<C:/Users/星梦/Desktop/02_TShock服务器/_analysis/ref/Open-Terraria/tests/vanilla-framing-golden.test.ts:273>)
- **深度上限挡住了无限递归，缓存仍可能给出顺序相关结果。** 当前用 `(0,0, false×4)` 占位处理回访，调用方可能把临时旗标当成已完成结果。越界、空格、深度截断等提前返回也可能留下上一次的全局 `mergeFlags`，而创建第二个 renderer 会覆盖模块级的 `FRAME_FN`。建议实例化求值上下文，让调用返回 `{fx, fy, mergeMask, status}`，分开记录正在求值与已完成状态。对会触发邻格重排的编辑，先写工作帧，再把受影响格入队。当前虽然设置了 `OLDFX/Y`，生成条件实际读的是 `frameX/Y`，这两个值仍从 0 开始，原版比较的则是写回前的真实帧。 [递归与缓存](<C:/Users/星梦/Desktop/02_TShock服务器/MapViewer/client/src/world/framing.js:422>) · [原版选帧写回](<C:/Users/星梦/Desktop/02_TShock服务器/_analysis/decompiled/terraria1461n/Terraria/WorldGen.cs:85438>)
- **实时失效是独立的确定性 bug。** `framing.invalidate()` 接收终点，调用方却传宽高。地图坐标较大时，失效循环可能一次都不跑。渲染块的失效范围也应覆盖邻格、墙图元溢出和光照影响范围。实时包已经有 `frameX/Y` 和 `frameNumber`，可以先抽样验证服务端已分帧区域，验证通过后直接用有效帧，缺失时再重算。当前协议实际是 **15 B/格，RLE 前**。 [失效调用](<C:/Users/星梦/Desktop/02_TShock服务器/MapViewer/client/src/world/tex.js:423>) · [实时编码](<C:/Users/星梦/Desktop/02_TShock服务器/MapViewer/plugin/WorldServer.cs:510>)

长期建议保留**转译器和可追溯到 C# 行号的中间表示**。解释器适合当参考实现。需要加速时，从同一份中间表示在构建期生成普通 JS 函数，并锁定源版本、检查未支持语句、做同版逐格对拍。手写状态机适合少数已证明等价的常见类型。固定 `(18,18)` 的快路径会抹掉内部变体，且用分块边缘判断会漏掉块内的材料交界、斜角、斜坡和回声涂层。若要做快路径，用**类型白名单 + 真实 3×3 邻域 + 正确变体**，并同时验证四个合并旗标。 [原版内部变体](<C:/Users/星梦/Desktop/02_TShock服务器/_analysis/decompiled/terraria1461n/Terraria/WorldGen.cs:85412>)

坐标哈希可以作为离线近似。同一世界、相同绝对格坐标和哈希版本会给出相同结果。`.wld` 在这条路径里没有普通方块的历史 `frameNumber`，`genRand.Next(0,3)` 写的是运行时 Tile。当前代码的 `(h >>> 7) % 3` 是稳定的。如果改写成问题里的表达式，记得把 `>>> 0` 括起来，JS 的 `%` 优先级更高。 [存档写入](<C:/Users/星梦/Desktop/02_TShock服务器/_analysis/decompiled/terraria1461n/Terraria/IO/WorldFile.cs:1482>) · [哈希实现](<C:/Users/星梦/Desktop/02_TShock服务器/MapViewer/client/src/world/framing.js:445>)

## 2. 油漆和光照：像素公式通过，整条绘制链仍有差异

**油漆。** 我重跑了字节码对拍，普通漆与 2,880 组特判样本通过。测试输入 `alpha=1` 且只比 RGB。实际绘制还给负相漆额外乘了 `150/255` 的 `globalAlpha`，原版普通方块和墙的烘焙路径没有这一步。我也用半透明输入检查了 Pass 42–44，输出保留输入 alpha。这个额外透明度会让背景透出来，优先于任何 sRGB 微调。 [对拍脚本](<C:/Users/星梦/Desktop/02_TShock服务器/MapViewer/tools/verify-paint-shader.mjs:17>) · [Canvas 绘制](<C:/Users/星梦/Desktop/02_TShock服务器/MapViewer/client/src/world/tex.js:203>) · [原版烘焙](<C:/Users/星梦/Desktop/02_TShock服务器/_analysis/decompiled/terraria1461n/Terraria/GameContent/TilePaintSystemV2.cs:34>)

默认 sRGB Canvas 对不透明、无色域转换的 8 位纹理通常足够。低 alpha 像素经过 Canvas 的预乘和反预乘会丢精度。暗影漆容易把细节量化成 0，负相会放大近黑误差，甚至改变纯黑分支。我扫到方块和墙图集有约 **277 万个半透明 texel**，值得用真实素材检查。建议从原始 RGBA 做 CPU 着色，或上传已确认语义的 RGBA8 到 WebGL2。用 A=1/8/64/128/255 分组，把结果合成到黑、白背景上与原版比。6,000 张小图的纯 RGBA8 下限是 **5.9–23.4 MiB**，独立 Canvas 对象、背板和可能的 CPU/GPU 副本都另算。 [Canvas 颜色与像素规范](https://html.spec.whatwg.org/multipage/canvas.html) · [ImageBitmap 解码选项](https://html.spec.whatwg.org/multipage/imagebitmap-and-animations.html)

**光照。** 1.4.6.1 的默认 `Color` 用 `LightingEngine`，工作区外扩 28 格，按状态做扫描、模糊、发布。`LightMap.Blur()` 在一次处理里做两轮纵横扫线，衰减取**出发格**的 mask。你的 12 轮是另一种求解器，取**到达格**的 mask，且有液体就跳过后续方块／墙光源和遮挡判定。原版先判固体，再判 `liquid > 128`，并继续叠加各类光源。增加到 24 轮会更接近你自己的固定点，无法修复这几处差异。一趟扫线也可以传过很多格。以光源 1、截止值 0.0185 估算，空气 `0.91` 可传约 **42 格**，现有微光代理 `0.96` 可传约 **97 格**。因此 halo 24 和迭代轮数应分开定。 [模式选择](<C:/Users/星梦/Desktop/02_TShock服务器/_analysis/decompiled/terraria1461n/Terraria/Lighting.cs:29>) · [原版扫描](<C:/Users/星梦/Desktop/02_TShock服务器/_analysis/decompiled/terraria1461n/Terraria/Graphics/Light/TileLightScanner.cs:66>) · [原版扫线](<C:/Users/星梦/Desktop/02_TShock服务器/_analysis/decompiled/terraria1461n/Terraria/Graphics/Light/LightMap.cs:86>)

**合成阶段也有独立的画质错误。** 不透明光罩做 `multiply` 后再用原图 `destination-in`，对半透明像素会恢复 alpha，却会混入光罩自身的 RGB。例如黑色、α=0.5 的像素遇到白光，最终会变成灰色。当前 fullbright 还会在同一坐标同时照白墙、方块和液体。应按图元应用光照，发光涂层只覆盖对应图层。水面亮度另有一个单位错误，输入已经是一格一像素，`light.js` 仍每隔 16 像素抽样。B 档可以留作可读性模式，当前 `floor=0.1` 经 `1.2` 后实际是 **12% 黑位**。贴近客户端的基准档应从 `Color` 扫描与衰减、`GlobalBrightness=1.2`、逐图元着色做起。 [合成实现](<C:/Users/星梦/Desktop/02_TShock服务器/MapViewer/client/src/world/tex.js:310>) · [水面采样](<C:/Users/星梦/Desktop/02_TShock服务器/MapViewer/client/src/world/light.js:246>) · [原版方块光色](<C:/Users/星梦/Desktop/02_TShock服务器/_analysis/decompiled/terraria1461n/Terraria/GameContent/Drawing/TileDrawing.cs:4394>)

## 3. 小地图：先补便宜且显眼的选色规则

`option=0` 对单色 Tile 正常，对多色砖、裸露宝石和蘑菇树有明显偏差。比如 Tile 160 有九种颜色，由 `(x+y)%9` 决定，原版还会忽略它的油漆。Tile 178 按 `frameX` 选七色，蘑菇树是 Tile 5 的上下文特例。建议导出 `tileOptionCounts/wallOptionCounts`，把帧整除、查表、坐标取模规则在构建期生成成小分发表，再补依赖生物群系和邻域的少数规则。顺手修 `lookup=0` 的逐层回退、墙 27 的奇偶选色，以及 FTW v274 文件上读出 `~1e-307` 地表高度的固定头偏移。 [原版选色入口](<C:/Users/星梦/Desktop/02_TShock服务器/_analysis/decompiled/terraria1461n/Terraria/Map/MapHelper.cs:1926>) · [原版 option 规则](<C:/Users/星梦/Desktop/02_TShock服务器/_analysis/decompiled/terraria1461n/Terraria/Map/MapHelper.cs:2085>) · [当前世界头解析](<C:/Users/星梦/Desktop/02_TShock服务器/MapViewer/client/src/world/wld.js:91>)

原版小地图从 RGB 光照取 **max 通道**，存一个亮度字节，探索时通常保留历史最大值，绘制时以单标量乘调色板。服务端全图默认用完整调色板很合理。若需要洞穴明暗，可加可选的推算标量光照，明确保留可读性下限。当前小地图套用 B 档后再加 0.3 下限，实效黑位约 **38.4%**，还会让 RGB 光染到地图上。`shrink(world,2)` 也会丢一格宽的光源和遮挡，且在粗格继续用 `0.91` 会近似把传播距离翻倍。均匀介质至少应用 `0.91²`，有遮挡的区域更适合先算光再降采样。 [原版亮度写入](<C:/Users/星梦/Desktop/02_TShock服务器/_analysis/decompiled/terraria1461n/Terraria/Graphics/Light/LightingEngine.cs:249>) · [探索亮度历史](<C:/Users/星梦/Desktop/02_TShock服务器/_analysis/decompiled/terraria1461n/Terraria/Map/WorldMap.cs:49>) · [当前小地图实现](<C:/Users/星梦/Desktop/02_TShock服务器/MapViewer/client/src/world/mapstyle.js:48>)

## 4. 按 ROI 排序的五项改动

| 顺序 | 改动 | 预期收益与风险 |
|---|---|---|
| **1** | **修失效和提交版本。** 修选帧参数与变体。只重建可见及预取范围内的脏块，旧块保留到新版本提交。去掉每 15 秒无条件清空分块，改为只更新发生变化的列或光区。 | 静止、零变化时把周期性整屏重建降到 **0 块**，消除跨块过时帧。风险是依赖范围漏算，拿跨块挖砖、火把移除和切换模式时的在途任务做回归。 |
| **2** | **优先加载视口贴图。** 先统计唯一贴图的 fetch、decode、首次 draw，再记录块从排队到可见的时间。首屏按需，随后预取移动方向上一圈。解码并发从 **4–8** 起测，在途 Promise 继续去重。 | `load` 的 **11.7 s 是 84 块累计等待**，共享等待会重复计入，还包含扫描和调度。提前预取一个命中的块可以省掉整个贴图等待，实际收益用冷启动和拖动 p95 看。全部 1,119 张图集约 **6.23 MiB 压缩、329.6 MiB RGBA8**，启动全解码会显著增加内存压力。`<img>.decode()` 可作对照，Worker 内试 `fetch + createImageBitmap(blob)`。OffscreenCanvas 负责绘制。 [当前计时与加载](<C:/Users/星梦/Desktop/02_TShock服务器/MapViewer/client/src/world/tex.js:120>) · [Chromium 图片解码调度](https://chromium.googlesource.com/chromium/src.git/%2B/dfda8156158345d295f7d870772604b154a9fbdb/third_party/blink/renderer/core/loader/image_loader.cc) |
| **3** | **Worker 化整条块构建，先保留 64×64。** 起步用 1 个 Worker，实测再加到 2 个。Worker 持有贴图和世界数据增量，回传 `ImageBitmap`。主线程管视口优先级和合成。缓存按字节做 LRU，淘汰与过期结果调用 `close()`。 | 现有 `tile+wall+liq+lig` 合计约 **42 ms/块**，这是可移出主线程的阶段计时量级，端到端收益还要扣除传递与首次合成开销。64 块 RGBA8 约 **256 MiB**。32×32 降到 **1 MiB/块**，同面积约需 4 倍任务，同样的 24 格光照 halo 下，重叠扫描也会增加。先试 **96–128 MiB** 的位图预算，用相同视口比较两种块大小。 [当前队列](<C:/Users/星梦/Desktop/02_TShock服务器/MapViewer/client/src/world/tex.js:342>) · [OffscreenCanvas 位图转移](https://html.spec.whatwg.org/multipage/canvas.html) |
| **4** | **让可见块共用一张视口光照网格。** 用相机格坐标加 halo 求解，块按世界坐标采样，同一版本发布。挖放、液体、光源或天光变化时更新，静止时复用。 | 直接消除块边界的两套光值，减少重复扫描。举例，3×3 个 64 格块各带 24 格 halo 扫 **112,896 格**，合算只扫 **57,600 格**，约少 **49%** 的扫描面积。风险是整张视口光照提交晚，保留旧前缓冲到新结果完成。若保留自定义求解器，按最大光源、衰减和误差阈值选 halo，用像素误差验收。 |
| **5** | **把低缩放配色独立缓存，补高频 option，并默认以无推算光的全图作底图。** 需要光照的展示模式异步生成分片，低缩放下让底图先出来。 | 压缩低缩放首屏等待。现有数据已表明半分辨率路径省 **1.27 s**，纯配色路径能省多少还需单测。8400×2400 的 RGBA8 底图本身约 **77 MiB**，同尺寸 `ImageData` 再占约 **77 MiB**。风险是缩放切层时颜色跳变，用同一调色板规则和相邻缩放级截图对拍。 |

两个计时数字也要改口径。**65,536 格 × 1.2 µs = 78.6 ms**，8 ms 约等于 **0.12 µs/格**。我跑现有 Node 脚本是 **10.2 ms**，但只产生 **10 个缓存条目**。在 FTW 的密集区域，约 2,091 格在表达式已热、帧缓存为空时跑了 **22–23 ms**。建议同时报告被访问格数、真正执行选帧的格数、冷／热 Time to Visible，以及拖动期间相邻 `requestAnimationFrame` 的 p95。浏览器 GPU 时间和端到端延迟我没有实测。 [基准脚本](<C:/Users/星梦/Desktop/02_TShock服务器/MapViewer/tools/bench-framing.mjs:7>)

## 5. Worker、光照和 WebGL2 的落点

```js
// 主线程：同一块只提交当前版本，构建期间继续画旧块。
worker.postMessage({ key, revision, settingsRevision, bounds });

worker.onmessage = ({ data: result }) => {
  if (!isCurrent(result)) {
    result.bitmap.close();
    return;
  }
  replaceChunkAndCloseOld(result.key, result.bitmap);
  requestRedraw();
};

// Worker：世界增量和贴图缓存常驻，光照按视口版本复用。
const light = getViewportLight(worldRevision, skyRevision, viewportWithHalo);
drawChunk(offscreen, bounds, light); // 逐图元着色，图层各自处理 fullbright
const bitmap = offscreen.transferToImageBitmap();
postMessage({ key, revision, settingsRevision, bitmap }, [bitmap]);
```

光照网格先用**当前视口 + halo 的前后缓冲**。相机移出已计算核心区、光源／遮挡发生变化、天光颜色变化时才更新。若后面改成共享边缘的宏块，灭灯和加遮挡时要能撤回旧边界贡献，单纯向邻块传 `max` 会留下残光。全世界 RGB Float32 单份约 **231 MiB**，不值得跟着 1 Hz 轮询整图重算。

**WebGL2 的迁移阈值**可以定在目标机实测。完成 Worker 和预取后，如果目标 60 Hz 下拖动帧间隔的 p95 仍持续超过 **16.7 ms**，且 trace 指向 Canvas 合成、着色回读或液体动画重烘焙，就迁移。最省事的第一步是**分块纹理 + 可见块批绘**。如果瓶颈在油漆或动画，再上 **图集页 + 每块实例缓冲 + 共享光照纹理**，按图层与图集页分批做 `drawArraysInstanced`。shader 内做油漆和逐图元光照，液体动画帧用 uniform 推进。8400×2400 格按原生 16 px 展开是 **134,400×38,400 像素**，单张 RGBA8 约 **19.2 GiB**。整图单纹理只适合低缩放配色图，且仍要先检查 `MAX_TEXTURE_SIZE`。 [WebGL 2.0 规范](https://registry.khronos.org/webgl/specs/latest/2.0/)

本次是只读评审，FTW 变体注入只在内存中运行。桥接游标已回执至 47。
12415
---

## seq 52：光照审计（已落地）

审计原文见 `14-光照审计seq52.md`。落地：天光改逐格 `ambientAt`（挡光墙白名单、形状检查、液量、染色玻璃、地狱光）；介质 mask 补裂纹砖(0.8)/斜坡/131/回声；
火把按款式与熄灭帧、液体光按 `mouseTextColor`；水乘 0.985、微光按水；涂层不再进光场（`fbTile/fbWall` + 渲染后重画）；
传播比较前 `Math.fround`；输出先乘 1.2 再截断。`node MapViewer/tools/check-light.mjs` = **14/14**。
未做：两轮轴向扫线替代 12 轮松弛、水面角点光插值、`AddLight` 动态光源。
