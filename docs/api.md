# API

Base path `/api/v1`. No authentication. CORS allows `http://localhost:3000`. Interactive docs at `/docs` (FastAPI).

| endpoint | check | description |
|---|---|---|
| `GET /search?category=study\|disease\|gene&q=…` | read | `study`: match on name; `disease`: match on DOID; `gene`: PTM targets by gene name (case-insensitive substring). 400 on another category. |
| `GET /visualize?study_id=&gene=&uniprot_id=` | ran | observations in long format |
| `GET /export?study_id=&gene=&uniprot=` | ran | wide CSV; `gene` and `uniprot` may be repeated; 404 if nothing matches |
| `GET /studies/{id}/upload` | read | file upload, declared with GET (KNOWN_ISSUES C-06, C-07) |

## `/visualize` response

List of objects: `protein_ptm` (`<gene>_<residue>`), `uniprot_id`, `gene_name`, `modification_type`, `residue`,
`time_value`, `time_unit`, `log2fc`, `is_imputed`. It has no study-level metadata and no baseline time.

## `/export` response

CSV, one row per `<gene>_<residue>`, one column per time (ascending), values `log2fc`. Header
`protein_ptm,0.25,1.0,2.0,3.0` in the verified example.
