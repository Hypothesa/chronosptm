"""Alembic migrations on an empty database and on one whose tables the API created at startup (KNOWN_ISSUES C-17).

Every test runs on SQLite. To run them on PostgreSQL as well, set ``TEST_POSTGRES_URL`` to a throwaway server whose
user may create databases; each test creates and drops its own database there. All values are synthetic."""
import os
import shutil
import subprocess
import sys
import uuid
from pathlib import Path

import pytest
import sqlalchemy as sa

ROOT = Path(__file__).resolve().parents[1]
TABLES = {"studies", "timepoints", "ptm_targets", "observations"}
BASELINE = "52b5b9f92e83"
LOG2FC = 0.1 + 0.2  # not exactly representable: any rounding on the way would show

LATER_MIGRATION = '''
from alembic import op
import sqlalchemy as sa
revision = "later"
down_revision = "{down_revision}"
branch_labels = depends_on = None
def upgrade():
    {upgrade}
def downgrade():
    pass
'''


@pytest.fixture(params=["sqlite", "postgresql"])
def url(request, tmp_path):
    if request.param == "sqlite":
        yield f"sqlite:///{tmp_path / 'migrations.db'}"
        return
    server = os.environ.get("TEST_POSTGRES_URL")
    if not server:
        pytest.skip("TEST_POSTGRES_URL is not set")
    name = f"chronosptm_test_{uuid.uuid4().hex}"
    admin = sa.create_engine(server, isolation_level="AUTOCOMMIT", poolclass=sa.NullPool)
    with admin.connect() as connection:
        connection.execute(sa.text(f"CREATE DATABASE {name}"))
    try:
        yield sa.make_url(server).set(database=name).render_as_string(hide_password=False)
    finally:
        with admin.connect() as connection:
            connection.execute(sa.text(f"DROP DATABASE {name}"))


@pytest.fixture
def project(tmp_path):
    """A copy of the Alembic folder, so that a test can add a later migration."""
    shutil.copytree(ROOT / "backend" / "migrations", tmp_path / "backend" / "migrations",
                    ignore=shutil.ignore_patterns("__pycache__"))
    shutil.copy(ROOT / "backend" / "alembic.ini", tmp_path / "backend")
    return tmp_path


def run(url, *args, cwd=ROOT):
    env = {**os.environ, "DATABASE_URL": url, "PYTHONPATH": str(ROOT)}
    return subprocess.run([sys.executable, *args], cwd=cwd, env=env, capture_output=True, text=True)


def alembic(url, *args, cwd=ROOT):
    result = run(url, "-m", "alembic", "-c", "backend/alembic.ini", *args, cwd=cwd)
    assert result.returncode == 0, result.stdout + result.stderr


def add_migration(project, upgrade):
    path = project / "backend" / "migrations" / "versions" / "later.py"
    path.write_text(LATER_MIGRATION.format(down_revision=BASELINE, upgrade=upgrade))


def execute(url, *statements):
    engine = sa.create_engine(url, poolclass=sa.NullPool)
    with engine.begin() as connection:
        for statement in statements:
            result = connection.execute(sa.text(statement))
        return result.fetchall() if result.returns_rows else None


def tables(url):
    return set(sa.inspect(sa.create_engine(url, poolclass=sa.NullPool)).get_table_names())


def start_api_once(url):
    """The old startup path: importing the API creates the tables with ``create_all``."""
    result = run(url, "-c", "import backend.main")
    assert result.returncode == 0, result.stderr


def add_observation(url):
    execute(
        url,
        "INSERT INTO studies (id, name, disease_doid) VALUES (1, 'Synthetic', 'DOID:0000000')",
        "INSERT INTO timepoints (id, study_id, time_value, time_unit) VALUES (1, 1, 0.25, 'hours')",
        "INSERT INTO ptm_targets (id, uniprot_id, gene_name, modification_type, residue) "
        "VALUES (1, 'SYN001', 'GENEA', 'Phosphorylation', 'S10')",
        f"INSERT INTO observations (ptm_target_id, timepoint_id, log2fc, is_imputed) VALUES (1, 1, {LOG2FC!r}, false)",
    )


def observations(url):
    return [tuple(row) for row in execute(url, "SELECT log2fc, is_imputed FROM observations")]


def test_upgrade_creates_the_full_schema_on_an_empty_database(url):
    alembic(url, "upgrade", "head")
    assert tables(url) == TABLES | {"alembic_version"}
    alembic(url, "check")  # fails if the migrated schema differs from the models


def test_downgrade_removes_the_schema_and_upgrade_restores_it(url):
    alembic(url, "upgrade", "head")
    assert TABLES <= tables(url)
    alembic(url, "downgrade", "base")
    assert tables(url) == {"alembic_version"}
    alembic(url, "upgrade", "head")
    assert TABLES <= tables(url)


def test_upgrade_without_stamp_stops_on_a_startup_database(url):
    start_api_once(url)
    add_observation(url)
    result = run(url, "-m", "alembic", "-c", "backend/alembic.ini", "upgrade", "head")
    assert result.returncode != 0
    assert "already exists" in result.stderr
    assert observations(url) == [(LOG2FC, False)]


def test_startup_database_can_be_stamped_and_takes_a_later_noop_migration(url, project):
    start_api_once(url)
    add_observation(url)
    alembic(url, "stamp", "head")
    alembic(url, "check")
    add_migration(project, upgrade="pass")
    alembic(url, "upgrade", "head", cwd=project)
    assert [tuple(r) for r in execute(url, "SELECT version_num FROM alembic_version")] == [("later",)]
    assert observations(url) == [(LOG2FC, False)]


def test_stamped_database_takes_a_migration_that_alters_studies(url, project):
    start_api_once(url)
    add_observation(url)
    alembic(url, "stamp", "head")
    add_migration(project, upgrade='op.add_column("studies", sa.Column("note", sa.String(), nullable=True))')
    alembic(url, "upgrade", "head", cwd=project)
    assert [tuple(r) for r in execute(url, "SELECT id, name, note FROM studies")] == [(1, "Synthetic", None)]
    assert observations(url) == [(LOG2FC, False)]


def test_empty_database_takes_a_migration_that_alters_studies(url, project):
    add_migration(project, upgrade='op.add_column("studies", sa.Column("note", sa.String(), nullable=True))')
    alembic(url, "upgrade", "head", cwd=project)
    assert "note" in {c["name"] for c in sa.inspect(sa.create_engine(url, poolclass=sa.NullPool)).get_columns("studies")}


def test_check_reveals_a_startup_database_older_than_author_year(url):
    """``create_all`` never alters a table, so a database from before ``author_year`` was added still lacks it."""
    start_api_once(url)
    add_observation(url)
    execute(url, "ALTER TABLE studies DROP COLUMN author_year")
    alembic(url, "stamp", "head")
    result = run(url, "-m", "alembic", "-c", "backend/alembic.ini", "check")
    assert result.returncode != 0
    assert "author_year" in result.stdout + result.stderr
    execute(url, "ALTER TABLE studies ADD COLUMN author_year VARCHAR(64)")  # the documented repair
    alembic(url, "check")
    assert observations(url) == [(LOG2FC, False)]
