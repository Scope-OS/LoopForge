"""Test helpers: throwaway git repositories."""
import subprocess
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]


def git(repo: Path, *args: str) -> str:
    return subprocess.run(
        ["git", "-C", str(repo), *args], check=True, capture_output=True, text=True
    ).stdout


def write(repo: Path, files: dict) -> None:
    for rel, content in files.items():
        path = repo / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        if isinstance(content, bytes):
            path.write_bytes(content)
        else:
            path.write_text(content, encoding="utf-8")


def commit(repo: Path, message: str = "change") -> None:
    git(repo, "add", "-A")
    git(repo, "commit", "-q", "-m", message)


def make_repo(files: dict, symlinks: dict = None) -> Path:
    repo = Path(tempfile.mkdtemp(prefix="i18n-test-"))
    git(repo, "init", "-q")
    git(repo, "config", "user.email", "test@example.invalid")
    git(repo, "config", "user.name", "test")
    git(repo, "config", "commit.gpgsign", "false")
    write(repo, files)
    for link, target in (symlinks or {}).items():
        path = repo / link
        path.parent.mkdir(parents=True, exist_ok=True)
        path.symlink_to(target)
    commit(repo, "init")
    return repo
