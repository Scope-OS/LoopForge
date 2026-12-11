"""Translation manifest: which source revision each translation was made from."""
import json
import subprocess
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from . import scope

MANIFEST = "i18n/manifest.json"
EN_ROOT = "i18n/en"


class ManifestError(Exception):
    pass


@dataclass
class Report:
    ok: List[str] = field(default_factory=list)
    missing: List[str] = field(default_factory=list)
    stale: List[str] = field(default_factory=list)
    renamed: List[Tuple[str, str]] = field(default_factory=list)
    orphaned: List[str] = field(default_factory=list)
    notes: List[Tuple[str, str]] = field(default_factory=list)
    kinds: Dict[str, str] = field(default_factory=dict)

    @property
    def exit_code(self) -> int:
        return 1 if (self.missing or self.stale or self.renamed or self.orphaned) else 0

    def problems(self) -> List[str]:
        return self.missing + self.stale + [old for old, _ in self.renamed] + \
            [new for _, new in self.renamed] + self.orphaned


def _git(repo: Path, *args: str, check: bool = True) -> subprocess.CompletedProcess:
    return subprocess.run(["git", "-C", str(repo), *args], check=check,
                          capture_output=True, text=True)


def head_blob(repo: Path, path: str) -> Optional[str]:
    result = _git(repo, "rev-parse", "--verify", "-q", f"HEAD:{path}", check=False)
    return result.stdout.strip() or None


def head_commit(repo: Path) -> str:
    return _git(repo, "rev-parse", "HEAD").stdout.strip()


def translation_path(repo: Path, path: str) -> Path:
    return Path(repo) / EN_ROOT / path


def load(repo: Path) -> dict:
    file = Path(repo) / MANIFEST
    if not file.exists():
        return {"version": 1, "entries": {}}
    return json.loads(file.read_text(encoding="utf-8"))


def save(repo: Path, data: dict) -> None:
    text = json.dumps(data, ensure_ascii=False, indent=2, sort_keys=True) + "\n"
    (Path(repo) / MANIFEST).write_text(text, encoding="utf-8")


def _committed_blob(repo: Path, path: str) -> str:
    blob = head_blob(repo, path)
    if blob is None:
        raise ManifestError(f"{path}: source is not committed")
    working = _git(repo, "hash-object", "--", path).stdout.strip()
    if working != blob:
        raise ManifestError(f"{path}: source has uncommitted changes; commit before recording")
    return blob


def record(repo: Path, paths: List[str]) -> None:
    data = load(repo)
    commit = head_commit(repo)
    entries = {}
    for path in paths:
        if not translation_path(repo, path).is_file():
            raise ManifestError(f"{path}: no translation at {EN_ROOT}/{path}")
        entries[path] = {"source_blob": _committed_blob(repo, path), "source_commit": commit}
    for path, entry in entries.items():
        note = data["entries"].get(path, {}).get("note")
        if note:
            entry["note"] = note
        data["entries"][path] = entry
    # A recorded path that is the rename target of an old entry replaces it.
    for old, old_entry in list(data["entries"].items()):
        if old in entries or "depends_on" in old_entry or head_blob(repo, old) is not None:
            continue
        if _renames(repo, old_entry["source_commit"]).get(old) in entries:
            del data["entries"][old]
    save(repo, data)


def forget(repo: Path, paths: List[str]) -> None:
    """Drop manifest entries (for sources that were deleted or left scope)."""
    data = load(repo)
    unknown = [p for p in paths if p not in data["entries"]]
    if unknown:
        raise ManifestError("not in manifest: " + ", ".join(unknown))
    for path in paths:
        del data["entries"][path]
    save(repo, data)


def record_new(repo: Path) -> List[str]:
    data = load(repo)
    items = scope.resolve(repo, scope.load_scope(repo))
    new = [i.path for i in items
           if i.path not in data["entries"] and translation_path(repo, i.path).is_file()]
    if new:
        record(repo, new)
    return new


def record_depends(repo: Path, path: str, deps: List[str]) -> None:
    data = load(repo)
    if not (Path(repo) / path).is_file():
        raise ManifestError(f"{path}: file does not exist")
    data["entries"][path] = {
        "source_commit": head_commit(repo),
        "depends_on": {dep: _committed_blob(repo, dep) for dep in deps},
    }
    save(repo, data)


def _renames(repo: Path, since: str) -> Dict[str, str]:
    result = _git(repo, "diff", "-M", "--name-status", since, "HEAD", check=False)
    renames = {}
    for line in result.stdout.splitlines():
        parts = line.split("\t")
        if parts and parts[0].startswith("R") and len(parts) == 3:
            renames[parts[1]] = parts[2]
    return renames


def status(repo: Path) -> Report:
    data = load(repo)
    entries = data["entries"]
    report = Report()
    cfg = scope.load_scope(repo)
    in_scope = scope.resolve(repo, cfg)
    report.kinds = {i.path: i.kind for i in in_scope}
    scoped = set(report.kinds)

    for path in sorted(scoped):
        entry = entries.get(path)
        if entry is None or not translation_path(repo, path).is_file():
            report.missing.append(path)
        elif head_blob(repo, path) != entry.get("source_blob"):
            report.stale.append(path)
        else:
            report.ok.append(path)

    orphans = []
    for path, entry in sorted(entries.items()):
        if "depends_on" in entry:
            if any(head_blob(repo, dep) != blob for dep, blob in entry["depends_on"].items()):
                report.stale.append(path)
            else:
                report.ok.append(path)
        elif path not in scoped:
            orphans.append(path)
        if entry.get("note"):
            report.notes.append((path, entry["note"]))

    for path in orphans:
        report.kinds[path] = "asset" if scope.is_asset_path(path, cfg) else "doc"
        new = _renames(repo, entries[path]["source_commit"]).get(path)
        if new and new in report.missing:
            report.missing.remove(new)
            report.renamed.append((path, new))
        else:
            report.orphaned.append(path)
    return report


def diff(repo: Path, path: str) -> str:
    entry = load(repo)["entries"].get(path)
    if not entry or "source_blob" not in entry:
        raise ManifestError(f"{path}: not in manifest")
    current = head_blob(repo, path)
    if current is None:
        raise ManifestError(f"{path}: source no longer exists at HEAD")
    return _git(repo, "diff", entry["source_blob"], current).stdout
