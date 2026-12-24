// ── Load ─────────────────────────────────────────────────────
const gltfLoader = new THREE.GLTFLoader(), stlLoader = new THREE.STLLoader();
// stepview.py asks cascadio for include_brep: each primitive then carries a B-rep face
// index per triangle plus the exact plane / cylinder / cone / sphere / torus of each face
// (glTF extension TM_brep_faces, mesh-local metres). Registered as a plugin so the loader
// doesn't copy it into userData — and deep-clone it for every instance of a part — but
// hangs it once on the shared geometry.
gltfLoader.register(parser => {
  // Which node of the file an object is, and what that node calls it. The loader's own record is one
  // object shared by every instance of a mesh, so it names the last instance for all of them.
  const load = parser.loadNode.bind(parser);
  parser.loadNode = i => load(i).then(o => {
    const def = parser.json.nodes[i];
    o.userData.nodeIndex = i; o.userData.name = def.name;
    o.userData.qsProduct = def.extras && def.extras.qsProduct;
    return o;
  });
  return {
  name:'TM_brep_faces',
  afterRoot(result){
    const jobs = [];
    fileOrder(result.scene, parser);
    result.scene.traverse(o => {
      if (!o.isMesh || o.geometry.userData.brep !== undefined) return;
      const geo = o.geometry, ref = parser.associations.get(o);
      geo.userData.brep = null;
      const meshDef = ref && ref.meshes !== undefined ? parser.json.meshes[ref.meshes] : null;
      const prim = meshDef && meshDef.primitives[ref.primitives || 0];
      const ext = prim && prim.extensions && prim.extensions.TM_brep_faces;
      if (!ext || ext.faceIndices === undefined) return;
      jobs.push(parser.getDependency('accessor', ext.faceIndices).then(attr => {
        const nTri = (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
        if (!attr.isInterleavedBufferAttribute && attr.count === nTri)
          geo.userData.brep = {tri:attr.array, faces:Array.isArray(ext.faces) ? ext.faces : []};
      }, () => {}));
    });
    return Promise.all(jobs);
  }
  };
});

// GLTFLoader attaches nodes as they finish loading, not in the file's order: put every node's children
// back in the order of the glTF, which is the STEP's, for the assembly tree (21-tree.js). A mesh also
// keeps its own name, the STEP product's: its node carries the name of the instance. A part with colours on
// single faces comes as one mesh in several pieces, a THREE.Mesh each under one group: `piece` marks them.
function fileOrder(root, parser){
  const json = parser.json, idx = o => o.userData.nodeIndex;
  root.traverse(o => {
    const i = idx(o), sc = (json.scenes || [])[json.scene || 0];
    const kids = o === root ? sc && sc.nodes : i !== undefined && json.nodes[i].children;
    if (kids){
      const at = new Map(kids.map((k, j) => [k, j])), pos = c => { const j = at.get(idx(c)); return j === undefined ? -1 : j; };
      o.children.sort((a, b) => pos(a) - pos(b));      // -1: the node's own primitives stay first
    }
    const r = parser.associations.get(o);
    if (!o.isMesh || !r || r.meshes === undefined) return;
    const def = json.meshes[r.meshes];
    o.userData.meshName = def.name;
    if (def.primitives.length > 1){ o.userData.piece = true; o.parent.userData.meshName = def.name; }
  });
}

// The viewer is air-gapped. tests/check_invariants.py checks every URL written
// in source; a URL that only exists at RUNTIME -- a ?model= query, a buffer or
// image uri inside a dropped .gltf -- is checked here, and every such route goes
// through this one function. Local means data:, blob:, a file: path with no host
// (file://server/share is SMB on Windows), or this page's own origin.
function sameOrigin(url){
  const u = new URL(url, location.href);
  const local = u.protocol === 'data:' || u.protocol === 'blob:' ||
    (u.protocol === 'file:' ? u.host === '' : u.origin === location.origin);
  if (!local) throw new Error('blocked a request to another host: ' + u.href);
  return u.href;
}
// Every three.js loader resolves the URLs it fetches through the default
// loading manager, so this one hook covers every uri a glTF can carry. The throw
// rejects the load, and fail() shows the user which host was refused.
THREE.DefaultLoadingManager.setURLModifier(sameOrigin);

function sniff(buf){
  const head = new Uint8Array(buf, 0, Math.min(128, buf.byteLength));
  const ascii = String.fromCharCode.apply(null, head);
  if (ascii.startsWith('glTF')) return 'glb';
  if (ascii.startsWith('ISO-10303')) return 'step';
  const txt = ascii.replace(/^\s+/, '');
  if (txt.startsWith('{')) return 'gltf';
  if (txt.startsWith('solid')) return 'stl';
  return 'stl-binary';
}
function mmScale(kind){ return kind === 'glb' || kind === 'gltf' ? 1000 : 1; }   // glTF is metres; STL is taken as mm
function defaultMat(){ return new THREE.MeshStandardMaterial({color:0x9aa4b0, metalness:.25, roughness:.55}); }

function clearModel(){
  clearSelection(); sectionOff(); disposeCaps(); measureClear(true); resetExplode(); disposePlanes(); datumReset();
  if (modelRoot){ scene.remove(modelRoot); disposeTree(modelRoot); modelRoot = null; }
  if (edgeRoot){ scene.remove(edgeRoot); disposeTree(edgeRoot); edgeRoot = null; }
  edgesOn = false; $('btnEdges').classList.remove('active');
  collectSketches(null);
  parts = []; bboxCached = null; $('parts').innerHTML = '';
}
function disposeTree(o){
  o.traverse(n=>{
    if (n.geometry) n.geometry.dispose();
    if (n.material) (Array.isArray(n.material)?n.material:[n.material]).forEach(m=>m.dispose());
  });
}
function loadArrayBuffer(buf, name, startedAt){
  const t0 = startedAt || performance.now();
  spin(true, 'reading mesh');
  const kind = sniff(buf);
  // The file's units take effect with the file. Set before the parse, a file that failed to load
  // left the old model on screen at its scale: an STL after a corrupt .glb read x1000, still in mm.
  const finish = root => {
    clearModel();
    unitMm = unitScale = mmScale(kind);
    unitsRaw = false; $('stUnits').textContent = 'mm';
    modelRoot = root; scene.add(root); afterLoad(name, buf.byteLength, performance.now()-t0);
  };
  try {
    if (kind === 'step'){
      fail(new Error('this is a STEP file — start the viewer with stepview.py so it can be converted here'));
    } else if (kind === 'glb' || kind === 'gltf'){
      gltfLoader.parse(buf, '', g => finish(g.scene), err => fail(err));
    } else {
      const geo = stlLoader.parse(buf); geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, defaultMat()); mesh.name = name.replace(/\.[^.]+$/, '');
      const g = new THREE.Group(); g.add(mesh); finish(g);
    }
  } catch(err){ fail(err); }
}
function fail(err){
  spin(false);
  const msg = err && err.message ? err.message : String(err);
  const text = (err && err.plain) ? msg : 'Could not open — ' + msg;
  toast(text.length > 200 ? text.slice(0,200)+'…' : text, 5000);
  console.error(err);
}
let spinTimer = null;
function spin(on, label){
  const el = $('spin'); el.classList.toggle('show', !!on);
  clearInterval(spinTimer); if (!on) return;
  const t0 = performance.now();
  const paint = ()=>{ el.textContent = label + ' — ' + ((performance.now()-t0)/1000).toFixed(1) + ' s'; };
  paint(); spinTimer = setInterval(paint, 100);
}

