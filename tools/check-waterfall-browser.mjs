// 用法：node tools/check-waterfall-browser.mjs West.wld [输出目录]
// 使用本机 Chromium 的 DevTools 协议，真实执行页面和 Canvas2D，无需新增 npm 依赖。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const [world, output = 'waterfall-browser-shots'] = process.argv.slice(2);
assert.ok(world && existsSync(world), '请传入 West.wld');
const chrome = [
  process.env.CHROME_PATH,
  join(process.env.ProgramFiles ?? 'C:/Program Files', 'Google/Chrome/Application/chrome.exe'),
  '/usr/bin/chromium',
].find(path => path && existsSync(path));
assert.ok(chrome, '没有找到 Chromium，请设置 CHROME_PATH');
const { createCanvas, loadImage } = createRequire(new URL('../node-render/package.json', import.meta.url))('@napi-rs/canvas');
const dir = resolve(output);
mkdirSync(dir, { recursive: true });
const profile = mkdtempSync(join(tmpdir(), 'mv-waterfall-browser-'));
const width = 1178, height = 662;
const url = 'http://127.0.0.1:7803/';
const proc = spawn(process.execPath, [fileURLToPath(new URL('../client/dev-server.mjs', import.meta.url)), '7803', resolve(world)],
  { windowsHide: true, stdio: ['ignore','pipe','inherit'] });
const browser = spawn(chrome, ['--headless=new','--disable-gpu','--in-process-gpu','--disable-gpu-compositing','--remote-debugging-port=9441','--remote-allow-origins=http://127.0.0.1:9441','--user-data-dir='+profile,
  '--no-first-run','--disable-background-networking', ...(process.env.MV_CHROMIUM_TEST_NO_SANDBOX === '1' ? ['--no-sandbox'] : []), '--window-size='+width+','+height,'about:blank'],
  { windowsHide: true, stdio: ['ignore','ignore','pipe'] });

function waitOutput(child, stream, pattern) {
  return new Promise((resolve, reject) => {
    let output = '';
    const cleanup = () => {
      clearTimeout(timer); stream.off('data', read); child.off('exit', exit); child.off('error', error);
    };
    function error(e) { cleanup(); reject(e); }
    function exit(code) { error(Error('进程提前退出 ' + code + '\n' + output)); }
    function read(data) {
      output += data.toString();
      const found = output.match(pattern);
      if (found) { cleanup(); resolve(found); }
    }
    const timer = setTimeout(() => error(Error('等待进程超时\n' + output)), 15000);
    stream.on('data', read); child.once('exit', exit); child.once('error', error);
  });
}

