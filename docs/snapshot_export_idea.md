# Idea: snapshot export

**A design note. Nothing here is implemented, and nothing is planned.**

## Problem

A fit refers to the records it used by a hash. The database can change after the fit, so the records cannot be fetched
again with certainty. A read-only snapshot of one study or of the whole database would fix that.

## Measure first

Whether a format such as Zarr is worth it depends on the size. This command only reads:

```bash
docker compose exec -T db sh -c 'psql -X -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
BEGIN READ ONLY;
SELECT pg_size_pretty(pg_database_size(current_database())) AS database;
SELECT relname AS table, n_live_tup AS rows_estimate, pg_size_pretty(pg_total_relation_size(relid)) AS size
FROM pg_stat_user_tables ORDER BY pg_total_relation_size(relid) DESC;
COMMIT;
SQL
```

## Options

| option | suits | cost |
|---|---|---|
| CSV plus a metadata JSON per study | kilobytes to a few megabytes | none: readable anywhere, easy to hash |
| Parquet | many studies, column reads | one dependency |
| Zarr | large dense arrays read in chunks | one dependency; PTM series are small and sparse, so probably no gain |

For curated series the first option is probably enough.

## Conditions for any of them

- The licence decides: only studies with `redistribute: true` may leave the private database.
- Every file carries the study key, DOI, licence, baseline time, units and the imputation flags.
- Same input, same bytes: otherwise the hash is useless.
