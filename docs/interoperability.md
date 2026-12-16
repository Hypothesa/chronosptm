# Using ChronosPTM data in other tools

ChronosPTM stores log2 fold change relative to an unstored baseline, with sites written `S473`. Modelling tools such
as [phoskintime](https://github.com/bibymaths/phoskintime) read linear fold change with an explicit baseline column,
sites written `S_473`, and times in minutes. Conversions (all in the `phoskintime-models` kit, `fetch.to_ms`):

| ChronosPTM | phoskintime input (`ms.csv`) |
|---|---|
| `residue` `S473` | `Psite` `S_473` |
| `log2fc` | `2**log2fc` |
| baseline column dropped | add a column of 1.0 at the study's baseline time (needs the baseline time from the study metadata) |
| `time_value` in hours | minutes (× 60) |
| `is_imputed = true` | refuse (or record the decision) |
| `gene_name` | `GeneID` |

The exact call and what is missing from the answer: [Fetch contract](fetch_contract.md).

Verified on SQLite: a curated pSTAT5 series, ingested by the real ETL and read back through `/visualize`, reproduces
the curated fold changes to 1e-9 after these conversions.

## What would make this simpler

Storing `baseline_time`, units, data origin and DOI per study (ROADMAP items 3 and 5).
