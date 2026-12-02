# Codex 后端评审（seq 41，2026-11-29）

> 提问：`bridge_send` seq 40（四个问题 + Canvas2D vs WebGL2）。回答：codex → dsh seq 41。原文照录，未改写。
> 桥接通排查见 [08-Codex桥接排查.md](08-Codex桥接排查.md)。

## 1. 线程与 GC

- 在 TShock 的 `GameUpdate` 内用持久游标分帧采样瓦片和实体，部署版本若确认提供 `GamePostUpdate` 可优先用它。
- tick 只按预算读游戏对象并复制成值数据，实体每约 100 ms 采一次。
- 后台 1 个编码 worker 起步，负责 diff/RLE/Brotli/打帧，压测后最多先试 2 个。TCP 用异步 I/O。
- 主线程接力预算初值 0.25–0.5 ms/tick，建议设 1 ms 自身 P99 验收线；满预算或无缓冲槽就留游标到下一 tick，禁止同步等待和追赶。
- 大世界 672 段，扫 1/60 世界每秒 = 11.2 段/s、33.6 万格/s、约 5,600 格/tick（60 TPS），理论一轮 60 秒。
- 视口与已订阅段优先；脏区提示只做去重置位，按实际瓦片状态重读并涵盖邻格、跨段重新帧化。优先用已确认的世界变更钩子，保留液体/自发变化/其他插件改图的轮扫兜底。
- `WorldGen.TransformingWorld` 期间暂停发布瓦片，结束作废相关镜像并重同步。
- 全段 420,000 B 超过默认 85,000 B LOH 阈值：tick 切块用预分配值数组或固定槽，后台预热/复用 raw、RLE、压缩缓冲；用显式 LE 偏移写 14B 线格式。
- 队列非阻塞交接，缓冲只有一个所有者；异步写完/丢弃/取消都归还一次；多连接共享压缩结果按引用计数。池只降低分配，另设在途槽与字节硬限。
- 全世界原样镜像约 269 MiB；优先保留订阅/热点段的有界比较基线，未缓存段按需取完整段。

## 2. 200 人服容量（本地实测，8400×2400 世界）

| 编码方式 | 分段 P95 | 峰值 | 全图 |
| --- | --- | --- | --- |
| 14B 记录 + 行优先 RLE + Brotli q=3/window=19 | 20–23 kB | — | 1.9–7.5 MiB |
| 同上，加普通方块/墙帧三变体模拟 | 51 kB | 61–69 kB | 5.7–19.4 MiB |

- 空段约十几字节。样本缺完整的服务端运行时帧，用于预算；200 人真实峰值仍需实服压测。
- 上线初值：单连接 8 段/s、突发 4 段；全服冷抓/新编码 8–16 段/s，优先视口。
- 1 MiB/s ÷ 50 KiB/段 ≈ 20 段/s 链路上限；实际取 tick 捕获、编码、带宽、客户端消费四者最小值。
- 客户端按段回已应用确认，控制「在途窗口」。
- 200 玩家共享一个采样源；30B 名字 × 200 × 10 Hz ≈ 118 kB/s/连接，再加 NPC/物品。实体按视口余量裁剪，玩家列表可走低频。
- 增量按 section 聚合、100 ms 合并、≤4,096 条/帧；比较 delta 与整段实际字节后择优，密集液体/大范围改图直接替换整段。
- 128 段原始瓦片约 51.3 MiB，够覆盖 4k–17k 格视口与预取；磁盘缓存按段版本校验；位图缓存单独按字节管控（640×480 RGBA 单层 ≈ 1.17 MiB）。
- 验收指标：200 人下的 tick P99、实际滚扫周期、捕获→客户端应用 P95、压缩 P50/P95、队列峰值、Gen2/LOH。

## 3. 背压与协议时序

