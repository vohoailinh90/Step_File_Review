# QuickSTEP — lightweight local STEP viewer

A two-file tool for engineers who just need to look at a STEP assembly, spin it around, and grab a screenshot — without waiting for SolidWorks or CATIA to load.

`stepview.py` runs a small local helper that converts STEP files to a lightweight mesh (GLB) using an embedded OpenCASCADE kernel, caches the result, and opens `viewer.html` in your default browser. Once the viewer is open you can drag and drop `.step` files straight onto the page — the tessellation happens in the local Python process, never in the browser and never in the cloud. The viewer is a single self-contained HTML file with the 3D engine bundled inside it — it works with no internet connection, and no data ever leaves the machine. The web server it starts listens on `127.0.0.1` only.

## Why it's fast

Full CAD applications rebuild exact B-rep geometry, feature history, and constraints on every open. For viewing, none of that is needed — only a tessellated mesh. The one-time tessellation of a huge assembly can still take a while (roughly comparable to a CAD import), but it happens once. Every subsequent open of the same file loads the cached mesh and is typically a second or two, even for assemblies with thousands of parts. To make even the *first* open fast, warm the cache in the background (overnight, or on file arrival):

```
python stepview.py --warm  \\server\projects\incoming_step\
```

## Setup (one time, per machine)

Requires 64-bit Python 3.9–3.13 and one package, `cascadio`, installed together with `numpy`:

```
python -m pip install cascadio numpy
python stepview.py --check          verify the setup
```

`cascadio` ships prebuilt wheels for Windows, macOS and Linux, so nothing is compiled and no CAD software or OpenCASCADE install is needed. `numpy` is there because `cascadio` 0.1.1 imports it when it loads but does not declare it, so `pip` would not install it and the engine could not start; `--check` names any module that is still missing. If `pip` cannot reach the internet from a corporate network, either pass the proxy (`python -m pip install --proxy http://user:pass@proxy:port cascadio numpy`) or, on a machine that has access and the same OS and Python version, download the wheels (`python -m pip download cascadio numpy -d wheels`), copy the `wheels` folder over and install from it (`python -m pip install --no-index --find-links wheels cascadio numpy`).

If several Pythons are installed, make sure it is the *same* interpreter that runs `stepview.py` — use `python -m pip` rather than a bare `pip`, or the full path shown by `--check`. Without the package the viewer still opens GLB, GLTF and STL files; only STEP conversion is unavailable, and it tells you so on the start screen.

Put `stepview.py` and `viewer.html` in the same folder. Optionally add a right-click "Open with QuickSTEP" entry or a `.bat` wrapper:

```
@echo off
python "C:\tools\quickstep\stepview.py" %1
```

### Sharing it as a Windows program (no Python for users)

To hand QuickSTEP to colleagues who have no Python, build it once into a folder with an `.exe`. Do this on a Windows PC with 64-bit Python 3.9–3.13: double-click `scripts\build_exe.bat`, or run it from a console. In 1–3 minutes it:
- installs `cascadio`, `numpy` and PyInstaller into that Python;
- checks that `viewer.html` is current and the engine loads;
- freezes `stepview.py` with `viewer.html` inside;
- tests the result: the built exe runs `--check` and converts a sample STEP file.

