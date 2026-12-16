"""The local denylist check, run on throwaway git repositories with invented values."""
import os
import subprocess
import sys
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "tools" / "check_denylist.py"


@pytest.fixture
def repo(tmp_path):
    path = tmp_path / "repo"
    path.mkdir()
    subprocess.run(["git", "init", "-q"], cwd=path, check=True)
    return path


@pytest.fixture
def denylist(tmp_path):
    path = tmp_path / "denylist.txt"
    path.write_text("# comment\n\ninvented-secret\n123.456\n")
    return path


def check(repo, denylist):
    # HOME is a throwaway folder, so the real default list is never read
    env = {k: v for k, v in os.environ.items() if k != "CHRONOSPTM_DENYLIST"} | {"HOME": str(repo.parent / "home")}
    if denylist is not None:
        env["CHRONOSPTM_DENYLIST"] = str(denylist)
    return subprocess.run([sys.executable, SCRIPT], cwd=repo, env=env, capture_output=True, text=True)


def stage(repo, name, text):
    (repo / name).write_text(text)
    subprocess.run(["git", "add", name], cwd=repo, check=True)


def test_clean_file_passes(repo, denylist):
    stage(repo, "a.txt", "nothing here, not even 9123.4567\n")
    assert check(repo, denylist).returncode == 0


@pytest.mark.parametrize("text", ["x = invented-secret\n", "a,123.456,b\n"])
def test_listed_value_fails_without_printing_it(repo, denylist, text):
    stage(repo, "a.txt", "first line\n" + text)
    result = check(repo, denylist)
    assert result.returncode == 1
    assert "a.txt:2" in result.stdout
    assert "invented-secret" not in result.stdout + result.stderr
    assert "123.456" not in result.stdout + result.stderr


def test_checks_the_staged_content_not_the_working_copy(repo, denylist):
    stage(repo, "a.txt", "invented-secret\n")
    (repo / "a.txt").write_text("removed, but not staged\n")
    assert check(repo, denylist).returncode == 1


def test_file_names_are_checked(repo, denylist):
    stage(repo, "invented-secret.txt", "x\n")
    result = check(repo, denylist)
    assert result.returncode == 1
    assert "invented-secret" not in result.stdout + result.stderr


def test_without_a_denylist_it_is_skipped_and_says_so(repo):
    stage(repo, "a.txt", "invented-secret\n")
    result = check(repo, None)
    assert result.returncode == 0
    assert "skipped" in result.stdout


def test_default_location_is_read_without_the_variable(repo):
    default = repo.parent / "home" / ".config" / "pkt" / "denylist.txt"
    default.parent.mkdir(parents=True)
    default.write_text("invented-secret\n")
    stage(repo, "a.txt", "invented-secret\n")
    result = check(repo, None)
    assert result.returncode == 1
    assert "invented-secret" not in result.stdout + result.stderr


def test_the_variable_wins_over_the_default_location(repo, denylist):
    default = repo.parent / "home" / ".config" / "pkt" / "denylist.txt"
    default.parent.mkdir(parents=True)
    default.write_text("only-in-the-default\n")
    stage(repo, "a.txt", "only-in-the-default\n")
    assert check(repo, denylist).returncode == 0


def test_missing_denylist_file_fails(repo, tmp_path):
    assert check(repo, tmp_path / "nowhere.txt").returncode == 2


def test_denylist_inside_the_repository_is_refused(repo):
    (repo / "denylist.txt").write_text("invented-secret\n")
    assert check(repo, repo / "denylist.txt").returncode == 2
