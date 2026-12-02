# 液体 WebGL2

### 接口与叠层

`createLiquidGL(canvas, opts)` 使用独立透明画布。状态字段 `supported` 表示上下文和程序可用。`draw(frame)` 返回 `true` 时可显示液体叠层。初始化失败、图集加载期间或上下文丢失时返回 `false`，主程序走现有 Canvas2D 液体路径。恢复上下文会重建资源。`dispose()` 释放 VAO、VBO、纹理和程序。

主程序接入时只显示一种液体路径。启用 GL 的地形块需要跳过烘焙时的液体内容和 `drawWaves()`。GL 叠层放在地形和实体之间。回退时使用包含液体的 Canvas2D 块。`opts.assetUrl(style)` 可覆盖图集 URL。

| 帧字段 | 坐标或单位 |
| --- | --- |
| `cam.x/y/z` | 世界格左上角及每格的 CSS 像素数 |
| `view.w/h`、`dpr` | CSS 视口尺寸和设备像素比。`resize(w,h,dpr)` 按同一约定设置画布背板 |
| `time` | 毫秒，可用 `requestAnimationFrame` 时间戳 |
| `liquid` | 原始 `computeLiquid()` 指令。保持可见列表引用可免实例重打包。原地改列表后递增 `frame.liquidVersion` |
| `light` | 可选 RGBA8 行优先缓冲。`w/h` 是样本数，`x/y` 是左上角世界格，`scale` 是每样本覆盖的格数。原地改像素后递增 `light.version` |

`worldTile = (x,y) + ((ox,oy) + localPx) / 16`。屏幕坐标为 `(worldTile - cam.xy) * cam.z * dpr`。转裁剪坐标时 X 映射到 [-1,1]，Y 映射到 [1,-1]。光照按 `(worldTile - light.xy) / (light.wh * light.scale)` 双线性采样并乘 RGB。缺少光图时使用白光。

### 图集与波形

- `LiquidRenderer.cs:638–651` 保留表面 Y=1280、主体 16 帧且帧高 80 px 的规则。最终 alpha 为图集 alpha × `DEFAULT_OPACITY[type]` × 指令 opacity。采用预乘 alpha 合成。
- `WaterShaderData.cs:121–122` 的波场进度每秒 0.75。用 `water-waves.js` 的双尺度正弦近似，令 `u=(x+y)/16`、`d=t*0.75*0.04`，顶边位移为 `3.2*gain*(sin(2π*8*(0.1*u+d))-sin(2π*8*(0.2*u-d)))/2` 个贴图像素。`t` 单位秒，水、岩浆、蜂蜜的 gain 分别为 1、0.57、0.34。底边固定，浅水顶边的下移量限制在可绘制高度的 65%。微光再按 `LiquidRenderer.cs:780` 的世界坐标相位近似。
- `LiquidRenderer.cs:254–280` 的向下衰减由指令保留。对衰减尾迹及中列边缘帧以 `sy + mod(localY - speed*t, sh)` 采样。普通水 34、岩浆 17、蜂蜜 9 贴图像素每秒。常见满格 `(16,48)` 保留主体帧动画，避免整片池底出现瀑布条纹。
- `TileLightScanner.cs:108–121` 是岩浆暖光依据。shader 保留岩浆自身暖色亮度，并给液面加细高光。环境受光继续使用既有光图。
- 图集 0、1、11 为 48×1360，微光 14 实际为 144×1360。按 `LiquidRenderer.cs:716–724` 取前 48 px 的主体。四个主体层共 1,044,480 B，一次装入纹理数组。每实例 48 B，已有实例数据未变化时保留 VBO。光图按缓冲引用、尺寸及版本更新。`stats().uploads` 是有效数据上传次数，`ms` 是最近一次 draw 的 CPU 耗时。

### 自检

用静态 HTTP 服务以 `MapViewer/` 为根打开 `/mockups/liquid-gl-test.html`。此页独立构造 200×150 格的水池、流水、岩浆和蜂蜜。它在 0 ms 和 115 ms 读回同一个主体动画帧，给出水面 alpha 覆盖差和瀑布 RGBA 差。同时显示 FPS、CPU 提交均值及 P95、稳态追加上传次数。浏览器提供 `EXT_disjoint_timer_query_webgl2` 时显示 GPU 均值。像素读回在计时循环前进行。

本机使用 Electron 自带 ANGLE 的 D3D11 离屏上下文执行同一套 shader、图集和验收场景。RTX 5070 Laptop GPU，1000×750，9,372 个实例、37,488 个顶点，按 60 Hz 目标提交 120 帧。

| 项目 | 实测 |
| --- | ---: |
| 水面 alpha 不同的像素 | 8 |
| 瀑布 RGBA 不同的像素 | 1,944 |
| CPU 绘制提交均值 / P95 | 0.117 / 0.163 ms |
| GPU 查询均值（120 样本） | 0.054 ms |
| 含 GPU 等待的总时长均值 | 0.463 ms |
| 超过 16.67 ms 的提交及等待 | 0 / 120 |

Node 模拟上下文另验证了初始化失败回退、DPR、稳态上传、上下文恢复和释放。当前执行环境的浏览器 GPU 子进程启动失败，Edge UI 自动审查拒绝访问。上表是离屏真实 GPU 的液体 pass 数据，浏览器整页合成帧率有待在 WebView2 或浏览器验收页确认。

### 与 Canvas2D 路径的差异及未做项

Canvas2D 将液体与地形一同烘焙后乘光照，水面附加 2 px 高光。GL 每帧偏移液面几何、滚动瀑布采样并独立乘光。当前保留 `computeLiquid()` 的水面标记范围。屏幕空间折射、实体触水波场、微光闪烁叠层以及跨层遮挡与泡沫交互属于后续效果。
