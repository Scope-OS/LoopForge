"""Build an English copy of the local/ workflow package."""
import io
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import List

from . import manifest

MARKER = ".i18n-build"
PREFIX = "local/"


class BuildError(Exception):
    pass


@dataclass
class BuildResult:
    out: Path
    version: str
    overlaid: List[str] = field(default_factory=list)
    skipped: List[str] = field(default_factory=list)


def _check_assets(report) -> None:
    bad = sorted({p for p in report.problems() if report.kinds.get(p) == "asset"})
    if bad:
        raise BuildError("asset translations are missing or stale (use --allow-stale to build anyway):\n  "
                         + "\n  ".join(bad))


def _check_out(out: Path) -> None:
    if out.exists() or out.is_symlink():
        is_build = out.is_dir() and (out / MARKER).is_file()
        is_empty = out.is_dir() and not out.is_symlink() and not any(out.iterdir())
        if not (is_build or is_empty):
            raise BuildError(f"refusing to overwrite {out}: it is not a previous i18n build "
                             f"(no {MARKER} marker)")


def _replace_out(staging: Path, out: Path) -> None:
    if out.is_dir():
        shutil.rmtree(out)
    staging.rename(out)


def _export_local(repo: Path, out: Path) -> None:
    archive = subprocess.run(["git", "-C", str(repo), "archive", "--format=tar", "HEAD", PREFIX],
                             check=True, capture_output=True).stdout
    with tempfile.TemporaryDirectory(prefix="i18n-export-") as tmp:
        with tarfile.open(fileobj=io.BytesIO(archive)) as tar:
            tar.extractall(tmp, filter="tar") if sys.version_info >= (3, 12) else tar.extractall(tmp)
        out.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(Path(tmp) / PREFIX.rstrip("/")), str(out))


def _overlay(repo: Path, out: Path, result: BuildResult, in_scope: set) -> None:
    en_local = Path(repo) / manifest.EN_ROOT / PREFIX.rstrip("/")
    if not en_local.is_dir():
        return
    for src in sorted(p for p in en_local.rglob("*") if p.is_file()):
        rel = src.relative_to(en_local).as_posix()
        target = out / rel
        # Only translations of files that are still in scope: an orphaned translation
        # must never replace newer upstream content.
        if PREFIX + rel in in_scope and target.is_file() and not target.is_symlink():
            shutil.copyfile(src, target)
            result.overlaid.append(PREFIX + rel)
        else:
            result.skipped.append(PREFIX + rel)


def _suffix_version(out: Path) -> str:
    init = out / "src/devflow_cli/__init__.py"
    text = init.read_text(encoding="utf-8")
    match = re.search(r'__version__\s*=\s*"([^"+]+)"', text)
    if not match:
        raise BuildError(f"cannot find __version__ in {init}")
    version = match.group(1) + "+en"
    init.write_text(text.replace(match.group(0), f'__version__ = "{version}"'), encoding="utf-8")
    package = out / "package.json"
    if package.is_file():
        ptext = package.read_text(encoding="utf-8")
        ptext = re.sub(r'("version"\s*:\s*")[^"]+(")', rf"\g<1>{version}\g<2>", ptext, count=1)
        package.write_text(ptext, encoding="utf-8")
    return version


def build(repo: Path, out: Path, allow_stale: bool = False) -> BuildResult:
    repo, out = Path(repo), Path(out).expanduser().resolve()
    report = manifest.status(repo)
    if not allow_stale:
        _check_assets(report)
    _check_out(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    # Build next to the target and swap in only on success, so a failed build
    # never destroys the previous one.
    staging = Path(tempfile.mkdtemp(prefix=f".{out.name}.i18n-", dir=out.parent)) / "build"
    result = BuildResult(out=out, version="")
    try:
        _export_local(repo, staging)
        _overlay(repo, staging, result, set(report.kinds) - set(report.orphaned))
        generator = staging / "scripts/build-classic-hosts.py"
        if generator.is_file():
            proc = subprocess.run([sys.executable, str(generator), "--write"], cwd=staging,
                                  capture_output=True, text=True)
            if proc.returncode != 0:
                raise BuildError(f"build-classic-hosts.py failed:\n{proc.stdout}{proc.stderr}")
        result.version = _suffix_version(staging)
        commit = subprocess.run(["git", "-C", str(repo), "rev-parse", "HEAD"], check=True,
                                capture_output=True, text=True).stdout.strip()
        (staging / MARKER).write_text(f"source_commit={commit}\nversion={result.version}\n",
                                      encoding="utf-8")
        _replace_out(staging, out)
    finally:
        shutil.rmtree(staging.parent, ignore_errors=True)
    return result
