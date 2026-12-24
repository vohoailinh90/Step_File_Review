const L = require('./lib.js');
const {launch, openModel, check, screen, OUT} = L;
// t27: the assembly tree (nested.glb: Machine > Frame assy > 2 x Rail assy) and the Hide button in the view.
(async () => {
  const browser = await launch();
  const {pg, errors} = await openModel(browser, 'nested.glb', 'nested.step');
  const rows = () => pg.evaluate(() => [...document.querySelectorAll('#parts .asmrow, #parts .part')].filter(r => r.offsetParent)
    .map(r => { let d = 0; for (let e = r.parentElement; e.id !== 'parts'; e = e.parentElement) d++; return '>'.repeat(d) + r.querySelector('.nm').textContent; }).join(' '));
  const seen = () => pg.evaluate(() => __qs.parts.map(p => p.mesh.visible ? 1 : 0).join(''));
  const btn = () => pg.evaluate(() => { const b = document.getElementById('btnHidePart'), r = b.getBoundingClientRect(); return b.hidden ? null : {x:r.left, y:r.top, t:document.getElementById('hidePartText').textContent}; });
  const RAIL = '>>Rail assy >>>Rail body >>>Bolt M6 >>>Bolt M6';
  const ALL = `Machine >Frame assy >>Base plate ${RAIL} ${RAIL} >Cover`;
  check('the tree is the STEP\'s', await rows(), new RegExp('^' + ALL + '$'));
  await pg.screenshot({path: OUT + 't27_tree.png'});
  const rail = pg.locator('.asmrow', {hasText:'Rail assy'}).first(), frame = pg.locator('.asmrow', {hasText:'Frame assy'});
  await rail.locator('.vis').click();
  check('the eye of a sub-assembly hides its parts', await seen(), /^10001111$/);
  await rail.locator('.vis').click();
  check('and shows them again', await seen(), /^11111111$/);
  await rail.dblclick();
  check('a double-click isolates it', await seen(), /^01110000$/);
  await rail.dblclick();
  check('and again shows everything', await seen(), /^11111111$/);
  check('its rows are open as before', await rows(), new RegExp('^' + ALL + '$'));
  await frame.click();
  check('a click closes a branch', await rows(), /^Machine >Frame assy >Cover$/);

  // a click on the base plate in the view, seen from below
  await pg.click('[data-view="rear"]'); await pg.waitForTimeout(150);
  const at = await pg.evaluate(() => { const p = __qs.parts[0]; return [p.restCenter.x, p.restCenter.y, p.restCenter.z - 0.005]; });
  const s = await screen(pg, at);
  check('no button before a click', String(await btn()), /^null$/);
  await pg.mouse.click(s.x, s.y); await pg.waitForTimeout(100);
  check('the click opens the branch of the part', await rows(), /Base plate/);
  let b = await btn();
  check('the Hide button is beside the click', b && `${b.t} ${Math.round(b.x - s.x)} ${Math.round(b.y - s.y)}`, /^Hide 1[34] -4[23]$/);
  await pg.screenshot({path: OUT + 't27_button.png'});
  await pg.keyboard.press('ArrowLeft'); await pg.waitForTimeout(150);
  const s2 = await screen(pg, at), b2 = await btn();
  check('it follows the part as the view turns', `${Math.abs(b2.x - s2.x - 14) < 2} ${Math.abs(b2.y - s2.y + 42) < 2}`, /^true true$/);
  await pg.click('#btnHidePart'); await pg.waitForTimeout(60);
  check('it hides the part', await seen() + ' ' + (await btn()).t, /^01111111 Show$/);
  await pg.click('#btnHidePart'); await pg.waitForTimeout(60);
  check('and brings it back', await seen() + ' ' + (await btn()).t, /^11111111 Hide$/);
  await pg.keyboard.press('2'); await pg.waitForTimeout(60);
  check('gone in Face mode', String(await btn()), /^null$/);
  await pg.keyboard.press('1'); await pg.keyboard.press('Escape'); await pg.waitForTimeout(60);
  check('gone when nothing is selected', String(await btn()), /^null$/);
  const bad = errors.filter(e => /^(error|pageerror)/.test(e) && !/Failed to load resource/.test(e));
  check('no errors in the console', bad.join(' | ') || 'none', /^none$/);
  await browser.close();
  if (L.failures()){ console.log(L.failures() + ' FAILURES'); process.exit(1); }
})();
