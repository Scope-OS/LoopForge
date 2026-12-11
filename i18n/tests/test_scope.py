import json
import unittest

from i18n.i18nlib.scope import resolve, load_scope
from i18n.tests.helpers import make_repo, REPO

CFG = load_scope(REPO)


def paths(repo):
    return [(i.path, i.kind) for i in resolve(repo, CFG)]


class ScopeTest(unittest.TestCase):
    def test_asset_md_with_cjk_included(self):
        repo = make_repo({"local/skills/a/SKILL.md": "# 你好\n"})
        self.assertEqual(paths(repo), [("local/skills/a/SKILL.md", "asset")])

    def test_generated_and_tests_excluded(self):
        repo = make_repo({
            "local/.claude/x.md": "你好",
            "local/skills/devflow/tests/t.md": "你好",
            "local/.codex/agents/a.toml": 'd = "你好"',
        })
        self.assertEqual(paths(repo), [])

    def test_py_comment_only_excluded(self):
        repo = make_repo({"local/skills/s.py": "# 注释\nx = 1\n"})
        self.assertEqual(paths(repo), [])

    def test_py_docstring_only_excluded(self):
        repo = make_repo({"local/skills/s.py": '"""文档"""\nx = 1\n'})
        self.assertEqual(paths(repo), [])

    def test_py_literal_included(self):
        repo = make_repo({"local/skills/s.py": 'MSG = "任务"\n'})
        self.assertEqual(paths(repo), [("local/skills/s.py", "asset")])

    def test_sh_comment_only_excluded(self):
        repo = make_repo({"local/skills/s.sh": "# 注释\necho hi\n"})
        self.assertEqual(paths(repo), [])

    def test_doc_with_zh_sibling_excluded(self):
        repo = make_repo({"README.md": "Hello 中文 world " * 3, "README.zh-CN.md": "你好世界"})
        self.assertEqual(paths(repo), [])

    def test_low_ratio_doc_excluded(self):
        repo = make_repo({"docs/a.md": "English text " * 50 + "[中文](a.zh.md)\n"})
        self.assertEqual(paths(repo), [])

    def test_chinese_doc_included(self):
        repo = make_repo({"docs/a.md": "# 设计\n这是一个文档。\n"})
        self.assertEqual(paths(repo), [("docs/a.md", "doc")])

    def test_untracked_ignored(self):
        repo = make_repo({"docs/keep.txt": "x"})
        (repo / "docs/new.md").write_text("你好", encoding="utf-8")
        self.assertEqual(paths(repo), [])

    def test_asset_extra_included(self):
        repo = make_repo({"local/scripts/build-classic-hosts.py": 'R = "角色"\n'})
        self.assertEqual(paths(repo), [("local/scripts/build-classic-hosts.py", "asset")])


if __name__ == "__main__":
    unittest.main()