function afterLoad(name, bytes, ms){
  let tris = 0; parts = [];
  modelRoot.updateWorldMatrix(true, true);
  modelRoot.traverse(n=>{
    if (n.isMesh){
      if (!n.material || n.material.type === 'MeshBasicMaterial') n.material = defaultMat();
      else n.material = n.material.clone();          // per-part material: clipping is set per part
      n.material.side = THREE.DoubleSide;
      const t = n.geometry.index ? n.geometry.index.count/3 : n.geometry.attributes.position.count/3;
      tris += t;
      // restMatrix: where the part sits assembled. Exploding only moves it by `offset` -- which
      // includes `moved`, its own move along a picked axis -- and measurements are always taken
      // on the assembled geometry.
      parts.push({mesh:n, name:nodeLabel(n.userData.piece ? n.parent : n) || nodeLabel(n) || n.name || (n.parent && n.parent.name) || ('part_'+parts.length),
                  tris:t, visible:true, rowEl:null, branches:[], edges:null, moved:new THREE.Vector3(),
                  restMatrix:n.matrixWorld.clone(), restCenter:new THREE.Vector3(), offset:new THREE.Vector3(),
                  clip:new THREE.Plane()});                     // its cut: the section plane, moved with it
    }
  });
  parts.forEach(p=>{
    const g = p.mesh.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    g.boundingBox.getCenter(p.restCenter).applyMatrix4(p.restMatrix);
  });
  joinPieces();                      // the pieces of one part act as one (20-parts.js)
  bboxCached = computeBBox();
  if (bboxCached){
    const s = bboxCached.getSize(new THREE.Vector3());
    modelSize = Math.max(s.x, s.y, s.z) || 1;
    bboxCached.getCenter(modelCenter);
    $('stBbox').textContent = [s.x,s.y,s.z].map(v=>L(v)).join(' × ') + ' mm';
  }
  collectSketches(modelRoot);       // free curves: Sketches button / W (78-sketch.js)
  if (planesOn) buildPlanes();       // reference planes sized to this model (75-planes.js)
  setView('iso');
  buildPartList();

  $('fname').textContent = name;
  $('loadtime').textContent = convertMs
    ? 'tessellated + loaded in ' + (ms/1000).toFixed(1) + ' s'
    : 'loaded in ' + (ms/1000).toFixed(2) + ' s';
  convertMs = 0;
  $('loadtime').classList.remove('empty');
  document.title = name + ' — QuickSTEP';
  $('stParts').textContent = partCount();
  $('stTris').textContent = Math.round(tris).toLocaleString();
  $('stSize').textContent = bytes > 1e6 ? (bytes/1e6).toFixed(1)+' MB' : Math.round(bytes/1e3)+' kB';
  $('drop').classList.add('hidden');
  spin(false);
  if (partCount() > 1){ $('sidebar').classList.remove('hidden'); $('btnParts').classList.add('active'); }
  // caps get expensive on very large assemblies — start off there
  capsWanted = parts.length <= 400;
  $('btnCaps').classList.toggle('active', capsWanted);
}

