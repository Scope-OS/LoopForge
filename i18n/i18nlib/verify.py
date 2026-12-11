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


def _heading_levels(text: str) -> List[int]:
    levels, in_fence = [], False
    for line in text.splitlines():
        if FENCE.match(line):
            in_fence = not in_fence
        elif not in_fence:
            m = re.match(r"^(#{1,6})\s", line)
            if m:
                levels.append(len(m.group(1)))
    return levels


def _check_markdown(src: str, en: str) -> List[str]:
    errors = []
    if _heading_levels(src) != _heading_levels(en):
        errors.append("heading levels differ from source")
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


ALIAS_MAX = 12


def _alias_like(item: str) -> bool:
    """A short label such as a heading alias, not a line of prompt text."""
    return len(item) <= ALIAS_MAX and not re.match(r"^\s*(?:#|-|\d+\.)", item) \
        and not re.search(r"[。；，：`{}]", item)


RE_FUNCS = {"compile", "search", "match", "fullmatch", "finditer", "findall", "sub", "subn", "split"}
CJK_RUN = re.compile(r"[\u4e00-\u9fff]+")


def _matchers(tree: ast.AST):
    """String constants that code matches with: regex patterns and list/set elements."""
    regexes, collections = [], []
    for node in ast.walk(tree):
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) \
                and isinstance(node.func.value, ast.Name) and node.func.value.id == "re" \
                and node.func.attr in RE_FUNCS and node.args \
                and isinstance(node.args[0], ast.Constant) and isinstance(node.args[0].value, str):
            regexes.append(node.args[0].value)
        elif isinstance(node, (ast.List, ast.Set)):
            collections.append([e.value for e in node.elts
                                if isinstance(e, ast.Constant) and isinstance(e.value, str)])
    return regexes, collections


def _check_matchers_kept(stree: ast.AST, etree: ast.AST) -> List[str]:
    """Matching must stay bilingual: Chinese the source matches on must still be matched."""
    errors = []
    sre, scol = _matchers(stree)
    ere, ecol = _matchers(etree)
    for spat, epat in zip(sre, ere):
        for run in CJK_RUN.findall(spat):
            if run not in epat:
                errors.append(f"regex no longer matches Chinese {run!r}: {epat!r}")
    for sitems, eitems in zip(scol, ecol):
        chinese = [item for item in sitems if CJK_RUN.search(item)]
        if not chinese or not all(_alias_like(item) for item in chinese):
            continue  # not an alias list (e.g. lines of prompt text)
        for item in chinese:
            if item not in eitems:
                errors.append(f"Chinese alias {item!r} dropped from a list/set")
    return errors


def _check_python(src: str, en: str) -> List[str]:
    try:
        etree = ast.parse(en)
    except SyntaxError as exc:
        return [f"does not compile: {exc}"]
    stree = ast.parse(src)
    if ast.dump(_Blank().visit(ast.parse(src))) != ast.dump(_Blank().visit(ast.parse(en))):
        return ["code differs from source beyond string literals"]
    return _check_matchers_kept(stree, etree)


# Mirrors normalize_heading/heading_matches in local/skills/devflow/scripts/validate_artifacts.py
# (test_heading_matching_mirrors_upstream keeps them in step).
def _normalize_heading(value: str) -> str:
    value = re.sub(r"^\s*(?:\d+(?:\.\d+)*[.)、]?|[（(]?[一二三四五六七八九十]+[）)、.])\s*", "", value)
    value = re.sub(r"[()（）\[\]【】{}]", " ", value)
    value = re.sub(r"\s*(?:/|&|、|和|与|及|:|：|—|–|-)+\s*", " ", value)
    return re.sub(r"\s+", " ", value.strip().lower())


def heading_matches(heading: str, alias: str) -> bool:
    heading, alias = _normalize_heading(heading), _normalize_heading(alias)
    return heading == alias or bool(re.search(rf"(?:^|\s){re.escape(alias)}(?:$|\s)", heading))


def check_template_headings(text: str, concepts: List[List[str]]) -> List[str]:
    """Each required concept must be found by the validator, at the heading meant for it."""
    headings = [line[3:].strip() for line in text.splitlines() if line.startswith("## ")]
    errors = []
    for concept in concepts:
        found = next((h for h in headings if any(heading_matches(h, a) for a in concept)), None)
        if found is None:
            errors.append(f"no heading matches required section {concept[-1]!r}")
            continue
        exact = {_normalize_heading(a) for a in concept}
        for other in concepts:
            if other is not concept and _normalize_heading(found) in {_normalize_heading(a) for a in other} \
                    and _normalize_heading(found) not in exact:
                errors.append(f"section {concept[-1]!r} would be read from heading {found!r}")
    return errors


def verify_templates(repo: Path) -> List[str]:
    repo = Path(repo)
    manifest_path = repo / "local/skills/devflow/templates/manifest.json"
    if not manifest_path.is_file():
        return []
    errors = []
    for artifact in json.loads(manifest_path.read_text(encoding="utf-8")).get("artifacts", []):
        template = artifact.get("template")
        en = repo / manifest.EN_ROOT / "local/skills/devflow/templates" / str(template)
        if template and artifact.get("content_concepts") and en.is_file():
            errors.extend(f"{en}: {e}" for e in
                          check_template_headings(en.read_text(encoding="utf-8"), artifact["content_concepts"]))
    return errors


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
    errors.extend(verify_templates(repo))
    return errors