The output is `dist\QuickSTEP\` (about 150–200 MB):
- `QuickSTEP.exe`;
- the `_internal\` folder it needs;
- a `README.txt` for users.

Zip the whole folder and share it. Users unzip it anywhere, then double-click `QuickSTEP.exe` or drag a `.step` file onto it; everything else works exactly as above, cache included. The exe is not code-signed, so Windows SmartScreen may warn on first start ("More info" → "Run anyway"). It is a folder rather than a single file on purpose: a one-file exe would unpack the 100+ MB engine to a temp folder on every start, and antivirus tools flag that far more often. CI builds the same folder on every push (job *exe build (windows)*), and the run's `QuickSTEP-windows` artifact is a ready-made copy.

## Usage

```
python stepview.py                          open the viewer, then drag & drop STEP files
python stepview.py assembly.step            open a file directly (cached after first run)
python stepview.py assembly.step --coarse   fastest conversion for very large assemblies
python stepview.py assembly.step --fine     smoother surfaces for report screenshots
python stepview.py assembly.step --force    reconvert, ignore cache
python stepview.py assembly.step --convert-only --out part.glb
```

The cache lives in `~/.stepview_cache` and is keyed on file path, modification time, size, and tessellation quality — editing the STEP file automatically triggers a fresh conversion. Files cached by a version of this tool that predates Measure mode lack the exact B-rep data it uses (they still open and measure, with fitted values); `--force` reconverts them.

## In the viewer

Drop a `.step` / `.stp` file anywhere on the page, or use **Open file…**. The **quality** selector controls tessellation: *Coarse* is fastest for very large assemblies, *Fine* gives smoother surfaces for report figures. Already-converted `.glb` / `.gltf` / `.stl` files load instantly without conversion.

Left mouse rotates, with no end stop: sideways the model spins about its vertical — the world axis that points most nearly up the screen, so Y in the standard views and Z once you have turned Z upright, whichever way the view looks — up and down it turns straight on over the top — past it the model shows upside down — and a drag the height of the view is one full turn; a standard view or Fit sets it upright again. The arrow keys `←` `→` `↑` `↓` turn the model the same way, 15° a press (hold to keep turning); `Shift` + `←` / `→` spins it about the world **Z** axis, the turn a drag does not give (right is clockwise seen from the tip of Z), and a small X / Y / Z triad in the lower-left corner of the view (red, green, blue) shows how the model's axes point; it is not part of a screenshot. Right mouse pans, wheel zooms. The toolbar has the standard views — Front, Rear, Top, Bottom, Left, Right on `Ctrl` + `1` … `6` as in SolidWorks, and Iso on `Ctrl` + `7` (Top has the front of the model at the bottom of the screen, Bottom at the top; `Ctrl` + a digit switches tabs in most browsers, and the viewer takes it while the focus is not in a field) — **Normal to** (`Ctrl` + `8`), which turns the view to look square at a face: the flat face selected in Face mode, or else the next face you click — or the next **plane**: click the sheet of a reference plane that is shown (Planes), or of a plane made through an axis (below), and the one nearer to you wins — from the side you see it, turning as little as it can from the view you have — the world axis nearest to the top of the screen stays up, so with Z up and the model seen from near X it lands square on the ZY plane, Z still up; ask again while square to it and it looks from the other side (a flat face uses its plane, exact from the STEP B-rep when the file carries it; a curved face the mesh normal under the click, and says so), Fit (`F`), feature edges (`E`), **Sketches** (`W`), which shows or hides every sketch and wireframe curve the STEP carries outside its solids — construction and centre lines, axis crosses, wireframe lettering — all at once (the button is greyed out when the model has none; they are never selected, measured, cut or exploded, still count in the bounding box, and a screenshot leaves them out while they are hidden), a white background toggle for report figures (`B`), **Planes** (`P`), which shows or hides the three reference planes through the origin, each labelled with its name — **Front** (XY, blue), **Top** (ZX, green) and **Left** (YZ, red), as the standard views that look square at them — sized to the model; they are not selected, measured or cut (Normal to alone can click one), and a screenshot shows them while they are on — **Plane** (`D`), which makes a plane through the axis of a cylinder (or cone, circular edge or straight edge: **Pick…**) turned by an **angle** about it from a reference — Front, Top, Left or a flat face (**Face…**): at 0° the plane through the axis that lies closest to the reference (parallel to it when the axis is), then + turns counter-clockwise seen from the axis's + end, the world direction it mostly points along; an axis square to the reference has no angle to start from, and the panel says so. **Mode: Two axes** instead makes the plane that holds two parallel axes — two holes, two shafts, a hole and an edge (**Pick…** and **Axis 2 Pick…**) — centred midway between them, with how far apart they are in the panel (given only when they are within 0.05° of parallel, as the gap otherwise changes along them; axes on two parts make a plane through them as assembled, and the label says so); axes that are not parallel (to 0.006° when both come from the STEP B-rep, about 3° when either is fitted to the mesh, *(mesh)*) or that are one line give no plane, and the panel says which. The plane is drawn as you set it, in purple, and follows the part its axis was picked on while the assembly is exploded; **Look** turns the view square to it with the axis upright, **Keep** leaves it in the scene as P1, P2 …, **Clear** removes them — an exploded view (`V`), and Screenshot (`S`) which saves a 2× resolution PNG named after the model with a timestamp — measurement dimensions on screen are included. The part panel is the **assembly tree** of the STEP file: sub-assemblies nested as they are in the CAD, under their original names, with every component and its triangle count in them. Click a component to hide/show it, double-click to isolate it. Click a sub-assembly to open or close it, its eye to hide or show everything in it (dimmed: some of it is hidden), double-click to isolate it. A model of more than 200 parts starts with only the top level open. The footer buttons restore or invert visibility. The status bar shows part count, triangle count, file size, and bounding box dimensions.

## Selecting things in 3D

The **Select** group switches what a click picks: **Part** (`1`), **Face** (`2`), **Edge** (`3`), and **Measure** (`4` or `M`, see below).

Clicking a component in the 3D view highlights it, opens the sub-assemblies it sits in and scrolls to its row in the tree, and puts a **Hide** button beside the click. The button stays with the selection, so the same button (**Show**) brings the part back; it is not drawn in a screenshot, nor while the arrow for moving a part is on. You can also hide the part with the keyboard (`H`), isolate it (`I`), or click the row to toggle it. Hovering a row highlights the matching geometry the other way round.

In Face mode the click selects the face you hit — the B-rep face from the STEP file, so a fillet is its own face — and reports its type and area: for a cylinder its diameter, radius, length and axis and whether it is a hole or a boss, for a cone its included angle, for a sphere its diameter, for a torus (the fillet round a shaft shoulder) its tube and ring radii, for a plane its normal. In Edge mode the click traces the connected feature edge and reports its length; if the edge is a circle it reports the **diameter**, centre and axis — useful for checking a bore or hole without opening CAD. Feature edges switch on automatically in Edge and Measure mode so you can see what you are aiming at.

Lengths are shown in millimetres. OpenCASCADE writes glTF in metres whatever units the STEP was authored in (the samples tested here were inch files, converted correctly), so the viewer displays mesh units × 1000. If a file ever disagrees, click **units** in the status bar to switch to raw mesh units. An STL carries no units and is taken to be in millimetres as it stands, so for an STL the toggle only swaps *mm* for *raw*; the numbers stay the same.

## Measuring

**Measure** (`4` or `M`) opens the measure panel. Click a face or an edge: within a few pixels of an edge the edge is picked, anywhere else the face.

*One pick* gives its size, in the panel and drawn on the model: the **diameter** and **radius** of a cylinder (hole or boss), circle or arc — an arc also reports its angle and length, so the corner round of a plate reads as R5, 90° — a sphere's diameter, a cone's included angle and diameter range, a torus's tube radius (the fillet round a shaft shoulder), a straight edge's length, a plane's normal and area; a plane or freeform face has its area drawn on the model.

*Two picks* give the distances between them, the headline figure first; an angle is drawn on the model as well:

| Picks | Reported |
|---|---|
| plane – plane | normal distance when parallel, otherwise the angle |
| plane – cylinder, cone or circle | with the axis parallel to the plane: axis to plane and the min / max to the surface (a hole's distance to a side face); with the axis square to it: both ends to the plane; otherwise the angle |
| cylinder / circle – cylinder / circle | centre distance of parallel axes, the gap between them (the wall between two holes), outside-to-outside, or the radial clearance of a shaft in a bore; for crossing axes the angle and the distance between the axes |
| plane – straight edge | distance when the edge runs parallel to the plane, otherwise the angle |
| circle – straight edge | centre to the picked edge, and circle to edge when the edge lies in the circle's plane (a hole to the plate edge); pick the side face instead for the distance to its plane |
| straight edge – straight edge | for parallel edges, the distance between them where they overlap along their length, or end to nearest end (with the line separation) where they don't; otherwise the angle |
| sphere – anything | centre distances |

Every pair also shows the **min distance (mesh)**: the shortest distance between the two picked pieces of geometry, measured on the triangles. A third click starts a new pair; clicking empty space clears it.

**Keep** (`K`) leaves the current dimensions on screen while you take the next measurement, so a screenshot can carry several. **Clear** (`Del`) removes everything; `Esc` drops the current picks and a second `Esc` the kept dimensions. Leaving Measure mode clears the measurements.

*How exact the numbers are.* STEP files converted by `stepview.py` carry the exact surface of every plane, cylinder, cone, sphere and torus face — cascadio's `include_brep` output, which makes the cached GLB about a quarter larger — so diameters, radii, axes and the distances derived from them are the CAD values; the panel says *source: exact (STEP B-rep)*. What a surface alone does not fix is read off the triangles and marked *(mesh)*: a face's area, summed over them, and — from the outermost vertices — a cylinder's or cone's length, a cone's diameter range, how far their ends are from a plane and how close a cone comes to a plane running along its axis: close, but short of exact where a face is trimmed at a slant or along a curve. An edge counts as exact only when its two B-rep faces pin it down — two planes meeting in a line; a plane square to the axis of a cylinder, cone or torus, or any plane through a sphere; two surfaces of revolution on one axis — and a circle's centre and radius then come from those faces as well; any other edge is measured on the mesh. Without that data (a GLB from elsewhere, a cascadio build without the option, or a file cached by an earlier version of this tool — run it once with `--force`, or `--warm --force` on a folder) planes, cylinders and spheres are fitted to the mesh vertices instead. OpenCASCADE puts vertices exactly on the surface, so fitted diameters agree with the CAD to within about a millionth of the diameter, but cones and tori are then reported as freeform surfaces. The *min distance (mesh)* is taken between flat triangles that cut slightly inside curved surfaces, so it can be off by up to the tessellation tolerance on each surface — 0.1 mm at *Normal*, 0.01 mm at *Fine*; on the test parts it read 37.05 mm for a true 37.00 mm gap between two holes, which the exact *gap* row gives directly.

## Exploded view

**Explode** (`V`) opens the explode panel. **Amount** slides every part away from the assembly centre along the line from the centre through the part's own centre — at 100 % a part ends up three times as far out. **Along X / Y / Z** keeps the movement to one axis, which suits stacked assemblies, and **Along Axis** to the axis picked below; **Reset** puts everything back, moved parts included. **Parts: All / Picked** chooses what explodes. With **Picked**, only the parts you pick move — press **Pick parts…** and click them in the view, or `Ctrl`-click a part in the view or in the part list (they are tinted teal and marked ◆ in the list; click again to take one out; **Clear** forgets them) — and they move together, as one rigid group, along the chosen direction: **X / Y / Z** (**Flip** for the minus side), the picked **Axis**, or with **All** straight away from the assembly centre through the group's own centre; at 100 % the group has moved one model size (the largest side of the bounding box). Every other part stays assembled. **Distance X / Y / Z** explodes by exact distances, typed in millimetres (negative for the minus side), and adds to the Amount: with **Picked** the group moves exactly that far along each axis; with **All** each part slides away from the assembly centre along each axis in proportion to how far off it its centre sits, so the visible part centre farthest out on that axis moves exactly the typed distance (with every visible part centred on that axis there is nothing to scale, and the viewer says so). **Reset** clears them. Feature edges and highlights move with their parts, and so does a section: each part keeps the cut it had assembled, caps included, so an exploded section still shows every part cut through the same features. Fit (`F`) frames the exploded model.

*Moving a part along an axis.* Press **Pick…** in the panel, then click a straight edge, a circle or arc, a cylinder, cone or torus, or a flat face: its direction, its axis or its normal becomes the axis, drawn as a green centre line, with + pointing out of the assembly through that part (**Flip** reverses it). The part it was picked on is selected to move; click another part to move that one along the same axis instead. The **move** box always shows how far along the axis the part sits from its assembled place, explode included; type a distance there — in millimetres, negative to go the other way — or drag the green double arrow drawn on the part: the part slides along the axis under the cursor, in round steps that suit the zoom (0.5, 1, 2, 5 mm…), and the distance shows while you drag. With the axis within about 5° of the line of sight there is nothing to drag along; turn the view. **Reset part** undoes the selected part's own move. Moves stay when the panel is closed, and an axis read off the mesh rather than the STEP B-rep is marked *(mesh)*. Like the explode they never change a measurement: a moved part is measured where it sits assembled, and its dimensions are marked *(assembled)*. The axis and the arrow do not appear in screenshots.

Measurements are always taken on the assembled geometry: the distance between two parts reads the same exploded or not, and while the parts are drawn apart its dimension is marked *(assembled)*.

## Section views

**Section** (`X`) opens the section panel.

*Standard planes* — **Right**, **Top** and **Front** cut through the model centre along the X, Y and Z normals. **Offset** slides the plane through the model, **Flip** swaps which side is kept, and **Off** clears the cut. **Caps** fills the cut surface using a stencil pass so the section reads as solid material rather than a hollow shell; it turns off automatically above 400 parts, where the extra draw calls start to cost more than they are worth.

*Plane from a circle* — press **Plane from circle…** then click any circular edge: a hole rim, a boss, a bore. The plane is built through that circle's axis and passes through its centre, and the **angle** slider sweeps the plane around the axis from 0° to 180°, so you can cut a bore at exactly the orientation you want. Offset then shifts the plane sideways from the axis. If you have already picked a circle in Edge mode, the button uses it directly.

## Working on the code

Users get two files. Contributors get the same two files plus their sources.

`viewer.html` is **generated** — it is assembled by `build.py` from `src/` and
`vendor/`, and committed so that a user never needs a build step, npm, or an
internet connection. About 85% of its 854 KB is the bundled three.js, so it is
not a file to read or edit. The application code lives in `src/app/`, split by
concern (scene, load, parts, selection and faces, edges, measure, explode,
section, io).

```
python build.py                 rebuild viewer.html after editing src/
python build.py --check         verify viewer.html matches its sources
python tests/run_checks.py      build fidelity + invariants + unit tests
python tests/run_checks.py --mutations   also prove those checks can fail
```

Edit `src/`, never `viewer.html`, and never `vendor/` (pinned by
`vendor/SHA256SUMS`). Rebuild in the same commit — CI runs `build.py --check`.
Tests need no `cascadio` and no pip install; the geometry tests need `node`.

`tests/browser` holds end-to-end tests that drive the real `viewer.html` in
headless Chromium on models with known dimensions: measurements, explode,
section caps, edge picking and, with `cascadio` installed, a STEP conversion
through `stepview.py`. They need Node and Playwright and are not part of CI; see
[tests/browser/README.md](tests/browser/README.md).

`CLAUDE.md` has the full map, the pinned-API notes and the review policy.

## Known limits of this first version

Colors assigned in the source CAD are preserved when present in the STEP file; parts without color render in a neutral gray. Dimensions in the status bar come from the mesh bounding box. The measure tool works on faces and edges, not on arbitrary points; that is a natural next step. Where a STEP leaves the instances of its sub-assemblies unnamed, `stepview.py` reads their product names from the file, and adds them to a model cached earlier the next time it is opened; a GLB converted by something else shows the id (`NAUO12`) there instead. STL files carry no face structure, so there a face is grown across triangles up to a 20° break: faces that meet tangentially — a fillet and the flat it runs into — merge into one freeform surface that has no diameter to report. The explode direction runs out from the assembly centre, so a part centred on it (a shaft through the middle of the assembly) stays put; Along X / Y / Z or Axis helps there, or move the part along its own axis. In Edge mode, diameters come from a least-squares fit to the tessellated rim: on the samples tested the fit recovered known diameters to within 0.02%, but a coarse tessellation will inscribe the polygon slightly inside the true circle, so treat that figure as a check rather than an inspection result — Measure mode reports the exact B-rep value.
