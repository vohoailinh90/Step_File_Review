/**
 * The assembly tree (src/app/21-tree.js) and the Hide button in the view
 * (src/app/79-hidebtn.js), on the real three.js and GLTFLoader and a GLB that
 * cascadio converted from a nested STEP (tests/browser/models/nested.glb).
 *
 *   node --test tests/tree.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInContext } from 'node:vm';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadViewer, ROOT } from './harness.mjs';

const ALL = readdirSync(join(ROOT, 'src/app')).filter(f => f.endsWith('.js')).sort().map(f => 'src/app/' + f);

// Enough of a DOM to read the tree back: children, classes, attributes, listeners.
function element(tag) {
  const cls = new Set(), on = {};
  const el = {
    tag, children: [], textContent: '', hidden: false, title: '', attrs: {}, scrolled: 0, on,
    set className(v) { cls.clear(); v.split(' ').forEach(c => cls.add(c)); },
    classList: { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c),
                 toggle: (c, f) => { (f === undefined ? !cls.has(c) : f) ? cls.add(c) : cls.delete(c); } },
    append(...n) { this.children.push(...n); }, appendChild(n) { this.children.push(n); return n; },
    setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(t, f) { on[t] = f; },
    querySelector(q) { return this['q' + q] || (this['q' + q] = element('span')); },
    scrollIntoView() { this.scrolled++; },
    fire(t) { on[t]({ stopPropagation() {}, ctrlKey: false }); },
  };
  return el;
}

async function open(file) {
  const v = loadViewer(ALL, [], { three: 'real', gltf: 'real' });
  const run = s => runInContext(s, v.ctx);
  v.ctx.document.createElement = element;
  const glb = typeof file === 'string' ? readFileSync(join(ROOT, 'tests/browser/models', file)) : file;
  v.ctx.__u8 = [...glb];
  await run(`new Promise((ok, bad) => { const f = fail; fail = bad;
    const load = afterLoad; afterLoad = (...a) => { buildPartList = ((b) => () => { $('parts').children.length = 0; b(); })(buildPartList); load(...a); ok(); };
    loadArrayBuffer(new Uint8Array(__u8).buffer, 'nested.step'); })`);
  // `$` hands out one shared stub, so find the top rows through the parts themselves
  const parts = run('parts');
  const top = parts[0].branches[0];
  return { v, run, parts, top };
}
const show = b => [b.label, b.items.map(i => i.items ? show(i) : i.name)];
const plain = x => JSON.parse(JSON.stringify(x));

const RAIL = ['Rail assy', ['Rail body', 'Bolt M6', 'Bolt M6']];
const nested = await open('nested.glb');

test('the tree is the STEP\'s: names as written, sub-assemblies nested, in file order', () => {
  assert.deepEqual(plain(show(nested.top)), ['Machine', [['Frame assy', ['Base plate', RAIL, RAIL]], 'Cover']]);
  assert.equal(nested.parts.length, 8);
  assert.deepEqual(plain(nested.parts.map(p => p.branches.length)), [2, 3, 3, 3, 3, 3, 3, 1]);
});

test('an unnamed instance shows its product name: from stepview.py, else from its mesh', async () => {
  const { top, run } = await open('nested_blank.glb');               // not through stepview.py
  assert.deepEqual(plain(top.items[0].items[0].name), 'Base plate');
  assert.match(top.items[0].label, /^NAUO\d+$/, 'a sub-assembly has no other name in the GLB');
  const label = u => run(`nodeLabel({userData:${JSON.stringify(u)}})`);
  assert.equal(label({ name: 'NAUO3', qsProduct: 'Rail assy' }), 'Rail assy');
  assert.equal(label({ name: 'bolt_a', meshName: 'bolt_b' }), 'bolt_a', 'a real instance name wins');
  assert.equal(label({ name: '4', meshName: 'Bolt' }), 'Bolt');
  assert.equal(label({ name: 'X', qsProduct: { a: 1 } }), 'X', 'only text is a name');
});

test('a node that wraps one part of its own name, or has no name, adds no level', () => {
  const r = nested.run(`(() => {
    const n = (name, ...children) => ({userData:{name}, children}), m = n('Lone'), byMesh = new Map([[m, {name:'Lone'}]]);
    const names = t => treeItems(t, byMesh).map(i => i.items ? i.label + '+' : i.name).join();
    return [names(n('Lone', m)), names(n('', n('', m))), names(n('Box', m)), names(n('Empty', n('Sketch')))];
  })()`);
  assert.deepEqual(plain(r), ['Lone', 'Lone', 'Box+', '']);
});

test('a sub-assembly\'s eye hides it whole; hidden in part, it shows it whole', () => {
  const { top, parts, run } = nested, rail = top.items[0].items[1], cls = c => rail.row.classList.contains(c);
  rail.vis.fire('click');
  assert.deepEqual(plain(parts.map(p => p.visible)), [true, false, false, false, true, true, true, true]);
  assert.ok(cls('hiddenpart') && top.row.classList.contains('partial'));
  assert.equal(top.shown, 5);
  run('setPartVisible(parts[2], true); setPartVisible(parts[2], true);');
  assert.equal(rail.shown, 1, 'setting it twice counts once');
  assert.ok(cls('partial') && !cls('hiddenpart'));
  rail.vis.fire('click');
  assert.ok(parts.every(p => p.visible) && top.shown === 8 && !cls('partial'));
});

test('double-click isolates a sub-assembly, and again shows everything', () => {
  const { top, parts } = nested, rail = top.items[0].items[2];
  rail.row.fire('dblclick');
  assert.deepEqual(plain(parts.map(p => p.visible)), [false, false, false, false, true, true, true, false]);
  rail.row.fire('dblclick');
  assert.ok(parts.every(p => p.visible));
});

test('a click opens and closes a branch, and selecting a part in the view opens the way to it', () => {
  const { top, parts, run } = nested, frame = top.items[0], rail = frame.items[1];
  assert.ok(!top.kids.hidden && !rail.kids.hidden, 'a small assembly starts open');
  rail.row.fire('click'); frame.row.fire('click');
  assert.ok(rail.kids.hidden && frame.kids.hidden && !top.kids.hidden);
  assert.equal(rail.twist.attrs['aria-expanded'], 'false');
  run('selectPart(parts[2])');
  assert.ok(!rail.kids.hidden && !frame.kids.hidden, 'its row can be scrolled to');
  assert.equal(parts[2].rowEl.scrolled, 1);
  run('clearSelection()');
});

test('the Hide button sits beside the point clicked, only for the selected part in Part mode', () => {
  const { run } = nested, pos = () => plain(run('hideBtnPos(800, 600)'));
  run(`var __gizmo = false; moveGizmoOn = () => __gizmo; setView('front'); camera.updateMatrixWorld(); setMode('part');
       selectPart(parts[7]); hideBtnAt(parts[7], controls.target.clone());`);
  assert.deepEqual([Math.round(pos().x), Math.round(pos().y)], [414, 258], 'up and right of the view\'s centre');
  run('setPartVisible(parts[7], false)');
  assert.ok(pos(), 'it stays, to bring the part back');
  run(`setPartVisible(parts[7], true); mode = 'face'`);
  assert.equal(pos(), null, 'not in the other modes');
  run(`mode = 'part'; __gizmo = true`);
  assert.equal(pos(), null, 'not over the move arrow');
  run('__gizmo = false; normalPickMode = true');
  assert.equal(pos(), null, 'not while another pick is on');
  run('normalPickMode = false; parts[7].offset.set(0, modelSize * 0.1, 0)');
  assert.ok(pos().y < 250, 'it moves with an exploded part');
  run('parts[7].offset.set(0, modelSize * 0.6, 0)');
  assert.equal(pos().y, 6, 'kept inside the view near its edge');
  run('parts[7].offset.set(0, modelSize * 9, 0)');
  assert.equal(pos(), null, 'gone when its point is out of view');
  run('parts[7].offset.set(0, 0, 0); selectPart(parts[0], false)');
  assert.equal(pos(), null, 'gone when another part is selected');
  run('selectPart(parts[7], false)');
  assert.equal(pos(), null, 'and not back until a click in the view');
});

test('a part in several pieces (colours on its faces) is one part, not a sub-assembly', async () => {
  const { top, parts, run } = await open('nested_colour.glb');
  assert.deepEqual(plain(show(top)), ['Machine', [['Frame assy', ['Base plate', RAIL, RAIL]], 'Cover']]);
  assert.deepEqual([parts.length, run('partCount()'), top.shown, run('bodyTris(parts[0])')], [10, 8, 8, 12]);
  const seen = () => plain(parts.map(p => p.mesh.visible ? 1 : 0)).join('');
  run('selectPart(parts[1]); hideBtnAt(parts[1], new THREE.Vector3())');
  assert.ok(run('selected === parts[0] && hideAnchor.part === selected'), 'a pick on any piece selects the part');
  assert.ok(parts.slice(0, 3).every(p => p.mesh.material.emissive.getHex() === 0x8a2a06), 'and all of it lights up');
  run('setPartVisible(selected, false)');
  assert.deepEqual([seen(), top.shown], ['0001111111', 7], 'hidden whole');
  run('setPartVisible(parts[2], true); isolate(parts[1])');
  assert.equal(seen(), '1110000000', 'isolated whole');
  run('isolate(parts[1])');
  assert.equal(seen(), '1111111111');
  run(`explodeAmt = 0.5; parts[0].moved.set(0.01, 0, 0); applyExplode()`);
  const at = i => plain(parts[i].offset.toArray());
  assert.ok(parts[0].offset.length() > 0);
  assert.deepEqual([at(1), at(2)], [at(0), at(0)], 'exploded and moved in one piece');
  run(`setExplodeScope('picked'); explodeToggle(parts[2]); explodeDist.set(0.02, 0, 0); applyExplode()`);
  assert.deepEqual([at(1), at(2)], [at(0), at(0)], 'and picked for the explode in one piece');
});

test('file order holds, and names too, when nodes share one mesh', async () => {
  const prim = { attributes: { POSITION: 0 } };
  const doc = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }],
    nodes: [{ name: 'Asm', children: [1, 2, 3] }, { name: 'NAUO1', mesh: 0, extras: { qsProduct: 'Bolt' } }, { name: 'plate', mesh: 1 }, { name: 'bolt-2', mesh: 0 }],
    meshes: [{ name: 'Bolt', primitives: [prim] }, { name: 'Plate', primitives: [prim] }],
    buffers: [{ byteLength: 36 }], bufferViews: [{ buffer: 0, byteLength: 36 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }] };
  let text = JSON.stringify(doc); text += ' '.repeat((4 - text.length % 4) % 4);
  const b = Buffer.alloc(28 + text.length + 36);
  b.write('glTF'); b.writeUInt32LE(2, 4); b.writeUInt32LE(b.length, 8); b.writeUInt32LE(text.length, 12); b.write('JSON' + text, 16);
  b.writeUInt32LE(36, 20 + text.length); b.write('BIN\0', 24 + text.length);
  b.writeFloatLE(1, 28 + text.length + 12); b.writeFloatLE(1, 28 + text.length + 28);
  assert.deepEqual(plain(show((await open(b)).top)), ['Asm', ['Bolt', 'plate', 'bolt-2']]);
});
