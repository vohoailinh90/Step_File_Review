# QuickSTEP — instructions for Claude Code

A two-file local STEP viewer: `stepview.py` tessellates and serves, `viewer.html`
displays. `README.md` is the user-facing documentation and is accurate; read it
before changing behavior it describes.

## Read this first: viewer.html is generated

`viewer.html` is **854 KB, and about 85% of it is vendored three.js**. It is
assembled by `build.py` from `src/` and `vendor/`, and it is committed because
shipping it *is* the product — a user gets two files, no npm, no build step, no
internet.

**Never open `viewer.html` to work, and never edit it.** Reading it spends an
enormous amount of context on a minified library; editing it produces a change
that the next `python build.py` silently discards and that
`python build.py --check` then fails on in CI. A `PreToolUse` hook blocks the
write once `.claude/settings.json` is installed — copy it from
`.claude/settings.example.json`. The hook runs under `python`, the same command
README.md tells users to run, because a python.org install on Windows provides
`python.exe` and not `python3.exe`; a hook that cannot launch protects nothing and
says nothing. On a machine that only has `python3`, change it in your local
`settings.json` — that is a one-line local edit, not a change to make here.

Never edit `vendor/` either. Those files are upstream libraries pinned by
`vendor/SHA256SUMS`; patch around them in `src/app/`.

**Upgrading a vendored library** means refreshing `vendor/SHA256SUMS` — which is
exactly why the hash cannot vet an upgrade: it is re-baselined on the very commit
that brings in new third-party code. `vendor/URLS` lists every remote URL in
`vendor/`, each reviewed; `tests/check_invariants.py` fails on any URL not listed,
by name. So an upgrade that adds a network endpoint shows up as a readable line in
the diff rather than an opaque hash change. `vendor/NETWORK_APIS` does the same for
network-capable APIs — `fetch`, `WebSocket`, `Worker`, an image's `.src` — counted
per file, because a URL assembled at runtime is invisible to `vendor/URLS` while the
API that would carry it is not. A loader path is safe only when its URL goes through
`manager.resolveURL()`, which `src/app/10-load.js` routes through `sameOrigin()`.
**Add only the URLs and counts the checks name, after reading the code around
each** — never regenerate either file wholesale. The `PreToolUse` hook must let an
upgrade edit every metadata file in `vendor/`; an invariant asks it about each one.

## Where the code lives

3,463 lines of application code, in one shared closure, split by concern:

