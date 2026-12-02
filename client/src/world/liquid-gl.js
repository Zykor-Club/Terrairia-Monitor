// 液体叠层。地形烘焙与 LiquidRenderer 选帧仍由调用方提供。
import { DEFAULT_OPACITY } from './liquid.js';

const SHEETS = [0, 1, 11, 14]; // 图集数组层对应水、岩浆、蜂蜜、微光。
const ATLAS_W = 48, ATLAS_H = 1360;
const STRIDE = 12;
const NO_LIQUID = [];

const VERTEX = `
#version 300 es
precision highp float;
layout(location = 0) in vec4 dest;   // 世界格 x/y，格内像素 ox/oy
layout(location = 1) in vec4 src;    // 图集像素 sx/sy/sw/sh
layout(location = 2) in vec4 params; // 材质、alpha、水面、瀑布
uniform vec2 uCamera, uViewport;
uniform float uPixelsPerTile, uSeconds;
out vec2 vLocal, vWorld;
flat out vec4 vSource, vParams;

float crest(vec2 tile, int material) {
  const float TAU = 6.28318530718;
  if (material == 3) {
    // LiquidRenderer.cs:780：微光按绝对格坐标取相位，360 tick 一个周期。
    return 0.5 * sin(TAU * ((tile.x + tile.y / 6.0) / 10.0 - uSeconds / 6.0));
  }
  // 与 water-waves.js 同形。WaterShaderData.cs:121 用 0.75/s 推进；
  // FilterWaterDistortion obj19 的双尺度反向滚动在此近似成两路正弦。
  float drift = uSeconds * 0.75 * 0.04;
  float uv = (tile.x + tile.y) / 16.0;
  return 0.5 * (sin(TAU * 8.0 * (uv * 0.1 + drift))
    - sin(TAU * 8.0 * (uv * 0.2 - drift)));
}

void main() {
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vec2 tile = dest.xy + (dest.zw + corner * src.zw) / 16.0;
  if (params.z > 0.5) {
    // WaterShaderData.cs:211–214、LiquidRenderer.cs:112 的黏度取舍。
    // 限制浅水上沿的下移量，保持液面四边形始终有正高度，底边固定。
    int material = int(params.x);
    float gain = material == 2 ? 0.34 : material == 1 ? 0.57 : 1.0;
    float dy = crest(vec2(tile.x, dest.y + dest.w / 16.0), material) * 3.2 * gain;
    tile.y += min(dy, src.w * 0.65) * (1.0 - corner.y) / 16.0;
  }
  vec2 screen = (tile - uCamera) * uPixelsPerTile;
  gl_Position = vec4(screen / uViewport * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);
  vLocal = corner * src.zw;
  vWorld = tile;
  vSource = src;
  vParams = params;
}
`.trimStart();

