// 用法：node tools/gen-tile-anim.mjs [Terraria 反编译目录] [tile-anim.js]
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = resolve(process.argv[2] ?? join(root, '../_analysis/decompiled/terraria1461n/Terraria'));
const out = resolve(process.argv[3] ?? join(root, 'client/src/world/tile-anim.js'));
const mainFile = 'Main.cs', drawFile = 'GameContent/Drawing/TileDrawing.cs';
const read = name => readFileSync(join(src, name), 'utf8').replace(/\r\n/g, '\n');
const main = read(mainFile), drawing = read(drawFile);
const line = (source, index) => source.slice(0, index).split('\n').length;
function requireMatch(source, regex) {
  const match = source.match(regex);
  if (!match) throw new Error('原版规则已改变：' + regex);
  return match;
}
function method(source, name) {
  const first = source.indexOf('\n\tprivate ' + name);
  if (first < 0) throw new Error('找不到方法 ' + name);
  const body = source.indexOf('\n\t{', first);
  const end = source.indexOf('\n\t}', body);
  return { text: source.slice(body + 3, end), begin: body + 3 };
}

const animate = method(main, 'static void AnimateTiles()');
const data = method(drawing, 'void GetTileDrawData(');
const clocks = new Map();
const nonRendering = new Map([
  [171, '独立的 XmasTree 灯饰图集'],
  [314, '矿车轨道的帧号与多层绘制'],
  [412, '远古操纵机的独立混色光晕'],
  [455, '需要原版派对场景状态'],
  [456, '主体另用随机推进的计数器'],
]);
const clocksRegex = /(?:tileFrameCounter\[(\d+)]\+\+;\s*)?if \((\+\+)?tileFrameCounter\[(\d+)] (>=|>) (\d+)\)\s*\{\s*tileFrameCounter\[\3] = 0;\s*(?:tileFrame\[\3]\+\+;\s*)?if \((?:\+\+)?tileFrame\[\3] (>=|>) (\d+)\)\s*\{\s*tileFrame\[\3] = (\d+);/g;
const threshold = (op, number) => Number(number) + Number(op === '>');
function addClock(type, step, count, frameLine, rest = {}) {
  if (clocks.has(type)) throw new Error('重复时钟 ' + type);
  clocks.set(type, { step, count, ...rest, frameLine });
}
for (const m of animate.text.matchAll(clocksRegex)) {
  const [, preceding, preInc, id, stepOp, step, countOp, count, reset] = m;
  if (preceding !== id && !preInc) throw new Error('计数器没有推进 ' + id);
  addClock(+id, threshold(stepOp, step), threshold(countOp, count), line(main, animate.begin + m.index), +reset ? { reset: +reset } : {});
}
const loop = requireMatch(animate.text, /for \(int i = (\d+); i <= (\d+); i\+\+\)([\s\S]*?)(?=\n\t\t\})/);
const loopClock = requireMatch(loop[3].replaceAll('[i]', '[0]'), clocksRegex);
if (loopClock.length !== 1) throw new Error('循环计数器不唯一');
const [, , , , so, st, co, ct] = [...loop[3].replaceAll('[i]', '[0]').matchAll(clocksRegex)][0];
for (let id = +loop[1]; id <= +loop[2]; id++) addClock(id, threshold(so, st), threshold(co, ct), line(main, animate.begin + loop.index));

for (const m of animate.text.matchAll(/if \(\+\+tileFrameCounter\[(\d+)] (>=|>) (\d+)\)\s*\{\s*tileFrameCounter\[\1] = 0;\s*if \(--tileFrame\[\1] < 0\)\s*\{\s*tileFrame\[\1] = (\d+);/g)) {
  addClock(+m[1], threshold(m[2], m[3]), +m[4] + 1, line(main, animate.begin + m.index), { reverse: true });
}
for (const m of animate.text.matchAll(/if \(\+\+tileFrame\[(\d+)] (>=|>) (\d+)\)\s*\{\s*tileFrame\[\1] = 0;/g)) {
  if (!clocks.has(+m[1])) addClock(+m[1], 1, threshold(m[2], m[3]), line(main, animate.begin + m.index));
}
for (const m of animate.text.matchAll(/tileFrame\[(\d+)] = (?:tileFrame\[(\d+)]|(\w+));/g)) {
  const sourceId = m[2] ?? animate.text.match(new RegExp('int ' + m[3] + ' = tileFrame\\[(\\d+)];'))?.[1];
  if (!sourceId) continue;
  const source = clocks.get(+sourceId);
  if (!source) throw new Error('镜像时钟缺少来源 ' + sourceId);
  addClock(+m[1], source.step, source.count, line(main, animate.begin + m.index), { alias: +sourceId });
}
// 用直接写帧的指令校验覆盖，避免新增时钟时被生成器静默跳过。
for (const m of animate.text.matchAll(/(?:\+\+|--)tileFrame\[(\d+)]|tileFrame\[(\d+)]\+\+/g)) {
  const type = +(m[1] ?? m[2]);
  if (!clocks.has(type)) throw new Error('未识别的帧推进 ' + type);
}

const defaultY = requireMatch(data.text, /addFrY = Main\.tileFrame\[typeCache] \* (\d+);/)[1];
const switchStart = data.text.indexOf('\n\t\tswitch (typeCache)');
const campfires = requireMatch(data.text, /if \(TileID.Sets.Campfires\[tileCache.type]\)\s*\n\t\t\{([\s\S]*?)\n\t\t\}/);
const drawSwitch = data.text.slice(switchStart, campfires.index);
function casesOf(text, begin) {
  const cases = new Map();
  const labels = [...text.matchAll(/^\t\tcase (\d+):\s*$/gm)];
  let group = [];
  for (let i = 0; i < labels.length; i++) {
    group.push(labels[i]);
    const start = labels[i].index + labels[i][0].length;
    const end = labels[i + 1]?.index ?? text.length;
    const body = text.slice(start, end);
    if (!body.trim()) continue;
    // 最后一个 case 后还有 switch 的闭括号。
    const span = i === labels.length - 1 ? body.replace(/\n\t\t}\s*$/, '') : body;
    const clean = span.replace(/^\n|\n\s*$/g, '');
    if (!clean) throw new Error('空源码分支 ' + labels[i][1]);
    for (const label of group) cases.set(+label[1], { text: clean, line: line(drawing, begin + label.index) });
    group = [];
  }
  return cases;
}
const cases = casesOf(drawSwitch, data.begin + switchStart);
const branch = type => {
  const value = cases.get(type);
  if (!value) throw new Error('找不到绘制分支 ' + type);
  return value;
};
const caseToken = (type, re) => requireMatch(branch(type).text, re);
const counter485 = requireMatch(animate.text, /\+\+tileFrameCounter\[485] >= (\d+)/);
const div485 = caseToken(485, /num14 \/= (\d+);/);
addClock(485, +div485[1], +counter485[1] / +div485[1], line(main, animate.begin + counter485.index));
for (const type of [507, 508]) {
  const counter = requireMatch(animate.text, new RegExp('\\+\\+tileFrameCounter\\[' + type + '] >= num2 \\* (\\d+)'));
  const step = +requireMatch(animate.text, /int num2 = (\d+);\s*if \(\+\+tileFrameCounter\[507]/)[1];
  addClock(type, step, +counter[1], line(main, animate.begin + counter.index));
}

const phases = new Map();
function setPhase(type, expr) { phases.set(type, expr); }
const phased272 = requireMatch(drawing, /case 272:\s*\{\s*int num8 = Main\.tileFrame\[tileDrawInfo.typeCache];([\s\S]*?)rectangle.Y \+= num8;/);
const p272 = [...phased272[1].matchAll(/num8 \+= (tileX|tileY) % (\d+);/g)];
if (!p272.length) throw new Error('272 缺少坐标相位');
setPhase(272, '(' + p272.map(([, axis, div]) => (axis === 'tileX' ? 'x' : 'y') + ' % ' + div).join(' + ') + ') * step');
cases.set(272, { text: 'addFrY = Main.tileFrame[typeCache] * ' + requireMatch(phased272[1], /num8 \*= (\d+);/)[1] + ';', line: line(drawing, phased272.index) });
function rewrite(type, callback) { const b = branch(type); cases.set(type, { ...b, text: callback(b.text) }); }
for (const type of [270, 271, 581, 660]) {
  const [, id, mod] = caseToken(type, /int (num\d+) = Main\.tileFrame\[typeCache] \+ x % (\d+);/);
  const additions = [...branch(type).text.matchAll(new RegExp('if \\(x % (\\d+) == 0\\)\\s*\\{\\s*' + id + ' \\+= (\\d+);', 'g'))];
  if (!additions.length) throw new Error('缺少坐标相位 ' + type);
  setPhase(type, '(x % ' + mod + additions.map(([, div, value]) => ' + (x % ' + div + ' === 0 ? ' + value + ' : 0)').join('') + ') * step');
  rewrite(type, body => body.replace(/int num\d+ = [\s\S]*?(?=addFrX =)/, 'int ' + id + ' = Main.tileFrame[typeCache];\n\t\t\t'));
}
const [, div572] = caseToken(572, /Main\.tileFrame\[typeCache] \+ x % (\d+)/);
setPhase(572, 'x % ' + div572 + ' * step');
rewrite(572, body => body.replace(/int num17;[\s\S]*?(?=addFrX =)/, 'int num17 = Main.tileFrame[typeCache];\n\t\t\t'));
caseToken(207, /if \(tileFrameX % 36 != 0\)[\s\S]*?num4--;[\s\S]*?addFrY \+= num4 % 6;/);
setPhase(207, '(x - (fx % 36 !== 0 ? 1 : 0)) % 6 * step');
rewrite(207, body => body.replace(/int num4 = x;[\s\S]*?(?=addFrY \*=)/, ''));
const [, anchorY, anchorX] = caseToken(485, /y - tileFrameY \/ (\d+);[\s\S]*?x - tileFrameX \/ (\d+);/);
setPhase(485, '(x - Math.trunc(fx / ' + anchorX + ') + y - Math.trunc(fy / ' + anchorY + ')) * step');
rewrite(485, body => body.replace(/int num14 = [\s\S]*?(?=addFrY =)/, 'int num14 = Main.tileFrame[typeCache];\n\t\t\t'));
for (const type of [507, 508]) {
  const [, mx, my, pitch] = caseToken(type, /x \* (\d+) \+ y \* (\d+)[^\n]*\n\s*addFrY = (\d+) \*/);
  setPhase(type, 'x * ' + mx + ' + y * ' + my);
  rewrite(type, () => 'addFrY = Main.tileFrame[typeCache] * ' + pitch + ';');
}
for (const type of [593, 594]) {
  // 交互触发的临时动画由客户端事件表控制，地图使用持续播放的原版分支。
  const re = /if \(Animation.GetTemporaryFrame\([^\n]*\n\s*\{\s*addFrY = [^\n]+\s*\}\s*else if/;
  caseToken(type, re);
  rewrite(type, body => body.replace(re, 'if'));
  if (type === 594) rewrite(type, body => body.replace(/\s*int num(?:28|29) = [^\n]+/g, ''));
}
const torchDust = requireMatch(read('ID/TorchID.cs'), /int\[\] Dust = new int\[(\d+)]\s*\{([^}]+)}/);
const torchDustIds = torchDust[2].match(/\d+/g).map(Number);
if (torchDustIds.length !== Number(torchDust[1])) throw new Error('火把 Dust ID 数量异常');
const campIds = requireMatch(read('ID/TileID.cs'), /Campfires = Factory\.CreateBoolSet\(([^)]+)\)/)[1].match(/\d+/g).map(Number);
for (const type of campIds) if (clocks.has(type)) {
  cases.set(type, { text: campfires[1].trim(), line: line(drawing, data.begin + campfires.index) });
}

function translate(body) {
  const text = body
    .replace(/Main\.tileFrame\[typeCache]/g, 'frame')
    .replace(/\btileFrameX\b/g, 'fx').replace(/\btileFrameY\b/g, 'fy')
    .replace(/\btileHeight\b/g, 'height').replace(/\btileTop\b/g, 'top')
    .replace(/tileSpriteEffect = SpriteEffects\.FlipHorizontally/g, 'flip = true')
    .replace(/\bint /g, 'let ')
    .replace(/(\b(?:fx|fy|x|y)\b|\(fx - \d+\)) \/ (\d+)/g, 'Math.trunc($1 / $2)')
    .replace(/==(?!=)/g, '===').replace(/!=(?!=)/g, '!==')
    .trimEnd();
  if (/\b(?:Main|Animation|WorldGen|SpriteEffects|tileWidth)\b/.test(text)) throw new Error('未知绘制逻辑：' + text);
  const lines = text.trimStart().split('\n');
  const rest = lines.slice(1);
  const minIndent = rest.reduce((min, s) => s.trim() ? Math.min(min, s.match(/^\t*/)[0].length) : min, Infinity);
  return [lines[0], ...rest.map(s => s.slice(minIndent).replaceAll('\t', '  '))].join('\n');
}
const sorted = [...clocks.keys()].sort((a, b) => a - b);
const specs = new Map();
for (const type of sorted) {
  if (nonRendering.has(type)) continue;
  const body = cases.get(type);
  if (!body) throw new Error('无 GetTileDrawData 对照 ' + type);
  const js = translate(body.text);
  if (!specs.has(js)) specs.set(js, []);
  specs.get(js).push(type);
}
const labels = (types, indent) => types.map(type => indent + 'case ' + type + ':').join('\n');
const emitted = [
  '// 以下由 tools/gen-tile-anim.mjs 机械产生。源码：' + mainFile + '、' + drawFile + '。',
  'export const TILE_ANIMATION_CLOCKS = {',
  ...sorted.map(type => {
    const { frameLine, ...clock } = clocks.get(type);
    const drawLine = cases.get(type)?.line;
    const reason = nonRendering.get(type);
    return '  ' + type + ': ' + JSON.stringify({ ...clock, ...(reason ? { external: reason } : {}) })
      + ', // Main:' + frameLine + (drawLine ? ' / TileDrawing:' + drawLine : '');
  }),
  '};', '',
  'export const TORCH_DUST_IDS = ' + JSON.stringify(torchDustIds) + '; // ID/TorchID.cs:75–80',
  '',
  'export function frameOffset(type, x, y, fx = 0, fy = 0) {',
  '  const step = TILE_ANIMATION_CLOCKS[type]?.step ?? 0;',
  '  switch (type) {',
  ...[...phases].map(([type, result]) => '    case ' + type + ': return ' + result + ';'),
  '    default: return 0;',
  '  }',
  '}', '',
  'function frameGeometry(type, fx, fy, x, frame) {',
  '  let addFrX = 0, addFrY = frame * ' + defaultY + ', top = 0, height = 16, flip = false;',
  '  switch (type) {',
  ...[...specs].flatMap(([js, types]) => [labels(types, '    '), '    {', ...js.split('\n').map(s => '      ' + s), ...(js.endsWith('break;') || /break;\s*}$/.test(js) ? [] : ['      break;']), '    }']),
  '  }',
  '  return [fx + addFrX, fy + addFrY, top, height, flip];',
  '}',
].join('\n');
const marker = /\/\/ BEGIN GENERATED TILE ANIMATION\n[\s\S]*?\/\/ END GENERATED TILE ANIMATION/;
const old = readFileSync(out, 'utf8').replace(/\r\n/g, '\n');
requireMatch(old, marker);
writeFileSync(out, old.replace(marker, '// BEGIN GENERATED TILE ANIMATION\n' + emitted + '\n// END GENERATED TILE ANIMATION'));
console.log('tile-anim generated: ' + sorted.length + ' clocks, ' + (sorted.length - nonRendering.size) + ' frame-geometry rules, ' + phases.size + ' coordinate phases.');
