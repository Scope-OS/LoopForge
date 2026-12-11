#!/usr/bin/env python3
"""English translation overlay tooling. See i18n/README.md."""
import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import json  # noqa: E402

from i18n.i18nlib import build, manifest, scope, verify  # noqa: E402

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


def cmd_status(args) -> int:
    report = manifest.status(args.repo)
    if args.json:
        print(json.dumps({
            "ok": report.ok, "missing": report.missing, "stale": report.stale,
            "renamed": report.renamed, "orphaned": report.orphaned, "notes": report.notes,
        }, ensure_ascii=False, indent=2))
        return report.exit_code
    for label, items in (("missing", report.missing), ("stale", report.stale),
                         ("orphaned", report.orphaned)):
        for path in items:
            print(f"{label}\t{report.kinds.get(path, '')}\t{path}")
    for old, new in report.renamed:
        print(f"renamed\t{report.kinds.get(new, '')}\t{old} -> {new}")
    for path, note in report.notes:
        print(f"note\t{path}\t{note}")
    print(f"{len(report.ok)} ok, {len(report.missing)} missing, {len(report.stale)} stale, "
          f"{len(report.renamed)} renamed, {len(report.orphaned)} orphaned")
    return report.exit_code


def cmd_record(args) -> int:
    try:
        if args.forget:
            manifest.forget(args.repo, args.paths)
            print(f"forgot {len(args.paths)} entr{'y' if len(args.paths) == 1 else 'ies'}")
            return 0
        if args.depends_on:
            if len(args.paths) != 1:
                raise manifest.ManifestError("--depends-on takes exactly one path")
            manifest.record_depends(args.repo, args.paths[0], args.depends_on)
            recorded = args.paths
        elif args.new:
            recorded = manifest.record_new(args.repo)
        else:
            manifest.record(args.repo, args.paths)
            recorded = args.paths
    except manifest.ManifestError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    print(f"recorded {len(recorded)} file(s)")
    return 0


def cmd_diff(args) -> int:
    try:
        sys.stdout.write(manifest.diff(args.repo, args.path))
    except manifest.ManifestError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    return 0


def cmd_build(args) -> int:
    try:
        result = build.build(args.repo, args.out, allow_stale=args.allow_stale)
    except build.BuildError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    print(f"built {result.out} (version {result.version}, {len(result.overlaid)} translated files)")
    for path in result.skipped:
        print(f"skipped (not in package): {path}")
    wrapper = Path(__file__).resolve().parent / "devflow-en"
    print("install, for example:")
    print(f"  {wrapper} {result.out} install claude --project-root /path/to/project")
    print(f"  {wrapper} {result.out} install pi --edition portable --project-root /path/to/project")
    return 0


def cmd_verify(args) -> int:
    errors = verify.verify_all(args.repo)
    for error in errors:
        print(error)
    print(f"{len(errors)} problem(s)")
    return 1 if errors else 0


def parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="i18n.py", description=__doc__)
    p.add_argument("--repo", type=Path, default=DEFAULT_REPO)
    sub = p.add_subparsers(dest="command", required=True)
    s = sub.add_parser("scan", help="list files in translation scope")
    s.add_argument("--kind", choices=("asset", "doc"))
    s.set_defaults(func=cmd_scan)
    s = sub.add_parser("status", help="report missing/stale/renamed/orphaned translations")
    s.add_argument("--json", action="store_true")
    s.set_defaults(func=cmd_status)
    s = sub.add_parser("record", help="mark translations as current with their source")
    s.add_argument("paths", nargs="*")
    s.add_argument("--new", action="store_true", help="record only translations with no entry yet")
    s.add_argument("--forget", action="store_true",
                   help="drop the entries for PATHS (source deleted or no longer in scope)")
    s.add_argument("--depends-on", nargs="+", metavar="DEP",
                   help="record PATH (e.g. i18n/ROLES.md) as derived from these sources")
    s.set_defaults(func=cmd_record)
    s = sub.add_parser("diff", help="show how a source changed since it was translated")
    s.add_argument("path")
    s.set_defaults(func=cmd_diff)
    s = sub.add_parser("build", help="build an English copy of the local/ workflow package")
    s.add_argument("--out", type=Path, required=True)
    s.add_argument("--allow-stale", action="store_true")
    s.set_defaults(func=cmd_build)
    s = sub.add_parser("verify", help="check translations keep the source's structure")
    s.set_defaults(func=cmd_verify)
    return p


def main(argv=None) -> int:
    args = parser().parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
