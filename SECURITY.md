# Security Policy

## Supported versions

Only the current `main` branch is maintained. There is no long-term support for older commits or tags.

| Version / branch | Supported |
|------------------|-----------|
| `main` (latest)  | ✅ Yes    |
| Older            | ❌ No     |

## Reporting a vulnerability

**Please do not open a public issue for a security problem.**

- **GitHub private vulnerability reporting** (preferred): Security → Report a vulnerability in this repository.
- **Email**: `mishraabhinav36@gmail.com`, subject `[chronosptm] Security Vulnerability Report`.

Include what is affected, steps to reproduce, the commit or version, your environment (OS, Docker, Python), and any
suggested fix. The maintainer will acknowledge and assess the report; no fixed response time is guaranteed.

## Deployment notes

ChronosPTM is a research prototype. Before exposing it beyond localhost:

- **Credentials**: keep `.env` out of git (it is in `.gitignore`); use strong database credentials.
- **Database port**: `docker-compose.yml` does not publish PostgreSQL; only the other services can reach it. Keep it so.
- **CORS** allows only `http://localhost:3000`; set the origin deliberately for any other deployment.
- **No authentication** exists on the API, including the file-upload route. Put it behind an authenticating reverse
  proxy or do not expose it. Known concerns about that route are listed in [KNOWN_ISSUES](KNOWN_ISSUES.md) (C-08).
- **Assets**: the API has no static-file mount today, so the `/assets/...` paths stored by the ingest script are not
  served. If you add one, do not expose copyrighted papers on a public deployment
  ([docs/data-licensing.md](docs/data-licensing.md)).

## Scope

Vulnerabilities in the code, container setup, and configuration of this repository. Vulnerabilities in third-party
software should be reported to those projects.
