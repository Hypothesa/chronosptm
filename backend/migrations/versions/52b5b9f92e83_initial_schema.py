"""initial schema

Revision ID: 52b5b9f92e83
Revises: 
Create Date: 2026-03-19 00:42:13.717320

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '52b5b9f92e83'
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Create the full schema on an empty database.

    A database whose tables the API created at startup already has it: run ``alembic stamp`` there instead
    (see "Database Migrations" in README.md).
    """
    op.create_table(
        "studies",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=True),
        sa.Column("author_year", sa.String(length=64), nullable=True),
        sa.Column("study_metadata", sa.String(), nullable=True),
        sa.Column("disease_doid", sa.String(length=64), nullable=False),
        sa.Column("condition", sa.String(length=255), nullable=True),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_studies_id", "studies", ["id"])
    op.create_index("ix_studies_disease_doid", "studies", ["disease_doid"])

    op.create_table(
        "ptm_targets",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("uniprot_id", sa.String(length=32), nullable=False),
        sa.Column("gene_name", sa.String(length=64), nullable=False),
        sa.Column("modification_type", sa.String(length=64), nullable=False),
        sa.Column("residue", sa.String(length=8), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_ptm_targets_id", "ptm_targets", ["id"])
    op.create_index("ix_ptm_targets_uniprot_id", "ptm_targets", ["uniprot_id"])
    op.create_index("ix_ptm_targets_gene_name", "ptm_targets", ["gene_name"])
    op.create_index("ix_ptm_targets_modification_type", "ptm_targets", ["modification_type"])
    op.create_index("ix_ptm_targets_residue", "ptm_targets", ["residue"])

    op.create_table(
        "timepoints",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("study_id", sa.Integer(), nullable=False),
        sa.Column("time_value", sa.Float(), nullable=False),
        sa.Column("time_unit", sa.String(length=32), nullable=False),
        sa.ForeignKeyConstraint(["study_id"], ["studies.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_timepoints_id", "timepoints", ["id"])
    op.create_index("ix_timepoints_study_id", "timepoints", ["study_id"])

    op.create_table(
        "observations",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("ptm_target_id", sa.Integer(), nullable=False),
        sa.Column("timepoint_id", sa.Integer(), nullable=False),
        sa.Column("log2fc", sa.Float(), nullable=False),
        sa.Column("is_imputed", sa.Boolean(), nullable=False),
        sa.ForeignKeyConstraint(["ptm_target_id"], ["ptm_targets.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["timepoint_id"], ["timepoints.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_observations_id", "observations", ["id"])
    op.create_index("ix_observations_ptm_target_id", "observations", ["ptm_target_id"])
    op.create_index("ix_observations_timepoint_id", "observations", ["timepoint_id"])


def downgrade() -> None:
    """Drop the full schema, including all data in it."""
    op.drop_table("observations")
    op.drop_table("timepoints")
    op.drop_table("ptm_targets")
    op.drop_table("studies")
