# Data model

Four tables (`backend/models.py`).

**`studies`**

| column | type | meaning |
|---|---|---|
| `id` | int, PK | |
| `name` | string(255) | human-readable study name |
| `author_year` | string(64) | folder key, e.g. `Smith2023`; the ingest script skips a study whose key already exists |
| `study_metadata` | string | free text/JSON; **not filled by anything today** |
| `disease_doid` | string(64), required | Disease Ontology ID |
| `condition` | string(255) | one experimental condition as a single string |

**`timepoints`**: `study_id` → `studies` (cascade delete), `time_value` (float), `time_unit` (string; the ingest
script writes `hours`).

**`ptm_targets`**: `uniprot_id`, `gene_name`, `modification_type` (e.g. `Phosphorylation`), `residue` (letter + number,
e.g. `S473`). Rows are shared across studies.

**`observations`**: `ptm_target_id`, `timepoint_id`, `log2fc` (float), `is_imputed` (bool).

## Value semantics

`log2fc` is `log2(median intensity at time t) − log2(median intensity at the study's earliest time)`. The earliest
time is the **baseline**; its column is **dropped and not stored**, and nothing records which time it was. Each study
therefore has no observation at its first time point. See [etl.md](etl.md).

## Not in the model

DOI, units or readout type, data origin (exact, table, digitized), uncertainty, source figure, article licence,
non-PTM readouts, structured experimental conditions. Proposed in [ROADMAP](../ROADMAP.md).
