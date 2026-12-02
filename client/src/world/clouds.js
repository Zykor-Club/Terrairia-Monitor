// 云层：按 Main.DrawClouds_Distant / _Closer / _Closest 的三层模型绘制。
//
// 权威来源（反编译 1.4.6.1）：
//   Terraria/Main.cs:61277 DrawClouds_Closest  (scale >= 1.15，cY = y*H/600 - 100 + bgTopY*1.01 - 150)
//   Terraria/Main.cs:61297 DrawClouds_Closer   (1.0 <= scale < 1.15，cY = y*H/600 + bgTopY - 50 + 200)
//   Terraria/Main.cs:61317 DrawClouds_Distant  (scale < 1.0，cY = y + magic*750 + 830 + scAdj + 30)
//   Terraria/GameContent/Drawing/NextHorizonRenderer.cs:246 DrawCloud（贴图 Cloud_<type>，以中心为锚，scale/rotation/spriteDir）
//   Terraria/Cloud.cs:231 cloudColor = ColorOfTheSkies * min(scale*Alpha, 1)；pass1 再把 R*=scale*0.8、G*=0.9*(scale+1)/2
//   Terraria/Cloud.cs:60 addCloud（scale = rand(70..130)/100、rotation = rand(-10..10)/100、随机水平翻转、type = rand(4)）
//   Terraria/Initializers/AssetInitializer.cs:463 TextureAssets.Cloud[n] = Images/Cloud_<n>（共 42 张）
//
// 位置语义：原版云是**屏幕空间**实体（在视口附近生成、随风飘、出屏回收），镜头平移时云不跟着走，
// 只有纵向的 camera 位置通过 magic 影响它们的高度。这里照搬这个语义。

const SHEET = new URL('../../assets/cloud/', import.meta.url);
const ATLAS_COUNT = 42;
const CLOUD_SLOTS = 200;      // Main.cs:1359 numClouds = 200
const DEFAULT_COUNT = 80;

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 原版 Main.cs:65631 ComputeScAdj 与 bgTopY（:63702）只用来给旧的三段常量公式定位；
// 现在云按「天空带比例」定位（见 draw），这两个不再需要。