let sock;
try {
  const [, [, port]] = await Promise.all([
    waitOutput(proc, proc.stdout, /http:\/\/127\.0\.0\.1:7803/),
    waitOutput(browser, browser.stderr, /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//),
  ]);
  let browserLog = ''; browser.stderr.on('data', b => { browserLog = (browserLog + b).slice(-4000); });
  const pages = await (await fetch('http://127.0.0.1:'+port+'/json/list', { signal: AbortSignal.timeout(3000) })).json();

  const page = pages.find(target => target.type === 'page');
  assert.ok(page);
  sock = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    sock.addEventListener('open', resolve, { once: true });
    sock.addEventListener('error', e => reject(Error('DevTools WebSocket '+e.message+' '+browserLog)), { once: true });
  });
  let id = 0;
  const errors = [];
  sock.addEventListener('message', e => {
    const r = JSON.parse(e.data);
    if (r.method === 'Runtime.exceptionThrown') errors.push(r.params.exceptionDetails.exception?.description ?? r.params.exceptionDetails.text);
  });
  function cdp(method, params = {}) {
    return new Promise((resolve, reject) => {
      const request = ++id;
      const timer = setTimeout(() => { sock.removeEventListener('message', receive); reject(Error(method + ' 超时：' + browserLog)); }, 12000);
      function receive(e) {
        const r = JSON.parse(e.data);
        if (r.id !== request) return;
        clearTimeout(timer); sock.removeEventListener('message', receive);
        if (r.error) reject(Error(method + ' ' + JSON.stringify(r.error)));
        else resolve(r.result);
      }
      sock.addEventListener('message', receive);
      sock.send(JSON.stringify({ id: request, method, params }));
    });
  }
  async function evaluate(expression) {
    const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }
  async function until(expression) {
    const end = Date.now() + 30000;
    while (Date.now() < end) {
      try { const value = await evaluate(expression); if (value) return value; }
      catch (error) { if (!/context/i.test(error.message)) throw error; }
      await delay(200);
    }
    throw Error('等待场景就绪超时。页面状态：' + JSON.stringify(await evaluate('({title:document.title, right:document.getElementById("sbRight")?.textContent})')));
  }
  console.log('Chromium', (await cdp('Browser.getVersion')).product);
  await cdp('Page.enable');
  await cdp('Runtime.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  // 独立页面的贴图完成时间不同。固定背景云的时间，保持通用 performance.now 和状态栏计时正常。
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
    let mv;
    Object.defineProperty(window, '__mv', { configurable: true,
      get: () => mv,
      set: value => {
        mv = value;
        const cloud = value?.clouds;
        if (!cloud) return;
        const draw = cloud.draw;
        cloud.draw = (...args) => draw.call(cloud, ...args, 1000);
      },
    });
  })();` });

  async function capture(name, query) {
    await cdp('Page.navigate', { url: url + '?x=2734&y=230&z=8&light=B&time=12&dpr=1&anim=0&check=' + name + query });
    const view = await until(`(() => {
      const mv = window.__mv, c = document.querySelector('#map');
      if (new URL(location.href).searchParams.get('check') !== ${JSON.stringify(name)} || !mv?.tex || !(c?.width > 1000)) return null;
      const cov = mv.tex.coverage(mv.cam, c.width, c.height);
      if (cov.missing || !cov.ready || mv.cam.z !== 8 || (mv.clouds && mv.clouds.ready + mv.clouds.failed < mv.clouds.ids)) return null;
      const falls = mv.falls, st = document.querySelector('#sbRight')?.textContent;
      if (falls?.drawn !== mv.tex.waterfallStats?.drawn || falls?.sources !== mv.tex.waterfallStats?.sources) throw Error('状态和渲染计数不同步');
      if (${query.includes('waterfall=0')} ? falls.drawn !== 0 : falls.drawn <= 0 || !st?.includes('瀑布 ' + falls.sources + ' 条')) return null;
      return { cam:{...mv.cam}, w:c.width, h:c.height, cov, falls };
    })()`);
    // 等贴图完成后的帧率计数窗口过去，再拍画布与同视口页面。
    await delay(900);
    const canvasPng = await evaluate("document.querySelector('#map').toDataURL('image/png').split(',')[1]");
    const pagePng = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    writeFileSync(join(dir, name + '.png'), Buffer.from(pagePng.data, 'base64'));
    writeFileSync(join(dir, name + '-canvas.png'), Buffer.from(canvasPng, 'base64'));
    return { view, png: Buffer.from(canvasPng, 'base64') };
  }

  const fixed = await capture('island-fixed', '');
  const off = await capture('island-off', '&waterfall=0');
  const rain = await capture('island-rain', '&rain=1');
  assert.deepEqual(fixed.view.cam, off.view.cam);
  assert.deepEqual(rain.view.cam, off.view.cam);
  assert.equal(off.view.falls.drawn, 0);
  assert.equal(off.view.falls.sources, 0);
  assert.ok(fixed.view.falls.sources > 0 && fixed.view.falls.sources < 10);
  assert.equal(rain.view.falls.sources, fixed.view.falls.sources);
  assert.equal(fixed.view.falls.rain, 0);
  assert.ok(fixed.view.falls.drawn <= fixed.view.falls.visible);
  assert.ok(fixed.view.falls.visible < fixed.view.falls.candidates, '浮空岛视口应剔除块内不可见瀑布片');
  assert.ok(rain.view.falls.rain > 0 && rain.view.falls.drawn > fixed.view.falls.drawn * 3);

  const { w, h, cam } = fixed.view;
  const footprints = await evaluate(`(async () => {
    const { createWaterfallPlanner } = await import('/src/world/waterfall.js');
    const { world, cam, tex } = window.__mv, c = document.querySelector('#map');
    const cov = tex.coverage(cam, c.width, c.height);
    return createWaterfallPlanner(world).forView(cov, cam, c.width, c.height, false).pieces;
  })()`);
  const footprint = new Uint8Array(w * h);
  for (const p of footprints) {
    const x0 = Math.max(0, Math.floor((p.dx / 16 - cam.x) * cam.z) - 2);
    const x1 = Math.min(w, Math.ceil(((p.dx + p.w) / 16 - cam.x) * cam.z) + 2);
    const y0 = Math.max(0, Math.floor((p.dy / 16 - cam.y) * cam.z) - 2);
    const y1 = Math.min(h, Math.ceil(((p.dy + p.h) / 16 - cam.y) * cam.z) + 2);
    for (let y = y0; y < y1; y++) footprint.fill(1, y * w + x0, y * w + x1);
  }
  async function pixels(png) {
    const img = await loadImage(png), g = createCanvas(w,h).getContext('2d');
    assert.equal(img.width,w); assert.equal(img.height,h);
    g.drawImage(img,0,0);
    return g.getImageData(0,0,w,h).data;
  }
  const base = await pixels(off.png);
  async function diff(png) {
    const candidate = await pixels(png), changed = new Uint8Array(w*h), queue = new Int32Array(w*h);
    let outsideSky = 0, total = 0;
    for (let y = 0; y < h; y++) {
      // 右侧远离岛屿的清蓝天空供同一扫描线取色。合法瀑布本身可经过天空。
      const sky = (y * w + w - 2) * 4;
      for (let x = 0; x < w; x++) {
        const p = y*w+x, i=p*4;
        if (Math.max(Math.abs(candidate[i]-base[i]),Math.abs(candidate[i+1]-base[i+1]),Math.abs(candidate[i+2]-base[i+2])) < 5) continue;
        changed[p] = 1; total++;
        if (!footprint[p] && base[i] === base[sky] && base[i+1] === base[sky+1] && base[i+2] === base[sky+2]) outsideSky++;
      }
    }
    const big = [];
    for (let i = 0; i < changed.length; i++) {
      if (!changed[i]) continue;
      let head=0, tail=1, l=w, r=-1, t=h, b=-1;
      queue[0]=i; changed[i]=0;
      while (head < tail) {
        const p=queue[head++], x=p%w, y=Math.floor(p/w);
        l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
        for (const next of [x ? p-1 : -1, x+1<w ? p+1 : -1, p-w, p+w]) {
          if (!changed[next]) continue;
          changed[next]=0;queue[tail++]=next;
        }
      }
      if (r-l+1 > 3*cam.z && b-t+1 > 3*cam.z) big.push({x:l,y:t,w:r-l+1,h:b-t+1,pixels:tail});
    }
    return { total, outsideSky, big };
  }
  const ok = await diff(fixed.png), rainDiff = await diff(rain.png);
  console.log(JSON.stringify({ fixed: fixed.view, rain: rain.view.falls, diff: ok, optInRain: rainDiff, errors }, null, 2));
  assert.equal(errors.length, 0, '浏览器脚本异常');
  assert.ok(ok.total > 0, '必须画出实际瀑布');
  assert.deepEqual(ok.big, [], '有宽、高都超过 3 格的差异块');
  assert.equal(ok.outsideSky, 0, '合法瀑布范围外的天空发生变化');
  assert.ok(rainDiff.outsideSky > 0, '开启后天空须出现实际雨丝');
  assert.deepEqual(rainDiff.big, [], '可选降雨不能再次形成雨幕面板');
  console.log('waterfall-browser OK: Chromium 实拍、视口剔除、统计同步、3×3 连通块、天空、开启仅雨丝');
} finally {
  sock?.close();
  browser.kill(); proc.kill();
}
