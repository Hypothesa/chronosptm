# API

Base path `/api/v1`. API version **1.1** (`/health` reports it). No authentication. CORS allows `http://localhost:3000` and
`http://127.0.0.1:3000`. Interactive docs at `/docs` (FastAPI).

| endpoint | check | description |
|---|---|---|
| `GET /studies` | ran | all studies, ordered by id |
| `GET /studies?key=…` | ran | studies with exactly this key, as a list: the name equals the key or starts with `<key>:`. Case-sensitive, no wildcards; empty list if there is none |
| `GET /search?category=study\|disease\|gene&q=…` | read | `study`: match on name; `disease`: match on DOID; `gene`: PTM targets by gene name (case-insensitive substring). 400 on another category. |
| `GET /visualize?study_id=&key=&gene=&uniprot_id=` | ran | observations of one study in long format; give `study_id` or `key` |
| `GET /export?study_id=&key=&gene=&uniprot=` | ran | wide CSV; `gene` and `uniprot` may be repeated; 404 if nothing matches |
| `GET /studies/{id}/upload` | read | file upload, declared with GET (KNOWN_ISSUES C-06, C-07) |
| `GET /health` (no base path) | ran | 200 `{"status": "ok", "api_version": "1.1", "mode": "local"}`; 503 if the database is not reachable |

## Study response

`/studies` and `/search` (study, disease) return a list of objects. A field that was not stored is `null`; a study stored
before 1.1 has `null` where the migration found nothing to fill in.

| field | since | meaning |
|---|---|---|
| `id`, `name`, `disease_doid`, `condition` | 1.0 | `condition` is the study's description of its experiment, as free text |
| `metadata` | 1.0 | `license`, `doi`, `source`, `baseline_time`, `units`, as `metadata.json` gave them |
| `key` | 1.1 | the study key (the pack's folder name) |
| `baseline_time` | 1.1 | time of the baseline, in `time_unit`; its values are not stored (log2 fold change 0 by definition) |
| `time_unit` | 1.1 | `seconds`, `minutes`, `hours` or `days` |
| `impute` | 1.1 | `true` if gaps were interpolated at ingest (those values have `is_imputed`), `false` if they stay missing |
| `redistribute` | 1.1 | the licence allows serving the values publicly; `null` = not stated, treated as `false` in public mode |
| `conditions` | 1.1 | list of `{condition_id, stimulus, perturbation, dose, description}`, empty without conditions |

Invented example:

```json
{"id": 7, "name": "Synthetic2026_demo: invented series", "disease_doid": "Unknown", "condition": "invented",
 "metadata": {"license": "CC-BY-4.0", "doi": "10.0000/invented", "source": {"figure": "Fig. 0"}, "baseline_time": 0.0,
              "units": "invented units"},
 "key": "Synthetic2026_demo", "baseline_time": 0.0, "time_unit": "hours", "impute": false, "redistribute": true,
 "conditions": [{"condition_id": "treated", "stimulus": null, "perturbation": "inhibit:GENEX@0.5", "dose": 0.5,
                 "description": null}]}
```

The condition fields follow PhosKinTime's DATA_SCHEMA v1.1: `perturbation` in its compact vocabulary, `dose` a number.

`/search` finds parts of names, and `_` matches any character there: a key also finds longer keys that contain it. Use
`/studies?key=` to find one study, and accept the answer only if it has exactly one entry.

## `/visualize` response

List of objects, one per stored value:

| field | since | meaning |
|---|---|---|
| `protein_ptm`, `uniprot_id`, `gene_name`, `modification_type`, `residue` | 1.0 | the site; `protein_ptm` is `<gene>_<residue>` |
| `time_value`, `time_unit`, `log2fc`, `is_imputed` | 1.0 | the value |
| `study_id`, `study_key` | 1.1 | the study the record belongs to |
| `baseline_time` | 1.1 | as in the study response |
| `condition_id` | 1.1 | the condition of the series; `null` if the study declares none |
| `error`, `error_type`, `n` | 1.1 | spread (`SD` or `SEM`) and count of the value **on its original scale** (`units`), not of `log2fc`; `null` if not given |

## Errors

| status | when |
|---|---|
| 403 | public mode, and the study's `redistribute` is not `true` (`/visualize`, `/export`) |
| 404 | no study with this id or key; for `/export` also: no values match the filters |
| 409 | the key belongs to more than one study |
| 422 | neither `study_id` nor `key`, or both name different studies |

## Modes

`CHRONOSPTM_MODE` (compose passes it from your shell or `.env`): `local` (default) serves every study, `public` serves the
values of `/visualize` and `/export` only for studies with `redistribute: true`. Lists and metadata are served in both.

## `/export` response

CSV, one row per `<gene>_<residue>` (and a second column `condition_id` if the study has conditions), one column per
time (ascending), values `log2fc`. Header
`protein_ptm,0.25,1.0,2.0,3.0` in the verified example.
