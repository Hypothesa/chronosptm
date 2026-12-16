# Data licensing

This page is guidance, not legal advice.

- The repository's MIT licence covers code only ([DATA_LICENSE.md](https://github.com/bibymaths/chronosptm/blob/main/DATA_LICENSE.md)).
- Record each article's licence when you add a study (`license` in `metadata.json`).
- **Open-access articles under CC BY or CC BY-NC** may be redistributed with attribution (and, for NC, not
  commercially). Check which one the article carries; journals differ, and a journal's open-access policy does not
  apply to its other titles.
- **Subscription articles** (for example "exclusive licensee AAAS") may not have their text, figures or supplementary
  files redistributed. Numerical values you extracted are generally treated as facts and may be shared with
  attribution, but rules differ by country (database rights in the EU), so when planning to publish a dataset, ask the
  rights holder or a copyright adviser.
- Keep papers and supplements in the private DVC remote only, never in git, and do not serve them from a public
  deployment.
- Digitized values are approximations: record `data_origin = digitized` and the uncertainty.
