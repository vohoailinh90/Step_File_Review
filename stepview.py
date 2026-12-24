#!/usr/bin/env python3
"""
stepview.py -- quick local STEP viewer launcher.

Usage:
    python stepview.py                             # open the viewer, then drag & drop STEP files
    python stepview.py assembly.step               # convert (cached) + open viewer
    python stepview.py assembly.step --coarse      # faster tessellation for huge files
    python stepview.py assembly.step --convert-only
    python stepview.py --warm folder/              # pre-convert every STEP in a folder

Once the viewer is open you can drop .step / .stp files straight onto it -- the
conversion runs in this local process, not in the browser and not in the cloud.
First open of a big assembly pays the one-time tessellation cost; every open
after that comes from the local cache and is near-instant.

Requires:  pip install cascadio numpy   (bundled OpenCASCADE, no CAD install needed)
"""
# README promises Python 3.9-3.13. The annotations below use PEP 604 unions
# ("str | None"), which 3.9 evaluates at runtime and rejects with a bare
# TypeError on import -- the one failure mode this file otherwise works hard to
# avoid. Postponing annotations makes them strings, so 3.9 imports cleanly with
# no change to behaviour. tests/check_invariants.py enforces this pairing.
from __future__ import annotations

import argparse
import hashlib
import http.server
import json
import re
import socket
import sys
import tempfile
import threading
import time
import webbrowser
from pathlib import Path
from urllib.parse import quote, unquote

CACHE_DIR = Path.home() / ".stepview_cache"
VIEWER = Path(__file__).parent / "viewer.html"
STEP_EXT = {".step", ".stp"}

# Tessellation tolerance presets: (linear deflection, angular deflection rad)
QUALITY = {
    "fine":   (0.01, 0.25),
    "normal": (0.10, 0.50),
    "coarse": (0.50, 1.00),
}


# What pip has to install for the engine to LOAD, not merely to install.
# cascadio 0.1.1 imports numpy when it loads but does not declare it, so on a
# clean Python `pip install cascadio` succeeds and `import cascadio` then fails
# -- found by the CI engine job on PR #1. numpy is cascadio's dependency, not
# this launcher's: stepview.py never imports it. tests/check_invariants.py
# holds every documented install command to this tuple.
ENGINE_PACKAGES = ("cascadio", "numpy")


def diagnose_engine(err: ImportError) -> tuple[str, str]:
    """Why `import cascadio` failed, and the pip arguments that fix it.

    An ImportError is not proof the engine is missing. Only a missing module
    named `cascadio` itself means that, and only a missing top-level module
    means a dependency is absent. Anything else means the package IS installed
    and broken -- and a plain `pip install` of an installed package is
    answered "Requirement already satisfied", the loop this function exists to
    break. So a broken package gets a forced reinstall.
    """
    missing = (err.name or "") if isinstance(err, ModuleNotFoundError) else ""
    if missing == "cascadio":
        return ("The tessellation engine (cascadio) is not installed for this Python.",
                " ".join(ENGINE_PACKAGES))
    if missing and "." not in missing:
        return (f"The tessellation engine (cascadio) is installed but cannot load: "
                f"it needs the module '{missing}', which is not installed.",
                missing)
    # Installed but broken. `import numpy.x` only reaches x once numpy itself
    # imported, so a dotted name means numpy is there and damaged; a DLL that
    # will not load (no module name at all) could be either package.
    package = missing.split(".")[0]
    broken = package if package and package != "cascadio" else " ".join(ENGINE_PACKAGES)
    return (f"The tessellation engine (cascadio) is installed but failed to load: {err}",
            f"--force-reinstall {broken}")


def engine_problem() -> tuple[str, str] | None:
    """None when the engine loads; otherwise diagnose_engine()'s answer."""
    try:
        import cascadio  # noqa: F401
    except ImportError as e:
        return diagnose_engine(e)
    return None