| file | lines | owns |
|---|---|---|
| `src/app/00-scene.js`    | 75  | renderer, scene, camera, lights, `unitScale` / `unitMm`, `L()`/`A2()`, framing (`frame(dir, up)`, the seven `VIEWS`, `setView`), annotation canvas |
| `src/app/05-orbit.js`    | 56  | left-drag turning with no end stop: about Y sideways, on over the top up and down; damping, `orbitStop()` |
| `src/app/10-load.js`     | 201 | `sameOrigin()` runtime URL guard, format sniffing and its units (`mmScale`), `TM_brep_faces` import, GLB/GLTF/STL load, dispose, load status |
| `src/app/20-parts.js`    | 78  | part rows, visibility, isolate, hover; the pieces of a part with coloured faces acting as one (`leadOf`, `bodyOf`) |
| `src/app/21-tree.js`     | 82  | the assembly tree: `nodeLabel` (the STEP's name for a node), branches, their eye, open / close |
| `src/app/30-select.js`   | 107  | pick modes, raycast, `notClipped`, highlights that follow an exploded part |
| `src/app/31-fit.js`      | 144 | vector helpers, `fitPlane` / `fitCylinder` / `fitSphere`, `eigSym3`, `solveLin` |
| `src/app/32-faces.js`    | 130 | `topology()`: face ids from B-rep data, index connectivity or the 20° break; `faceInfo` |
| `src/app/33-surfaces.js` | 152 | B-rep surfaces, `onSurface`/`fitSurface`, hole vs boss, `faceEntity` (area), Face mode |
| `src/app/40-geometry.js` | 175 | Edge mode: edge chaining, `fitCircle`, `polylineLength`, `fmt`, info panel |
| `src/app/41-measure.js`  | 126 | Measure picking: face vs edge under the cursor (`entityAt`), `edgeEntity` |
| `src/app/42-classify.js` | 247 | what an edge is (exact circle/line from its two faces), `describe()` — one pick's figures |
| `src/app/43-relate.js`   | 231 | `relate()` — two picks' distances and angles; Keep/Clear; the measure panel |
| `src/app/44-mindist.js`  | 155 | `minDistance()` — BVH over the picked triangles, the "(mesh)" minimum |
| `src/app/45-annotate.js` | 99  | dimensions drawn on the model and into screenshots |
| `src/app/46-explode.js`  | 200 | exploded view (`EXPLODE_MAX`, along X / Y / Z / Axis, typed X / Y / Z distances `explodeDist`, `exploded()`), feature-edge toggle |
| `src/app/47-move.js`     | 220 | a part moved along a picked axis (`moved`): Pick…, typed distance, the drag arrow |
| `src/app/48-views.js`    | 81  | Normal to a face (`normalTo`, `faceViewDir`, `viewUp`), the Ctrl+1…8 view keys (`viewKey`) |
| `src/app/50-section.js`  | 162 | section planes, plane-from-circle, stencil caps, per-part cuts while exploded |
| `src/app/60-io.js`       | 170 | drag & drop, `/convert`, `/status`, screenshot, units toggle (`setUnitsRaw`), keyboard, autoload |
| `src/app/70-axes.js`     | 38  | the X / Y / Z triad in the corner of the view |
| `src/app/75-planes.js`   | 100 | reference planes Front (XY) / Top (ZX) / Left (YZ) through the origin, their labels, Planes button / `P` |
| `src/app/76-datum.js`    | 184 | plane through an axis turned by an angle from a reference (`datumNormal`), Plane panel / `D` and its Mode switch, `planeHit()` for Normal to |
| `src/app/77-datum2.js`   | 73  | plane through two parallel axes (`twoAxisFit`), Mode: Two axes rows and hint |
| `src/app/78-sketch.js`   | 32  | sketch / wireframe curves (`Line`, `LineSegments`, `Points`) outside the solids: `collectSketches`, Sketches button / `W` |
| `src/app/79-hidebtn.js`  | 28  | the Hide / Show button beside the part clicked in the view |
| `src/ui/viewer.css`      | 219 | all styling |
| `src/ui/layout.html`     | 252 | toolbar, sidebar, section / measure / explode panels, status bar |
| `src/viewer.template.html` | — | the shell and the concatenation order |
| `stepview.py`            | 571 | tessellation (with B-rep data), sub-assembly names (`name_assemblies`), cache, CLI, loopback server |

`.claude/skills/viewer-change/SKILL.md` maps a symptom to a file. Use it.

## The loop

```bash
python build.py                 # regenerate viewer.html after any src/ edit
python tests/run_checks.py      # build fidelity, invariants, launcher, geometry
python tests/run_checks.py --mutations   # also prove those checks can fail
python stepview.py              # look at it, for anything visual
```

Modules are script fragments sharing one closure, concatenated in **filename
order**. No `import`/`export`. Functions hoist across modules; top-level `const`
and `addEventListener` do not, so order matters for those. Keep each module under
250 lines — add `70-<name>.js` rather than growing one past the budget.

## Constraints that are product features

Breaking any of these breaks the product, not just a test. `tests/check_invariants.py`
enforces the ones a script can:

- **Offline.** The viewer must run air-gapped: nothing fetched from the network,
  by any route. `tests/check_invariants.py` enforces the whole class rather than
  a hostname list — every URL-bearing HTML attribute (`src`, `srcset`, `href`,
  `poster`, `action`, …), every CSS `url()` and `@import`, and any remote string
  literal assigned to a URL property in JS. Each scan runs over **every** source
  file's full text — stylesheet, markup, template and `src/app/*.js` alike — so a
  `style=""` attribute, an inline `<style>` block, a `.style.background` string
  and an `innerHTML` fragment are all covered. `data:` and `blob:` are allowed
  because they never leave the page; `xmlns` is not a load and is not flagged.
  A URL that exists only **at runtime** — the `?model=` query, a buffer or image
  uri inside a dropped `.gltf` — cannot be judged by any scan, so every such route
  goes through one guard, `sameOrigin()` in `src/app/10-load.js`: `fetch()` takes
  a quoted literal or a `sameOrigin()` call and nothing else, and three.js's
  default loading manager resolves every loader URL through it. Both are enforced
  by an invariant, and the guard itself is tested in `tests/viewer.test.mjs`.
  Element **sinks** are held to a closed safe set of values: a URL sink (`.src`,
  `.href`, `.ping`, `setAttribute('src', …)`, `location =`) takes one whole
  literal, or a value wrapped whole by `sameOrigin()` or `URL.createObjectURL()`;
  a markup sink (`innerHTML`, `insertAdjacentHTML`, `.style` and `.style.*`,
  `srcdoc`, `setHTMLUnsafe`) takes only markup written in source, UPPER_CASE
  constants and the number formatters `L`/`A2`/`fmt`. **Text from a model file — a part name — goes in
  through `textContent`, never markup.**
  Behind all of that, the browser enforces it: `src/viewer.template.html` opens
  `<head>` with a **Content-Security-Policy** — `default-src 'none'`, and every
  directive limited to `'self'`, `data:`, `blob:` and inline code — so a URL built
  at runtime that no scan could see is still refused. An invariant holds the
  policy to that closed set of sources and to its place ahead of anything it
  governs. Loosening it (a host, a scheme, `*`, a `report-uri`) reopens the
  network; there is no feature here that needs one.
- **No user-facing toolchain.** `build.py` is stdlib Python. Do not add a
  bundler, `package.json`, TypeScript or a preprocessor.
- **Local only.** The helper server binds `127.0.0.1`. Tessellation happens in
  the local Python process; no data leaves the machine.
- **`stepview.py` stays stdlib + `cascadio`, and never reaches the network.**
  No new pip dependency. The install line also names `numpy` only because
  `cascadio` 0.1.1 imports it without declaring it — cascadio's dependency, not
  the launcher's. `stepview.ENGINE_PACKAGES` is the one list, and
  `tests/check_invariants.py` holds every install command in README, the
  launcher, the page and CI to it. Its imports are allowlisted at *submodule* level —
  `urllib.parse`, not `urllib`; `http.server`, not `http` — because allowing
  `urllib` wholesale let `urllib.request.urlopen("https://…")` pass every check.
  Its `socket` may listen, never connect. README promises tessellation happens
  "never in the cloud"; those two checks are what hold the launcher to it.
- **Python 3.9 is the floor**, because `README.md` promises it. PEP 604 unions
  (`str | None`) are evaluated at runtime before 3.10, so every script here
  carries `from __future__ import annotations`. Dropping it makes `stepview.py`
  fail at *import* on 3.9 with a bare `TypeError` — which is exactly how it
  shipped until CI on `windows-latest`/py3.9 caught it.
  `tests/check_invariants.py` now enforces the pairing.
- **three.js is pinned** to a bundled r13x-era build: `renderer.outputEncoding`,
  `THREE.sRGBEncoding`, and the `THREE.OrbitControls` / `THREE.GLTFLoader`
  globals. Post-r152 names (`outputColorSpace`, `SRGBColorSpace`, ESM imports)
  do not exist here and throw at runtime. Upgrading three.js is its own T3
  requirement, never a step inside another change.
- **The cache is the performance bet.** Anything that changes the cache key makes
  every existing user's next open slow again. Treat it as a migration.

## Platform this is run on — Windows

QuickSTEP is developed and run on **Windows**. That is where it is used, where
it is verified, and where a bug that matters will be seen.

This is a statement about where effort belongs, **not** a claim that the tool
only works elsewhere. `README.md` documents prebuilt `cascadio` wheels for
Windows, macOS and Linux, and the viewer is a self-contained HTML file — none
of that changes, and none of it should be removed.

What it means in practice:

- **Do not spend analysis, implementation or review effort on Linux/macOS-only
  behavior** — POSIX paths, case-sensitive filesystems, permission bits and
  `chmod`, symlinks, signals, `sh`/`bash` quoting, POSIX locale defaults.
- **A defect that only reproduces on Linux or macOS is not worth chasing
  here.** Record it in a single line and move on: do not widen scope to fix
  it, and do not let it block a review. Portability is not a requirement of
  this project, so it never becomes a review finding on its own.
- **Windows behavior is fully in scope** — console encoding (`cp1252` vs
  UTF-8), CRLF line endings, file locking, UNC paths such as
  `\\server\projects\`, the `~/.stepview_cache` location under a Windows user
  profile, and path-length limits. These are where this tool actually breaks.
- **Existing cross-platform code stays as it is.** This rule stops new effort;
  it is not a licence to strip working non-Windows branches, drop the
  macOS/Linux wheels, or narrow the packaging. Removing them is a behavior
  change that buys nothing.

A requirement that explicitly asks for verified non-Windows support is a
change to this note: confirm with the user before doing the work.

## Untrusted input reaching the filesystem

`convert_bytes()` builds its cache filename from the browser's `X-Filename`
header, which is untrusted. Two properties are load-bearing and both are pinned
in `tests/test_stepview.py`:

- **Legality.** `safe_stem()` replaces every Win32-illegal character
  (`< > : " / \ | ? *` and the C0 range). A PDM-style name such as
  `HOUSING:REV-B.step` otherwise produced an unwritable Windows path and a bare
  `OSError`. POSIX accepts the colon, which is why it went unnoticed for so long
  — a reminder that a green run on Linux says little here.
- **Containment.** `Path().stem` discards directory components, so
  `../../evil.step` cannot escape the cache directory. Do not replace it with
  raw string handling.

`safe_stem()` must also leave ordinary names untouched: every existing user has
a warm cache keyed on the old naming, and shifting a stem silently reconverts a
large assembly. That is asserted too.

**Test Windows path parsing from whatever machine you are on.** `pathlib` reads
a single letter followed by `:` as a *drive*, so `"a:b.step"` has stem `"b"` on
Windows and `"a:b"` on Linux. That divergence was found by CI on
`windows-latest` after a local run and an independent review — both on Linux —
had called the change clean. It did not need a Windows box to find: the
`WindowsPathSemantics` class in `tests/test_stepview.py` swaps `stepview.Path`
for `PureWindowsPath` and re-runs the assertions anywhere. Any new path or
filename logic belongs in that class as well as the native one.

## Choosing how much process a change deserves

Most changes here need no agents at all. The roster exists for the few that do.
Pick the smallest row that honestly fits; escalate if implementation reveals more.

| tier | looks like | who does it | agents | budget |
|---|---|---|---|---|
| **T0** | a label, a colour, a README line, a keyboard shortcut, a tooltip | main session only | none | 0 |
| **T1** | one module, no reported number changes: a new toolbar toggle, a part-list affordance, a CLI flag | main session implements | `code-reviewer` | 1 |
| **T2** | selection, section planes, the loader, the cache, the server, or anything touching a reported number | main session implements | `geometry-reviewer` **or** `code-reviewer`, plus `windows-verifier` if it touches paths/filenames/console/server | 2 |
| **T3** | assembly tree, point-to-point measurement, B-rep-accurate faces, a three.js upgrade, a cache-format change | main session designs, then implements | `architecture-critic` before implementation, then the T2 reviewer | 3 |

Three rules override the table:

1. **Any change to a number the viewer reports** — diameter, length, area,
   bounding box, units, the 20° face break, the `rms < 0.03` circle gate — gets
   `geometry-reviewer`, at any tier. Someone checks a bore here and then drills.
2. **Any change to `stepview.py`'s paths, filenames, console output or server**
   gets `windows-verifier`. That is the platform this runs on.
3. **A three.js upgrade is always T3.** It is a simultaneous breaking migration
   across three vendored loaders with nothing rendering in CI.

The budget counts every subagent invocation, resumed agents included. Reaching it
with work outstanding is a signal to report the partial result and the remaining
risk — not to spawn past it. `architecture-critic` runs **one** round; a second
round requires unresolved critical findings and must resume the same critic.

`.claude/agents/` holds the roster. Two advisory roles sit outside the tier budget's reviewer slots and run only when asked: `ui-ux-designer` (visual and usability design of `src/ui/`, backed by the `ui-ux-pro-max` skill vendored unchanged from `vohoailinh90/Automation-UI-Kit` into `.claude/skills/ui-ux-pro-max/`) and `cad-expert` (does a feature serve real CAD work, and could it mislead). `test-engineer` is **escalation only**:
invoke it after a reviewer reports that verification needs designing (a
headless-WebGL harness, a large-assembly rehearsal, a concurrency probe), never
as a routine second reviewer.

## Deterministic work is not agent work

If the answer is computable, compute it. Counting, hashing, threshold comparison,
conformance a validator can assert, and any lint/test run whose output is already
a verdict all belong in a script — `tests/check_invariants.py` or
`tests/mutation_check.py` — not in a reviewer's turn. A reviewer asked to eyeball
854 KB for a stray CDN reference will sometimes miss it; the script never will.

**Mutation checking is the worked example.** A passing test proves nothing on its
own; a test that would still pass with the behavior deleted reports safety that
is not there. `tests/mutation_check.py` breaks each behavior and requires the
suite to notice — 233 mutations, all currently caught. When you ship a fix with a
test, add the mutation that would have caught it.

This is not theoretical. The first version of this suite reported 20/20 caught
while `src/app/00-scene.js` and `src/app/30-select.js` had no tests at all, so
two silent defects passed everything: `unitScale` 1000 → 1 (every reported length
1000x wrong) and the face break angle 20° → 85° (every reported face area
inflated). An independent review found them by trying to defeat the suite rather
than by running it. **A green suite is evidence about the mutations you wrote,
not about the code.** When you add a module, add a suite that loads it.

The same shape recurred in the offline check, twice, and independent review found
it both times. Round 1: it matched `<script src>` and a short CDN hostname
allowlist, so a remote `<img src>` or a CSS `background:url(https://…)` rebuilt
cleanly and passed all 12 checks. The fix enumerated the attributes and the
stylesheet — and round 2 then found `style="background:url(https://…)"` and an
inline `<style>` block still passing all 13. Probing for the rest of the class
turned up two more nobody had named: `.style.background = "url(https://…)"` and
an `innerHTML` string carrying a remote `<img src>`.

Round 3 then found the same mistake one level up: the fix scanned every source
file's whole text, but `SCANNED_SOURCES` was still a hardcoded tuple of three UI
files, so a *newly included* `src/ui/probe.html` shipped a remote `url()` past all
13 checks.

Three rounds, three versions of one mistake: **enumerating**. Hostnames, then
attributes and the one stylesheet, then the file list. The check now derives its
inputs from `build.py`'s own template directives — what ships is what is scanned,
so a new source is covered the moment it is included — and is pinned by 34 probes
and 7 mutations. **Do not list the places a problem can appear. Decide what the
problem looks like, then derive where to look from what actually ships.**

Round 5 found the same mistake in a *sibling* check: the source-derivation fix had
been applied to one check and not to `_same_origin_only`, which still globbed
`src/app/*.js`. An audit then found three more siblings on hardcoded file sets.
Round 5 also found `EventSource` unlisted — and listing network APIs is listing an
open set. So the offline checks now **invert the enumeration**: they list the
*safe* side, which is small and closed — a remote URL may appear only as an XML
namespace declaration — and treat a remote URL anywhere else in any shipped source
as a violation, whichever API would consume it. That catches APIs nobody named.
`NETWORK_APIS` remains a list only for URLs built at runtime, which no static scan
can see, and says so. **When the dangerous set is open, enumerate the safe one.**

Round 6 then tested the *safe* list itself, and found it too loose: the `xmlns`
exemption keyed on the text before a URL, so `const xmlns = 'https://…';
fetch(xmlns)` passed. An allowlist is only as narrow as its matching. It now
requires all three of: a known W3C namespace URI, as the value of an `xmlns`
attribute, inside an open tag in a markup file. JS gets no exemption at all.
**Enumerating the safe side only helps if "safe" is recognised precisely.**

**Where the static checks end.** A URL does not have to be spelled `https://` to be
fetched: the JS engine decodes `\x68ttps`, `\u0068ttps`, `\u{68}ttps`; the CSS
parser decodes `\68ttps`; the HTML parser decodes `&#104;ttps` and
`https&colon;//`. All seven passed every check. There are three decoders, and
the scan reads every line under every ordering of them, raw text included — not
one fixed order, because a decoder that does not belong to a file can *hide* a URL:
CSS reads `\e` as a hex escape, so the JS literal `'\\\\evil.com'` (at runtime
`\\evil.com`, a host) lost a backslash to it and escaped. After the decoders comes
a fourth transformation, the **URL parser**, and round 8 found the check still
pattern-matching one spelling of its output: it wanted a dotted host after `//`, so
`//intranet/leak` passed — and so did `//[::1]`, `//u@host`, `///host`,
`\\host`, `/\host`, `' //host'`, `https:host` and `https:\\host`, thirteen
escapes in all. `resolves_off_page()` now models the parser's own rules (strip
C0 and space, delete tab/CR/LF, `\` is `/`, skip any run of slashes before a
special scheme's host) and asks one question — *is there a host?* — for every
quoted string, attribute, `url()` and `@import`. **Model the consumer, don't
match its input.** What remains is a URL **assembled at runtime**
(`"ht" + "tps://"`, `String.fromCharCode`), which no static scan can see. That is
not a gap to keep patching; it is the boundary of what static analysis can do.
Round 9 found that boundary already crossed in shipped code: `fetch(modelUrl)` took
whatever `?model=` named — `?model=https://example.com/x.glb` requested it, in a
real browser — and a `.gltf`'s buffer uri was fetched the same way, so opening a
supplier's file could reach the network. Both were on `main`. A value known only at
runtime cannot be checked statically, so the check stopped trying: it now requires
every such value to pass through `sameOrigin()`, which *is* checked — statically
that it is used, and by a test that it refuses other hosts. **What a scan cannot
judge, route through one thing it can.**
The fix beyond it is a Content-Security-Policy in `viewer.html`, so the browser
itself refuses every off-origin connection. It changes the shipped artifact, so it
waited for the maintainer; round 15 is where they took it (see below).

Round 8 also found the vendor side of `scanned_sources()`'s old mistake, still
open: the three vendor checks globbed `vendor/*.js`, so an included
`vendor/lib/probe.js` carrying a fetch was unhashed, its URLs unreviewed, and —
being under `vendor/` — skipped by the ordinary scans too. `vendor_sources()` now
derives the vendor set the same way: every `vendor/` include the build ships, by
resolved path, plus every `.js` under `vendor/` at any depth. The vendor review
also reads `url()` and attributes the way the app scan does, through one shared
extractor; with only the quoted-literal scan it missed `url(//host/x)` in a
vendored stylesheet. **A derivation fixed in one place is an enumeration
everywhere it was not applied.** Round 10 found it once more: the runtime-API scan
(`NETWORK_APIS`) covered app code only, so a vendored `new WebSocket('ws' + 's://…')`
passed all 20 checks. It now has a vendor counterpart, `vendor/NETWORK_APIS`.
Round 11 found the sink side: `img.src = location.hash` passed all 22 checks, and
probing it found a live route on `main` — `showInfo()` joined a part name from the
model file into `innerHTML`, and a `.gltf` part named
`<style>@import'\68ttps\3a…'</style>` (it survives three.js's name sanitiser)
fetched off the machine when clicked, in a real browser. Sinks are an open set, so
the check lists the safe *values* instead. Round 12 found the sink *names* kept
twice: the markup scan and the JS sink check each had their own attribute list,
they had drifted apart, and neither had `ping` — which posts to its URLs when a
link is followed — so `a.ping = location.hash` passed all 23 checks, and so did
`setAttributeNS(…, 'href', …)`. There is now one list, `URL_ATTRS`, and both
checks derive from it. **Two copies of a list are two lists.** Round 13 found the
values judged by their *first token*: `fetch('' + location.hash)` passed because
the argument began with a quote, and `fetch(sameOrigin(a) + location.hash)`
because it began with the guard. Both judges now read the whole expression — one
literal, or one guard call whose closing parenthesis ends it. The same round
found `.style = …` (it sets `cssText`), `srcdoc`, `setHTMLUnsafe` and
`createContextualFragment` missing from the markup sinks. **A value is safe as a
whole or not at all.** Round 14 found the sink recognised by one *spelling* of its
name: `img.setAttribute(key, location.hash)` with `const key = 'src'` passed, and
so did `img['src'] = …`, `Reflect.set` and `Object.assign(img, {src: …})`. Every
write whose name a scan can read is now judged by that name, and a name it cannot
read gets the strictest judge. One form stays past static reach: `x[k] = v` with
`k` computed, which here is also how plain objects and typed arrays are filled
(`o[key] = s[key]…` in `33-surfaces.js`), and `Object.assign(el, obj)` with `obj`
built elsewhere. Those are the runtime boundary described above. Round 15 duly
found both — `img[key] = url` and `new Audio(url)`, an API nobody had listed —
and the maintainer took the fix the static checks had been pointing at: the
Content-Security-Policy. A probe in headless Chromium, served by `stepview.py`
and opened from disk, sent img, Audio, fetch, EventSource, CSS `url()`,
sendBeacon, an iframe and a prefetch off the machine without it and none with
it, and PR #3's 20 browser tests pass under it. **Static checks catch the
spellings; the policy catches the class. Keep both — the checks say *where* a
mistake is, the policy stops it shipping.**

**The harness must never destroy what it did not create.** `mutation_check.py`
edits the working tree on purpose. Its `create` field first shipped overwriting a
pre-existing file at the fixture path and then deleting it — reporting the
mutation as *caught* while destroying a contributor's uncommitted work, which git
cannot recover because the file was untracked. It now refuses any fixture path
that already exists (reported as DRIFT, nothing touched), creates files
exclusively, and removes only the files and directories it made.
`tests/test_mutation_harness.py` pins all of that — including by restoring the
original destructive behaviour and confirming the tests fail.

**A mutation must be caught by the check it names, not by any check.** For most of
this PR the harness never rebuilt `viewer.html`, so every mutation to `src/` was
"caught" by the build-fidelity check simply because `viewer.html` had gone stale.
Disabling eight offline and structure checks outright left twelve mutations still
reporting *caught* — every "N/N caught" claim made about the offline checks until
then was measuring nothing. The checks themselves did work (separate probes,
scoped to each check, showed it), but the harness offered as proof did not prove it.

Two fields now make a mutation honest. `rebuild` (default on) runs `build.py`
after the edit, as a contributor would, and restores `viewer.html` afterwards.
`expect` names the check that must be the one to fail; a failure anywhere else is
reported as a miss, naming what actually failed. Repeating the disabled-checks
experiment now reports exactly those twelve as `MISS` and nothing else.
**To trust a mutation suite, switch off what it claims to test and watch it
fail.**

**A check that cannot fail hides what it exists to find.** `--check` exited 0
whatever happened, so the CI job that installs `cascadio` the way README says
stayed green over an install that did not work: cascadio 0.1.1 imports numpy
without declaring it, and on a clean Python the engine could not load. The first
run after `--check` learned to fail found it. The launcher then misreported it —
every `ImportError` was "not installed", and the fix it prescribed was the install
that had just succeeded. **An import failure is not proof a package is missing:
read `ModuleNotFoundError.name` before prescribing a fix.**

## Verification rule

Code written is not work finished.

- **T0** — look at it; `python build.py --check` if you touched `src/`.
- **T1** — `python tests/run_checks.py` green, plus an independent diff review.
- **T2** — the above, plus the geometry suite, plus a reviewer who *ran* the
  checks rather than reading them.
- **T3** — the above, plus whatever the change specifically endangers
  (a rendered check, a large-assembly measurement, a cache-migration rehearsal),
  and an explicit statement of what remains unverified.

Never describe an unrun check as passing. `node` may be absent, in which case the
viewer tests skip and `run_checks.py` says so — that run is not green for
anything touching geometry or units.

`tests/harness.mjs` is how a viewer module is tested outside a browser: the
modules load into one `node:vm` context against THREE and DOM stubs, in filename
order, exactly as `build.py` concatenates them. Its `Vector3` must keep three.js
semantics (mutate in place, return `this`); an unfaithful stub would silently
void every test that uses it. Nothing there renders, so nothing there proves a
pixel — that needs headless Chromium: `tests/browser/` runs the built
`viewer.html` in it on fixture models of known dimensions (`node
tests/browser/run.js`, setup in its README). It is not in CI; run it for a change
to what the viewer draws or reports, and extend it rather than building another.

## Scope of this file

This file records the platform note, the build contract, the repo map and the
routing policy. The earlier version deliberately defined no routing policy or
agent roster, on the grounds that inventing rules nobody agreed to is worse than
silence. That reasoning still stands — the roster below exists because it was
asked for, and the Windows note above is unchanged. Do not invent a different
tier model or add roles beyond `.claude/agents/` without being asked.

## Repository layout

The repository root holds only what a user needs to run the app: README and
the agent instruction files, dependency files, and at most three Python entry-point
launchers (a `.bat`/`.sh` shortcut that starts one is not counted). Tests go in `tests/`, the app's modules in its package, developer
tooling in `scripts/`. When a change adds a Python file, test or module, or
restructures the repository, follow `.claude/skills/repo-layout/SKILL.md`.

- `python scripts/layout_check.py` is the verdict: a test file or test
  directory in the root, a root `.py` that has neither an
  `if __name__ == "__main__":` guard nor a `# layout: entry-point` comment in
  its first lines (a library module; a Streamlit app declares itself with the
  marker), or more than three Python entry points in the root fails it. Run it before
  reporting done; reviewers run the script rather than judging the tree by eye.
- Moving existing files is a restructure, not a typo fix: `git mv` to keep
  history, fix every import and path, and prove the test suite still collects
  the same number of tests from its new place.

## Pull request lifecycle

Every pull request you create or drive for a requirement goes through the loop below, whatever the size of the change. It is a standing rule, not a judgement call. It starts when a PR exists; it does not authorize opening one, so a PR is still opened only when the user asks for it or the task's own flow calls for it.

1. **Open, then Codex review — immediately.** The first action after the PR exists is the Codex review: a PR comment whose whole body is `@codex review`, and `@codex security review` as well when the change touches authentication, authorization, secrets, payments or personal data. Codex does not review a PR on its own unless the repository turns that on, so ask for it. A PR with no Codex review is not done and is never merged.
2. **Validate every finding before acting.** Check it against the code. A confirmed finding is fixed; a wrong one is answered on its thread with the evidence — never silently skipped, never "fixed" speculatively.
3. **Fix, then have the new head reviewed.** Fix each confirmed finding — with a regression test where the defect has testable behavior; a prose-only fix keeps the repository's normal checks instead — run the repository's own checks, push, and request the next review on the new head: each review command once per head commit, one request at a time, never before the previous response was validated.
4. **Stop when the review is clean.** Clean means every review command the change requires (the standard review, and the security review where it applies) has a review of the *current* head with no finding (other than a P2/P3 whose recorded rejection stands, see the first bullet below), every earlier finding was fixed or rejected with evidence, CI and the required checks are green, and there is no merge conflict. A fix pushed after the last review is unreviewed, so it is not clean — review it with every command the change requires.
5. **Merge it yourself — where the repository allows it.** A clean PR is merged without asking for approval, scoped to the validated head commit, provided the base branch requires branches to be up to date and the merging identity cannot bypass that rule (read the branch protection to confirm both). Where either is missing, merging is a genuine blocker: leave the PR open, say it is clean and why it was not merged, and do not merge. Record the merge commit and a one-line summary on the PR.
6. **Then continue.** Do not stop after the merge to ask what is next: start the next outstanding task from the latest default branch (a merged branch is finished; never stack new commits on it). An outstanding task is one the user explicitly asked for that is not done yet; never invent work or pick up an item the user did not ask for. A task that needs the code of a PR that is not merged waits: skip it rather than stack on that branch. When none remains, report what merged and stop.

**Branch protection on `main`, as the owner configured it (recorded 2026-11-23).** The
GitHub tools available to an agent here report only that `main` is protected, not its
settings, so this record is what step 5 reads. The classic branch protection rule for
`main` has:

- Require a pull request before merging: on. No approval is required, and the other review
  options are off. The agent merges as the owner's account, which cannot approve its own PR.
- Require status checks to pass before merging: on, with **Require branches to be up to
  date before merging** on. The required checks are `ubuntu-latest / py3.13`,
  `windows-latest / py3.13`, `windows-latest / py3.9`, `cascadio install (windows)` and
  `exe build (windows)`.
- **Do not allow bypassing the above settings**: on, so the rule applies to administrators
  too.
- Off: conversation resolution, signed commits, linear history, deployments, lock branch,
  force pushes and deletions.

This satisfies step 5: a clean PR may be merged without asking. If a merge is refused, or
`main` reads as unprotected, the record is stale. Then do not merge: report it to the
owner. Whoever changes the rule updates this record in the same change. When a CI job is
renamed or added, update the required checks in the rule as well as here. A required check
that no longer runs blocks every merge.

What bounds the loop:

- **No review cap.** The loop runs until every review command the change requires is clean on the current head. A review is still bounded by step 3's rules. Two exits remain: a finding you reject with evidence — a P2/P3 stands at once and blocks nothing, even if Codex raises it again; a P0/P1 is a disagreement unless a review drops it: when other fixes make a new head, push it and let the next review decide (raised again, unchanged or reworded or moved when it is substantially the same issue, means escalate; not raised again means closed), and when no code change is pending escalate at once — report it to the repository owner and do not merge until they decide — and a genuine blocker.
- **Codex unreachable.** If Codex gives no reaction or review after a reasonable wait, or answers with an error or a usage-limit notice, the PR is BLOCKED: report it once, leave the PR open and continue with the next task that does not depend on it. Retry at most once on an unchanged head, and never call Codex another way (API, Action, CLI, SDK, browser automation).
- **The trigger string.** No PR description, comment or commit message carries the literal trigger string except the intentional review requests of steps 1 and 3: the standard review, the security review and the single retry.
- **Who may stop the loop.** A human is needed only for a genuine blocker — the task cannot proceed without a decision only a human can make — or a change to the original requirement.

<!-- team-onboarding:start -->
## Team agent process

`vohoailinh90/Step_File_Review` is registered with the free-model team: `team` (Claude leads) and `team-codex` (Codex leads), with free models writing the tests, the code and a pre-review. The details are in `docs/TEAM.md`; the settings that differ per repository live in `repos.conf` on the VPS, not here.

- Base branch `main`; sensitivity `public`; gates setup none (nothing to install); suggested test commands `python3 tests/run_checks.py`.
- If you are a team worker (tester, coder or reviewer), follow the handoff files you are given and touch only the files the task names. Never edit CI (`.github/`), agent instructions (`CLAUDE.md`, `AGENTS.md`, `.claude/`, `.codex/`), lockfiles or `repos.conf` unless the task says so.

If you are Claude Code or Codex working on this repository directly (a spec, an audit or an ordinary change), this is the pull-request process:

- When your work here is ready to ship, open the pull request yourself; do not wait to be asked, unless the user asked for a local change only or this repository's own rules say a pull request is opened only on request.
- As soon as it is open, ask Codex for a review with one comment on the PR: `@codex review` (add `@codex security review` where this repository's rules, or the change itself, call for one: authentication, authorization, secrets, payments, personal data). Codex never reviews on its own here. Ask once per head commit for each review command, never while a request is unanswered, and never mention Codex in the PR description or a commit message. Where the repository has `scripts/codex_round_count.py`, run it before each request.
- Check each finding against the code. Confirmed: fix it, with a regression test where the defect has testable behavior (a prose-only fix keeps the repository's normal checks instead), push, and ask again on the new head. Wrong: answer on its thread with the evidence. There is no cap on rounds; a rejected P2/P3 stands and blocks nothing; a P0/P1 you cannot settle goes to the repository owner and the PR is not merged.
- Merge it yourself, without waiting for approval, once all of these hold on the current head: every review this change requires (the standard review, plus the security review where it touches authentication, authorization, secrets, payments or personal data) has been requested of that exact commit and has no finding left (a bare thumbs-up is not a review, unless this repository's own rules accept one for that exact request), CI is green, there is no merge conflict, and the base branch's protection (or a merge queue) requires branches to be up to date and applies to admins, and the identity that merges has no bypass of it (ruleset bypass list, custom role or app privilege). Immediately before merging, re-read the PR head and the base head: if the PR head moved, review it again; if the base moved, merge it in and re-validate. Merge scoped to the validated head SHA. If that protection is missing, do not merge: leave the PR open, say it is clean and why it was not merged, and tell the owner.
- If Codex gives no sign of life within 10 minutes, retry once per head; an explicit error or usage-limit reply needs no wait before that one retry. If it acknowledges but never delivers a review, or its task fails, do not retry: the PR is BLOCKED. The PR is also BLOCKED when the retry gets no answer. A BLOCKED PR stays open and is reported once; never merge it unreviewed, and never use another route (API, CLI, Action) to get a review.

Where this repository documents its own rule for one of these steps elsewhere (who merges, what gates a merge, how the review is requested, a cap on rounds), that rule governs that step; this process covers whatever the repository leaves unsaid.
<!-- team-onboarding:end -->
