"""The drop-folder ingest, on SQLite with synthetic study packs."""
import json

import pytest

METADATA = {
    "study_name": "Synthetic time course",
    "disease_doid": "DOID:0000000",
    "condition": "synthetic",
    "column_mapping": {"t0": 0.0, "t1": 1.0},
}


@pytest.fixture
def pack(tmp_path, monkeypatch):
    from backend.database import Base, engine
    from data_pipeline import ingest

    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    monkeypatch.setattr(ingest, "ASSETS_DIR", tmp_path)
    folder = tmp_path / "Synthetic2026"
    folder.mkdir()
    (folder / "metadata.json").write_text(json.dumps(METADATA))
    return folder


def stored():
    from backend.database import SessionLocal
    from backend.models import Observation, Study

    with SessionLocal() as session:
        return ([s.author_year for s in session.query(Study)], [o.log2fc for o in session.query(Observation)])


def test_failed_ingest_stores_nothing_and_can_be_retried(pack):
    from data_pipeline.ingest import process_all_folders

    (pack / "data.csv").write_text("Gene,PTM,t0,t1\nGENEA,pS10,1,2\n")  # no UniProt column: the ETL raises
    process_all_folders()
    assert stored() == ([], [])

    (pack / "data.csv").write_text("UniProt,Gene,PTM,t0,t1\nSYN001,GENEA,pS10,1,2\n")
    process_all_folders()
    assert stored() == (["Synthetic2026"], [1.0])


def test_ingested_study_is_not_ingested_twice(pack):
    from data_pipeline.ingest import process_all_folders

    (pack / "data.csv").write_text("UniProt,Gene,PTM,t0,t1\nSYN001,GENEA,pS10,1,2\n")
    process_all_folders()
    process_all_folders()
    assert stored() == (["Synthetic2026"], [1.0])
