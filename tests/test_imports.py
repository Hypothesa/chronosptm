"""Every module must import from the repository root, each in a fresh interpreter so that no test ordering, stub or
earlier import can hide a broken import (KNOWN_ISSUES C-02, C-03, C-04)."""
import os
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
MODULES = sorted(
    ".".join(path.relative_to(ROOT).with_suffix("").parts).removesuffix(".__init__")
    for package in ("backend", "data_pipeline")
    for path in (ROOT / package).glob("*.py")
)


def run_python(*args, database_url="sqlite://"):
    env = {**os.environ, "DATABASE_URL": database_url, "PYTHONPATH": str(ROOT)}
    return subprocess.run([sys.executable, *args], cwd=ROOT, env=env, capture_output=True, text=True)


@pytest.mark.parametrize("module", MODULES)
def test_module_imports(module):
    result = run_python("-c", f"import {module}")
    assert result.returncode == 0, result.stderr


def test_api_and_ingest_share_one_set_of_models():
    result = run_python("-c", (
        "import sys, backend.main, data_pipeline.ingest as ingest\n"
        "assert ingest.Study is backend.main.Study\n"
        "assert not {'database', 'models'} & set(sys.modules)\n"
    ))
    assert result.returncode == 0, result.stderr


def test_alembic_upgrades_and_downgrades(tmp_path):
    url = f"sqlite:///{tmp_path / 'alembic.db'}"
    for command in (["upgrade", "head"], ["downgrade", "base"]):
        result = run_python("-m", "alembic", "-c", "backend/alembic.ini", *command, database_url=url)
        assert result.returncode == 0, result.stderr
