// ── Assembly tree ────────────────────────────────────────────
// The part list shows the STEP's own product structure: cascadio writes each sub-assembly as a glTF node
// and the loader keeps them under modelRoot. Here a node with parts below it becomes a branch, a row that
// opens and closes with its contents under it; a part is a leaf (partRow, 20-parts.js). `parts` stays the
// flat list every other module works on; a part knows the branches it sits in (p.branches).
const TWIST = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M9 5l7 7-7 7"/></svg>';
const TREE_OPEN_MAX = 200;            // more parts than this: only the top of the tree starts open
// The name the STEP gives a node. qsProduct: stepview.py's, the product name where the file left the
// instance unnamed (SolidWorks does) and cascadio could only write its id, NAUO12. A file without it still
// has the product name on its meshes. n.name is no use for show: three.js rewrites it (Bolt_M6_1).
const PLACEHOLDER = /^(NAUO)?\d+$/;
function nodeLabel(n){
  const str = v => typeof v === 'string' ? v.trim() : '';
  const u = n.userData || {}, own = str(u.name);
  return str(u.qsProduct) || (own && !PLACEHOLDER.test(own) ? own : str(u.meshName) || own);
}
// What the tree shows for a node: its parts and its branches {label, items}, in file order. A node with no
// name or no parts adds no level, nor does one that only wraps a part of the same name.
function treeItems(n, byMesh){
  const own = byMesh.get(n), items = own ? [own] : [];
  for (const c of n.children) items.push(...treeItems(c, byMesh));
  const label = nodeLabel(n);
  if (!label || !items.length || (own && items.length === 1)) return items;
  if (items.length === 1 && !items[0].items && items[0].name === label) return items;
  return [{label, items}];
}
function buildPartList(){
  const box = $('parts'); box.innerHTML = '';
  $('partcount').textContent = partCount();
  const byMesh = new Map(parts.filter(p => leadOf(p) === p).map(p => [p.mesh, p]));
  const place = (items, into, up) => items.forEach(it => {
    if (!it.items){ it.branches = up; into.appendChild(partRow(it)); up.forEach(b => b.parts.push(it)); return; }
    const b = it;
    b.parts = [];
    branchRow(b); into.append(b.row, b.kids);
    place(b.items, b.kids, [...up, b]);
    b.shown = b.parts.length;
    b.cnt.textContent = b.parts.length;
    setBranchOpen(b, partCount() <= TREE_OPEN_MAX || !up.length);
    branchSync(b);
  });
  place(modelRoot.children.flatMap(c => treeItems(c, byMesh)), box, []);
}
function branchRow(b){
  const row = b.row = document.createElement('div');
  b.kids = document.createElement('div'); b.kids.className = 'kids';
  row.className = 'asmrow'; row.title = b.label;
  const button = cls => { const e = document.createElement('button'); e.type = 'button'; e.className = cls; return e; };
  b.twist = button('twist'); b.twist.innerHTML = TWIST;
  b.vis = button('vis'); b.vis.innerHTML = EYE;
  const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = b.label;
  b.cnt = document.createElement('span'); b.cnt.className = 'cnt';
  row.append(b.twist, b.vis, nm, b.cnt);
  row.addEventListener('click', ()=> setBranchOpen(b, b.kids.hidden));
  row.addEventListener('dblclick', ()=> isolateParts(b.parts));       // its two clicks left it open or closed as it was
  b.vis.addEventListener('click', e=>{ e.stopPropagation(); toggleBranch(b); });
  [b.twist, b.vis].forEach(e => e.addEventListener('dblclick', ev => ev.stopPropagation()));
  row.addEventListener('mouseenter', ()=> hoverBranch(b, true));
  row.addEventListener('mouseleave', ()=> hoverBranch(b, false));
}
function setBranchOpen(b, open){
  b.kids.hidden = !open;
  b.row.classList.toggle('open', open);
  b.twist.setAttribute('aria-expanded', open ? 'true' : 'false');
  b.twist.setAttribute('aria-label', (open ? 'Close ' : 'Open ') + b.label);
}
// The eye hides a sub-assembly that is all shown; one hidden in full or in part it shows whole.
function toggleBranch(b){
  const show = b.shown < b.parts.length;
  b.parts.forEach(p => setPartVisible(p, show, true));
  visibilityChanged();
}
function branchCount(p, d){ (p.branches || []).forEach(b => { b.shown += d; branchSync(b); }); }
function branchSync(b){
  const all = b.shown === b.parts.length;
  b.row.classList.toggle('hiddenpart', b.shown === 0);
  b.row.classList.toggle('partial', b.shown > 0 && !all);
  b.vis.title = all ? 'Hide this sub-assembly' : 'Show this whole sub-assembly';
  b.vis.setAttribute('aria-label', (all ? 'Hide ' : 'Show ') + b.label);
}
function hoverBranch(b, on){ b.parts.forEach(p => { if (p !== selected) emis(p, on ? 0x4a3c00 : baseEmis(p)); }); }
function revealPart(p){ (p.branches || []).forEach(b => { if (b.kids.hidden) setBranchOpen(b, true); }); }
