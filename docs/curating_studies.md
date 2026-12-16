# Curating studies

Versioning study folders with [DVC](https://dvc.org), in a private repository of their own, **outside** this one. The
commands were run once with an invented study. DVC only versions the files; it does not load them into the database.

## Adding a study

All operations must be executed from the **real repository path**, not the symlink.

```bash
cd /path/to/chronosptm-data
```

---

### 1. Create a new study folder

Use a consistent naming convention.

```bash
mkdir -p studies/STUDY_001
```

Add your files:

```bash
cp data.csv metadata.json studies/STUDY_001/     # what ingest reads
cp paper.pdf figure.png studies/STUDY_001/      # kept for reference, never published
```

---

### 2. Track the study with DVC

Track the **entire study folder as one unit**:

```bash
dvc add studies/STUDY_001
```

This will:

* create `studies/STUDY_001.dvc`
* write `studies/.gitignore` to exclude the raw files

---

### 3. Commit metadata to Git

```bash
git add studies/STUDY_001.dvc studies/.gitignore
git commit -m "track STUDY_001"
```

Git tracks only:

* `.dvc` pointer file
* structure

---

### 4. Push data to DVC remote (remote storage)

```bash
dvc push
```

This uploads the actual file contents to:

```
/path/to/dvc-remote
```

---

### 5. Verify state

```bash
git status
dvc status
```

You should see:

* clean Git working tree
* no pending DVC changes

---

### 6. Load it into the database

Ingest looks for study folders directly below `/app/assets`, so a link to the data repository inside `assets/` is **not**
enough: the container cannot follow it. Prepare and check the study as in
[Ingesting a study pack](ingesting_a_study_pack.md). The folder name becomes the study key.

---

## Important Rules

### Always operate from the real path

If you keep a symlink to the data repository, never run DVC or Git from it:

```bash
# ❌ avoid
/path/to/chronosptm/assets/chronosptm-data
```

Use:

```bash
# ✅ correct
/path/to/chronosptm-data
```

---

### Track folders, not individual files

Do this:

```bash
dvc add studies/STUDY_001
```

Avoid:

```bash
dvc add file1.csv file2.pdf file3.png
```

Reason:

* cleaner versioning
* fewer metadata files
* easier rollback and reproducibility

---

### Do not mix Git and DVC tracking

If a file is tracked by DVC, it must not be tracked by Git.

If needed:

```bash
git rm --cached <file>
```

---

### Do not point DVC remote to workspace

This is incorrect:

```bash
# ❌
dvc remote add -d store /path/to/chronosptm-data
```

Correct separation:

* workspace → `/path/to/chronosptm-data`
* DVC remote → `/path/to/dvc-remote`

---

### Expect storage duplication

Data exists in two places:

1. Working directory (visible files)
2. DVC remote (content-addressed storage)

This is by design.

---

### Avoid concurrent edits

A synced cloud folder is not transaction-safe.

Do not:

* edit same study on multiple machines simultaneously
* interrupt large file syncs

---

### Safe update pattern

When modifying a study:

```bash
# modify files
dvc add studies/STUDY_001
git commit -am "update STUDY_001"
dvc push
```

---

## Summary

* One study = one folder
* DVC tracks folders, Git tracks metadata
* Working files and the DVC remote are stored separately
* Always operate from the real path
* Keep structure rigid and consistent

This workflow scales cleanly across many studies without corrupting history or bloating Git.
