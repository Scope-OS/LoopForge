"""End to end: build the English package and run the workflow scripts on fixtures.

Slow (builds the package); runs only with I18N_E2E=1.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from i18n.i18nlib import build
from i18n.i18nlib.scope import has_cjk
from i18n.tests.helpers import REPO

FIXTURES = REPO / "i18n/fixtures"
ARTIFACTS = {
    "requirement-report.md": "01-requirement/requirement-report.md",
    "tech-design.md": "02-design/tech-design.md",
    "execution-plan.md": "02-design/execution-plan.md",
}
PROMPT_DRIVER = """
import json, sys
sys.path.insert(0, sys.argv[1])
from build_stage_prompt import build_prompt
state = json.loads(open(sys.argv[2], encoding="utf-8").read())
print(build_prompt(state, sys.argv[3], "", []))
"""


@unittest.skipUnless(os.environ.get("I18N_E2E") == "1", "set I18N_E2E=1 to run")
class EndToEndTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = Path(tempfile.mkdtemp(prefix="i18n-e2e-"))
        cls.out = cls.tmp / "build"
        build.build(REPO, cls.out, allow_stale=True)
        cls.scripts = cls.out / "skills/devflow/scripts"

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def project(self, lang):
        root = Path(tempfile.mkdtemp(prefix=f"proj-{lang}-", dir=self.tmp))
        artifacts = root / "artifacts/demo"
        for name, rel in ARTIFACTS.items():
            target = artifacts / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(FIXTURES / lang / name, target)
        return root, artifacts

    def run_script(self, name, *args):
        return subprocess.run([sys.executable, str(self.scripts / name), *args],
                              capture_output=True, text=True)

    def prompt(self, root, artifacts, stage, upstream):
        state = {
            "project_root": str(root),
            "artifacts_dir": str(artifacts),
            "requires_design_artifacts": False,
            "route": ["REQUIREMENT", "DESIGN", "IMPLEMENT"],
            "stages": {
                "REQUIREMENT": {"artifacts": ["01-requirement/requirement-report.md"]},
                "DESIGN": {"artifacts": ["02-design/tech-design.md", "02-design/execution-plan.md"]},
                stage: {"prepared_at": "now", "artifacts": []},
            },
        }
        state["stages"][stage]["artifacts"] = []
        state_file = root / "state.json"
        state_file.write_text(json.dumps(state), encoding="utf-8")
        proc = subprocess.run([sys.executable, "-c", PROMPT_DRIVER, str(self.scripts),
                               str(state_file), stage], capture_output=True, text=True)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        return proc.stdout

    def check_language(self, lang):
        root, artifacts = self.project(lang)
        plan = self.run_script("validate_plan.py", str(artifacts / ARTIFACTS["execution-plan.md"]),
                               "--require-pending")
        self.assertEqual(plan.returncode, 0, plan.stdout + plan.stderr)
        arts = self.run_script("validate_artifacts.py", str(artifacts),
                               "--path", ARTIFACTS["requirement-report.md"],
                               "--path", ARTIFACTS["tech-design.md"])
        self.assertEqual(arts.returncode, 0, arts.stdout + arts.stderr)
        design = self.prompt(root, artifacts, "DESIGN", None)
        self.assertIn("FIXTURE-ACCEPTANCE", design)
        implement = self.prompt(root, artifacts, "IMPLEMENT", None)
        self.assertIn("FIXTURE-APPROACH", implement)
        return design, implement

    def test_english_artifacts_validate_and_hand_off(self):
        design, implement = self.check_language("en")
        for name, prompt in (("DESIGN", design), ("IMPLEMENT", implement)):
            cjk_lines = [line for line in prompt.splitlines() if has_cjk(line)]
            self.assertEqual(cjk_lines, [], f"{name} prompt still contains Chinese")

    def test_chinese_artifacts_still_validate_and_hand_off(self):
        self.check_language("zh")


if __name__ == "__main__":
    unittest.main()
