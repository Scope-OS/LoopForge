"""Structural checks: a translation may change human text, never structure."""
import ast
import json
import re
import subprocess
import tomllib
from pathlib import Path
from typing import List

from . import manifest

FENCE = re.compile(r"^\s*(```|~~~)", re.MULTILINE)
FM_KEY = re.compile(r"^([A-Za-z_][\w.-]*)\s*:(.*)$")
YAML_KEY = re.compile(r"^(\s*)(?:-\s+)?([A-Za-z_][\w.-]*)\s*:(?:\s|$)(.*)")


def _frontmatter(text: str):
    if not text.startswith("---\n"):
        return None
    end = text.find("\n---", 4)
    if end < 0:
        return None
    pairs = []
    for line in text[4:end].splitlines():
        m = FM_KEY.match(line)
        if m:
            pairs.append((m.group(1), m.group(2).strip()))
    return pairs


def _check_markdown(src: str, en: str) -> List[str]:
    errors = []
    sfm, efm = _frontmatter(src), _frontmatter(en)
    if (sfm is None) != (efm is None):
        errors.append("frontmatter added or removed")
    elif sfm is not None:
        if [k for k, _ in sfm] != [k for k, _ in efm]:
            errors.append(f"frontmatter keys differ: {[k for k, _ in sfm]} vs {[k for k, _ in efm]}")
        sname, ename = dict(sfm).get("name"), dict(efm).get("name")
        if sname != ename:
            errors.append(f"frontmatter name changed: {sname!r} -> {ename!r}")
    if len(FENCE.findall(src)) != len(FENCE.findall(en)):
        errors.append("number of code fences differs")
    return errors


def _key_paths(value, prefix=""):
    if isinstance(value, dict):
        paths = []
        for key, item in value.items():
            paths.append(f"{prefix}/{key}")
            paths.extend(_key_paths(item, f"{prefix}/{key}"))
        return paths
    if isinstance(value, list):
        paths = []
        for index, item in enumerate(value):
            paths.extend(_key_paths(item, f"{prefix}[{index}]"))
        return paths
    return []


def _check_parsed(src: str, en: str, loader) -> List[str]:
    try:
        sdata = loader(src)
    except Exception:
        return []  # source itself unparseable: nothing to compare against
    try:
        edata = loader(en)
    except Exception as exc:
        return [f"does not parse: {exc}"]
    if _key_paths(sdata) != _key_paths(edata):
        return ["keys differ from source"]
    return []


def _yaml_keys(text: str) -> List[str]:
    keys, block_indent = [], None
    for line in text.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        indent = len(line) - len(line.lstrip())
        if block_indent is not None:
            if indent > block_indent:
                continue
            block_indent = None
        m = YAML_KEY.match(line)
        if m:
            keys.append(m.group(2))
            if m.group(3).strip().split(" #")[0].strip() in ("|", ">", "|-", ">-", "|+", ">+"):
                block_indent = indent
    return keys


class _Blank(ast.NodeTransformer):
    def visit_Constant(self, node):
        if isinstance(node.value, str):
            return ast.copy_location(ast.Constant("S"), node)
        return node

    def visit_JoinedStr(self, node):
        return ast.copy_location(ast.Constant("S"), node)

    def _collapse(self, node):
        # Alias lists may grow ("范围" -> "范围", "Scope"): a run of string elements
        # in a list/tuple/set literal compares as a single placeholder.
        self.generic_visit(node)
        collapsed = []
        for element in node.elts:
            is_str = isinstance(element, ast.Constant) and element.value == "S"
            if is_str and collapsed and isinstance(collapsed[-1], ast.Constant) \
                    and collapsed[-1].value == "S":
                continue
            collapsed.append(element)
        node.elts = collapsed
        return node

    visit_List = visit_Tuple = visit_Set = _collapse


def _check_python(src: str, en: str) -> List[str]:
    try:
        etree = ast.parse(en)
    except SyntaxError as exc:
        return [f"does not compile: {exc}"]
    stree = ast.parse(src)
    if ast.dump(_Blank().visit(stree)) != ast.dump(_Blank().visit(etree)):
        return ["code differs from source beyond string literals"]
    return []


def _check_shell(en_path: Path) -> List[str]:
    proc = subprocess.run(["bash", "-n", str(en_path)], capture_output=True, text=True)
    return [f"bash -n failed: {proc.stderr.strip()}"] if proc.returncode else []


def verify_pair(src_path: Path, en_path: Path, protected: List[str],
                forbidden: List[str] = ()) -> List[str]:
    src = Path(src_path).read_text(encoding="utf-8")
    en = Path(en_path).read_text(encoding="utf-8")
    name = Path(src_path).name
    if name.endswith((".md", ".mdc")):
        errors = _check_markdown(src, en)
    elif name.endswith(".json"):
        errors = _check_parsed(src, en, json.loads)
    elif name.endswith(".toml"):
        errors = _check_parsed(src, en, tomllib.loads)
    elif name.endswith((".yaml", ".yml", ".example")):
        errors = [] if _yaml_keys(src) == _yaml_keys(en) else ["YAML keys differ from source"]
    elif name.endswith(".py"):
        errors = _check_python(src, en)
    elif name.endswith(".sh"):
        errors = _check_shell(Path(en_path))
    else:
        errors = []
    for literal in protected:
        if literal in src and literal not in en:
            errors.append(f"protected literal dropped: {literal!r}")
    for literal in forbidden:
        if literal in en and literal not in src:
            errors.append(f"forbidden literal introduced: {literal!r}")
    return [f"{en_path}: {e}" for e in errors]


def _literal_block(repo: Path, heading: str) -> List[str]:
    path = Path(repo) / "i18n/TRANSLATING.md"
    if not path.is_file():
        return []
    text = path.read_text(encoding="utf-8")
    pattern = rf"^## {re.escape(heading)}\s*$.*?^```[^\n]*\n(.*?)^```"
    m = re.search(pattern, text, re.MULTILINE | re.DOTALL)
    if not m:
        return []
    return [line for line in m.group(1).splitlines() if line.strip()]


def protected_literals(repo: Path) -> List[str]:
    """Strings that must survive translation if the source has them."""
    return _literal_block(repo, "Protected literals")


def forbidden_literals(repo: Path) -> List[str]:
    """Strings upstream checks reject; a translation must not introduce them."""
    return _literal_block(repo, "Forbidden literals")


def verify_all(repo: Path) -> List[str]:
    repo = Path(repo)
    protected, forbidden = protected_literals(repo), forbidden_literals(repo)
    errors = []
    for path, entry in sorted(manifest.load(repo)["entries"].items()):
        if "depends_on" in entry:
            continue
        src, en = repo / path, manifest.translation_path(repo, path)
        if src.is_file() and en.is_file():
            errors.extend(verify_pair(src, en, protected, forbidden))
    en_root = repo / manifest.EN_ROOT
    if en_root.is_dir():
        known = set(manifest.load(repo)["entries"])
        for file in sorted(p for p in en_root.rglob("*") if p.is_file()):
            rel = file.relative_to(en_root).as_posix()
            src = repo / rel
            if rel not in known and src.is_file():
                errors.extend(verify_pair(src, file, protected, forbidden))
    return errors
