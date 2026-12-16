# Roadmap

This is a proposal for the maintainer to confirm or change; none of it is a commitment.

**Principle**: ChronosPTM stores curated measured series and serves them faithfully. It does not model, fit or
interpret them. Study-specific facts enter through `metadata.json`, never through code constants.

| order | item | why | issue |
|---|---|---|---|
| 1 | **Done (`a83cec2`).** Make the import layout consistent and `ingest.py` importable | nothing could be ingested | C-02, C-03, C-04 |
| 2 | **Done (`641b9cf`, `70a60fb`).** Support pandas 3 (`DataFrame.map`), CI on pandas 2 and 3, retry after a failed ingest | the ETL failed on current pandas | C-01, C-16 |
| – | **Done (`9b6c814`, `39461cb`).** Baseline Alembic migration; backend waits for PostgreSQL | item 3 needs a migration that works on new and existing databases | C-17, C-18 |
| 3 | Store provenance: DOI, units/readout, data origin, uncertainty, licence, baseline time | needed for reproducible fits and for lawful redistribution | C-09, C-12 |
| 4 | Make imputation optional and report dropped rows | measured values should be separable from interpolated ones | C-10 |
| 5 | Read `time_unit` from `metadata.json` | non-hour studies | C-11 |
| 6 | Safe, authenticated asset upload (or remove the route) | C-05, C-06, C-07 | |
| 7 | Study-level and condition metadata; non-PTM readouts | pulse vs sustained designs, receptor/total-protein series | C-13 |
| 8 | Integration tests on PostgreSQL in CI | only SQLite has been exercised | |
