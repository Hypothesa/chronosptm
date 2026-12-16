<img src="assets/logo.svg" alt="ChronosPTM Logo" width="800">

ChronosPTM is a time-resolved post-translational modification (PTM) database and API. It provides an end-to-end pipeline
for loading quantitative proteomics datasets, normalising them into a clean, machine-learning friendly format and
serving them via a REST API.

This repository contains the backend (FastAPI + PostgreSQL), an ETL engine, and a Next.js frontend.

[![ci](https://github.com/bibymaths/chronosptm/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/bibymaths/chronosptm/actions/workflows/ci.yml)
[![licence: MIT](https://img.shields.io/badge/licence-MIT-1f2a44)](https://github.com/bibymaths/chronosptm/blob/main/LICENSE)

<!-- --8<-- [start:status] -->
**Status: research prototype. The path from a study pack to the API works on invented data; it is untested on a real study.**

- *Tested automatically, with invented data, on SQLite:* the ETL steps, ingest and its retry, `/visualize`, `/export`, the
  migrations.
- *Tried by hand, with invented data:* the Docker Compose stack and the migrations on PostgreSQL 15.
- *Not tested:* a real study, the DVC workflow, `/search` beyond a first call. **The frontend shows a built-in demo chart, not
  API data.** The asset upload route does not work, and the API has no authentication. Everything known to be wrong is in
  [KNOWN_ISSUES](https://github.com/bibymaths/chronosptm/blob/main/KNOWN_ISSUES.md).

**Data statement.** This repository redistributes no study data; curated data stay under their publishers' licences. See
[data licensing](https://github.com/bibymaths/chronosptm/blob/main/docs/data-licensing.md) (not legal advice).

Contributions follow [CONTRIBUTING](https://github.com/bibymaths/chronosptm/blob/main/CONTRIBUTING.md): no real or
paper-derived data, ever. Report vulnerabilities privately as described in
[SECURITY](https://github.com/bibymaths/chronosptm/blob/main/SECURITY.md).

## Related projects

| repository | what it is |
|---|---|
| [phoskintime](https://github.com/bibymaths/phoskintime) | the modelling library: builds, fits and bundles |
| [phoskintime-vis](https://github.com/BioVisForge/phoskintime-vis) | offline viewer for run bundles |
| [chronosptm](https://github.com/bibymaths/chronosptm) | this repository: curated PTM time series |
| [phoskintime-models](https://github.com/bibymaths/phoskintime-models) | fitted models, each tied to its data and licence |
<!-- --8<-- [end:status] -->

## Repository Layout

```
chronosptm/
├── .env.example # Template for .env (PostgreSQL credentials, never committed)
├── docker-compose.yml # Compose file orchestrating Postgres, backend and frontend
├── backend/ # FastAPI app, models and database configuration
│ ├── database.py # SQLAlchemy engine and session management
│ ├── models.py # Normalised database schema
│ └── main.py # FastAPI application with API endpoints
├── frontend/ # Next.js React Application
└── data_pipeline/ # ETL code for loading raw proteomics data
└── etl_processor.py # ETLProcessor class
```

## Prerequisites

- Docker and Docker Compose
- Python 3.11+ (only needed if running the ETL engine directly outside Docker)
- uv (optional) – fast Python dependency manager

## Step 1: Fedora / Linux Docker Setup

```bash
# Add the Docker repository and install dependencies
sudo dnf config-manager addrepo --from-repofile https://download.docker.com/linux/fedora/docker-ce.repo
sudo dnf install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

# Enable and start Docker
sudo systemctl enable --now docker

# Allow your user to run Docker without sudo
sudo usermod -aG docker $USER
newgrp docker
````

## Step 2: Environment Setup & Booting the Database

Create a `.env` file in the root directory with PostgreSQL credentials. Compose builds the database URL from them.

```bash
cp .env.example .env && chmod 600 .env     # then replace every value
```


```bash
# Start PostgreSQL in the background
sudo docker compose --env-file .env up -d db
```

The database is reachable only from the other services, not from the host, so it does not need port 5432 to be free. To
open a SQL prompt:

```bash
sudo docker compose exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

Troubleshooting: If the database was started without `.env`, reset it:

```bash
sudo docker compose down -v
```

## Step 3: Database Migrations (Alembic)

Alembic is already configured (`backend/alembic.ini`, `backend/migrations/`). Pick the case that fits your database.

### New, empty database

Migrate before the API starts for the first time:

```bash
sudo docker compose run --rm backend alembic upgrade head
```

### Database whose tables the API created at startup

Starting the API creates missing tables without telling Alembic, so `upgrade head` stops with `relation "studies"
already exists` (nothing is changed). Record the baseline once, then compare the database with the models:

```bash
sudo docker compose exec backend alembic stamp head
sudo docker compose exec backend alembic check
```

`stamp` writes only Alembic's own version table. Use `stamp head` only while `52b5b9f92e83` is the newest migration;
once there are later ones, use `alembic stamp 52b5b9f92e83` followed by `alembic upgrade head`.

`check` should end with `No new upgrade operations detected.` If it reports `add_column` for `studies.author_year`, the
tables are older than that column, which was added to the models without a migration. Add it (it is nullable and
changes no stored value), then run `check` again:

```sql
ALTER TABLE studies ADD COLUMN author_year VARCHAR(64);
```

### After a change to the models

```bash
sudo docker compose exec backend alembic revision --autogenerate -m "describe the change"
sudo docker compose exec backend alembic upgrade head
```

`alembic downgrade base` drops all tables **with their data**.

## Step 4: Booting the Full Stack

### 1. Fix frontend dependencies

```bash
sudo docker run --rm -v $(pwd)/frontend:/app -w /app node:18-alpine \
npm install typescript @types/react @types/node @types/react-dom --save-dev
```

### 2. Start application

```bash
sudo docker compose --env-file .env up --build
```

* Backend: [http://localhost:8000](http://localhost:8000)
* API docs: [http://localhost:8000/docs](http://localhost:8000/docs)
* Frontend: [http://localhost:3000](http://localhost:3000)

**Access from other machines:** both ports are open on this machine only. The API has no login (see
[SECURITY](SECURITY.md)), so open them only in a network you trust, with a `docker-compose.override.yml` of your own:

```yaml
services:
  backend:
    ports: !override ["8000:8000"]
  frontend:
    ports: !override ["3000:3000"]
```

The frontend and the CORS setting still point to `localhost`, so this alone opens the API, not a working web page.

Monitor containers:

```bash
sudo docker compose ps -a
sudo docker compose logs frontend
```

## Step 5: Data Ingestion & ETL

### Schema overview

* Study: experiment metadata
* Timepoint: discrete time measurement
* PTMTarget: unique PTM site
* Observation: measurement linking PTM target to timepoint

### Option A: Dummy data

```bash
sudo docker compose exec backend python backend/seed.py
```

### Option B: Real data ingestion

```python
from data_pipeline.etl_processor import ETLProcessor
from backend.database import SessionLocal

column_mapping = {
    "Intensity t0 rep1": 0,
    "Intensity t0 rep2": 0,
    "Intensity t1 rep1": 1,
    "Intensity t1 rep2": 1,
}

processor = ETLProcessor(column_mapping, time_unit="hour")

with SessionLocal() as session:
    processor.process_file(
        path="/path/to/your/data.txt",
        study_id=1,
        disease_doid="DOID:1234",
        condition="DrugA",
        session=session,
    )
```

## Step 6: Using the API

Explore via Swagger:

[http://localhost:8000/docs](http://localhost:8000/docs)

### Endpoints

Search:

```
GET /api/v1/search?category=gene&q=TP53
```

Visualize (JSON):

```
GET /api/v1/visualize?study_id=1&gene=TP53
```

Export (CSV):

```
GET /api/v1/export?study_id=1
```

## Stopping the Application

To safely shut down the system, stop all Docker containers and disconnect the network.

### 1. Stop Docker Containers

Open a terminal in the root `chronosptm` directory and run:

```bash
sudo docker compose down
````

This command:

* Stops all running services (PostgreSQL, FastAPI backend, Next.js frontend)
* Removes containers and associated networks

It does not delete your database. PostgreSQL data remains persisted in the `db_data` volume.

### 2. Close the IDE

Once the command completes and containers are removed, you can close PyCharm or your editor.

---

## Starting the Application

Restarting the system is faster since all images and configurations are already built.

### 1. Open Project

Open your `chronosptm` project in PyCharm (or your preferred IDE) and access the terminal.

### 2. Start All Services

Run the following command from the project root:

```bash
sudo docker compose --env-file .env up -d
```

* The `-d` flag runs containers in detached mode
* All services (database, backend, frontend) start automatically with proper dependency handling

### 3. Verify Status

```bash
sudo docker compose ps
```

You should see all services (`db`, `backend`, `frontend`) in the `Up` state.

### 4. Access the Application

* Frontend: [http://localhost:3000](http://localhost:3000)
* Backend API: [http://localhost:8000](http://localhost:8000)
* API Docs: [http://localhost:8000/docs](http://localhost:8000/docs)

The system should resume from its previous state without data loss.

---

### Automated Data Ingestion (Drop-Folder Workflow)

ChronosPTM implements a zero-touch, folder-based ETL pipeline. New studies can be added without modifying or writing any
Python code.

---

### 1. Create a Study Folder

> **This repository is public.** Never commit a study folder, paper or supplement. Prefer
> [docs/ingesting_a_study_pack.md](docs/ingesting_a_study_pack.md), which keeps the files outside the repository.

Create a new directory inside `assets/`, named using a unique citation key (e.g., `Smith2023`). Place all relevant files
for the study in this folder, including raw data, the publication PDF, and any supplementary material.

```
chronosptm/
└── assets/
    └── Smith2023/
        ├── metadata.json              # Required configuration file
        ├── Smith2023_paper.pdf        # Auto-linked as Paper URL
        ├── Smith2023_Fig1.png         # Auto-linked as Supplementary
        └── Smith2023_data.txt         # Raw data for processing
```

---

### 2. Configure Metadata

Add a `metadata.json` file inside the study folder. This file defines:

* Study-level metadata (name, disease, condition)
* Column-to-timepoint mappings for parsing raw data

Example:

```
{
  "study_name": "Time-resolved Phosphoproteomics of Kinase Inhibition",
  "disease_doid": "DOID:162",
  "condition": "DrugX_10uM",
  "column_mapping": {
    "Intensity t0 rep1": 0.0,
    "Intensity t0 rep2": 0.0,
    "Intensity t2 rep1": 2.0,
    "Intensity t2 rep2": 2.0,
    "Intensity t4 rep1": 4.0,
    "Intensity t4 rep2": 4.0
  }
}
```

---

### 3. Run the Ingestion Engine

Execute the ingestion pipeline from the backend container. The system will:

* Scan the `assets/` directory
* Detect new (un-ingested) study folders
* Register file assets in PostgreSQL
* Parse and transform raw data using the defined metadata

```
sudo docker compose exec backend python data_pipeline/ingest.py
```

## Documentation

See [`docs/`](docs/index.md): architecture, data model, ETL, API, interoperability, data licensing, development.
Known problems are listed in [KNOWN_ISSUES.md](KNOWN_ISSUES.md); planned work in [ROADMAP.md](ROADMAP.md).

## Contributing and community

[CONTRIBUTING.md](CONTRIBUTING.md) · [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) · [SECURITY.md](SECURITY.md) ·
[CHANGELOG.md](CHANGELOG.md)

## Citing

See [CITATION.cff](CITATION.cff). Also cite the original studies whose data you use.

## Licence

Code: MIT ([LICENSE](LICENSE)). Study data keeps the licence of its source: [DATA_LICENSE.md](DATA_LICENSE.md),
[TERMS_OF_USE.md](TERMS_OF_USE.md), [THIRD_PARTY.md](THIRD_PARTY.md).
