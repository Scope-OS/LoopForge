import json
import shutil
import unittest
from pathlib import Path

from i18n.i18nlib import manifest
from i18n.tests.helpers import REPO, commit, git, make_repo, write

SCOPE = (REPO / "i18n/scope.json").read_text(encoding="utf-8")


def new_repo(files):
    base = {"i18n/scope.json": SCOPE, "i18n/manifest.json": '{"version": 1, "entries": {}}\n'}
    base.update(files)
    return make_repo(base)


def translate(repo, path, text="English\n"):
    write(repo, {f"i18n/en/{path}": text})


class ManifestTest(unittest.TestCase):
    def test_missing_when_no_translation(self):
        repo = new_repo({"docs/a.md": "# 设计文档\n"})
        self.assertEqual(manifest.status(repo).missing, ["docs/a.md"])

    def test_ok_after_record(self):
        repo = new_repo({"docs/a.md": "# 设计文档\n"})
        translate(repo, "docs/a.md")
        manifest.record(repo, ["docs/a.md"])
        report = manifest.status(repo)
        self.assertEqual(report.ok, ["docs/a.md"])
        self.assertEqual(report.exit_code, 0)

    def test_stale_after_source_commit(self):
        repo = new_repo({"docs/a.md": "# 设计文档\n"})
        translate(repo, "docs/a.md")
        manifest.record(repo, ["docs/a.md"])
        write(repo, {"docs/a.md": "# 设计文档\n新增一行\n"})
        commit(repo)
        report = manifest.status(repo)
        self.assertEqual(report.stale, ["docs/a.md"])
        self.assertEqual(report.exit_code, 1)

    def test_record_rejects_uncommitted_source(self):
        repo = new_repo({"docs/a.md": "# 设计文档\n"})
        translate(repo, "docs/a.md")
        write(repo, {"docs/a.md": "# 设计文档 改\n"})
        with self.assertRaises(manifest.ManifestError):
            manifest.record(repo, ["docs/a.md"])

    def test_record_rejects_missing_translation(self):
        repo = new_repo({"docs/a.md": "# 设计文档\n"})
        with self.assertRaises(manifest.ManifestError):
            manifest.record(repo, ["docs/a.md"])

    def test_renamed_detected(self):
        repo = new_repo({"docs/a.md": "# 设计文档\n内容很长的一段文字，用于重命名检测。\n"})
        translate(repo, "docs/a.md")
        manifest.record(repo, ["docs/a.md"])
        commit(repo)
        git(repo, "mv", "docs/a.md", "docs/b.md")
        commit(repo)
        report = manifest.status(repo)
        self.assertEqual(report.renamed, [("docs/a.md", "docs/b.md")])
        self.assertEqual(report.missing, [])
        self.assertEqual(report.orphaned, [])

    def test_orphaned_when_source_deleted(self):
        repo = new_repo({"docs/a.md": "# 设计文档\n", "docs/keep.md": "x"})
        translate(repo, "docs/a.md")
        manifest.record(repo, ["docs/a.md"])
        commit(repo)
        git(repo, "rm", "-q", "docs/a.md")
        commit(repo)
        self.assertEqual(manifest.status(repo).orphaned, ["docs/a.md"])

    def test_record_new_skips_existing_entries(self):
        repo = new_repo({"docs/a.md": "# 设计文档\n", "docs/b.md": "# 另一个文档\n"})
        translate(repo, "docs/a.md")
        manifest.record(repo, ["docs/a.md"])
        write(repo, {"docs/a.md": "# 设计文档 改\n"})
        commit(repo)
        translate(repo, "docs/b.md")
        self.assertEqual(manifest.record_new(repo), ["docs/b.md"])
        report = manifest.status(repo)
        self.assertEqual(report.stale, ["docs/a.md"])
        self.assertIn("docs/b.md", report.ok)

    def test_roles_depends_on_stale(self):
        repo = new_repo({"local/skills/devflow/agents/manifest.json": '{"r": "角色"}\n'})
        translate(repo, "local/skills/devflow/agents/manifest.json", '{"r": "role"}\n')
        manifest.record(repo, ["local/skills/devflow/agents/manifest.json"])
        write(repo, {"i18n/ROLES.md": "# Roles\n"})
        commit(repo)
        manifest.record_depends(repo, "i18n/ROLES.md", ["local/skills/devflow/agents/manifest.json"])
        self.assertEqual(manifest.status(repo).stale, [])
        write(repo, {"local/skills/devflow/agents/manifest.json": '{"r": "角色名"}\n'})
        commit(repo)
        self.assertIn("i18n/ROLES.md", manifest.status(repo).stale)

    def test_notes_do_not_affect_exit_code(self):
        repo = new_repo({"docs/a.md": "# 设计文档\n"})
        translate(repo, "docs/a.md")
        manifest.record(repo, ["docs/a.md"])
        data = manifest.load(repo)
        data["entries"]["docs/a.md"]["note"] = "matches Chinese literal"
        manifest.save(repo, data)
        report = manifest.status(repo)
        self.assertEqual(report.notes, [("docs/a.md", "matches Chinese literal")])
        self.assertEqual(report.exit_code, 0)

    def test_orphan_kind_classified_by_path(self):
        repo = new_repo({"local/skills/a.md": "# 中文\n", "local/skills/keep.md": "x"})
        translate(repo, "local/skills/a.md")
        manifest.record(repo, ["local/skills/a.md"])
        write(repo, {"local/skills/a.md": "# English now\n"})
        commit(repo)
        report = manifest.status(repo)
        self.assertEqual(report.orphaned, ["local/skills/a.md"])
        self.assertEqual(report.kinds["local/skills/a.md"], "asset")

    def test_forget_clears_orphan(self):
        repo = new_repo({"docs/a.md": "# 设计文档\n", "docs/keep.md": "x"})
        translate(repo, "docs/a.md")
        manifest.record(repo, ["docs/a.md"])
        commit(repo)
        git(repo, "rm", "-q", "docs/a.md")
        commit(repo)
        manifest.forget(repo, ["docs/a.md"])
        self.assertEqual(manifest.status(repo).orphaned, [])

    def test_record_new_path_drops_renamed_old_entry(self):
        repo = new_repo({"docs/a.md": "# 设计文档\n内容很长的一段文字，用于重命名检测。\n"})
        translate(repo, "docs/a.md")
        manifest.record(repo, ["docs/a.md"])
        commit(repo)
        git(repo, "mv", "docs/a.md", "docs/b.md")
        git(repo, "mv", "i18n/en/docs/a.md", "i18n/en/docs/b.md")
        commit(repo)
        manifest.record(repo, ["docs/b.md"])
        report = manifest.status(repo)
        self.assertEqual((report.renamed, report.orphaned, report.missing), ([], [], []))
        self.assertIn("docs/b.md", report.ok)

    def test_diff_shows_source_change(self):
        repo = new_repo({"docs/a.md": "# 设计文档\n"})
        translate(repo, "docs/a.md")
        manifest.record(repo, ["docs/a.md"])
        write(repo, {"docs/a.md": "# 设计文档\n新增一行\n"})
        commit(repo)
        self.assertIn("+新增一行", manifest.diff(repo, "docs/a.md"))


if __name__ == "__main__":
    unittest.main()
