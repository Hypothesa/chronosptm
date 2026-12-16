from data_pipeline.etl_processor import ETLProcessor
from data_pipeline.ingest import process_all_folders
from data_pipeline import ingest

process_file = ETLProcessor.process_file

__all__ = ['ETLProcessor', 'process_file', 'process_all_folders', 'ingest']