def check_engine(fatal: bool = True) -> bool:
    """Verify the tessellation engine loads; if not, say why and how to fix it."""
    problem = engine_problem()
    if problem is None:
        return True
    what, fix = problem
    py = sys.executable
    msg = (
        f"\n  {what}\n"
        f"  Python in use: {py}  ({sys.version.split()[0]})\n\n"
        f"  Fix it with:\n      \"{py}\" -m pip install {fix}\n\n"
        "  Behind a corporate proxy, add your proxy:\n"
        f"      \"{py}\" -m pip install --proxy http://user:pass@proxy:port {fix}\n"
        "  Without internet access, download the wheels on a machine that has it\n"
        "  (same OS and Python version), copy the folder here and install from it:\n"
        f"      python -m pip download {' '.join(ENGINE_PACKAGES)} -d wheels\n"
        f"      \"{py}\" -m pip install --no-index --find-links wheels {fix}\n\n"
        "  Wheels exist for Windows/macOS/Linux on Python 3.9-3.13 (64-bit).\n"
        "  GLB / GLTF / STL files still open without it -- only STEP needs the engine.\n"
    )
    if fatal:
        sys.exit(msg)            # stderr escapes what it cannot encode by itself
    # stdout does not. Redirected on Windows it is strictly encoded in the
    # locale's ANSI code page, and Windows words a DLL-load failure in the UI
    # language. Escape only what this stream cannot hold -- a console shows a
    # non-ASCII interpreter path as is, and a crash here would hide the one
    # error the user needs to see.
    enc = getattr(sys.stdout, "encoding", None)
    print(msg.encode(enc, "backslashreplace").decode(enc) if enc else msg)
    return False


def _step_to_glb(cascadio, src: Path, tmp: Path, tol: tuple):
    """Tessellate, keeping the exact B-rep surfaces the viewer measures with.

    include_brep adds a per-triangle face index plus the analytic parameters of
    every plane, cylinder, cone, sphere and torus face (glTF extension
    TM_brep_faces), so diameters and distances come from the CAD geometry
    rather than a fit to the mesh. Older cascadio builds don't take the
    argument, and a file it trips over still deserves a mesh -- so fall back to
    the plain conversion.
    """
    try:
        cascadio.step_to_glb(str(src), str(tmp), tol_linear=tol[0], tol_angular=tol[1],
                             include_brep=True)
        if tmp.exists() and tmp.stat().st_size > 0:
            return
    except Exception:
        pass
    tmp.unlink(missing_ok=True)
    cascadio.step_to_glb(str(src), str(tmp), tol_linear=tol[0], tol_angular=tol[1])


# ---- Sub-assembly names ------------------------------------------------------
# cascadio names a GLB node after the STEP *instance*. Where a CAD system leaves
# the instance unnamed -- NEXT_ASSEMBLY_USAGE_OCCURRENCE('NAUO7',' ',' ',...) --
# all it has is the id, so the assembly tree would read NAUO7 and the product
# name ("Rail assy") is nowhere in the GLB. These functions read it from the STEP
# and add it to the node as extras.qsProduct, which src/app/21-tree.js shows.
_STR = rb"\s*('(?:[^']|'')*'|\$)\s*"
_NAUO = re.compile(rb"NEXT_ASSEMBLY_USAGE_OCCURRENCE\s*\(" + _STR + b"," + _STR + b"," + _STR
                   + rb",\s*#(\d+)\s*,\s*#(\d+)")
# PRODUCT(id, name, ...); ..._FORMATION(id, description, #product); PRODUCT_DEFINITION(id, description, #formation)
_PRODUCT = re.compile(rb"PRODUCT(_DEFINITION(?:_FORMATION\w*|_WITH_ASSOCIATED_DOCUMENTS)?)?\s*\("
                      + _STR + b"," + _STR + rb",\s*(?:#(\d+))?")
_ENTITY_ID = re.compile(rb"#(\d+)\s*=\s*$")
_ESCAPE = re.compile(r"\\X2\\((?:[0-9A-Fa-f]{4})*)\\X0\\|\\X4\\((?:[0-9A-Fa-f]{8})*)\\X0\\"
                     r"|\\X\\([0-9A-Fa-f]{2})|\\S\\(.)|\\(\\)")
