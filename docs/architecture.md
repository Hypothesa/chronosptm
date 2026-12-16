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
| Database | `postgres:15` (Docker) | schema in `backend/models.py`, baseline migration `backend/migrations/versions/52b5b9f92e83_initial_schema.py`; the API also creates missing tables at startup |
| API | `backend/main.py` (FastAPI) | run as `uvicorn backend.main:app` |
| ETL | `data_pipeline/etl_processor.py` | imports `backend.database` and `backend.models` |
| Ingest | `data_pipeline/ingest.py` | scans `/app/assets/<author_year>/` (compose mounts `assets/` there, read-only) |
| Frontend | `frontend/` (Next.js) | not covered by this documentation |
| Study data | DVC-tracked folders | [curating_studies.md](curating_studies.md) |

**Imports**: everything goes through the `backend` and `data_pipeline` packages, with the repository root on the path.
In the container `/app` mirrors the repository root.

**Verified** (pandas 2 and 3 on SQLite in the tests, and by hand on PostgreSQL 15 under Docker Compose): ETL → tables →
`visualize` / `export`. **Not run**: DVC, the frontend.
