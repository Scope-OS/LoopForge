#!/usr/bin/env python3
"""English translation overlay tooling. See i18n/README.md."""
import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from i18n.i18nlib import scope  # noqa: E402

DEFAULT_REPO = Path(__file__).resolve().parents[1]


def cmd_scan(args) -> int:
    items = scope.resolve(args.repo, scope.load_scope(args.repo))
    if args.kind:
        items = [i for i in items if i.kind == args.kind]
    for item in items:
        print(f"{item.kind}\t{item.path}")
    assets = sum(1 for i in items if i.kind == "asset")
    print(f"{assets} assets, {len(items) - assets} docs")
    return 0


def parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="i18n.py", description=__doc__)
    p.add_argument("--repo", type=Path, default=DEFAULT_REPO)
    sub = p.add_subparsers(dest="command", required=True)
    s = sub.add_parser("scan", help="list files in translation scope")
    s.add_argument("--kind", choices=("asset", "doc"))
    s.set_defaults(func=cmd_scan)
    return p


def main(argv=None) -> int:
    args = parser().parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
