# Ingesting a study pack

How to load one study pack, as written by `pkt-models pack` (repository `phoskintime-models`), into the running stack,
and how to check what was stored. All names and numbers on this page are invented.

A pack is a folder named after the study key. Ingest reads two of its files:

| file | content |
|---|---|
| `data.csv` | `UniProt`, `Gene`, `PTM`, and one value column per time, including the baseline |
| `metadata.json` | name, disease, condition, column mapping, and provenance: licence, source, DOI, baseline time, units |

**Never commit a pack with measured values, and never ingest a scenario pack** (see
[Fetch contract](fetch_contract.md)). Keep packs outside this repository: git does not ignore files in
`assets/`. The steps below mount the pack from outside instead.

## Where the pack and the ETL differ

| | pack | ChronosPTM | consequence |
|---|---|---|---|
| columns | value columns listed in `column_mapping` | the same | none |
| time unit | hours; `time_unit` in the metadata | always stores `hours`, ignores `time_unit` (C-11) | a pack in minutes is stored with the wrong unit: convert first |
| short times | hours rounded to 6 decimals | stored as given | 5 min becomes 0.083333 h, which reads back as 4.99998 min |
| site | `PTM` as passed to `--ptm` | finds `Y10` in `pY10` and stores it as Phosphorylation | pass `pY10`. `Y10` is stored as type Unknown. `Y_10` and `pY_10` are not recognised as a site |
| baseline | a normal value column | divides by the earliest time, then drops that column (C-09) | no row for the baseline; its time is only in the stored metadata |
| replicates | one value per time | takes the median of columns that share a time | give one row per time: older versions of `pack` shifted all later values by one column when a time was repeated; newer ones refuse it |
| study key | folder name and `author_year` | uses the folder name, ignores `author_year` | do not rename the folder; at most 64 characters |
| uncertainty | per value, `NaN` if unknown | no column of its own | kept in the stored metadata, `NaN` as null |

## 1. Prepare

Run everything from the project root in one terminal, with the stack running. Back up the database first
([First-start runbook](first_start_runbook.md), step 9).

```bash
KEY=Synthetic2026_demo
PACK=/path/to/packs/$KEY

IN=$(mktemp -d)          # holds only this pack: ingest loads every study folder it finds
cp -r "$PACK" "$IN/"
python3 - "$IN/$KEY" <<'PY'
import csv, json, sys
pack = sys.argv[1]
meta = json.load(open(f"{pack}/metadata.json"))
times = [float(row["time_h"]) for row in csv.DictReader(open(f"{pack}/curation/source_long.csv"))]
row = next(csv.DictReader(open(f"{pack}/data.csv")))
assert len(times) == len(set(times)) == len(meta["column_mapping"]), f"repeated times: {sorted(times)}"
assert meta.get("time_unit") == "hours", f"time_unit is {meta.get('time_unit')!r}"
print("site   ", row["Gene"], row["PTM"])
print("licence", meta.get("license"), "| source", meta.get("source"))
PY
```

If the licence is `unknown`, set it with `pkt-models pack --license …` and pack again.

## 2. Ingest

```bash
docker compose run --rm -v "$IN":/app/assets:ro backend python data_pipeline/ingest.py
```

Read the output: the command exits with 0 even if a study fails.

| output | meaning |
|---|---|
| `✅ Successfully ingested` | stored |
| `❌ ETL Failed` or `❌ Error` | nothing was stored; fix the pack, then repeat steps 1 and 2 |
| `⏩ Skipping … Already exists` | a study with this key is stored; ingest never updates it |

Do not use `/api/v1/studies/{id}/upload`: it does not load data into the database (KNOWN_ISSUES C-05 to C-07).

## 3. Check what was stored (read-only)

```bash
docker compose exec -T db sh -c 'psql -X -v ON_ERROR_STOP=1 -v key="$1" -U "$POSTGRES_USER" -d "$POSTGRES_DB"' sh "$KEY" <<'SQL'
BEGIN READ ONLY;
\x on
SELECT s.id, s.author_year, s.name, m->>'license' AS licence, m->'source'->>'series_label' AS source_label,
       m->>'doi' AS doi, m->>'data_origin' AS data_origin, m->>'baseline_time' AS stored_baseline_time
FROM studies s CROSS JOIN LATERAL (SELECT s.study_metadata::jsonb AS m) AS x
WHERE s.author_year = :'key';
\x off
SELECT p.gene_name || '_' || p.residue AS site, p.modification_type, t.time_value, t.time_unit, o.log2fc,
       round(power(2::float8, o.log2fc)::numeric, 4) AS fold_change, o.is_imputed
FROM studies s
JOIN timepoints t ON t.study_id = s.id
JOIN observations o ON o.timepoint_id = t.id
JOIN ptm_targets p ON p.id = o.ptm_target_id
WHERE s.author_year = :'key'
ORDER BY site, t.time_value;
SELECT count(*) AS stored_values, count(*) FILTER (WHERE o.is_imputed) AS imputed_values
FROM studies s JOIN timepoints t ON t.study_id = s.id JOIN observations o ON o.timepoint_id = t.id
WHERE s.author_year = :'key';
COMMIT;
SQL
```

The baseline has no row of its own: its fold change is 1 at `stored_baseline_time`. A series of five values therefore
shows four rows. For invented values 100, 900, 700, 500 and 400, the fold changes are 1 (baseline), 9, 7, 5 and 4.

The API returns the same values; `ID` is the `id` printed above:

```bash
curl -s "http://localhost:8000/api/v1/visualize?study_id=$ID"
curl -s "http://localhost:8000/api/v1/export?study_id=$ID"
```

`/visualize` and `/export` return `log2fc`; the fold change is `2**log2fc`. They do not return the licence or the
source, and `/visualize` does not say which study a record belongs to, so check the id.

## 4. Clean up

```bash
rm -r "$IN"
```
