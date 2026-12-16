"""Tests of the pure ETL steps (no database). Expected failures document KNOWN_ISSUES; with strict=True a fix makes
the test report an unexpected pass, which is the cue to remove the marker."""
import numpy as np
import pandas as pd
import pytest

PANDAS3 = int(pd.__version__.split(".")[0]) >= 3


@pytest.fixture
def etl(etl_module):
    return etl_module.ETLProcessor({"a1": 0.0, "a2": 0.0, "b": 1.0, "c": 2.0}, "hours")


@pytest.mark.parametrize("text,expected", [
    ("Phospho (STY) Y694", ("Phosphorylation", "Y694")),
    ("pY694", ("Phosphorylation", "Y694")),
    ("Acetyl (K) K120", ("Acetylation", "K120")),
    ("Ubiquitination K48", ("Ubiquitination", "K48")),
])
def test_standardize_ptm(etl, text, expected):
    assert etl._standardize_ptm(text) == expected


@pytest.mark.xfail(strict=True, reason="KNOWN_ISSUES C-08: 'p' substring match labels unknown modifications phosphorylation")
def test_unknown_modification_is_not_phosphorylation(etl):
    assert etl._standardize_ptm("Palmitoyl C12")[0] == "Unknown"


def test_replicates_are_aggregated_by_median(etl):
    df = pd.DataFrame({"a1": [1.0, 2.0], "a2": [3.0, 10.0], "b": [4.0, 5.0], "c": [8.0, 9.0], "junk": [0, 0]})
    agg, times = etl._aggregate_replicates(df)
    assert times == [0.0, 1.0, 2.0]
    assert agg[0.0].tolist() == [2.0, 6.0]            # median of two replicates = their mean


def test_aggregate_requires_matching_columns(etl):
    with pytest.raises(ValueError):
        etl._aggregate_replicates(pd.DataFrame({"x": [1.0]}))


@pytest.mark.xfail(PANDAS3, strict=True, reason="KNOWN_ISSUES C-01: DataFrame.applymap removed in pandas 3")
def test_baseline_is_dropped_and_log2(etl):
    agg = pd.DataFrame({0.0: [1.0, 4.0], 1.0: [2.0, 1.0], 2.0: [8.0, 4.0]})
    fc = etl._baseline_normalize(agg, 0.0)
    assert list(fc.columns) == [1.0, 2.0]              # baseline column is not stored
    assert fc.loc[0].tolist() == [1.0, 3.0]            # log2(2/1), log2(8/1)
    assert fc.loc[1].tolist() == [-2.0, 0.0]


@pytest.mark.xfail(PANDAS3, strict=True, reason="KNOWN_ISSUES C-01")
def test_missing_baseline_time_raises(etl):
    with pytest.raises(ValueError):
        etl._baseline_normalize(pd.DataFrame({1.0: [1.0]}), 0.0)


def test_imputation_flags_and_row_drop(etl):
    df = pd.DataFrame({1.0: [1.0, np.nan, np.nan], 2.0: [np.nan, np.nan, 3.0], 3.0: [3.0, 5.0, np.nan]})
    out, flags = etl._impute_missing(df)
    assert out.loc[0].tolist() == [1.0, 2.0, 3.0] and flags.loc[0].tolist() == [False, True, False]
    assert 1 not in out.index