const FRAGMENT = `
#version 300 es
precision highp float;
uniform highp sampler2DArray uAtlas;
uniform sampler2D uLight;
uniform vec2 uLightOrigin, uLightExtent;
uniform bool uHasLight;
uniform float uSeconds;
in vec2 vLocal, vWorld;
flat in vec4 vSource, vParams;
out vec4 outputColor;

void main() {
  int material = int(vParams.x);
  vec2 local = clamp(vLocal, vec2(0.0), vSource.zw - 0.001);
  // LiquidRenderer.cs:638–651、:699–707：水面取 1280，主体 16 帧 × 80 px。
  float framesPerSecond = material == 2 ? 3.0 : material == 1 ? 4.0 : material == 3 ? 6.0 : 8.0;
  bool surface = vParams.z > 0.5;
  bool falls = vParams.w > 0.5;
  float sourceY = surface ? 1280.0 : vSource.y + mod(floor(uSeconds * framesPerSecond), 16.0) * 80.0;
  sourceY = clamp(sourceY, 0.0, 1360.0 - vSource.w);
  vec2 sampleAt = vec2(clamp(vSource.x, 0.0, 48.0 - vSource.z) + local.x, sourceY + local.y);
  if (falls) {
    // LiquidRenderer.cs:254–280 已生成向下衰减的形状。仅在源矩形的高度内滚动，
    // 保留裁剪范围。减去相位使图案向屏幕下方移动。
    float speed = material == 2 ? 9.0 : material == 1 ? 17.0 : 34.0;
    sampleAt.y = sourceY + mod(local.y - uSeconds * speed, vSource.w);
  }
  vec4 texel = texelFetch(uAtlas, ivec3(ivec2(floor(sampleAt)), material), 0);
  vec3 light = uHasLight ? texture(uLight, (vWorld - uLightOrigin) / uLightExtent).rgb : vec3(1.0);
  vec3 color = texel.rgb * light;
  if (material == 1) {
    // TileLightScanner.cs:108–121 的岩浆发光同为暖色。此处保留最低可见亮度，
    // 只给岩浆自身上色，周围物块仍使用 light.js 的照明。
    float pulse = 0.92 + 0.08 * sin(vWorld.x * 0.55 + vWorld.y * 0.25 - uSeconds * 3.0);
    color = max(color, texel.rgb * vec3(0.84, 0.48, 0.23) * pulse);
    color += vec3(0.10, 0.017, 0.0) * texel.r * pulse;
  }
  if (surface) {
    float rim = 1.0 - smoothstep(0.3, 2.4, local.y);
    vec3 tint = material == 2 ? vec3(0.64, 0.37, 0.12)
      : material == 1 ? vec3(1.0, 0.32, 0.04)
      : material == 3 ? vec3(0.62, 0.39, 0.89) : vec3(0.30, 0.57, 0.80);
    color += tint * light * rim * 0.19;
  }
  if (falls) {
    // 世界坐标锚定细纹，在平坦色块的图集中也可以看见向下流动。
    float streak = 0.5 + 0.5 * sin(vWorld.y * 9.0 - uSeconds * (material == 2 ? 4.0 : 16.0));
    color *= 0.92 + 0.16 * streak;
  }
  float alpha = texel.a * vParams.y;
  outputColor = vec4(min(color, vec3(1.0)) * alpha, alpha);
}
`.trimStart();

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('创建液体 shader 失败');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
  const message = gl.getShaderInfoLog(shader);
  gl.deleteShader(shader);
  throw new Error(message || '编译液体 shader 失败');
}

function createProgram(gl) {
  const vs = compile(gl, gl.VERTEX_SHADER, VERTEX);
  let fs, program;
  try {
    fs = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
    program = gl.createProgram();
    if (!program) throw new Error('创建液体程序失败');
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) || '链接液体程序失败');
    }
    return program;
  } catch (error) {
    if (program) gl.deleteProgram(program);
    throw error;
  } finally {
    gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
  }
}

function destroy(gl, r) {
  if (!r) return;
  gl.deleteVertexArray(r.vao ?? null);
  gl.deleteBuffer(r.buffer ?? null);
  gl.deleteTexture(r.atlas ?? null);
  gl.deleteTexture(r.light ?? null);
  gl.deleteProgram(r.program ?? null);
}

function setup(gl) {
  const r = { count: 0, capacity: 0, lightW: 0, lightH: 0, ready: false };
  try {
    r.program = createProgram(gl);
    r.vao = gl.createVertexArray();
    r.buffer = gl.createBuffer();
    r.atlas = gl.createTexture();
    r.light = gl.createTexture();
    if (!r.vao || !r.buffer || !r.atlas || !r.light) throw new Error('创建液体 GPU 资源失败');
    r.maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    if (r.maxTexture < ATLAS_H || gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS) < SHEETS.length) {
      throw new Error('液体图集超出纹理尺寸限制');
    }
    gl.bindVertexArray(r.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, r.buffer);
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, STRIDE * 4, i * 16);
      gl.vertexAttribDivisor(i, 1);
    }
    gl.bindVertexArray(null);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, r.atlas);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, ATLAS_W, ATLAS_H, SHEETS.length);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, r.light);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    // 白色默认光图也让未启用光照时的采样器保持完整。
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE,
      new Uint8Array([255, 255, 255, 255]));
    gl.useProgram(r.program);
    gl.uniform1i(gl.getUniformLocation(r.program, 'uAtlas'), 0);
    gl.uniform1i(gl.getUniformLocation(r.program, 'uLight'), 1);
    for (const name of ['Camera', 'Viewport', 'PixelsPerTile', 'Seconds', 'LightOrigin', 'LightExtent', 'HasLight']) {
      r[name] = gl.getUniformLocation(r.program, 'u' + name);
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);
    if (gl.getError() !== gl.NO_ERROR) throw new Error('初始化液体纹理失败');
    return r;
  } catch (error) {
    destroy(gl, r);
    throw error;
  }
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('液体图集加载失败 ' + url));
    image.src = url;
  });
}

