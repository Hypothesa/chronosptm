# Data licence and attribution

**Code**: MIT ([LICENSE](LICENSE)).

**Study data**: the code licence does **not** cover study data. Every study keeps the copyright and licence terms of
its source publication.

For each study the database should record (in `metadata.json` today, see [docs/data-licensing.md](docs/data-licensing.md)):

| field | meaning |
|---|---|
| `doi` | the publication |
| `license` | the article's licence, e.g. `CC-BY-4.0`, `CC-BY-NC-4.0`, `AAAS-exclusive` (subscription), `unknown` |
| `redistribute` | `true` only if the licence allows redistributing the material you are serving |
| `data_origin` | `exact`, `table`, `digitized`, or `author-provided` |

Attribution to use in derived work:

> Data from the ChronosPTM database. Original study: *Author et al., Journal, Year, DOI*. Values may be digitized from
> the published figures.

**Subscription articles.** Where an article is published under an exclusive licence to a publisher, the article text,
figures and supplementary files are not redistributed by this project. Numerical values extracted from them are
shared with attribution on the understanding that measurements are facts; this is a practical position, not legal
advice, and the rules differ between jurisdictions (for example database rights in the EU). When in doubt, ask the
rights holder.
