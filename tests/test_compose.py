"""docker-compose.yml publishes ports on this machine only."""
import re
from pathlib import Path

COMPOSE = Path(__file__).resolve().parents[1] / "docker-compose.yml"


def test_published_ports_are_local_only():
    blocks = re.findall(r"^    ports:.*\n((?:      .*\n)+)", COMPOSE.read_text(), re.M)
    ports = re.findall(r'^      - "?([^"\s]+)', "".join(blocks), re.M)
    assert ports == ["127.0.0.1:8000:8000", "127.0.0.1:3000:3000"]
