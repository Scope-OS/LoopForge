import tempfile
import unittest
from pathlib import Path

from i18n.i18nlib.verify import forbidden_literals, protected_literals, verify_pair
from i18n.tests.helpers import REPO

PROTECTED = ["TASK-0"]
FORBIDDEN = ["SOLO -> leader", "E2E"]


def pair(name, src, en):
    root = Path(tempfile.mkdtemp(prefix="i18n-verify-"))
    s, e = root / "src" / name, root / "en" / name
    s.parent.mkdir(parents=True)
    e.parent.mkdir(parents=True)
    s.write_text(src, encoding="utf-8")
    e.write_text(en, encoding="utf-8")
    return verify_pair(s, e, PROTECTED, FORBIDDEN)


AGENT_SRC = "---\nname: devflow-leader\ndescription: 负责协调\ntools: Read\n---\n# 角色\n正文\n"


class VerifyTest(unittest.TestCase):
    def test_md_translated_prose_ok(self):
        en = "---\nname: devflow-leader\ndescription: Coordinates\ntools: Read\n---\n# Role\nBody\n"
        self.assertEqual(pair("a.md", AGENT_SRC, en), [])

    def test_frontmatter_name_changed_fails(self):
        en = "---\nname: leader\ndescription: Coordinates\ntools: Read\n---\n# Role\n"
        errors = pair("a.md", AGENT_SRC, en)
        self.assertTrue(any("name" in e for e in errors), errors)

    def test_frontmatter_key_renamed_fails(self):
        en = "---\nname: devflow-leader\nsummary: Coordinates\ntools: Read\n---\n# Role\n"
        self.assertTrue(pair("a.md", AGENT_SRC, en))

    def test_code_fence_count_changed_fails(self):
        self.assertTrue(pair("a.md", "说明\n```\nx\n```\n", "Text\n"))

    def test_json_key_changed_fails(self):
        self.assertTrue(pair("a.json", '{"a": {"b": "中文"}}', '{"a": {"c": "English"}}'))

    def test_json_value_translated_ok(self):
        self.assertEqual(pair("a.json", '{"a": {"b": "中文"}}', '{"a": {"b": "English"}}'), [])

    def test_toml_ok_when_values_translated(self):
        self.assertEqual(pair("a.toml", 'name = "x"\ndescription = "中文"\n',
                              'name = "x"\ndescription = "English"\n'), [])

    def test_yaml_key_changed_fails(self):
        self.assertTrue(pair("a.yaml", "# 注释\nmode: auto\nlimit: 3\n", "# note\nmode: auto\nmax: 3\n"))

    def test_py_string_change_ok(self):
        self.assertEqual(pair("a.py", 'def f(x):\n    return f"任务 {x}" if x > 1 else "无"\n',
                              'def f(x):\n    return f"Task {x}" if x > 1 else "none"\n'), [])

    def test_py_alias_list_extended_ok(self):
        src = 'H = {"DESIGN": ["范围", "排除项"]}\n'
        en = 'H = {"DESIGN": ["范围", "Scope", "排除项", "Out of scope"]}\n'
        self.assertEqual(pair("a.py", src, en), [])

    def test_py_list_with_non_string_added_fails(self):
        self.assertTrue(pair("a.py", 'H = ["范围"]\n', 'H = ["Scope", len]\n'))

    def test_py_logic_change_fails(self):
        self.assertTrue(pair("a.py", 'def f(x):\n    return x > 1\n', 'def f(x):\n    return x >= 1\n'))

    def test_py_syntax_error_fails(self):
        self.assertTrue(pair("a.py", 'x = "中"\n', 'x = "en\n'))

    def test_protected_literal_dropped_fails(self):
        errors = pair("a.md", "任务 TASK-04 测试\n", "Task TASK 04 tests\n")
        self.assertTrue(any("TASK-0" in e for e in errors), errors)

    def test_forbidden_literal_introduced_fails(self):
        errors = pair("a.json", '{"d": "按项目实际测试"}', '{"d": "Run E2E tests"}')
        self.assertTrue(any("E2E" in e for e in errors), errors)

    def test_literal_lists_parsed_from_repo(self):
        self.assertIn("SOLO -> leader", forbidden_literals(REPO))
        self.assertIn("TASK-0", protected_literals(REPO))

    def test_sh_syntax_error_fails(self):
        self.assertTrue(pair("a.sh", 'echo "中文"\n', 'echo "English\n'))


if __name__ == "__main__":
    unittest.main()
