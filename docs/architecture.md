# Architecture

```
raw study folder ──ingest──► ETLProcessor ──► PostgreSQL ◄── FastAPI ◄── Next.js frontend
 (metadata.json,             (median, log2,    (studies,       (/api/v1/…)
  data file, files)           baseline, impute) timepoints,
                                                 ptm_targets,
                                                 observations)
```

| component | location | notes |
|---|---|---|
| Database | `postgres:15` (Docker) | schema in `backend/models.py`, migration `backend/migrations/versions/52b5b9f92e83_initial_schema.py` |
| API | `backend/main.py` (FastAPI) | `main.py` imports `database` and `models` as top-level modules |
| ETL | `data_pipeline/etl_processor.py` | imports `backend.database` and `backend.models` (see KNOWN_ISSUES C-02, C-04) |
| Ingest | `data_pipeline/ingest.py` | scans `/app/assets/<author_year>/`; currently cannot be imported (C-02) |
| Frontend | `frontend/` (Next.js) | not covered by this documentation |
| Study data | DVC-tracked folders | [curating_studies.md](curating_studies.md) |

**Verified** (SQLite, pandas 2.x): ETL → tables → `visualize` / `export`. **Not run**: PostgreSQL, Alembic upgrade,
Docker Compose, DVC, the frontend.
