# ChronosPTM documentation

ChronosPTM stores curated time-resolved PTM series (log2 fold change over time) from published studies, normalises
them with an ETL engine, and serves them through a REST API and a web frontend.

| page | content |
|---|---|
| [Architecture](architecture.md) | components, how they connect, what runs where |
| [Data model](data-model.md) | the four tables and what each column means |
| [ETL](etl.md) | exactly what the pipeline does to a raw file |
| [API](api.md) | endpoints, parameters, response shapes |
| [Curating studies](curating_studies.md) | adding a study (DVC workflow) |
| [Ingesting a study pack](ingesting_a_study_pack.md) | loading a `pkt-models` pack and checking what was stored |
| [Interoperability](interoperability.md) | using ChronosPTM data in phoskintime and related tools |
| [Data licensing](data-licensing.md) | what may be stored and served |
| [Development](development.md) | setup, tests, conventions |

Status of this documentation: written from the code at commit `41bd3df`, with the pure ETL steps and the `visualize`
and `export` endpoints exercised on SQLite. Items that were only read, not run, say so. See
[KNOWN_ISSUES](../KNOWN_ISSUES.md).
