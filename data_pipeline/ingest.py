import sys
import json
from pathlib import Path
from backend.database import SessionLocal
from backend.models import Study
from data_pipeline.etl_processor import ETLProcessor


def process_all_folders():
    assets_dir = Path("/app/assets")
    print(f"\n🔍 Scanning {assets_dir} for new study folders...\n")

    # Iterate through every item in the assets folder
    for study_folder in assets_dir.iterdir():
        if not study_folder.is_dir():
            continue  # Skip loose files, only look at folders

        author_year = study_folder.name
        meta_file = study_folder / "metadata.json"

        if not meta_file.exists():
            print(f"⚠️  Skipping '{author_year}': No metadata.json found.")
            continue

        # Open database session
        with SessionLocal() as db:
            # Check if we already ingested this study
            existing_study = db.query(Study).filter(Study.author_year == author_year).first()
            if existing_study:
                print(f"⏩ Skipping '{author_year}': Already exists in database.")
                continue

            print(f"⚙️  Beginning ingestion for new study: {author_year}")

            # Load the metadata
            with open(meta_file, 'r') as f:
                meta = json.load(f)

            # Categorize the files in this specific folder
            paper_path, raw_data_path, supp_path = None, None, None

            for file in study_folder.iterdir():
                url_path = f"/assets/{author_year}/{file.name}"
                ext = file.suffix.lower()

                if ext == '.pdf':
                    paper_path = url_path
                elif ext in ['.txt', '.csv', '.tsv']:
                    raw_data_path = url_path
                elif ext in ['.png', '.jpg', '.jpeg', '.svg'] or ("Fig" in file.name or "Table" in file.name):
                    supp_path = url_path

            if not raw_data_path:
                print(f"❌ Error for '{author_year}': No raw data file (.txt, .csv) found. Aborting this folder.")
                continue

            # Save Study to Database
            new_study = Study(
                name=meta.get("study_name", "Unknown Study"),
                author_year=author_year,
                disease_doid=meta.get("disease_doid", "Unknown"),
                condition=meta.get("condition", "Unknown"),
                paper_pdf_path=paper_path,
                supplementary_path=supp_path,
                raw_data_path=raw_data_path
            )
            db.add(new_study)
            db.commit()
            db.refresh(new_study)

            # Run ETL
            processor = ETLProcessor(column_mapping=meta["column_mapping"], time_unit="hours")
            try:
                # Path inside docker: /app/assets/Smith2023/data.txt
                docker_data_path = f"/app/assets/{author_year}/{Path(raw_data_path).name}"
                processor.process_file(
                    path=docker_data_path,
                    study_id=new_study.id,
                    disease_doid=new_study.disease_doid,
                    condition=new_study.condition,
                    session=db
                )
                print(f"✅ Successfully ingested '{author_year}'!\n")
            except Exception as e:
                print(f"❌ ETL Failed for '{author_year}': {e}")
                db.rollback()


if __name__ == "__main__":
    process_all_folders()
    print("🎉 All directory scans complete.")

# TODO: Test ingestion with a single study folder
# TODO: Add logging instead of print statements for better monitoring in production
# TODO: Handle exceptions more gracefully and provide detailed error messages