function uploadInstances(gl, r, commands, version, stats) {
  if (r.commands === commands && r.version === version) return;
  const size = commands.length * STRIDE;
  if (!r.scratch || size > r.scratch.length) {
    r.scratch = new Float32Array(Math.max(size, (r.scratch?.length ?? 0) * 2));
  }
  let n = 0;
  for (const L of commands) {
    const a = Math.max(0, Math.min(1, (DEFAULT_OPACITY[L.type] ?? 0.6) * L.opacity));
    if (!(a > 0 && L.sw > 0 && L.sh > 0)) continue;
    const data = r.scratch;
    data[n++] = L.x;
    data[n++] = L.y;
    data[n++] = L.ox;
    data[n++] = L.oy;
    data[n++] = L.sx;
    data[n++] = L.sy;
    data[n++] = L.sw;
    data[n++] = L.sh;
    data[n++] = SHEETS[L.type] === undefined ? 0 : L.type;
    data[n++] = a;
    data[n++] = L.isSurface ? 1 : 0;
    // (16,48) 也是普通满格液体。保留其帧动画，只有衰减尾迹或中列其他
    // 非水面帧使用纵向滚动，避免给整个池底叠上瀑布纹。
    data[n++] = !L.isSurface && (L.opacity < 1 || (L.sx === 16 && L.sy !== 48)) ? 1 : 0;
  }
  const changed = n !== r.count * STRIDE || (n > 0 && r.scratch.subarray(0, n).some((v, i) => v !== r.previous[i]));
  if (changed && n > 0) {
    gl.bindBuffer(gl.ARRAY_BUFFER, r.buffer);
    if (r.capacity < n) {
      r.capacity = Math.max(n, r.capacity * 2);
      gl.bufferData(gl.ARRAY_BUFFER, r.capacity * 4, gl.DYNAMIC_DRAW);
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, r.scratch, 0, n);
    if (gl.getError() !== gl.NO_ERROR) throw new Error('上传液体实例失败');
    stats.uploads++;
  }
  if (changed) {
    r.count = n / STRIDE;
    [r.previous, r.scratch] = [r.scratch, r.previous];
  }
  r.commands = commands;
  r.version = version;
}

function syncLight(gl, r, light, stats) {
  if (!light || !light.px || !(light.w > 0 && light.h > 0) || !(light.scale > 0)) {
    gl.uniform1i(r.HasLight, 0);
    return;
  }
  const { px, w, h, scale, x, y, version } = light;
  if (w > r.maxTexture || h > r.maxTexture) throw new Error('液体光图超出纹理尺寸限制');
  gl.uniform1i(r.HasLight, 1);
  gl.uniform2f(r.LightOrigin, x, y);
  gl.uniform2f(r.LightExtent, w * scale, h * scale);
  if (r.lightData === px && r.lightW === w && r.lightH === h && r.lightVersion === version) return;
  const bytes = new Uint8Array(px.buffer, px.byteOffset, w * h * 4);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, r.light);
  if (r.lightW === w && r.lightH === h) {
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
  } else {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
  }
  if (gl.getError() !== gl.NO_ERROR) throw new Error('上传液体光图失败');
  r.lightData = px;
  r.lightVersion = version;
  r.lightW = w;
  r.lightH = h;
  stats.uploads++;
}

/**
 * 独立透明画布；draw 返回 true 表示本帧由 GL 接管，false 由调用方走已有 Canvas2D。
 * frame.view 的宽高为 CSS 像素，light.scale 为每个 RGBA 采样覆盖的格数，
 * light.x/y 为采样窗口左上角的世界格坐标，time 为毫秒。
 */