NAMES_MARK = b'"qsNames":1'           # in a GLB that has been through name_assemblies()


def step_string(raw: bytes) -> str:
    """A quoted STEP string as text: '' and the ISO 10303-21 escapes resolved."""
    if raw == b"$":
        return ""
    raw = raw[1:-1].replace(b"''", b"'").replace(b"\r", b"").replace(b"\n", b"")
    for enc in ("utf-8", "mbcs", "latin-1"):      # mbcs: this Windows PC's own code page, no codec elsewhere
        try:
            text = raw.decode(enc)
            break
        except (UnicodeDecodeError, LookupError):
            pass

    def plain(m):
        if m[1] is not None:
            return bytes.fromhex(m[1]).decode("utf-16-be", "replace")
        if m[2] is not None:
            return bytes.fromhex(m[2]).decode("utf-32-be", "replace")
        return chr(int(m[3], 16)) if m[3] else chr(ord(m[4]) + 128) if m[4] else "\\"
    return _ESCAPE.sub(plain, text).strip()


def step_structure(step: bytes) -> tuple[dict, list]:
    """({product definition: product name}, [(parent, child, instance name, unnamed)])."""
    uses = []
    for m in _NAUO.finditer(step):
        ident, name, desc = (step_string(m[i]) for i in (1, 2, 3))
        uses.append((m[4], m[5], desc or name or ident, not (desc or name)))
    if not any(unnamed for *_, unnamed in uses):
        return {}, uses                       # every instance has a name: nothing to add
    names, formations, definitions = {}, {}, {}
    for m in _PRODUCT.finditer(step):
        ident = _ENTITY_ID.search(step[max(0, m.start() - 40):m.start()])
        if not ident:
            continue
        if m[1] is None:
            names[ident[1]] = step_string(m[3]) or step_string(m[2])
        elif m[1].startswith(b"_DEFINITION_FORMATION"):
            formations[ident[1]] = m[4]
        else:
            definitions[ident[1]] = m[4]
    return {d: names.get(formations.get(f), "") for d, f in definitions.items()}, uses


def with_product_names(glb: bytes, step: bytes) -> bytes:
    """The GLB with extras.qsProduct on each node whose STEP instance has no name.

    Walked from the top, so an id that a file uses again under another parent is
    told apart by the parent. An id that still fits two products is left alone.
    """
    size = int.from_bytes(glb[12:16], "little")
    if glb[:4] != b"glTF" or glb[16:20] != b"JSON":
        raise ValueError("not a GLB")
    doc = json.loads(glb[20:20 + size])
    nodes = doc.get("nodes", [])
    product, uses = step_structure(step)
    by_name: dict = {}
    for use in uses:
        by_name.setdefault(use[2], []).append(use)
    used = {child for _, child, _, _ in uses}
    todo = []
    for scene in doc.get("scenes", []):
        for i in scene.get("nodes", []):
            tops = [d for d, n in product.items() if d not in used and n == nodes[i].get("name", "").strip()]
            todo.append((i, tops[0] if len(tops) == 1 else None))
    while todo:
        i, parent = todo.pop()
        for c in nodes[i].get("children", []):
            fits = [u for u in by_name.get(nodes[c].get("name", "").strip(), []) if parent in (None, u[0])]
            children = {u[1] for u in fits}
            label = {product.get(u[1], "") for u in fits}
            if len(label) == 1 and all(u[3] for u in fits) and "" not in label:
                nodes[c].setdefault("extras", {})["qsProduct"] = label.pop()
            todo.append((c, children.pop() if len(children) == 1 else None))
    doc["asset"].setdefault("extras", {})["qsNames"] = 1
    text = json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    text += b" " * (-len(text) % 4)
    rest = glb[20 + size:]
    return (glb[:8] + (20 + len(text) + len(rest)).to_bytes(4, "little")
            + len(text).to_bytes(4, "little") + b"JSON" + text + rest)


