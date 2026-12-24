// ── Part list ────────────────────────────────────────────────
const EYE = '<svg class="eye" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>';
// A part with colours on single faces is several meshes, one entry of `parts` each, since a pick, a cut and
// a measurement work on a mesh. To the user it is one part: the first piece (`lead`) stands for it in the
// tree, the selection and the explode set, and hiding, tinting and moving it take all of `body`.
const leadOf = p => p.lead || p, bodyOf = p => leadOf(p).body || [p];
function partCount(){ return parts.filter(p => leadOf(p) === p).length; }
function joinPieces(){
  const groups = new Map();
  parts.forEach(p => {
    if (!p.mesh.userData.piece) return;
    const g = groups.get(p.mesh.parent);
    if (g) g.push(p); else groups.set(p.mesh.parent, [p]);
  });
  groups.forEach(body => {
    const lead = body[0], box = new THREE.Box3();
    body.forEach(p => {
      box.union(p.mesh.geometry.boundingBox);          // the pieces share one placement
      p.lead = lead; p.body = body; p.moved = lead.moved; p.restCenter = lead.restCenter;
    });
    box.getCenter(lead.restCenter).applyMatrix4(lead.restMatrix);
  });
}
function bodyTris(p){ return bodyOf(p).reduce((n, q) => n + q.tris, 0); }
function partRow(p){                 // one part's row; the tree (21-tree.js) places it
  const row = document.createElement('div');
  row.className = 'part'; row.tabIndex = 0;
  row.innerHTML = EYE + '<span class="nm"></span><span class="tri"></span>';
  row.querySelector('.nm').textContent = p.name;
  const tris = bodyTris(p);
  row.querySelector('.tri').textContent = tris >= 1000 ? Math.round(tris/1000)+'k' : tris;
  row.title = p.name;
  row.addEventListener('click', e=>{
    if ((e.ctrlKey || e.metaKey) && $('explodepanel').classList.contains('show')){ explodeToggle(p); return; }
    selectPart(p, false); setPartVisible(p, !p.visible);
  });
  row.addEventListener('dblclick', ()=> isolate(p));
  row.addEventListener('mouseenter', ()=> hover(p, true));
  row.addEventListener('mouseleave', ()=> hover(p, false));
  bodyOf(p).forEach(q => { q.rowEl = row; });
  return row;
}
// batch: the caller changes several parts and calls visibilityChanged() once after.
function setPartVisible(p, v, batch){
  p = leadOf(p);
  const was = p.visible;
  bodyOf(p).forEach(q => {
    q.visible = v; q.mesh.visible = v;
    if (q.edges) q.edges.visible = v && edgesOn;
    if (q.capBack){ q.capBack.visible = v; q.capFront.visible = v; q.capQuad.visible = v; }
  });
  p.rowEl.classList.toggle('hiddenpart', !v);
  if (was !== v) branchCount(p, v ? 1 : -1);           // its sub-assemblies' eyes (21-tree.js)
  if (!batch && was !== v) visibilityChanged();
}
// A typed explode distance in scope All scales to the visible parts (46-explode.js): follow the new set.
function visibilityChanged(){ if (explodeDist.lengthSq() > 0 && explodeScope === 'all') applyExplode(); }
function isolate(p){ isolateParts([p]); }
function isolateParts(list){         // show only these; asked again, show everything
  const set = new Set(list.map(leadOf)), keep = {has:q => set.has(leadOf(q))};
  const only = parts.every(q => keep.has(q) === q.visible);
  parts.forEach(q => setPartVisible(q, only || keep.has(q), true));
  visibilityChanged();
}
let hovered = null;
function emis(p, hex){ bodyOf(p).forEach(q => { const m = q.mesh.material; if (m && m.emissive) m.emissive.setHex(hex); }); }
function baseEmis(p){ return explodeSel.has(p) ? 0x00506a : 0; }   // a part picked for the explode keeps a teal tint
function hover(p, on){
  if (hovered && hovered !== selected){ emis(hovered, baseEmis(hovered)); hovered.rowEl.classList.remove('highlight'); }
  hovered = null;
  if (on && p !== selected){ emis(p, 0x4a3c00); p.rowEl.classList.add('highlight'); hovered = p; }
}
$('btnShowAll').addEventListener('click', ()=>{ parts.forEach(p => setPartVisible(p, true, true)); visibilityChanged(); });
$('btnInvert').addEventListener('click', ()=>{ parts.filter(p => leadOf(p) === p).forEach(p => setPartVisible(p, !p.visible, true)); visibilityChanged(); });
$('btnParts').addEventListener('click', ()=>{
  $('sidebar').classList.toggle('hidden'); $('btnParts').classList.toggle('active');
});

