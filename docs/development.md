# Development

```bash
uv venv --python 3.12 && source .venv/bin/activate
uv pip install -e '.[dev]'
pytest
```

pandas 2.1 or later is supported, including pandas 3; CI runs both major versions.

## Tests

`tests/` covers the pure ETL steps, the import of every module, Alembic upgrade/downgrade, and a synthetic study pack
taken through the ETL to `/visualize` and `/export`. They run on a temporary SQLite file: `tests/conftest.py` sets
`DATABASE_URL` itself. There are no PostgreSQL or frontend tests in CI yet (ROADMAP item 8).

## Full stack

Docker Compose runs PostgreSQL, the API and the frontend; create `.env` first (see README). The Alembic steps are in
the README. The database and backend services have been run this
way with a synthetic study; the frontend has not.

## Conventions

Branches `fix/ feat/ docs/ ci/ data/`; imperative commit messages; Alembic migration for every schema change;
CHANGELOG entry for visible changes. See [CONTRIBUTING](../CONTRIBUTING.md).
