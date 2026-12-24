const $ = id => document.getElementById(id);
const canvas = $('canvas3d'), viewport = $('viewport');
const annotCanvas = $('annot'), annotCtx = annotCanvas.getContext('2d');

// ── Renderer / scene ─────────────────────────────────────────
const renderer = new THREE.WebGLRenderer({canvas, antialias:true, preserveDrawingBuffer:true, stencil:true});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputEncoding = THREE.sRGBEncoding;
renderer.localClippingEnabled = true;

const scene = new THREE.Scene();
const DARK_BG = 0xdde4ec, LIGHT_BG = 0xffffff;   // a light blue-grey viewport (= --bg in viewer.css); White BG for reports
let whiteBg = false;
const BG_IS_LIGHT = true;            // DARK_BG is light: drawings on the view take their dark-on-light colours
function lightVp(){ return whiteBg || BG_IS_LIGHT; }
scene.background = new THREE.Color(DARK_BG);

const camera = new THREE.PerspectiveCamera(45, 1, 0.001, 1e6);
camera.position.set(1,1,1);

const controls = new THREE.OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.12;
controls.screenSpacePanning = true;

scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 0.9));
const key = new THREE.DirectionalLight(0xffffff, 0.85); key.position.set(1, 1.4, 0.8); scene.add(key);
const fill = new THREE.DirectionalLight(0xffffff, 0.3); fill.position.set(-1, -0.4, -0.7); scene.add(fill);

let modelRoot = null, edgeRoot = null, edgesOn = false;
// Mesh units: OpenCASCADE writes glTF in metres whatever the STEP was authored in,
// so lengths are shown as mm = mesh units x 1000. STL carries no units; assume mm.
let unitScale = 1000, unitsRaw = false;       // unitsRaw: status-bar toggle set to raw mesh units
let unitMm = 1000;                             // the unitScale that shows this file in mm: glTF 1000, STL 1
const L  = v => fmt(v * unitScale);            // length -> mm
const A2 = v => fmt(v * unitScale * unitScale); // area  -> mm2
const MM = () => unitsRaw ? '' : ' mm', MM2 = () => unitsRaw ? '' : ' mm²';
let parts = [], bboxCached = null, modelSize = 1, modelCenter = new THREE.Vector3();

function resize(){
  const w = viewport.clientWidth, h = viewport.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  annotCanvas.width = Math.round(w * renderer.getPixelRatio());
  annotCanvas.height = Math.round(h * renderer.getPixelRatio());
}
new ResizeObserver(resize).observe(viewport);
resize();
renderer.setAnimationLoop(()=>{ orbitStep(); controls.update(); renderer.render(scene, camera); drawAnnotLive(); drawAxes(); hideBtnFrame(); });

// ── Framing ──────────────────────────────────────────────────
function computeBBox(){
  const box = new THREE.Box3();
  if (modelRoot) box.expandByObject(modelRoot);
  return box.isEmpty() ? null : box;
}
function frame(dir, up){
  const box = (exploded() ? computeBBox() : bboxCached) || computeBBox();
  if (!box) return;
  const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z);
  const dist = maxDim / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov)/2)) * 1.35;
  const d = (dir || new THREE.Vector3(1, 0.75, 1)).clone().normalize();
  orbitStop(); camera.up.copy(up || _Y0);           // upright again, however the drag left it (05-orbit.js)
  camera.position.copy(center).addScaledVector(d, dist);
  camera.near = Math.max(dist/1000, 1e-4);
  camera.far  = dist * 100;
  camera.updateProjectionMatrix();
  controls.target.copy(center); controls.update();
}
// The standard views, as SolidWorks names them (Y up, +Z towards the viewer in Front): each is the
// direction from the model to the camera and the screen's up. Top has the front of the model at the
// bottom of the screen, Bottom at the top; the rest stand upright. Ctrl+1 … Ctrl+6 (55-views.js).
const _Y0 = new THREE.Vector3(0, 1, 0);
const VIEWS = {
  iso:   {d:new THREE.Vector3(1, .8, 1),  up:_Y0},
  front: {d:new THREE.Vector3(0, 0, 1),   up:_Y0},
  rear:  {d:new THREE.Vector3(0, 0, -1),  up:_Y0},
  top:   {d:new THREE.Vector3(0, 1, 0),   up:new THREE.Vector3(0, 0, -1)},
  bottom:{d:new THREE.Vector3(0, -1, 0),  up:new THREE.Vector3(0, 0, 1)},
  left:  {d:new THREE.Vector3(-1, 0, 0),  up:_Y0},
  right: {d:new THREE.Vector3(1, 0, 0),   up:_Y0}
};
function setView(k){ const v = VIEWS[k]; if (v) frame(v.d, v.up); }
document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', ()=> setView(b.dataset.view)));
$('btnFit').addEventListener('click', ()=> frame());

