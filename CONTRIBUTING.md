# Contributing to ChronosPTM

Thank you for your interest in contributing. ChronosPTM is research software: a curated database of time-resolved
post-translational-modification (PTM) series, an ETL engine that normalises them, and an API. This guide covers
setup, the change process, and what is expected of both code and data contributions.

---

## Getting started

```bash
git clone https://github.com/bibymaths/chronosptm.git
cd chronosptm
uv venv --python 3.12 && source .venv/bin/activate     # Python 3.11+ is required
uv pip install -e '.[dev]'
pytest
```

The unit tests need no database. The full stack (PostgreSQL, API, frontend) runs under Docker Compose; see the
[README](README.md) and [docs/development.md](docs/development.md).

> **pandas:** version 2.1 or later, including 3; CI runs the suite on both major versions.

## Private values (maintainer)

Values that must never be committed go into a file outside the repository, one per line. A pre-commit hook refuses
staged files that contain one of them. Without the variable the hook says it was skipped.

```bash
export CHRONOSPTM_DENYLIST=/path/outside/the/repo/denylist.txt
uvx pre-commit install
```

## Branch naming

`fix/…`, `feat/…`, `docs/…`, `refactor/…`, `ci/…`, `data/…` (new or corrected study).

## Commit style

Concise, imperative: `fix: …`, `feat: …`, `docs: …`, `test: …`, `data: add Smith2024 (Fig. 2)`.

## Pull requests

1. Fork and branch from `main`.
2. `pytest` passes; add or update tests for changed behaviour.
3. Update `docs/` and `CHANGELOG.md` when behaviour visible to users changes.
4. Fill in the PR template and link the issue.

### Checklist

- [ ] Tests pass
- [ ] No secrets, `.env` files, credentials or local absolute paths are committed
- [ ] No papers, supplements or figure images are committed (see below)
- [ ] Schema changes come with an Alembic migration
- [ ] Docs and changelog updated if behaviour changed

---

## Scientific-code expectations

- **Deterministic**: tests and examples give the same output on every run.
- **Units and shapes are stated**: time values are in the study's `time_unit` (the ingest script currently fixes
  `hours`); stored values are **log2 fold change relative to the earliest time point, which is not stored**.
- **No silent data changes**: imputation, filtering and renaming must be flagged in the output or documented, never
  hidden. Imputed values are flagged `is_imputed`; consumers decide whether to use them.
- **No hard-coded absolute paths** (the ingest script's `/app/assets` is a known exception, see KNOWN_ISSUES).

## Data contributions (new or corrected studies)

A study is one `author_year` folder with `metadata.json` and one raw data file; the workflow is in
[docs/curating_studies.md](docs/curating_studies.md). Rules:

1. **Provenance**: record the DOI, the figure or table each series comes from, and whether values are exact, taken
   from a table, or digitized (with the uncertainty).
2. **Licence**: record the article's licence in `metadata.json` (`"license"`). Only CC-licensed or public-domain
   article material may be redistributed. For subscription articles (for example "exclusive licensee AAAS") **do not
   commit or serve the PDF, figures or supplementary files**; share only numerical values you extracted, with
   attribution. See [docs/data-licensing.md](docs/data-licensing.md). This is not legal advice.
3. **No fabricated values**; digitized values keep their uncertainty.
4. **Corrections** go through a PR that states what changed and why, with the source.

## Dependency policy

Declare runtime dependencies in `pyproject.toml` (and `backend/requirements.txt` for the container) intentionally;
avoid adding unpinned or unused packages.

## Documentation

Public functions get NumPy-style docstrings. Update the relevant page under `docs/` when behaviour changes.

## Reporting issues

Use the issue templates: bug report, feature request, documentation, or data correction. For security problems see
[SECURITY.md](SECURITY.md); do not open a public issue.
