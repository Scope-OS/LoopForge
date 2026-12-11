import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from i18n.i18nlib import build, manifest
from i18n.tests.helpers import REPO, commit, make_repo, write

SCOPE = (REPO / "i18n/scope.json").read_text(encoding="utf-8")
GENERATOR = '''import pathlib, sys
ROOT = pathlib.Path(__file__).resolve().parents[1]
TITLE = "生成"
src = (ROOT / ".codebuddy/x.md").read_text(encoding="utf-8")
out = ROOT / ".claude/generated.md"
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text("generated from: " + src, encoding="utf-8")
'''


def fixture_repo():
    repo = make_repo({
        "i18n/scope.json": SCOPE,
        "i18n/manifest.json": '{"version": 1, "entries": {}}\n',
        "local/.codebuddy/x.md": "# 中文指令\n",
        "local/.codebuddy/target/y.md": "plain\n",
        "local/scripts/build-classic-hosts.py": GENERATOR,
        "local/src/devflow_cli/__init__.py": '__version__ = "0.2.3"\n',
        "local/package.json": '{\n  "name": "x",\n  "version": "0.2.3"\n}\n',
        "docs/a.md": "# 中文文档\n",
    }, symlinks={"local/.agents/skills/link": "../../.codebuddy/target"})
    write(repo, {"i18n/en/local/.codebuddy/x.md": "# English instructions\n",
                 "i18n/en/local/scripts/build-classic-hosts.py": GENERATOR.replace("生成", "Generated"),
                 "i18n/en/docs/a.md": "# English doc\n"})
    commit(repo)
    manifest.record(repo, ["local/.codebuddy/x.md", "local/scripts/build-classic-hosts.py", "docs/a.md"])
    commit(repo)
    return repo


def out_dir():
    return Path(tempfile.mkdtemp(prefix="i18n-out-")) / "build"


class BuildTest(unittest.TestCase):
    def test_overlay_applied_and_regenerated(self):
        repo, out = fixture_repo(), out_dir()
        build.build(repo, out)
        self.assertEqual((out / ".codebuddy/x.md").read_text(), "# English instructions\n")
        self.assertIn("English instructions", (out / ".claude/generated.md").read_text())

    def test_version_suffixed(self):
        repo, out = fixture_repo(), out_dir()
        result = build.build(repo, out)
        self.assertEqual(result.version, "0.2.3+en")
        self.assertIn('__version__ = "0.2.3+en"', (out / "src/devflow_cli/__init__.py").read_text())
        self.assertIn('"version": "0.2.3+en"', (out / "package.json").read_text())

    def test_untracked_not_copied(self):
        repo, out = fixture_repo(), out_dir()
        (repo / "local/junk.pyc").write_bytes(b"x")
        build.build(repo, out)
        self.assertFalse((out / "junk.pyc").exists())

    def test_symlink_preserved(self):
        repo, out = fixture_repo(), out_dir()
        build.build(repo, out)
        self.assertTrue(os.path.islink(out / ".agents/skills/link"))

    def test_refuses_foreign_dir(self):
        repo, out = fixture_repo(), out_dir()
        out.mkdir(parents=True)
        (out / "precious.txt").write_text("keep")
        with self.assertRaises(build.BuildError):
            build.build(repo, out)
        self.assertTrue((out / "precious.txt").exists())

    def test_rebuild_removes_deleted_upstream_file(self):
        repo, out = fixture_repo(), out_dir()
        build.build(repo, out)
        (repo / "local/.codebuddy/target/y.md").unlink()
        commit(repo)
        build.build(repo, out)
        self.assertFalse((out / ".codebuddy/target/y.md").exists())

    def test_stale_asset_blocks_unless_allowed(self):
        repo, out = fixture_repo(), out_dir()
        write(repo, {"local/.codebuddy/x.md": "# 中文指令 改\n"})
        commit(repo)
        with self.assertRaises(build.BuildError):
            build.build(repo, out)
        build.build(repo, out, allow_stale=True)
        self.assertTrue((out / ".i18n-build").exists())

    def test_stale_doc_does_not_block(self):
        repo, out = fixture_repo(), out_dir()
        write(repo, {"docs/a.md": "# 中文文档 改\n"})
        commit(repo)
        build.build(repo, out)
        self.assertTrue((out / ".i18n-build").exists())

    def test_overlay_skips_files_missing_from_build(self):
        repo, out = fixture_repo(), out_dir()
        write(repo, {"i18n/en/local/.codebuddy/gone.md": "orphan\n"})
        result = build.build(repo, out, allow_stale=True)
        self.assertFalse((out / ".codebuddy/gone.md").exists())
        self.assertIn("local/.codebuddy/gone.md", result.skipped)

    def test_out_of_scope_asset_translation_blocks_and_is_not_installed(self):
        # Upstream rewrites the source without Chinese: it leaves scope, the old
        # English must not be installed over the new upstream file.
        repo, out = fixture_repo(), out_dir()
        write(repo, {"local/.codebuddy/x.md": "# upstream now ships English\n"})
        commit(repo)
        with self.assertRaises(build.BuildError):
            build.build(repo, out)
        result = build.build(repo, out, allow_stale=True)
        self.assertEqual((out / ".codebuddy/x.md").read_text(), "# upstream now ships English\n")
        self.assertIn("local/.codebuddy/x.md", result.skipped)

    def test_failed_build_keeps_previous_build(self):
        repo, out = fixture_repo(), out_dir()
        build.build(repo, out)
        write(repo, {"i18n/en/local/scripts/build-classic-hosts.py": "raise SystemExit(3)\n"})
        with self.assertRaises(build.BuildError):
            build.build(repo, out, allow_stale=True)
        self.assertTrue((out / ".i18n-build").is_file())
        self.assertIn("English instructions", (out / ".claude/generated.md").read_text())
        write(repo, {"i18n/en/local/scripts/build-classic-hosts.py": GENERATOR})
        build.build(repo, out, allow_stale=True)

    def test_devflow_en_refuses_missing_build(self):
        missing = out_dir()
        proc = subprocess.run([str(REPO / "i18n/devflow-en"), str(missing), "--help"],
                              capture_output=True, text=True)
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn(".i18n-build", proc.stderr)


if __name__ == "__main__":
    unittest.main()