export function createClouds(world, opts = {}) {
  const images = new Map();
  let ready = 0, failed = 0;
  const surface = Math.max(1, world.worldSurface || Math.floor(world.h * 0.27));

  function load(type) {
    let rec = images.get(type);
    if (rec) return rec;
    rec = { img: null, ok: false };
    images.set(type, rec);
    const img = new Image();
    img.onload = () => { rec.img = img; rec.ok = true; ready++; };
    img.onerror = () => { failed++; };
    img.src = new URL(type + '.png', SHEET).href;
    return rec;
  }
  for (let i = 0; i < ATLAS_COUNT; i++) load(i);

  // 云状态（对应 Main.cloud[]）。用世界 id 当种子，保证同一世界的云分布稳定。
  const rnd = mulberry32((world.worldId || 1) ^ 0x5eed);
  const count = Math.min(CLOUD_SLOTS, opts.count || DEFAULT_COUNT);
  const clouds = [];
  for (let i = 0; i < count; i++) {
    const type = Math.floor(rnd() * 22);            // Cloud.cs:115 rand.Next(4) / rand.Next(18,22)
    clouds.push({
      type,
      x: rnd(),                                    // 0..1 相对视口宽度
      y: rnd() * 0.4 - 0.35,                       // -0.35..0.05 相对视口高度（比原版略高，避免压住树线）
      scale: 0.7 + rnd() * 0.6,                    // 0.70..1.30
      rotation: (rnd() * 2 - 1) * 0.1,
      flip: rnd() < 0.5,
      drift: 0.4 + rnd() * 0.8,                    // 每秒相对视口宽度的漂移比例（视觉近似）
    });
  }

  let lastT = 0;
  let offset = 0;                                   // 漂移累计（相对视口宽度）

  // 染色：cloudColor = ColorOfTheSkies * min(scale*Alpha,1)，pass1 再压 R/G。
  // 做法同 background.js：离屏画一遍原图，multiply 上色，再 destination-in 还原 alpha。
  const tintCache = new Map();
  function tinted(img, color, pass, scale) {
    const cc = color || [1, 1, 1];
    const q = [Math.round(cc[0] * 32), Math.round(cc[1] * 32), Math.round(cc[2] * 32)];
    const key = img.src + '|' + pass + '|' + q.join(',');
    const hit = tintCache.get(key);
    if (hit) return hit;
    let m = Math.min(scale, 1);
    let r = cc[0] * m, g = cc[1] * m, b = cc[2] * m;
    if (pass === 1) { r *= scale * 0.8; g *= ((scale + 1) / 2) * 0.9; }
    const cv = document.createElement('canvas');
    cv.width = img.naturalWidth; cv.height = img.naturalHeight;
    const cg = cv.getContext('2d');
    cg.drawImage(img, 0, 0);
    cg.globalCompositeOperation = 'multiply';
    cg.fillStyle = 'rgba(' + Math.round(r * 255) + ',' + Math.round(g * 255) + ',' + Math.round(b * 255) + ',1)';
    cg.fillRect(0, 0, cv.width, cv.height);
    cg.globalCompositeOperation = 'destination-in';
    cg.drawImage(img, 0, 0);
    cg.globalCompositeOperation = 'source-over';
    if (tintCache.size > 160) tintCache.clear();
    tintCache.set(key, cv);
    return cv;
  }

  return {
    get ready() { return ready; },
    get failed() { return failed; },
    get count() { return clouds.length; },
    ids: ATLAS_COUNT,

    // phase: 'distant'（远山之后、树线之前）或 'front'（树线之后、方块之前）
    draw(ctx, cam, view, dpr, skyColor, phase, now) {
      if (!(cam.y * 16 < surface * 16 + 16)) return;   // 相机在地表以下不画
      const t = (now == null ? performance.now() : now) / 1000;
      if (!lastT) lastT = t;
      const dt = Math.min(0.1, Math.max(0, t - lastT));
      lastT = t;
      offset = (offset + dt * 0.012) % 1;               // 12‰ 视口宽 / 秒
      // 屏幕空间（和 background.js 一致）：原版云的坐标是屏幕像素常量，画在
      // BackgroundViewMatrix 里，不吃玩家缩放。以前用 k = cam.z/16 的世界变换，
      // 会让「830」这种屏幕常量在放大时落到屏幕底部（云掉到地面），缩小又全部挤到天上。
      const W = view.w, H = view.h;
      const k = cam.z / 16;
      const spY = cam.y * 16;
      // 纵向锚点：原版那三个公式里的 830/200/150 是**屏幕像素常量**，只在 1080p 左右成立；
      // 我们的视口高度从 400 到 1100 都跑，直接照抄会让最近的云整块飞出屏幕、最远的云压到地面。
      // 改成「按天空带比例」定位：先算地表线在屏幕上的位置，云按天空高度的比例分三层排在它上面。
      const horizon = H / 2 + (surface * 16 - spY) * k;   // 地表线（可能远在视口下方）
      // 天空带底部：地表线在视口内就用地表线，否则整屏都是天空（放大后地面在屏幕外时）
      const skyH = Math.max(96, Math.min(H, horizon));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = true;

      for (const c of clouds) {
        const pass = c.scale >= 1.15 ? 3 : c.scale >= 1 ? 2 : 1;
        if (phase === 'distant' ? pass !== 1 : pass === 1) continue;
        const rec = images.get(c.type);
        if (!rec || !rec.ok) continue;
        const img = rec.img;
        // 尺寸随视口高度缩放：原版云是固定像素，只在 ~900px 高的窗口里密度合适；
        // 我们窗口高度从 400 到 1200 都有，固定像素会让小窗口整片糊白、大窗口稀稀拉拉。
        const vs = Math.max(0.55, Math.min(1.4, H / 900));
        const w = img.naturalWidth * c.scale * vs, h = img.naturalHeight * c.scale * vs;
        // 水平：屏幕空间循环，云比视口宽 20% 以便进出不留缝
        let x = ((c.x + offset * c.drift) % 1) * (W + w) - w;
        if (x < -w) x += W + w;
        // y 是云的**中心**（NextHorizonRenderer.DrawCloud 以中心为锚），所以先算中心再退半高。
        // 三层离地表线的相对高度：远云 12% 天空高、中云 34%、近云 58%，再加每朵自己的抖动。
        let cy;
        if (pass === 1) cy = skyH * 0.88 + c.y * skyH * 0.30;
        else if (pass === 2) cy = skyH * 0.66 + c.y * skyH * 0.28;
        else cy = skyH * 0.42 + c.y * skyH * 0.24;
        const y = cy - h / 2;
        ctx.save();
        ctx.translate(x + w / 2, y + h / 2);
        ctx.rotate(c.rotation);
        if (c.flip) ctx.scale(-1, 1);
        ctx.drawImage(tinted(img, skyColor, pass, c.scale), -w / 2, -h / 2, w, h);
        ctx.restore();
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    },
  };
}