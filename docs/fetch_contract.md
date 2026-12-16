# Fetch contract

What [phoskintime-models](https://github.com/bibymaths/phoskintime-models) reads from ChronosPTM, read from its code
(`pktmodels.chronos.fetch_visualize` and `pktmodels.fetch.to_ms`) on 2026-12-16. All numbers on this page are invented.

## The call

```bash
pkt-models fetch --pack PACK --api http://localhost:8000 --study-id 7 --out DIR
```

sends one request:

```
GET /api/v1/visualize?study_id=7
```

- The kit uses `/visualize`, **not** `/export`. `/export` has no site type, unit or imputation flag.
- The id is the numeric database id, **not** the study key. Find it with `GET /api/v1/search?category=study&q=<name>`
  (it matches the study name, which `pkt-models pack` starts with the key) or with the check in
  [Ingesting a study pack](ingesting_a_study_pack.md).
- The answer does not name the study, so a wrong id goes unnoticed. Compare the values with the pack.

## What it receives

One record per stored value:

```json
{"protein_ptm": "GENEA_Y10", "uniprot_id": "SYN001", "gene_name": "GENEA", "modification_type": "Phosphorylation",
 "residue": "Y10", "time_value": 0.5, "time_unit": "hours", "log2fc": 3.0, "is_imputed": false}
```

## What it does not receive

| item | where the kit gets it today | in ChronosPTM |
|---|---|---|
| baseline time | `metadata.json` of the pack | stored in `studies.study_metadata`, not returned by the API |
| DOI, study key | `metadata.json` of the pack | stored, not returned |
| licence, source label | its own `licences/<study>.toml` | stored in `study_metadata`, not returned |
| units of the original values | `metadata.json` of the pack | stored in `study_metadata`, not returned |

The pack is therefore needed for every fetch (`--pack` is required).

## What the kit does with it

1. It refuses any `time_unit` other than `hours`, and imputed values unless `--allow-imputed` is given.
2. Fold change is `2**log2fc`. It adds the baseline, fold change 1 at the pack's `baseline_time`.
3. Hours become minutes; `Y10` becomes `Y_10`.

Invented example: values 10, 80, 40 at 0, 0.5 and 1 h are stored as `log2fc` 3 and 2 at 0.5 and 1 h, and arrive in the kit
as fold changes 1, 8, 4 at 0, 30 and 60 min.

## What is never ingested

Scenario packs, in which the baseline or another value was changed to test how sensitive a fit is, are not measurements.
**Never ingest them.** ChronosPTM has no field that marks a series as a scenario, so once stored, one would look like data.
The same holds for emulated records (`pkt-models fetch --emulate`).
