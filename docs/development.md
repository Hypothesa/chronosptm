# Development

```bash
uv venv --python 3.12 && source .venv/bin/activate
uv pip install -e '.[dev]'
pytest
```

Use `pandas<3` until KNOWN_ISSUES C-01 is fixed.

## Tests

`tests/` covers the pure ETL steps without a database (the `backend` imports are stubbed in `tests/conftest.py`).
There are no database, API or frontend tests in CI yet (ROADMAP item 8).

## Full stack

Docker Compose runs PostgreSQL, the API and the frontend; create `.env` first (see README). The Alembic steps are in
the README. This path has not been run for this documentation.

## Conventions

Branches `fix/ feat/ docs/ ci/ data/`; imperative commit messages; Alembic migration for every schema change;
CHANGELOG entry for visible changes. See [CONTRIBUTING](../CONTRIBUTING.md).
