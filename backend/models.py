"""
SQLAlchemy models for the ChronosPTM backend.

The database schema is normalized into four core tables:

* ``Study`` – holds high-level metadata about each time‑series experiment, including the
  disease ontology ID and any experimental condition.
* ``Timepoint`` – represents a single time measurement within a study. Each timepoint
  belongs to a specific study and captures the numeric value and unit (e.g., hours, days).
* ``PTMTarget`` – uniquely identifies a modified protein residue. It stores the
  UniProt accession, gene name, modification type (e.g., phosphorylation,
  acetylation), and the specific residue (e.g., ``S473``).
* ``Observation`` – captures the quantitative measurement (log2 fold change) for a
  specific PTM target at a given timepoint. An ``Observation`` also flags whether the
  value was imputed during data processing.

Relationships are defined to enable convenient joins between studies, timepoints,
targets and observations. Cascading deletes ensure that removing a study will
cascade to its timepoints and observations, preserving referential integrity.
"""

from sqlalchemy import Boolean, Column, Float, ForeignKey, Integer, String
from sqlalchemy.orm import relationship

from backend.database import Base


class Study(Base):
    """Represents a single experiment or dataset.

    Attributes
    ----------
    id : int
        Primary key.
    name : str
        Optional human‑readable name for the study.
    metadata : str | None
        Freeform JSON or text with additional metadata about the study.
    disease_doid : str
        Disease Ontology Identifier (DOID) associated with the study.
    condition : str | None
        Experimental condition (e.g., drug treatment).
    timepoints : list[Timepoint]
        Collection of timepoints associated with this study.
    """

    __tablename__ = "studies"

    id: int = Column(Integer, primary_key=True, index=True)
    name: str = Column(String(255), nullable=True)
    author_year: str | None = Column(String(64), nullable=True)
    study_metadata: str | None = Column(String, nullable=True)
    disease_doid: str = Column(String(64), nullable=False, index=True)
    condition: str | None = Column(String(255), nullable=True)

    # Relationship to timepoints; cascade deletes to remove orphaned rows
    timepoints = relationship(
        "Timepoint",
        back_populates="study",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class Timepoint(Base):
    """Represents a discrete time measurement within a study."""

    __tablename__ = "timepoints"

    id: int = Column(Integer, primary_key=True, index=True)
    study_id: int = Column(
        Integer,
        ForeignKey("studies.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    time_value: float = Column(Float, nullable=False)
    time_unit: str = Column(String(32), nullable=False)

    # Relationship back to the owning study
    study = relationship("Study", back_populates="timepoints")

    # Observations recorded at this timepoint
    observations = relationship(
        "Observation",
        back_populates="timepoint",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class PTMTarget(Base):
    """Represents a protein post‑translational modification site."""

    __tablename__ = "ptm_targets"

    id: int = Column(Integer, primary_key=True, index=True)
    uniprot_id: str = Column(String(32), nullable=False, index=True)
    gene_name: str = Column(String(64), nullable=False, index=True)
    modification_type: str = Column(String(64), nullable=False, index=True)
    residue: str = Column(String(8), nullable=False, index=True)

    # Observations linking this PTM target to specific timepoints
    observations = relationship(
        "Observation",
        back_populates="ptm_target",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class Observation(Base):
    """Quantitative measurement of a PTM target at a given timepoint."""

    __tablename__ = "observations"

    id: int = Column(Integer, primary_key=True, index=True)
    ptm_target_id: int = Column(
        Integer,
        ForeignKey("ptm_targets.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    timepoint_id: int = Column(
        Integer,
        ForeignKey("timepoints.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    log2fc: float = Column(Float, nullable=False)
    is_imputed: bool = Column(Boolean, default=False, nullable=False)

    # Back‑references for easy joins
    ptm_target = relationship("PTMTarget", back_populates="observations")
    timepoint = relationship("Timepoint", back_populates="observations")
