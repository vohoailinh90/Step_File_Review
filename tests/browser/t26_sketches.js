const L = require('./lib.js');
const {launch, openModel, check, OUT} = L;
// t26: sketch / wireframe curves a STEP carries outside its solids (asm_sketch.glb: asm.step plus a
// polyline and a circle, converted by cascadio into a LINES primitive) are not parts, and the Sketches
// button or W hides and shows them; a model without any has the button disabled.
(async () => {
  const browser = await launch();
  const {pg, errors} = await openModel(browser, 'asm_sketch.glb', 'asm_sketch.step');
  await pg.click('#canvas3d', {position:{x:5, y:5}});
  const state = () => pg.evaluate(() => {
    const s = []; __qs.modelRoot.traverse(o => { if (o.isLine || o.isPoints) s.push(o.visible ? 'on' : 'off'); });
    const b = document.getElementById('btnSketch');
    return s.join(',') + ' | ' + (b.disabled ? 'disabled' : 'enabled') + ' ' + b.getAttribute('aria-pressed');
  });
  check('three parts, the sketch is not one of them', await pg.evaluate(() => __qs.parts.map(p => p.name).sort().join(',')), /^bracket,plate,shaft$/);
  check('the curves are shown, the button enabled and pressed', await state(), /^on \| enabled true$/);
  await pg.click('[data-view="iso"]'); await pg.waitForTimeout(150);
  await pg.screenshot({path: OUT + 't26_sketch_on.png'});
  await pg.click('#btnSketch'); await pg.waitForTimeout(60);
  check('the button hides them', await state(), /^off \| enabled false$/);
  check('every part stays shown', await pg.evaluate(() => __qs.parts.every(p => p.mesh.visible) + ''), /^true$/);
  await pg.screenshot({path: OUT + 't26_sketch_off.png'});
  await pg.keyboard.press('w'); await pg.waitForTimeout(60);
  check('W shows them again', await state(), /^on \| enabled true$/);
  await pg.close();

  const {pg: pg2} = await openModel(browser, 'asm_brep.glb', 'asm.step');
  check('a model with no sketches: the button is disabled', await pg2.evaluate(() => { const b = document.getElementById('btnSketch'); return b.disabled + ' ' + b.getAttribute('aria-pressed'); }), /^true false$/);
  const bad = errors.filter(e => /^(error|pageerror)/.test(e) && !/Failed to load resource/.test(e));   // favicon 404
  check('no errors in the console', bad.join(' | ') || 'none', /^none$/);
  await browser.close();
  if (L.failures()){ console.log(L.failures() + ' FAILURES'); process.exit(1); }
})();
