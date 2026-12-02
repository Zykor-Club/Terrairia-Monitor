// 实体贴图：client/assets/{npc,projectile,item}/<type>.png（由 tools/build-entity-sprites.cjs 从 .xnb 转出）
// 按 type 懒加载，失败缓存 null（该类型退回圆点）。
const BASE = new URL('../../assets/', import.meta.url);
const cache = new Map();

export function entitySprite(kind, id) {
  const key = kind + ':' + id;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const img = new Image();
  img.decoding = 'async';
  img.onerror = () => cache.set(key, null);
  img.src = new URL(kind + '/' + id + '.png', BASE).href;
  cache.set(key, img);
  return img;
}

/** 已经解码完并且尺寸有效才返回 true（没就绪的帧先画圆点，不会闪白）。 */
export function spriteReady(img) {
  return !!(img && img.complete && img.naturalWidth > 0);
}

export function spriteStats() {
  let ok = 0, bad = 0;
  for (const v of cache.values()) { if (v === null) bad++; else ok++; }
  return { loaded: ok, failed: bad };
}