def name_assemblies(glb: Path, step: Path | bytes):
    """Add the product names to a GLB file, once; a cached one keeps its name and mesh.

    So a cache made before this needs no reconversion. Names are a nicety: any
    failure (an odd STEP, a cache file another process holds open on Windows)
    leaves the GLB as it was, which still opens.
    """
    tmp = None
    try:
        with open(glb, "rb") as f:
            head = f.read(20)
            if NAMES_MARK in f.read(int.from_bytes(head[12:16], "little")):
                return
        data = with_product_names(glb.read_bytes(), step if isinstance(step, bytes) else step.read_bytes())
        with tempfile.NamedTemporaryFile(dir=glb.parent, suffix=".partial", delete=False) as f:
            tmp = Path(f.name)
            f.write(data)
        tmp.replace(glb)
    except Exception:
        try:
            if tmp is not None:
                tmp.unlink(missing_ok=True)
        except OSError:
            pass                              # a virus scanner has it: a stray .partial, not a failed open


def _tessellate(src: Path, out: Path, tol: tuple, label: str | None = None):
    try:
        import cascadio
    except ImportError as e:
        what, fix = diagnose_engine(e)
        raise RuntimeError(f'{what} Fix it with:  "{sys.executable}" -m pip install {fix}') from None
    tmp = out.with_suffix(".partial")
    try:
        _step_to_glb(cascadio, src, tmp, tol)
        if not tmp.exists() or tmp.stat().st_size == 0:
            raise RuntimeError("no geometry produced")
        name_assemblies(tmp, src)
        tmp.replace(out)      # atomic: a failed run never leaves a bad cache entry
    except Exception as e:
        tmp.unlink(missing_ok=True)
        raise RuntimeError(
            f"could not read '{label or src.name}' as STEP -- the file may be corrupt, "
            f"incomplete, or not a STEP file ({e})"
        ) from None


def convert(path: Path, tol: tuple, force: bool = False, quality: str = "normal") -> Path:
    """Convert a STEP file on disk, using the cache when possible."""
    CACHE_DIR.mkdir(exist_ok=True)
    st = path.stat()
    key = hashlib.sha1(f"{path.resolve()}|{st.st_mtime_ns}|{st.st_size}|{tol}".encode()).hexdigest()[:16]
    out = CACHE_DIR / f"{path.stem}_{quality}_{key}.glb"
    if out.exists() and not force:
        name_assemblies(out, path)
        print(f"[cache]   {path.name}  ->  {out.name}  (instant)")
        return out

    print(f"[convert] {path.name}  ({st.st_size/1e6:.1f} MB, {quality}) ...", flush=True)
    t0 = time.time()
    _tessellate(path, out, tol)
    dt = time.time() - t0
    print(f"[done]    {dt:.1f} s  ->  {out.name}  ({out.stat().st_size/1e6:.2f} MB)")
    if dt > 15:
        print("          Tip: use --coarse, or keep the cache warm with --warm.")
    return out


# Characters Win32 rejects in a filename, plus the C0 control range. POSIX
# accepts all but "/", which is why an unsanitised upload name worked in testing
# and failed on the platform this tool is actually used on.
_ILLEGAL_FILENAME = re.compile(r'[<>:"/\\|?*\x00-\x1f]')


def safe_stem(name: str, limit: int = 40) -> str:
    """Turn an untrusted upload filename into a cache stem Windows will accept.

    The browser supplies the name via X-Filename, and a STEP exported from a PDM
    system commonly carries a revision separator -- "HOUSING:REV-B.step". That
    colon survives Path().stem on Windows as well as POSIX, so it reached the
    cache path and Win32 rejected the whole write with a bare OSError instead of
    the actionable message every other failure here produces.

    Path().stem already discards directory components, so "../../evil.step"
    cannot escape the cache directory; this is about legality, not traversal.
    Both properties are pinned in tests/test_stepview.py.
    """
    return _ILLEGAL_FILENAME.sub("_", Path(name).stem)[:limit] or "model"