export function createLiquidGL(canvas, opts = {}) {
  let gl, r, images, disposed = false, failed = false;
  const counters = { frames: 0, verts: 0, uploads: 0, ms: 0, fallback: true };

  function fail() {
    if (r && !gl.isContextLost()) {
      gl.clear(gl.COLOR_BUFFER_BIT);
      destroy(gl, r);
    }
    r = null;
    failed = true;
    counters.fallback = true;
    counters.verts = 0;
  }

  function uploadAtlas() {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, r.atlas);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    for (const [layer, image] of images.entries()) {
      const shimmer = SHEETS[layer] === 14;
      if (image.width !== ATLAS_W * (shimmer ? 3 : 1) || image.height !== ATLAS_H) {
        throw new Error('液体图集尺寸不一致');
      }
      // LiquidRenderer.cs:716–724：微光前 48 列是主体，额外列为独立闪烁层。
      let source = image;
      if (shimmer) {
        source = document.createElement('canvas');
        source.width = ATLAS_W;
        source.height = ATLAS_H;
        source.getContext('2d').drawImage(image, 0, 0);
      }
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, ATLAS_W, ATLAS_H, 1,
        gl.RGBA, gl.UNSIGNED_BYTE, source);
      counters.uploads++;
    }
    if (gl.getError() !== gl.NO_ERROR) throw new Error('上传液体图集失败');
    r.ready = true;
  }

  function lost(event) {
    event.preventDefault();
    r = null; // 上下文丢失时所有 GPU 对象随之失效。
    counters.verts = 0;
    counters.fallback = true;
  }

  function restored() {
    if (disposed || failed) return;
    try {
      r = setup(gl);
      if (images) uploadAtlas();
    } catch {
      fail();
    }
  }

  try {
    gl = canvas?.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
    if (!gl) throw new Error('WebGL2 不可用');
    r = setup(gl);
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', restored);
    const urlFor = opts.assetUrl ?? (style => new URL('../../assets/water/' + style + '.png', import.meta.url).href);
    Promise.all(SHEETS.map(style => loadImage(urlFor(style)))).then(loaded => {
      if (disposed || failed) return;
      images = loaded;
      if (r && !gl.isContextLost()) uploadAtlas();
    }).catch(() => { if (!disposed) fail(); });
  } catch {
    fail();
  }

  function resize(w, h, dpr = 1) {
    if (disposed || failed || !canvas) return;
    const width = Math.round(w * dpr), height = Math.round(h * dpr);
    if (!(width > 0 && height > 0 && Number.isFinite(width + height))) return;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
  }

  function draw(frame) {
    const started = performance.now();
    counters.fallback = true;
    counters.verts = 0;
    try {
      if (!r?.ready || gl.isContextLost()) return false;
      const { cam, view, dpr = 1, time = 0, liquid, light } = frame;
      if (view) resize(view.w, view.h, dpr);
      if (!(cam.z > 0 && dpr > 0 && canvas.width && canvas.height)) return false;
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(r.program);
      gl.uniform2f(r.Camera, cam.x, cam.y);
      gl.uniform2f(r.Viewport, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.uniform1f(r.PixelsPerTile, cam.z * dpr);
      gl.uniform1f(r.Seconds, ((time * 0.001) % 2400 + 2400) % 2400);
      syncLight(gl, r, light, counters);
      uploadInstances(gl, r, liquid ?? NO_LIQUID, frame.liquidVersion, counters);
      if (r.count > 0) {
        gl.bindVertexArray(r.vao);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, r.count);
      }
      counters.verts = r.count * 4;
      counters.frames++;
      counters.fallback = false;
      return true;
    } catch {
      fail();
      return false;
    } finally {
      counters.ms = performance.now() - started;
    }
  }

  return {
    get supported() { return Boolean(r && !disposed && !failed && !gl.isContextLost()); },
    resize,
    draw,
    stats: () => ({ ...counters }),
    dispose() {
      if (disposed) return;
      disposed = true;
      canvas?.removeEventListener?.('webglcontextlost', lost);
      canvas?.removeEventListener?.('webglcontextrestored', restored);
      if (r && !gl.isContextLost()) {
        gl.clear(gl.COLOR_BUFFER_BIT);
        destroy(gl, r);
      }
      r = null;
      images = null;
      counters.fallback = true;
      counters.verts = 0;
    },
  };
}
