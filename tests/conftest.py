"""Stub the backend imports so the pure ETL steps can be tested without a database."""
import importlib.util
import sys
import types
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture(scope="session")
def etl_module():
    for name in ("backend", "backend.database", "backend.models"):
        sys.modules.setdefault(name, types.ModuleType(name))
    sys.modules["backend.database"].SessionLocal = None
    sys.modules["backend"].models = sys.modules["backend.models"]
    spec = importlib.util.spec_from_file_location("etl_processor_under_test", ROOT / "data_pipeline" / "etl_processor.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod
