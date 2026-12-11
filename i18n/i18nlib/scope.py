"""Which files are in translation scope."""
import ast
import fnmatch
import json
import re
import subprocess
from pathlib import Path
from typing import List, NamedTuple

CJK = re.compile(r"[一-鿿]")


class ScopeItem(NamedTuple):
    path: str
    kind: str  # "asset" | "doc"


def has_cjk(text: str) -> bool:
    return bool(CJK.search(text))


def load_scope(repo: Path) -> dict:
    return json.loads((Path(repo) / "i18n/scope.json").read_text(encoding="utf-8"))


def tracked_files(repo: Path) -> List[str]:
    out = subprocess.run(
        ["git", "-C", str(repo), "ls-files", "-z"], check=True, capture_output=True
    ).stdout.decode("utf-8")
    return [p for p in out.split("\0") if p]


def matches(path: str, patterns: List[str]) -> bool:
    for pat in patterns:
        if fnmatch.fnmatchcase(path, pat):
            return True
        if pat.startswith("**/") and fnmatch.fnmatchcase(path, pat[3:]):
            return True
    return False


def _docstring_nodes(tree: ast.AST) -> set:
    ids = set()
    for node in ast.walk(tree):
        if isinstance(node, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)):
            body = getattr(node, "body", [])
            if body and isinstance(body[0], ast.Expr) and isinstance(body[0].value, ast.Constant) \
                    and isinstance(body[0].value.value, str):
                ids.add(id(body[0].value))
    return ids


def py_has_cjk_literal(source: str) -> bool:
    try:
        tree = ast.parse(source)
    except SyntaxError:
        return has_cjk(source)
    docs = _docstring_nodes(tree)
    for node in ast.walk(tree):
        if isinstance(node, ast.Constant) and isinstance(node.value, str) and id(node) not in docs:
            if has_cjk(node.value):
                return True
    return False


def sh_has_cjk_code(source: str) -> bool:
    return any(has_cjk(line) for line in source.splitlines() if not line.lstrip().startswith("#"))


def _read(repo: Path, rel: str) -> str:
    try:
        return (Path(repo) / rel).read_text(encoding="utf-8")
    except (UnicodeDecodeError, FileNotFoundError, IsADirectoryError):
        return ""


def is_asset_path(rel: str, cfg: dict) -> bool:
    """Whether a path belongs to the agent-asset area, regardless of its content."""
    if rel in cfg["asset_extra"]:
        return True
    in_root = any(rel.startswith(root.rstrip("/") + "/") for root in cfg["asset_roots"])
    return in_root and not matches(rel, cfg["asset_exclude"]) \
        and any(rel.endswith(ext) for ext in cfg["asset_ext"])


def _is_asset(rel: str, text: str, cfg: dict) -> bool:
    in_root = any(rel.startswith(root.rstrip("/") + "/") for root in cfg["asset_roots"])
    if rel not in cfg["asset_extra"]:
        if not in_root or matches(rel, cfg["asset_exclude"]):
            return False
        if not any(rel.endswith(ext) for ext in cfg["asset_ext"]):
            return False
    if rel.endswith(".py"):
        return py_has_cjk_literal(text)
    if rel.endswith(".sh"):
        return sh_has_cjk_code(text)
    return has_cjk(text)


def _is_doc(rel: str, text: str, cfg: dict, tracked: set) -> bool:
    if not rel.endswith(".md") or matches(rel, cfg["doc_exclude"]) or not has_cjk(text):
        return False
    if rel.endswith(".zh-CN.md") and rel[: -len(".zh-CN.md")] + ".md" in tracked:
        return False
    if rel[: -len(".md")] + ".zh-CN.md" in tracked:
        return False
    visible = len(re.sub(r"\s", "", text))
    return visible > 0 and len(CJK.findall(text)) / visible >= cfg["doc_min_cjk_ratio"]


def resolve(repo: Path, cfg: dict) -> List[ScopeItem]:
    files = tracked_files(repo)
    tracked = set(files)
    items = []
    for rel in files:
        if (Path(repo) / rel).is_symlink():
            continue
        text = _read(repo, rel)
        if not text:
            continue
        if _is_asset(rel, text, cfg):
            items.append(ScopeItem(rel, "asset"))
        elif _is_doc(rel, text, cfg, tracked):
            items.append(ScopeItem(rel, "doc"))
    return sorted(items)
