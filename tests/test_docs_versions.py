"""The versions named in docs/architecture.md are the ones the repository uses."""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def read(name):
    return (ROOT / name).read_text()


def major(requirement):
    return re.search(r"\d+", requirement)[0]


def test_version_table_matches_the_files():
    table = dict(re.findall(r"^\| ([^|]+?) \| ([\d., ]+?) \| `", read("docs/architecture.md"), re.M))
    ci = read(".github/workflows/ci.yml")
    manifest = json.loads(read("frontend/package.json"))
    packages = manifest["dependencies"] | manifest["devDependencies"]
    assert table == {
        "Python in the backend image": re.search(r"^FROM python:([\d.]+)-", read("backend/Dockerfile"), re.M)[1],
        "Python tested in CI": ", ".join(re.findall(r'[\d.]+', re.search(r"python: \[(.*?)\]", ci)[1])),
        "PostgreSQL": re.search(r"image: postgres:(\d+)", read("docker-compose.yml"))[1],
        "Node.js": re.search(r"^FROM node:(\d+)-", read("frontend/Dockerfile"), re.M)[1],
        "Next.js": major(packages["next"]),
        "React": major(packages["react"]),
        "Tailwind CSS": major(packages["tailwindcss"]),
        "TypeScript": major(packages["typescript"]),
    }
    assert re.search(r'node-version: "(\d+)"', ci)[1] == table["Node.js"]


def test_postgres_version_in_commands():
    """Commands in the docs use the server version of docker-compose.yml."""
    used = re.search(r"image: (postgres:\d+)", read("docker-compose.yml"))[1]
    for name in ["docs/development.md", "docs/first_start_runbook.md"]:
        assert set(re.findall(r"postgres:\d+(?!\d*/)", read(name))) == {used}, name