def convert_bytes(data: bytes, name: str, quality: str) -> Path:
    """Convert STEP content posted from the viewer, cached by content hash."""
    CACHE_DIR.mkdir(exist_ok=True)
    tol = QUALITY.get(quality, QUALITY["normal"])
    digest = hashlib.sha1(data).hexdigest()[:16]
    stem = safe_stem(name)
    out = CACHE_DIR / f"{stem}_{quality}_{digest}.glb"
    if out.exists():
        name_assemblies(out, data)
        print(f"[cache]   {name}  ->  {out.name}  (instant)")
        return out

    print(f"[convert] {name}  ({len(data)/1e6:.1f} MB, {quality}) ...", flush=True)
    t0 = time.time()
    suffix = Path(name).suffix or ".step"
    with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
        tmp.write(data)
        tmp_path = Path(tmp.name)
    try:
        _tessellate(tmp_path, out, tol, label=name)
    finally:
        tmp_path.unlink(missing_ok=True)
    print(f"[done]    {time.time()-t0:.1f} s  ->  {out.name}  ({out.stat().st_size/1e6:.2f} MB)")
    return out


MAX_UPLOAD = 2 * 1024**3          # 2 GB guard


class Handler(http.server.BaseHTTPRequestHandler):
    """Serves the viewer, the pre-converted model, and a local /convert endpoint."""
    routes: dict = {}
    protocol_version = "HTTP/1.1"

    def _send(self, code, body: bytes, ctype: str):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _error(self, code, msg):
        self._send(code, json.dumps({"error": msg}).encode(), "application/json")

    def do_GET(self):
        if self.path.split("?")[0] == "/status":
            problem = engine_problem()
            status = {"engine": problem is None, "python": sys.executable}
            if problem is not None:
                # The page shows these verbatim: the diagnosis lives here, once,
                # rather than as a second guess in the viewer's JavaScript.
                what, fix = problem
                status["problem"] = what
                status["fix"] = f'"{sys.executable}" -m pip install {fix}'
            self._send(200, json.dumps(status).encode(), "application/json")
            return
        item = self.routes.get(self.path.split("?")[0])
        if item is None:
            self._error(404, "Not found")
            return
        file, ctype = item
        self._send(200, Path(file).read_bytes(), ctype)

    def do_POST(self):
        if self.path.split("?")[0] != "/convert":
            self._error(404, "Not found")
            return
        try:
            length = int(self.headers.get("Content-Length", 0))
        except ValueError:
            self._error(400, "Bad Content-Length")
            return
        if length <= 0:
            self._error(400, "Empty upload")
            return
        if length > MAX_UPLOAD:
            self._error(413, f"File is larger than {MAX_UPLOAD/1e9:.0f} GB")
            return

        name = unquote(self.headers.get("X-Filename", "model.step"))
        quality = self.headers.get("X-Quality", "normal")

        # read the body in chunks so a 500 MB assembly doesn't spike memory badly
        chunks, remaining = [], length
        while remaining > 0:
            block = self.rfile.read(min(1 << 20, remaining))
            if not block:
                break
            chunks.append(block)
            remaining -= len(block)
        data = b"".join(chunks)
        if len(data) != length:
            self._error(400, "Upload interrupted")
            return

        try:
            glb = convert_bytes(data, name, quality)
        except Exception as e:
            print(f"[error]   {name}: {e}")
            self._error(500, str(e))
            return
        self._send(200, glb.read_bytes(), "model/gltf-binary")

    def log_message(self, *a):   # silence per-request noise
        pass


def serve_and_open(glb: Path | None, name: str):
    if not VIEWER.exists():
        sys.exit(f"viewer.html not found next to this script ({VIEWER})")

    Handler.routes = {"/": (VIEWER, "text/html; charset=utf-8"),
                      "/viewer.html": (VIEWER, "text/html; charset=utf-8")}
    query = ""
    if glb is not None:
        Handler.routes["/model.glb"] = (glb, "model/gltf-binary")
        query = f"?model=/model.glb&name={quote(name)}"

    with socket.socket() as s:                    # grab a free port on loopback
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()

    url = f"http://127.0.0.1:{port}/{query}"
    print(f"[viewer]  {url}")
    print("          Drag & drop .step files onto the page to convert and view them.")
    webbrowser.open(url)
    print("          Ctrl+C to stop.")
    try:
        while True:
            time.sleep(3600)
    except KeyboardInterrupt:
        print("\nStopped.")


