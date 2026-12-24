---
name: viewer-change
description: The correct procedure for changing QuickSTEP's viewer — which file to open for a given symptom, why viewer.html must never be edited, and what to run before claiming done. Use whenever a change touches the 3D view, the toolbar, the part list, selection, section planes, screenshots, drag-and-drop, or anything a user sees in the browser.
---

# Changing the viewer

`viewer.html` is **854 KB and generated**. Do not open it to work, and do not
edit it. Roughly 85% of its bytes are vendored three.js — reading it costs a huge
amount of context and tells you nothing, because the part you need is the
application code at the bottom, split into `src/app/`.

## Find the file from the symptom

| The change is about | Open |
|---|---|
| camera, lighting, background, fit and the standard views (`VIEWS`, `setView`), resize | `src/app/00-scene.js` |
| mouse rotation: turning, the end stop at the poles, its damping | `src/app/05-orbit.js` |
| units, `L()` / `A2()` scaling, `unitScale` | `src/app/00-scene.js` |
| opening a file, format sniffing, GLB/GLTF/STL, load status, dispose | `src/app/10-load.js` |
| part rows, hide/show, isolate, invert, hover highlight | `src/app/20-parts.js` |
| the assembly tree: nesting, sub-assembly names, a branch's eye, open / close | `src/app/21-tree.js` (names a STEP leaves out: `name_assemblies` in `stepview.py`) |
| the Hide / Show button in the 3D view | `src/app/79-hidebtn.js` |
| click-to-select, Part/Face/Edge/Measure modes, raycast, highlights | `src/app/30-select.js` |
| plane / cylinder / sphere fitting to mesh vertices | `src/app/31-fit.js` |
| what counts as one face: B-rep ids, index connectivity, 20° break | `src/app/32-faces.js` |
| a face's surface type, exact B-rep data, hole vs boss, face area | `src/app/33-surfaces.js` |
| Edge mode: edge chaining, circle fitting, info panel, `fmt` | `src/app/40-geometry.js` |
| Measure: which face or edge a click picks | `src/app/41-measure.js` |
| Measure: an edge's type, one pick's reported figures (`describe`) | `src/app/42-classify.js` |
| Measure: two picks' distances/angles (`relate`), Keep/Clear, panel | `src/app/43-relate.js` |
| Measure: the "min distance (mesh)" row | `src/app/44-mindist.js` |
| dimensions drawn on the model and in screenshots | `src/app/45-annotate.js` |
| exploded view, scope All / Picked, typed X / Y / Z distances, feature-edge toggle | `src/app/46-explode.js` |
| the reference planes YZ / ZX / XY and their show/hide toggle | `src/app/75-planes.js` |
| a plane through a cylinder's axis turned by an angle; clicking a plane to look square at it | `src/app/76-datum.js` (+ `lookAtPlane` in `48-views.js`) |
| a plane through two parallel axes (Plane → Mode: Two axes) | `src/app/77-datum2.js` (state and drawing shared with `76-datum.js`) |
| Normal to a face, the Ctrl+1…8 view keys | `src/app/48-views.js` |
| moving a part along a picked axis: Pick…, the distance box, the drag arrow | `src/app/47-move.js` |
| section planes, offset/flip, plane-from-circle, stencil caps, cuts while exploded | `src/app/50-section.js` |
| drag & drop, `/convert`, `/status`, screenshot, keyboard, autoload | `src/app/60-io.js` |
| colours, spacing, buttons, panels, responsive rules | `src/ui/viewer.css` |
| new toolbar button, new panel, any new DOM element | `src/ui/layout.html` |
| tessellation, cache, CLI flags, the local server | `stepview.py` |
| the order parts are concatenated, a new module | `src/viewer.template.html` |

`grep -rn "<symbol>" src/ stepview.py` beats guessing. `vendor/` is never the
answer — if a library misbehaves, patch around it in `src/app/`.

## The loop

```bash
# 1. edit src/...
python build.py                 # regenerate viewer.html
python tests/run_checks.py      # build fidelity + invariants + unit tests
python stepview.py              # look at it, if the change is visual
```

`python build.py --check` is what CI runs. A `src/` edit without a rebuild fails
it, so rebuild in the same commit.

## Things that will bite

- **Modules share one closure.** They are concatenated in filename order inside a
  single IIFE. No `import`/`export`. A `function` hoists across every module; a
  top-level `const` or `addEventListener` does not, so order matters for those.
- **No `<script>` tags in a module.** `src/viewer.template.html` owns them.
- **three.js is pinned** to a bundled r13x-era build: `renderer.outputEncoding`,
  `THREE.sRGBEncoding`, and `THREE.OrbitControls` / `THREE.GLTFLoader` globals.
  Post-r152 names (`outputColorSpace`, `SRGBColorSpace`, ESM imports) do not
  exist here and throw at runtime.
- **Nothing may be fetched from the network** — no CDN, no npm, no remote font.
  The viewer must work air-gapped. `tests/check_invariants.py` enforces this.
- **Keep modules under 250 lines.** Add `70-<name>.js` and a template entry
  rather than growing one past the budget.
- **Print ASCII only** from Python. Redirected output on Windows is encoded with
  the locale's code page, and no non-ASCII character survives all of them -- an
  em dash fails on Japanese Windows. `tests/check_invariants.py` enforces it.

## If the change affects a reported number

Diameter, length, area, bounding box, units, the 20° face break, or the
`rms < 0.03` circle gate: run `node --test tests/geometry.test.mjs`, and have
`geometry-reviewer` look at it. A wrong, confident number is the worst output
this tool can produce — someone checks a bore here and then drills.

Add the mutation that would have caught your change to
`tests/mutation_check.py`, then confirm it is caught:

```bash
python tests/mutation_check.py -k geometry
```
