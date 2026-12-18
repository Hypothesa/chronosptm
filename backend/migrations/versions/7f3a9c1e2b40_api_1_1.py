"""API 1.1: study baseline, time unit, licence and imputation flags; conditions; errors per value

Adds only nullable columns and one table, so every stored value stays as it is. The new study columns are filled from
``study_metadata`` where it has them. The steps skip what already exists, because the API creates missing tables when it
starts: a database whose API ran before this migration already has the ``conditions`` table.

Revision ID: 7f3a9c1e2b40
Revises: 52b5b9f92e83
Create Date: 2026-12-19
"""
import json
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "7f3a9c1e2b40"
down_revision: Union[str, Sequence[str], None] = "52b5b9f92e83"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

STUDY_COLUMNS = [
    sa.Column("baseline_time", sa.Float(), nullable=True),
    sa.Column("time_unit", sa.String(length=32), nullable=True),
    sa.Column("redistribute", sa.Boolean(), nullable=True),
    sa.Column("impute", sa.Boolean(), nullable=True),
]
OBSERVATION_COLUMNS = [
    sa.Column("condition_ref", sa.Integer(), nullable=True),
    sa.Column("error", sa.Float(), nullable=True),
    sa.Column("error_type", sa.String(length=8), nullable=True),
    sa.Column("n", sa.Integer(), nullable=True),
]


def columns(table):
    return {c["name"] for c in sa.inspect(op.get_bind()).get_columns(table)}


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if "conditions" not in inspector.get_table_names():
        op.create_table(
            "conditions",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("study_id", sa.Integer(), nullable=False),
            sa.Column("condition_id", sa.String(length=128), nullable=False),
            sa.Column("stimulus", sa.String(), nullable=True),
            sa.Column("perturbation", sa.String(), nullable=True),
            sa.Column("dose", sa.Float(), nullable=True),
            sa.Column("description", sa.String(), nullable=True),
            sa.ForeignKeyConstraint(["study_id"], ["studies.id"], ondelete="CASCADE"),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("study_id", "condition_id", name="uq_conditions_study_condition"),
        )
        op.create_index("ix_conditions_study_id", "conditions", ["study_id"])

    present = columns("studies")
    with op.batch_alter_table("studies") as batch:
        for column in STUDY_COLUMNS:
            if column.name not in present:
                batch.add_column(column.copy())
    present = columns("observations")
    with op.batch_alter_table("observations") as batch:
        for column in OBSERVATION_COLUMNS:
            if column.name not in present:
                batch.add_column(column.copy())
        if "condition_ref" not in present:
            batch.create_index("ix_observations_condition_ref", ["condition_ref"])
            batch.create_foreign_key("fk_observations_condition_ref", "conditions", ["condition_ref"], ["id"],
                                     ondelete="CASCADE")
    backfill()


def backfill() -> None:
    """Copy baseline time, time unit and licence flag from study_metadata. Studies ingested before were imputed."""
    bind = op.get_bind()
    studies = sa.table("studies", sa.column("id", sa.Integer), sa.column("study_metadata", sa.String),
                       sa.column("baseline_time", sa.Float), sa.column("time_unit", sa.String),
                       sa.column("redistribute", sa.Boolean), sa.column("impute", sa.Boolean))
    timepoints = sa.table("timepoints", sa.column("study_id", sa.Integer), sa.column("time_unit", sa.String))
    for study_id, text, baseline, unit, flag, impute in bind.execute(sa.select(
            studies.c.id, studies.c.study_metadata, studies.c.baseline_time, studies.c.time_unit,
            studies.c.redistribute, studies.c.impute)).all():
        try:
            meta = json.loads(text or "{}", parse_constant=lambda _: None)
        except ValueError:
            meta = {}
        meta = meta if isinstance(meta, dict) else {}
        units = {u for (u,) in bind.execute(sa.select(timepoints.c.time_unit).where(
            timepoints.c.study_id == study_id).distinct())}
        values = {}
        if baseline is None and isinstance(meta.get("baseline_time"), (int, float)) \
                and not isinstance(meta.get("baseline_time"), bool):
            values["baseline_time"] = float(meta["baseline_time"])
        if unit is None:
            if isinstance(meta.get("time_unit"), str):
                values["time_unit"] = meta["time_unit"]
            elif len(units) == 1:
                values["time_unit"] = next(iter(units))
        if flag is None and isinstance(meta.get("redistribute"), bool):
            values["redistribute"] = meta["redistribute"]
        if impute is None and units:          # it has time points: the ETL of that time always interpolated
            values["impute"] = True
        if values:
            bind.execute(studies.update().where(studies.c.id == study_id).values(**values))


def downgrade() -> None:
    """Remove what 1.1 added. Conditions, errors and the new study columns are lost; log2fc values stay."""
    with op.batch_alter_table("observations") as batch:
        batch.drop_constraint("fk_observations_condition_ref", type_="foreignkey")
        batch.drop_index("ix_observations_condition_ref")
        for column in reversed(OBSERVATION_COLUMNS):
            batch.drop_column(column.name)
    with op.batch_alter_table("studies") as batch:
        for column in reversed(STUDY_COLUMNS):
            batch.drop_column(column.name)
    op.drop_index("ix_conditions_study_id", table_name="conditions")
    op.drop_table("conditions")