def setup_problems() -> list[str]:
    """What stops a launch besides the engine, which check_engine() covers.

    `--check` has to fail on everything a normal launch fails on. A review found
    that with viewer.html missing it printed "viewer.html present:
    False" and then "Setup OK", exit 0 -- while serve_and_open() refuses to
    start. Probing the rest found the cache folder the same way: a launch
    creates it and writes a GLB into it, and --check only printed its path, so
    an unusable one (a FILE in its place, a read-only profile, a synced or
    redirected folder on Windows) also passed. Messages stay ASCII, and the
    OSError is named rather than printed: Windows words it in the UI language.
    """
    problems = []
    if not VIEWER.is_file():
        problems.append(f"viewer.html is missing: keep it next to stepview.py ({VIEWER})")
    try:
        CACHE_DIR.mkdir(exist_ok=True)
        with tempfile.TemporaryFile(dir=CACHE_DIR):
            pass
    except OSError as e:
        problems.append(f"the cache folder cannot be written ({type(e).__name__}, "
                        f"errno {e.errno}): {CACHE_DIR}")
    return problems


def main():
    ap = argparse.ArgumentParser(description="Quick local STEP viewer")
    ap.add_argument("file", nargs="?", help="STEP file (or GLB) to open")
    ap.add_argument("--fine", action="store_true", help="fine tessellation (slower, smoother)")
    ap.add_argument("--coarse", action="store_true", help="coarse tessellation (fastest, big assemblies)")
    ap.add_argument("--force", action="store_true", help="ignore cache, reconvert")
    ap.add_argument("--convert-only", action="store_true", help="convert to GLB, don't open the viewer")
    ap.add_argument("--out", help="with --convert-only: write GLB here instead of the cache")
    ap.add_argument("--warm", metavar="DIR", help="pre-convert all STEP files in a folder")
    ap.add_argument("--check", action="store_true", help="verify the setup and exit")
    args = ap.parse_args()

    if args.check:
        engine_ok = check_engine(fatal=False)
        problems = setup_problems()
        print(f"  viewer.html present: {VIEWER.is_file()}   cache: {CACHE_DIR}")
        for problem in problems:
            print(f"  PROBLEM: {problem}")
        if not engine_ok:
            print("  STEP conversion unavailable.")
        ok = engine_ok and not problems
        if ok:
            print("  Setup OK -- STEP conversion available.")
        # A check has to be able to fail. Installers, scripts and CI read the exit
        # status, not the text, and --check used to return 0 even when cascadio
        # could not be imported -- including a Windows DLL-load failure.
        if not ok:
            sys.exit(1)
        return

    qname = "fine" if args.fine else "coarse" if args.coarse else "normal"
    tol = QUALITY[qname]

    if args.warm:
        check_engine()
        folder = Path(args.warm)
        files = [p for p in folder.rglob("*") if p.suffix.lower() in STEP_EXT]
        print(f"Warming cache for {len(files)} STEP file(s) in {folder} ...")
        for p in files:
            try:
                convert(p, tol, force=args.force, quality=qname)
            except Exception as e:
                print(f"[error]   {p.name}: {e}")
        return

    if not args.file:
        check_engine(fatal=False)      # viewer still useful for GLB/STL without it
        serve_and_open(None, "")
        return

    src = Path(args.file)
    if not src.exists():
        sys.exit(f"File not found: {src}")

    if src.suffix.lower() in STEP_EXT:
        check_engine()
        glb = convert(src, tol, force=args.force, quality=qname)
        if args.out:
            Path(args.out).write_bytes(glb.read_bytes())
            print(f"[copy]    -> {args.out}")
    elif src.suffix.lower() in {".glb", ".gltf"}:
        glb = src
    else:
        sys.exit("Expected a .step/.stp or .glb file")

    if not args.convert_only:
        serve_and_open(glb, src.name)


if __name__ == "__main__":
    main()
