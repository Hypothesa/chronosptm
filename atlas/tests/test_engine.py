"""The engine model of a run (atlas/build/engine.py and atlas/web/scripts/compile-model.mjs), on the reference fixture
(invented.PKT_BUNDLE, written by PhosKinTime on its synthetic study). Needs Node.js and `npm ci` in atlas/web."""
from __future__ import annotations

import io
import json
import math
import shutil
import subprocess
import zipfile
from pathlib import Path

import pyarrow as pa
import pyarrow.parquet as pq
import pytest

import invented
from atlas.build import engine as E

ROOT = Path(__file__).resolve().parents[2]
BASE = "by_reference.pkt/"
FILES = ("lifted.xml", "model.wasm", "model.json", "knobs.json", "parity.json")


def member(name: str, bundle: Path = invented.PKT_BUNDLE) -> bytes:
    with zipfile.ZipFile(bundle) as z:
        return z.read(BASE + name)


@pytest.fixture(scope="module")
def built(tmp_path_factory) -> Path:
    """The fixture run's engine/ folder, built the way the gather builds it."""
    dst = tmp_path_factory.mktemp("engine") / "engine"
    E.build(invented.PKT_BUNDLE, dst)
    return dst


def read(folder: Path, name: str) -> dict:
    return json.loads((folder / name).read_text())


def series(sim: dict, column: str) -> list[float]:
    i = sim["columns"].index(column)
    return [row[i] for row in sim["rows"]]


def sbml_parameters(xml: bytes) -> dict[str, str | None]:
    from lxml import etree

    root = etree.fromstring(xml)
    ns = {"s": root.nsmap[None]}
    return {p.get("id"): p.get("value") for p in root.iterfind("s:model/s:listOfParameters/s:parameter", ns)}


def test_lift_defaults_reproduce(built):
    assert sorted(p.name for p in built.iterdir()) == sorted(FILES)
    lifted = sbml_parameters((built / "lifted.xml").read_bytes())
    defaults = {"atlas_inh_K10001": 0.0, "atlas_ton_K10001": 0.0, "atlas_toff_K10001": 1e300,
                "atlas_pulse_toff_K10001": 1e300, "atlas_pulse_tau_K10001": 0.0,
                "atlas_w_K10001__P10001_S_5": 1.0, "atlas_w_K10001__P10001_T_9": 1.0,
                "atlas_w_K10001__P10002_Y_3": 1.0, "atlas_w_T10001__P10002": 1.0}
    assert {k: float(lifted[k]) for k in defaults} == defaults
    fitted = sbml_parameters(member("provenance/model/model.xml"))
    assert set(lifted) - set(fitted) == set(defaults)        # every other parameter is the fit's, unchanged
    assert all(lifted[k] == fitted[k] for k in fitted)
    import libsbml

    doc = libsbml.readSBMLFromString((built / "lifted.xml").read_text())
    assert doc.getNumErrors(libsbml.LIBSBML_SEV_ERROR) == 0 and doc.getNumErrors(libsbml.LIBSBML_SEV_FATAL) == 0
    p = read(built, "parity.json")
    # the run's own tolerances (config_resolved.yaml: raw_config.ode_abs_tol, ode_rel_tol), and the rule of the spec
    assert (p["atol"], p["rtol"], p["factor"]) == (1e-8, 1e-8, 100)
    assert p["reproduces"] is True and p["reason"] is None and p["n_failed"] == 0
    # 69 stored points: 3 sites and 3 proteins at 9 times, 2 mRNAs at 5, and the prescribed TF mRNA at 5
    assert p["n_compared"] == 69 and p["n_unmatched"] == 0
    assert isinstance(p["max_abs_diff"], float) and 0 <= p["max_abs_diff"] <= 100 * (1e-8 + 1e-8 * 2)
    assert {s["sbml_id"] for s in p["series"]} == {"X_P10001_S_5", "X_P10001_T_9", "X_P10002_Y_3", "Ptotal_P10001",
                                                   "Ptotal_P10002", "Ptotal_T10001", "R_P10001", "R_P10002",
                                                   "TFD_T10001"}


def stored_times() -> list[float]:
    return sorted({r["time"] for r in pq.read_table(io.BytesIO(member("tables/trajectories.parquet"))).to_pylist()})


