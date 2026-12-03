// ── Sketches ─────────────────────────────────────────────────
// Curves and points a STEP carries outside any solid — sketches, construction and centre lines,
// wireframe lettering, axis crosses — come out of cascadio as LINES / POINTS primitives, which the
// glTF loader makes THREE.Line / LineSegments / Points. They are not parts: never listed, selected,
// measured, cut or exploded. Toolbar Sketches or W shows or hides all of them at once; the choice
// carries over to the next model. The button is disabled when the model has none. Hidden curves
// still count in the bounding box, read once on load (10-load.js), so no reported number changes.
let sketches = [], sketchesOn = true;
$('btnSketch').addEventListener('click', toggleSketches);
function toggleSketches(){
  if (!sketches.length){ if (modelRoot) toast('This model has no sketch curves'); return; }
  setSketches(!sketchesOn);
  toast(sketchesOn ? 'Sketch curves shown' : 'Sketch curves hidden');
}
function setSketches(on){
  sketchesOn = on;
  sketches.forEach(o => { o.visible = on; });
  const b = $('btnSketch'), has = sketches.length > 0;
  b.classList.toggle('active', has && on);
  b.setAttribute('aria-pressed', has && on ? 'true' : 'false');
}
// Called by afterLoad (10-load.js) with the new model, and by clearModel with none.
function collectSketches(root){
  sketches = [];
  if (root) root.traverse(o => { if (o.isLine || o.isPoints) sketches.push(o); });
  const b = $('btnSketch');
  b.disabled = !sketches.length;
  b.title = sketches.length
    ? 'Show or hide the ' + sketches.length + ' sketch / wireframe curve set' + (sketches.length > 1 ? 's' : '') + ' in this model (W)'
    : 'Show or hide sketch and wireframe curves (W) — this model has none';
  setSketches(sketchesOn);
}
