// ps_2_0 迷你解释器：读 tools/out-TileShader-all.txt（disasm-fx.mjs 的产物），按指令求值。
// 用途：校验 client/src/world/paint-shader.js 是否与游戏自带的 TileShader 字节码一致。
// 约定：本反汇编器把 .xxxx 写成裸寄存器名、其余 swizzle 全量打印。
// 语义要点（本工具的反汇编约定）：源寄存器不带 swizzle == .xxxx
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const DUMP = path.join(HERE, 'out-TileShader-all.txt');
if (!fs.existsSync(DUMP)) throw new Error('缺少 ' + DUMP + '：先跑 node "<Open-Terraria>/tools/disasm-fx.mjs" MapViewer/tools/out-TileShader.cso MapViewer/tools/out-TileShader-all.txt');
const txt = fs.readFileSync(DUMP, 'utf8').split(/\r?\n/);
const passes = [];
let cur = null;
for (const raw of txt) {
  const t = raw.trim();
  if (t.startsWith('-- pass ')) { cur = { name: t.slice(8), ops: [], defs: [] }; passes.push(cur); continue; }
  if (!cur) continue;
  if (t.startsWith('def ')) { const p = t.slice(4).split(/,\s*/); cur.defs.push({ reg: p[0], v: p.slice(1).map(Number) }); continue; }
  if (!t || t.startsWith('//') || t.startsWith('<') || t.startsWith('dcl')) continue;
  if (t === 'end') continue;
  if (t.startsWith('?')) { cur.ops.push({ op: '?', raw: t }); continue; }
  const m = t.match(/^([a-z0-9_]+)\s+(.*)$/);
  if (!m) { cur.ops.push({ op: '?', raw: t }); continue; }
  const op = m[1];
  const args = m[2].split(/,\s*/);
  cur.ops.push({ op, args });
}

function parseReg(s) {
  let sat = false;
  if (s.endsWith('_sat')) { sat = true; s = s.slice(0, -4); }
  const sw = [...s.matchAll(/\.([xyzw]+)/g)].map((x) => x[1]);
  const base = s.replace(/\.[xyzw]+/g, '');
  const swz = sw.length ? sw[sw.length - 1] : 'xxxx';
  return { base, swz, sat };
}
const SW = { x: 0, y: 1, z: 2, w: 3 };
function readVec(regs, cst, name) {
  let neg = false;
  if (name.startsWith('-')) { neg = true; name = name.slice(1); }
  if (name.startsWith('abs-')) { name = name.slice(4); }
  const { base, swz } = parseReg(name);
  const src = base.startsWith('c') && !base.startsWith('cB') ? (cst[base] ?? [0, 0, 0, 0]) : (base === 'v0' ? [1, 1, 1, 1] : (regs[base] ?? [0, 0, 0, 0]));
  const pat = swz.length === 1 ? swz.repeat(4) : swz;
  const v = pat.split('').map((ch) => src[SW[ch]] ?? 0);
  return neg ? v.map((x) => -x) : v;
}
function dstInfo(name) {
  const { base } = parseReg(name);
  const mask = (name.match(/\.([xyzw]+)/) || [])[1] ?? 'xyzw';
  return { base, mask: mask.split('') };
}

function run(pass, texel, overrides = null) {
  const regs = { r0: texel.slice() };
  const cst = {};
  for (const d of pass.defs) cst[d.reg] = d.v;
  // 特判组里 c0..c5 是运行时 SetValue 的参数（反汇编注释 symbols 行给出名字），
  // 用 overrides 覆盖 def 的缺省值才能对拍。
  if (overrides) for (const k of Object.keys(overrides)) cst[k] = overrides[k];
  for (const ins of pass.ops) {
    if (ins.op === '?') return null;
    if (ins.op === 'texld') { regs.r0 = texel.slice(); continue; }
    if (ins.op === 'dcl' || ins.op === 'end') continue;
    const d = dstInfo(ins.args[0]);
    const a = ins.args[1] !== undefined ? readVec(regs, cst, ins.args[1]) : null;
    const b = ins.args[2] !== undefined ? readVec(regs, cst, ins.args[2]) : null;
    const c = ins.args[3] !== undefined ? readVec(regs, cst, ins.args[3]) : null;
    const dst = regs[d.base] ?? (regs[d.base] = [0, 0, 0, 0]);
    let out;
    switch (ins.op) {
      case 'mov': out = a; break;
      case 'add': out = a.map((v, i) => v + b[i]); break;
      case 'mul': out = a.map((v, i) => v * b[i]); break;
      case 'mad': out = a.map((v, i) => v * b[i] + c[i]); break;
      case 'max': out = a.map((v, i) => Math.max(v, b[i])); break;
      case 'min': out = a.map((v, i) => Math.min(v, b[i])); break;
      case 'abs': out = a.map((v) => Math.abs(v)); break;
      case 'rcp': out = a.map((v) => 1 / v); break;
      case 'frc': out = a.map((v) => v - Math.floor(v)); break;
      case 'cmp': out = a.map((v, i) => (v >= 0 ? b[i] : c[i])); break;
      default: return null;
    }

    for (const ch of d.mask) {
      let v = out[SW[ch]];
      if (ins.args[0].endsWith('_sat')) v = Math.max(0, Math.min(1, v));
      dst[SW[ch]] = v;
    }
  }
  return regs.r0;
}
export { passes, run };