def test_lift_knockout(built, tmp_path):
    times = sorted(set(stored_times()) | {t / 4 for t in range(1, 961)})
    knobs = read(built, "knobs.json")
    # the sites only K10001 phosphorylates (the brief: "a site that only K phosphorylates is 0 at every t > 0"; it
    # starts at its fitted X(0) > 0, so it decays from there instead: see docs/atlas/GAPS.md)
    kinases_of: dict[str, set[str]] = {}
    for e in knobs["edges"]:
        if e["kind"] == "kinase-site":
            kinases_of.setdefault(e["to"], set()).add(e["from"])
    only = sorted(s for s, ks in kinases_of.items() if ks == {"K10001"})
    assert only == ["P10001_S_5", "P10001_T_9", "P10002_Y_3"]
    fitted = E.simulate(built / "lifted.xml", tmp_path / "a", E.request(times, knobs["solver"]))
    out = E.simulate(built / "lifted.xml", tmp_path / "b", E.request(times, knobs["solver"], {"ck_K10001": 0.0}))
    atol, rtol = knobs["solver"]["atol"], knobs["solver"]["rtol"]
    value = {p["sbml_id"]: p["value"] for p in knobs["parameters"]}
    for site in only:
        protein = site.split("_")[0]
        inflow, x, x_fit = series(out, f"S_{site}"), series(out, f"X_{site}"), series(fitted, f"X_{site}")
        assert all(abs(s) <= atol for t, s in zip(times, inflow, strict=True) if t > 0)
        # with no inflow a site's form only decays: X(t) = X(0) exp(-(E + D + Dp) t)
        rate = value[f"E_{protein}"] + value[f"D_{protein}"] + value[f"Dp_{site}"]
        for t, got in zip(times, x, strict=True):
            want = x[0] * math.exp(-rate * t)
            assert abs(got - want) <= 100 * (atol + rtol * abs(want)), (site, t, got, want)
        assert abs(x[-1]) <= atol                                   # nothing of the site's form is left at t_end
        assert max(abs(a - b) for a, b in zip(x, x_fit, strict=True)) > 0.01   # and the knockout changed it


def test_lifted_parameters_act(built, tmp_path):
    knobs = read(built, "knobs.json")
    times = sorted(set(stored_times()) | {29.5, 30.0, 45.0, 90.0})
    run = lambda name, **values: E.simulate(built / "lifted.xml", tmp_path / name,
                                            E.request(times, knobs["solver"], values))
    fitted, knockout = run("fit"), run("ko", ck_K10001=0.0)
    inhibited = run("inh", atlas_inh_K10001=1.0)                   # inhibited to 0 over the whole time course
    assert series(inhibited, "X_P10001_S_5") == series(knockout, "X_P10001_S_5")
    window = run("window", atlas_inh_K10001=0.5, atlas_ton_K10001=30.0, atlas_toff_K10001=90.0)
    for t, a, b in zip(times, series(window, "Kt_K10001"), series(fitted, "Kt_K10001"), strict=True):
        assert a == (b * 0.5 if 30 <= t < 90 else b), t
    # the stimulus withdrawn at 30 min relaxes back to the unstimulated fold change 1 (PhosKinTime's pulse)
    drive = dict(zip(times, series(fitted, "K_K10001"), strict=True))
    for tau in (0.0, 60.0):
        pulse = run(f"pulse{tau}", atlas_pulse_toff_K10001=30.0, atlas_pulse_tau_K10001=tau)
        for t, got in zip(times, series(pulse, "K_K10001"), strict=True):
            want = drive[t] if t < 30 else 1.0 if tau == 0 else 1 + (drive[30.0] - 1) * math.exp(-(t - 30) / tau)
            assert got == pytest.approx(want, rel=1e-12, abs=1e-15), (tau, t)
    removed = run("edge", atlas_w_K10001__P10001_S_5=0.0)
    assert set(series(removed, "S_P10001_S_5")) == {0.0}
    assert series(removed, "S_P10002_Y_3") == series(fitted, "S_P10002_Y_3")
    no_tf = run("tf", atlas_w_T10001__P10002=0.0)
    assert set(series(no_tf, "TFinput_P10002")) == {0.0} and set(series(fitted, "TFinput_P10002")) != {0.0}


