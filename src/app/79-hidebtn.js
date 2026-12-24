// ── Hide button in the view ──────────────────────────────────
// Clicking a part in Part mode puts a Hide button beside the point clicked: the same as H. It stays with
// the selection, so once the part is hidden the same button brings it back (Show). It follows its point as
// the view turns or the part is exploded, and stands aside while another pick is on or the move arrow is
// drawn on the part (47-move.js). A DOM button: never in a screenshot.
const HIDE_W = 84, HIDE_H = 28, HIDE_GAP = 14, HIDE_EDGE = 6;       // px; the size is set in viewer.css
let hideAnchor = null;                // {part, at}: the point clicked, on the assembled part
const _hb = new THREE.Vector3();
function hideBtnAt(part, pt){ hideAnchor = {part:leadOf(part), at:pt.clone().sub(part.offset)}; }
// Where the button's corner goes, in px of the view, or null when it is not shown.
function hideBtnPos(w, h){
  if (hideAnchor && hideAnchor.part !== selected) hideAnchor = null;
  if (!hideAnchor || mode !== 'part' || pickModeOn() || moveGizmoOn()) return null;
  _hb.copy(hideAnchor.at).add(hideAnchor.part.offset).project(camera);
  if (!(Math.abs(_hb.x) <= 1 && Math.abs(_hb.y) <= 1 && Math.abs(_hb.z) <= 1)) return null;    // out of view
  const keep = (v, max) => Math.max(HIDE_EDGE, Math.min(max - HIDE_EDGE, v));
  return {x:keep((_hb.x + 1) / 2 * w + HIDE_GAP, w - HIDE_W), y:keep((1 - _hb.y) / 2 * h - HIDE_GAP - HIDE_H, h - HIDE_H)};
}
function hideBtnFrame(){              // every frame, after the camera moved
  const b = $('btnHidePart'), at = hideBtnPos(viewport.clientWidth, viewport.clientHeight);
  if (b.hidden !== !at) b.hidden = !at;
  if (!at) return;
  b.style.left = fmt(at.x) + 'px'; b.style.top = fmt(at.y) + 'px';
  const text = selected.visible ? 'Hide' : 'Show';
  if ($('hidePartText').textContent !== text) $('hidePartText').textContent = text;
  if (b.title !== text + ' ' + selected.name) b.title = text + ' ' + selected.name;
}
$('btnHidePart').addEventListener('click', ()=>{ if (selected) setPartVisible(selected, !selected.visible); });
