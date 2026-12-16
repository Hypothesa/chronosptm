#!/usr/bin/env python3
"""Fail if a staged file contains a value from a private denylist. Standard library only.

Runs as a local pre-commit hook, never in CI. The list lives outside the repository, in ~/.config/pkt/denylist.txt or
where the environment variable CHRONOSPTM_DENYLIST points. One value per line, `#` starts a comment line. Values are
never printed."""
import os
import re
import subprocess
import sys
from pathlib import Path

VARIABLE = "CHRONOSPTM_DENYLIST"
DEFAULT = "~/.config/pkt/denylist.txt"


def git(*args: str) -> bytes:
    return subprocess.run(["git", *args], check=True, capture_output=True).stdout


def pattern(value: str) -> re.Pattern[bytes]:
    """The value on its own: 12.3 must not match inside 112.34."""
    return re.compile(rb"(?<![\w.])" + re.escape(value.encode()) + rb"(?![\w]|\.\d)")


def main() -> int:
    location = os.environ.get(VARIABLE)
    if not location and not Path(DEFAULT).expanduser().is_file():
        print(f"denylist: skipped, no {DEFAULT} and {VARIABLE} is not set")
        return 0
    path = Path(location or DEFAULT).expanduser().resolve()
    if path.is_relative_to(Path(git("rev-parse", "--show-toplevel").decode().strip()).resolve()):
        print("denylist: the list must be outside the repository")
        return 2
    if not path.is_file():
        print(f"denylist: {VARIABLE} does not point to a file")
        return 2
    values = [line.strip() for line in path.read_text().splitlines() if line.strip() and not line.startswith("#")]
    rules = [pattern(value) for value in values]

    found = []
    staged = [n for n in git("diff", "--cached", "--name-only", "--diff-filter=ACMRT", "-z").decode().split("\0") if n]
    for number, name in enumerate(staged, 1):
        if any(rule.search(name.encode()) for rule in rules):
            found.append(f"the name of staged file number {number}")
            continue
        for line_number, line in enumerate(git("show", f":{name}").splitlines(), 1):
            if any(rule.search(line) for rule in rules):
                found.append(f"{name}:{line_number}")
    if found:
        print("\n".join(["denylist: listed values in", *("- " + f for f in found)]))
        return 1
    print(f"denylist: {len(staged)} staged files, {len(values)} values, none found")
    return 0


if __name__ == "__main__":
    sys.exit(main())