def test_knobs_json(built):
    knobs = read(built, "knobs.json")
    table = [r for r in pq.read_table(io.BytesIO(member("tables/parameters.parquet"))).to_pylist()
             if r["scenario"] == "fit" and r["sample_id"] == "best"]
    # every fitted parameter of tables/parameters.parquet, with its bounds and status as the bundle states them
    assert len(knobs["parameters"]) == len(table) == 20
    by_id = {p["id"]: p for p in knobs["parameters"]}
    for row in table:
        p = by_id[row["name"]]
        assert {k: p[k] for k in ("value", "lower", "upper", "status", "profile_lower", "profile_upper", "label")} == {
            k: row[k] for k in ("value", "lower", "upper", "status", "profile_lower", "profile_upper", "label")}
    assert by_id["c_k[K10001]"]["sbml_id"] == "ck_K10001" and by_id["A_i[P10001]"]["sbml_id"] == "A_P10001"
    assert by_id["Dp_i[P10001_S_5]"]["sbml_id"] == "Dp_P10001_S_5" and by_id["tf_scale"]["sbml_id"] == "tf_scale"
    assert {p["layer"] for p in knobs["parameters"]} == {"kinase", "mrna", "protein", "phospho"}
    # T10001 has no site, so no reaction uses its dephosphorylation rate: the page shows it, and setting it does nothing
    assert [p["id"] for p in knobs["parameters"] if not p["used"]] == ["E_i[T10001]"]
    assert by_id["E_i[T10001]"]["layer"] == "phospho"
    # the fitted SBML has 36 parameters: these 20, and 16 that its assignment rules compute (no knob can set those)
    fitted = sbml_parameters(member("provenance/model/model.xml"))
    rules = {"Kt_K10001", *(f"{v}_{p}" for v in ("Ptotal", "TFinput", "q", "synth") for p in ("P10001", "P10002",
                                                                                              "T10001")),
             "S_P10001_S_5", "S_P10001_T_9", "S_P10002_Y_3"}
    assert len(fitted) == 36 and set(fitted) == {p["sbml_id"] for p in knobs["parameters"]} | rules
    assert knobs["kinases"] == [{"id": "K10001", "label": None, "ck": "ck_K10001", "inh": "atlas_inh_K10001",
                                 "ton": "atlas_ton_K10001", "toff": "atlas_toff_K10001",
                                 "pulse_toff": "atlas_pulse_toff_K10001", "pulse_tau": "atlas_pulse_tau_K10001"}]
    assert knobs["genes"] == [{"id": g, "label": None, "A": f"A_{g}"} for g in ("P10001", "P10002", "T10001")]
    assert knobs["sites"] == [{"id": "P10001_S_5", "gene": "P10001", "label": "S_5"},
                              {"id": "P10001_T_9", "gene": "P10001", "label": "T_9"},
                              {"id": "P10002_Y_3", "gene": "P10002", "label": "Y_3"}]
    assert knobs["edges"] == [
        {"kind": "kinase-site", "from": "K10001", "to": s, "param": f"atlas_w_K10001__{s}", "value": 1.0}
        for s in ("P10001_S_5", "P10001_T_9", "P10002_Y_3")] + [
        {"kind": "tf-gene", "from": "T10001", "to": "P10002", "param": "atlas_w_T10001__P10002", "value": 1.0}]
    kinds = {(s["sbml_id"], s["kind"]) for s in knobs["species"]}
    assert kinds == {("Kt_K10001", "kinase"), ("X_P10001_S_5", "site"), ("X_P10001_T_9", "site"),
                     ("X_P10002_Y_3", "site"), ("TFD_T10001", "tf"), *((f"R_{g}", "mrna") for g in (
                         "P10001", "P10002", "T10001")), *((f"Ptotal_{g}", "protein") for g in (
                             "P10001", "P10002", "T10001"))}
    assert all(s["entity_id"] is None for s in knobs["species"])         # no join without the gather's export
    assert knobs["t_end"] == 240.0 and knobs["measured_times"] == [0.0, 0.5, 1.0, 5.0, 15.0, 30.0, 60.0, 120.0, 240.0]
    assert (knobs["solver"]["atol"], knobs["solver"]["rtol"]) == (1e-8, 1e-8)
    assert knobs["omitted"] == []


def perturbed(tmp: Path) -> Path:
    """A copy of the fixture bundle whose stored trajectory of site P10001 S5 is 0.1 % higher after t = 0."""
    table = pq.read_table(io.BytesIO(member("tables/trajectories.parquet")))
    rows = table.to_pylist()
    for r in rows:
        if r["psite"] == "S_5" and r["time"] > 0:
            r["value_pred"] *= 1.001
    buffer = io.BytesIO()
    pq.write_table(pa.Table.from_pylist(rows, schema=table.schema), buffer)
    out = tmp / invented.PKT_BUNDLE.name
    with zipfile.ZipFile(invented.PKT_BUNDLE) as src, zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as dst:
        for info in src.infolist():
            data = buffer.getvalue() if info.filename == BASE + "tables/trajectories.parquet" else src.read(info)
            dst.writestr(info, data)
    return out


