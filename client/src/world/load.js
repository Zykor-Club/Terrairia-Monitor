// 载入 .wld：fetch → parse → 位图。离线兜底走这条路。
import { parseWorld, applyLavaBurn } from "./wld.js";
import { buildMapStyle } from "./mapstyle.js";

export async function loadWorld(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error("读取世界文件失败：" + res.status + " " + res.statusText);
  const buf = new Uint8Array(await res.arrayBuffer());

  const t0 = performance.now();
  const world = parseWorld(buf);
  const parseMs = performance.now() - t0;

  // 岩浆烧草：默认应用，?burn=0 关掉（想按存盘原样看草时用）
  let burnMs = 0, burned = 0;
  const burnOff = typeof location !== "undefined" && new URLSearchParams(location.search).get("burn") === "0";
  if (!burnOff) {
    const t1 = performance.now();
    burned = applyLavaBurn(world);
    burnMs = performance.now() - t1;
  }

  const built = buildMapStyle(world);
  return { world, canvas: built.canvas, surface: built.surface, bytes: buf.length, parseMs, paintMs: built.ms, burned, burnMs };
}

// 世界文件版本 → 对应游戏版本（够用即可）
export function versionLabel(world) {
  return "1.4.6.1";
}
