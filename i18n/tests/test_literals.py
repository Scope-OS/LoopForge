"""Translated prompt literals that other code recognizes must still be recognized."""
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
import unittest

from i18n.tests.helpers import REPO

EN = REPO / "i18n/en/local"
SCRIPTS_REL = ".codebuddy/skills/agent-observability/scripts"
STANDBY_SOURCES = [
    EN / ".codebuddy/runtime/start-workflow.md",
    EN / ".codebuddy/commands/start-devflow.md",
]
SPAWN_PROMPT = re.compile(r'prompt="([^"\\]+)\\n\\n" \+ GLOBAL_RULES')


CHECK = """
import json, sys
sys.path.insert(0, sys.argv[1])
from core.agent_identity import _is_standby_message
print(json.dumps([_is_standby_message(None, p) for p in json.loads(sys.argv[2])]))
"""


def standby_flags(prompts):
    """Run the English detector: upstream package with the translated files on top."""
    with tempfile.TemporaryDirectory() as tmp:
        scripts = Path(tmp) / "scripts"
        shutil.copytree(REPO / "local" / SCRIPTS_REL, scripts,
                        ignore=shutil.ignore_patterns("__pycache__"))
        shutil.copytree(EN / SCRIPTS_REL, scripts, dirs_exist_ok=True)
        proc = subprocess.run([sys.executable, "-c", CHECK, str(scripts), json.dumps(prompts)],
                              capture_output=True, text=True, check=True)
    return json.loads(proc.stdout)


class LiteralTest(unittest.TestCase):
    def test_standby_spawn_prompts_are_recognized_as_standby(self):
        prompts = [p for path in STANDBY_SOURCES if path.is_file()
                   for p in SPAWN_PROMPT.findall(path.read_text(encoding="utf-8"))]
        self.assertTrue(prompts, "no standby spawn prompts found")
        for prompt, flag in zip(prompts, standby_flags(prompts)):
            self.assertTrue(flag, prompt)


if __name__ == "__main__":
    unittest.main()