def test_parity_failure_is_recorded(tmp_path):
    dst = tmp_path / "engine"
    E.build(perturbed(tmp_path), dst)
    p = read(dst, "parity.json")
    assert p["reproduces"] is False and p["n_failed"] == 8 and p["n_compared"] == 69   # 8 times after t = 0
    assert "8 of 69" in p["reason"] and p["max_abs_diff"] > 1e-4
    assert (dst / "knobs.json").is_file() and len(read(dst, "knobs.json")["parameters"]) == 20
    # parity() itself, on the stored table as given
    sim = E.simulate(dst / "lifted.xml", tmp_path / "again", E.request(stored_times(), read(dst, "knobs.json")[
        "solver"], selections=[s["sbml_id"] for s in p["series"]]))
    stored = pq.read_table(io.BytesIO(member("tables/trajectories.parquet")))
    layers = json.loads(member("manifest.json"))["layers"]
    assert E.parity(sim, stored, 1e-8, 1e-8, layers=layers)["reproduces"] is True
    worse = E.parity(sim, stored, 1e-8, 1e-8, layers=layers, factor=1e-6)
    assert worse["reproduces"] is False and worse["n_failed"] > 0 and worse["factor"] == 1e-6


def test_without_node_the_reason_is_recorded(tmp_path, capsys):
    dst = tmp_path / "engine"
    E.build(invented.PKT_BUNDLE, dst, node=None)
    assert sorted(p.name for p in dst.iterdir()) == ["knobs.json", "lifted.xml", "parity.json"]
    p = read(dst, "parity.json")
    assert p["reproduces"] is False and p["n_compared"] == 0 and "Node.js" in p["reason"]
    err = capsys.readouterr().err
    assert err.count("\n") == 1 and err.startswith("warning: ") and "Traceback" not in err


def test_sbmlsim_defaults_are_its_own(tmp_path):
    """The tolerances parity takes when a run's configuration states none: sbmlsim-core's own (openPetab defaults)."""
    web = ROOT / "atlas" / "web"
    probe = tmp_path / "defaults.mjs"
    probe.write_text(f"""
import {{ readFile }} from 'node:fs/promises'
import {{ readFileSync }} from 'node:fs'
import {{ createRequire }} from 'node:module'
const require = createRequire({json.dumps(str(web / 'package.json'))})
const dir = require.resolve('sbmlsim-core/package.json').replace(/package\\.json$/, '')
const {{ createCompiler }} = await import(dir + 'compile.mjs')
const {{ createRuntime }} = await import(dir + 'loader.mjs')
const {{ openPetab }} = await import(dir + 'petab.mjs')
const compiler = await createCompiler({{ compiler: await readFile(dir + 'runtime/compiler.wasm') }})
const runtime = await createRuntime({{ engine: await readFile(dir + 'runtime/engine.wasm'),
                                      mathlib: await readFile(dir + 'runtime/mathlib.wasm') }})
const files = JSON.parse(readFileSync(0, 'utf8'))
const problem = await openPetab({{ compiler, runtime, files }})
console.log(JSON.stringify(problem.defaults))
""")
    with zipfile.ZipFile(invented.PKT_BUNDLE) as z:
        files = {n[len(BASE + "petab/v2/"):]: z.read(n).decode() for n in z.namelist()
                 if n.startswith(BASE + "petab/v2/") and not n.endswith("/")}
    out = subprocess.run([shutil.which("node"), str(probe)], input=json.dumps(files), capture_output=True, text=True,
                         check=True)
    defaults = json.loads(out.stdout)
    assert (defaults["absoluteTolerance"], defaults["relativeTolerance"]) == (E.SBMLSIM_DEFAULTS["atol"],
                                                                              E.SBMLSIM_DEFAULTS["rtol"])


def test_without_tolerances_parity_takes_sbmlsim_defaults(tmp_path):
    import yaml

    config = yaml.safe_load(member("provenance/config_resolved.yaml"))
    for key in ("ode_abs_tol", "ode_rel_tol"):
        config.pop(key, None)
        config["raw_config"].pop(key)
    out = tmp_path / invented.PKT_BUNDLE.name
    with zipfile.ZipFile(invented.PKT_BUNDLE) as src, zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as dst:
        for info in src.infolist():
            data = (yaml.safe_dump(config).encode() if info.filename == BASE + "provenance/config_resolved.yaml"
                    else src.read(info))
            dst.writestr(info, data)
    E.build(out, tmp_path / "engine")
    knobs, p = read(tmp_path / "engine", "knobs.json"), read(tmp_path / "engine", "parity.json")
    assert (knobs["solver"]["atol"], knobs["solver"]["rtol"]) == (None, None)
    assert (p["atol"], p["rtol"]) == (E.SBMLSIM_DEFAULTS["atol"], E.SBMLSIM_DEFAULTS["rtol"])
    assert "sbmlsim-core" in p["tolerances"] and p["n_compared"] == 69
