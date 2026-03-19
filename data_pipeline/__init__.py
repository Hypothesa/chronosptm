from etl_processor import ETLProcessor
from ingest import process_all_folders
import ingest

process_file = ETLProcessor.process_file

__all__ = ['ETLProcessor', 'process_file', 'process_all_folders', 'ingest']
