#!/usr/bin/env python3
"""Build the real CS-80 core and the static GitHub Pages instrument.

Requires Python 3.10+, Node.js 22+, and an activated Emscripten 7.0.1 SDK.
No JUCE checkout, native plugin binary, npm dependency, or web server is needed.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile


ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"
CORE_SOURCES = (
    "src/core/Engine.cpp",
    "src/core/EngineWscHeld.cpp",
    "src/core/FactoryPresets.cpp",
    "src/core/Ig00156Batch.cpp",
    "web/bridge/cs80_web.cpp",
)
STATIC_SUFFIXES = {".html", ".css", ".js", ".mjs", ".svg", ".png", ".ico", ".webmanifest"}


def run(args: list[str], **kwargs: object) -> subprocess.CompletedProcess:
    return subprocess.run(args, cwd=ROOT, check=True, **kwargs)


def git_text(*args: str) -> str:
    return run(["git", *args], capture_output=True, text=True).stdout.strip()


def source_fingerprint() -> str:
    """Identify the actual compilation/UI inputs, including uncommitted edits."""
    digest = hashlib.sha256()
    paths = [ROOT / "scripts/build-web.py", *panel_fonts()]
    paths += [p for p in (ROOT / "src").rglob("*") if p.is_file() and p.suffix in {".h", ".hpp", ".cpp", ".inc"}]
    paths += [p for p in WEB.rglob("*") if p.is_file() and "dist" not in p.relative_to(WEB).parts
              and p.suffix in STATIC_SUFFIXES | {".h", ".cpp"}]
    for path in sorted(set(paths)):
        digest.update(path.relative_to(ROOT).as_posix().encode("utf-8") + b"\0")
        digest.update(path.read_bytes())
        digest.update(b"\0")
    return digest.hexdigest()


def panel_fonts() -> list[Path]:
    directory = ROOT / "assets/fonts/barlow-condensed"
    return [directory / name for name in ("BarlowCondensed-SemiBold.ttf", "OFL.txt")]


def static_inputs() -> list[Path]:
    paths = [p for p in WEB.iterdir() if p.is_file() and p.suffix in STATIC_SUFFIXES]
    asset_root = WEB / "assets"
    if asset_root.exists():
        paths.extend(p for p in asset_root.rglob("*") if p.is_file())
    return sorted(paths)


def validate_destination(out: Path) -> None:
    # Never allow a typo in --out to replace the source checkout or its parents.
    if out == WEB or ROOT == out or ROOT.is_relative_to(out):
        raise SystemExit(f"Refusing to use a source directory as build output: {out}")
    if out.exists() and any(out.iterdir()):
        marker = out / "build-info.json"
        try:
            owned = json.loads(marker.read_text()).get("application") == "cs80-web"
        except (OSError, ValueError):
            owned = False
        if not owned:
            raise SystemExit(f"Output is not an existing CS-80 web build; use an empty directory: {out}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=WEB / "dist", help="Static output directory (default: web/dist)")
    parser.add_argument("--emxx", default=os.environ.get("EMXX", "em++"), help="Emscripten C++ compiler")
    parser.add_argument("--node", default="node", help="Node.js executable")
    parser.add_argument("--memory-mib", type=int, default=256, help="Fixed WASM memory in MiB (default: 256)")
    args = parser.parse_args()
    out = args.out.resolve()
    if args.memory_mib < 128 or args.memory_mib > 1024:
        parser.error("--memory-mib must be between 128 and 1024")
    validate_destination(out)
    for source in CORE_SOURCES:
        if not (ROOT / source).is_file():
            parser.error(f"Missing source: {source}")
    for asset in ("index.html", "app.js", "styles.css"):
        if not (WEB / asset).is_file():
            parser.error(f"Missing browser source: web/{asset}")

    compiler = shutil.which(args.emxx)
    node = shutil.which(args.node)
    if not compiler or not node:
        parser.error("Activate Emscripten (source emsdk_env.sh) and install Node.js 22+ before building")
    compiler_version = run([compiler, "--version"], capture_output=True, text=True).stdout.splitlines()[0]
    commit = git_text("rev-parse", "HEAD")
    dirty = bool(git_text("status", "--porcelain", "--untracked-files=normal"))
    source_hash = source_fingerprint()
    source_epoch = int(git_text("show", "-s", "--format=%ct", "HEAD"))
    epoch = int(os.environ.get("SOURCE_DATE_EPOCH", str(int(datetime.now(timezone.utc).timestamp()))))
    built_at = datetime.fromtimestamp(epoch, timezone.utc).isoformat().replace("+00:00", "Z")
    flags = [
        "-std=c++20", "-O3", "-flto", "-ffp-contract=off", "-fno-fast-math",
        "-DCS80_DISABLE_AVX2_FILTER_BATCH=1", "-DCS80_ENABLE_BORROWED_HELD=1",
        f'-DCS80_WEB_SOURCE_COMMIT="{commit}"', "-Isrc", "--no-entry",
        "-sMODULARIZE=1", "-sEXPORT_ES6=1", "-sEXPORT_NAME=createCS80Module",
        "-sENVIRONMENT=web,worker,worklet,node", "-sALLOW_MEMORY_GROWTH=0",
        f"-sINITIAL_MEMORY={args.memory_mib * 1024 * 1024}", "-sSTACK_SIZE=8388608",
        "-sFILESYSTEM=0", "-sEXIT_RUNTIME=0",
        '-sEXPORTED_FUNCTIONS=["_malloc","_free"]',
        '-sEXPORTED_RUNTIME_METHODS=["UTF8ToString","HEAPF32","HEAPU8"]',
        # No pthreads, shared memory, WASM_WORKERS, or AUDIO_WORKLET: ordinary
        # GitHub Pages must work without cross-origin isolation response headers.
    ]
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".cs80-web-", dir=out.parent) as temp:
        stage = Path(temp) / "dist"
        stage.mkdir()
        print(f"Building CS-80 source {commit[:12]} with {compiler_version}", flush=True)
        run([compiler, *flags, *CORE_SOURCES, "-o", str(stage / "cs80.js")])
        for source in panel_fonts():
            shutil.copy2(source, stage / source.name)
        for source in static_inputs():
            destination = stage / source.relative_to(WEB)
            destination.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, destination)
        # Explicit ESM also makes local Node diagnostics work without package
        # installation, loader flags, or relying on Node syntax detection.
        (stage / "package.json").write_text('{"private":true,"type":"module"}\n')
        (stage / ".nojekyll").write_text("")
        shutil.copy2(ROOT / "LICENSE", stage / "LICENSE.txt")
        run([node, str(WEB / "bridge/export-metadata.mjs"), str(stage)])
        info = {
            "application": "cs80-web",
            "sourceCommit": commit,
            "sourceUrl": f"https://github.com/cheshmakzanoon-ops/yamaha-cs80/tree/{commit}",
            "sourceModified": dirty,
            "sourceInputsSha256": source_hash,
            "sourceTimestamp": datetime.fromtimestamp(source_epoch, timezone.utc).isoformat().replace("+00:00", "Z"),
            "buildTimestamp": built_at,
            "compiler": compiler_version,
            "flags": flags,
            "wasmMemoryMiB": args.memory_mib,
            "audioArchitecture": "single-threaded-wasm-in-audioworklet",
            "crossOriginIsolationRequired": False,
        }
        (stage / "build-info.json").write_text(json.dumps(info, indent=2) + "\n")
        if out.exists():
            shutil.rmtree(out)
        shutil.move(str(stage), str(out))
    print(f"Static instrument ready: {out}", flush=True)


if __name__ == "__main__":
    main()