- 每连接独立异步读循环 + 单一异步写循环。
- 发送待处理 + 在途合计 **2 MiB**、最多 **8** 个待发/在途段；全局另控 **16–32 MiB**。
- 实体用独立「最新值槽」，旧帧直接覆盖；控制帧留小额额度，帧边界优先调度最新实体/控制。
- 取消离开视口的待发段；快照按信用生产；同段增量必须覆盖完整 `baseRev→newRev`，否则改为替换整段。
- 单帧写入设绝对期限（起步 5 s），超期取消并关闭连接。
- 握手给 `worldId + epoch`（每次加载/插件重启变化）；`Section(sx,sy,rev)` 与 `TileDelta(sx,sy,baseRev,newRev)` 由同一发布镜像生成，丢弃过时编码结果。
- delta 仅在当前 `rev == baseRev` 时应用，否则限速补拉整段；每段首个基线之前禁止交付 delta。
- `SnapshotDone(requestId)` 只记录该请求结束，取消/部分完成要显式标注。
- **删除 02 文档「完成即清空增量」的简化**；重连重新校验 epoch 与基线。
- 先定义 `Subscribe` / `RequestSection` / `RequestSnapshot` 的负载、请求 ID、上限与重复请求语义，再冻结线协议。

## 4. 安全审计

- 修正 01/02 中「有 token 就绑定 Any」与「空 token」条款：默认显式绑定 `127.0.0.1`，需要时单独绑 `::1`。
- 强制随机 32B token，固定时间验 MAC；token 留在 .NET 壳、不写日志。
- 明文 bearer 泄露即可重放 → 回环改**一次性随机 32B challenge + HMAC-SHA256**，把协议标识/版本/角色与双方 nonce 纳入证明，握手绝对期限 3000 ms。
- 远程仅通过显式启用的认证 TLS（校验证书、关 0-RTT）或受控隧道。
- 按连接状态与方向限制帧类型；认证前只允许握手帧，L2 关闭 Command。
- 回环用户共用同一 IP → 用全局握手速率 + 认证失败退避 + 并发硬限，别用「失败 3 次封 IP」。
- 保留 `len = 1 + payload` 与小端；先按固定 5B 头循环读满，校验正长度与边界再租缓冲，读满 body 才提交。
- 帧长上限：握手 ≤512 B、C→S 控制 ≤4 KiB、S→C 段帧 ≤512 KiB，取代统一 16 MiB。
- 解压上限按真实段尺寸算：14B 原始最多 420,000 B，16B/run 的 RLE 原文最多 480,000 B；校验 compBytes、解压精确字节数、每个 run > 0、展开恰好 tileCount、无尾随数据。
- **TileRecord 字段要用源码校正**：活跃位是 `sTileHeader & 0x20`（ID 0 是泥土）；液体种类在 `bTileHeader[5:6]`；墙帧在 `bTileHeader2/3`；检测时可规范化 `bTileHeader3` 的 checkingLiquid/skipLiquid 但保留绘制位。实体字段核对运行时上限，堆叠建议 u32；绘制元信息补 `worldSurface` / `rockLayer`。

## 5. 渲染选型

- 维持已达 60fps 的 Canvas2D 分块缓存；网络段与绘制块解耦，按变化与邻边失效；实体/动态液体另层，每帧给重建预算。
- 逐帧 1–2 万 `drawImage` = 60–120 万次/s，是否达标取决于 WebView2/GPU/DPR，**不能当作稳定 60fps 的基线**。
- 判据：目标设备 4K + 高 DPR + 快速平移 + 密集变更，观察 P95 帧时间与块重建卡顿；若缓存路径持续超 16.7 ms，或需求变成大量瓦片持续逐帧更新，再上 WebGL2（贴图图集 + 实例化 quad）。

## 参考链接

- TSAPI hooks: <https://github.com/Pryaxis/TSAPI/blob/general-devel/TerrariaServerAPI/TerrariaApi.Server/HookManager.cs>
- .NET LOH: <https://learn.microsoft.com/en-us/dotnet/standard/garbage-collection/large-object-heap>
- TLS 1.3 重放: <https://www.rfc-editor.org/rfc/rfc8446.html#section-8>
- BrotliEncoder: <https://learn.microsoft.com/en-us/dotnet/api/system.io.compression.brotliencoder>
- OffscreenCanvas: <https://html.spec.whatwg.org/multipage/canvas.html#the-offscreencanvas-interface>
- WebGL2: <https://registry.khronos.org/webgl/specs/latest/2.0/>