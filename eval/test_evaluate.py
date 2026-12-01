#!/usr/bin/env python3
"""Checks for the evaluation. Run with `python3 eval/test_evaluate.py` or pytest.

The first group needs nothing but numpy. The second group needs the pinned
PKSmart table (fetched on first use) and is skipped when it cannot be reached.
"""

from __future__ import annotations

import json
import math
import re
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
REPO = HERE.parent
sys.path.insert(0, str(HERE))

import cross_species as xs  # noqa: E402
import evaluate as ev  # noqa: E402
import report  # noqa: E402


class Skip(Exception):
    pass


def close(a, b, tol=1e-9):
    return abs(a - b) <= tol


def one_compound(cl, vd, human_cl=1.0, human_vd=1.0):
    table = {"name": ["x"], "n": 1}
    for sp, c, v in zip(ev.SPECIES, cl, vd):
        table[sp + "_CL_mL_min_kg"] = np.array([c])
        table[sp + "_VDss_L_kg"] = np.array([v])
    table["human_CL_mL_min_kg"] = np.array([human_cl])
    table["human_VDss_L_kg"] = np.array([human_vd])
    return table


# ------------------------------------------------------------ no data needed


def test_metrics_by_hand():
    # Errors of 2-fold, none and 4-fold. With L = log10(2): GMFE = 10^(3L/3) = 2,
    # SS_res = 5 L^2, SS_tot = (2/3) L^2, so R^2 = 1 - 7.5.
    pred, obs = np.array([2.0, 1.0, 8.0]), np.array([1.0, 1.0, 2.0])
    m = ev.point_metrics(np.log10(pred / obs), np.log10(obs))
    assert close(m["gmfe"], 2.0)
    assert close(m["bias_fold"], 2.0)
    assert close(m["within_2x"], 2 / 3)
    assert close(m["within_3x"], 2 / 3)
    assert close(m["r2_log10"], -6.5)


def test_single_species_is_the_readme_formula():
    # README: CL_human = CL_animal x (W_animal / W_human)^0.25
    got = ev.scale_single(np.array([8.3]), 5.0, 70.0, 0.75)[0]
    assert close(got, 8.3 * (5.0 / 70.0) ** 0.25)


def test_worked_example_matches_the_prediction_screen():
    # The sample compound on prediction.html and the "Load worked example" button.
    table = one_compound(cl=(31.9, 11.1, 8.3), vd=(2.1, 1.8, 1.6))
    mask = np.array([True])
    cl = ev.predict(table, mask, "cl", ev.SPECIES)
    assert round(cl["rat"][0], 1) == 7.8
    assert round(cl["dog"][0], 1) == 6.8
    assert round(cl["monkey"][0], 1) == 4.3
    assert round(cl["multi_fixed"][0], 1) == 6.1
    assert round(cl["multi_fit"][0], 1) == 4.6
    assert round(cl["multi_fit_exponent"][0], 2) == 0.66
    vd = ev.predict(table, mask, "vdss", ev.SPECIES)
    assert round(vd["geo_mean"][0], 1) == 1.8


def test_fixed_exponent_is_geometric_mean_of_single_species():
    table = one_compound(cl=(40.0, 9.0, 12.0), vd=(1.0, 1.0, 1.0))
    cl = ev.predict(table, np.array([True]), "cl", ev.SPECIES)
    singles = [cl[sp][0] for sp in ev.SPECIES]
    assert close(cl["multi_fixed"][0], math.exp(sum(map(math.log, singles)) / 3), 1e-12)
    assert close(cl["arith_mean"][0], sum(singles) / 3, 1e-12)


def test_fit_recovers_an_exact_power_law():
    weights = np.array([0.25, 10.0, 5.0])
    totals = (3.0 * weights**0.8)[None, :]
    a, b = ev.fit_power_law(weights, totals)
    assert close(a[0], 3.0, 1e-9) and close(b[0], 0.8, 1e-9)


def test_calibrated_fold_uses_the_corrected_rank():
    abs_e = np.log10(np.array([1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9]))
    assert close(ev.calibrated_fold(abs_e, 0.80), 1.8, 1e-9)  # ceil(10 * 0.80) = 8th
    assert close(ev.calibrated_fold(abs_e, 0.90), 1.9, 1e-9)  # ceil(10 * 0.90) = 9th
    assert ev.calibrated_fold(abs_e, 0.95) == math.inf  # needs a 10th point


def test_over_prediction_bound_is_one_sided():
    e = np.log10(np.array([0.2, 0.5, 0.8, 1.0, 1.0, 1.5, 2.0, 3.0, 4.0]))
    assert close(ev.over_prediction_bound(e, 0.90), 4.0, 1e-9)
    assert close(ev.over_prediction_bound(e, 0.80), 3.0, 1e-9)


def test_wilson_interval():
    lo, hi = ev.wilson(5, 10)
    assert close(lo, 0.2366, 5e-4) and close(hi, 0.7634, 5e-4)


def test_constants_are_in_step_with_the_interface():
    js = (REPO / "assets" / "app.js").read_text(encoding="utf-8")
    for key, sp in (("rat", "rat"), ("dog", "dog"), ("mky", "monkey")):
        m = re.search(r"key: '%s',.*?gmfeCl: ([\d.]+), gmfeVss: ([\d.]+)" % key, js)
        assert m, key
        assert float(m.group(1)) == ev.APP_GMFE["cl"][sp]
        assert float(m.group(2)) == ev.APP_GMFE["vdss"][sp]
    for key, row in (("multifixed", "multi_fixed"), ("multifit", "multi_fit")):
        # [^}]* keeps the match inside one object literal.
        m = re.search(r"key: '%s',[^}]*?gmfeCl: ([\d.]+), gmfeVss: ([\d.]+)" % key, js)
        assert m, key
        assert float(m.group(1)) == ev.APP_GMFE["cl"][row], key
        assert float(m.group(2)) == ev.APP_GMFE["vdss"][row], key
    # The prediction screen carries the same fold errors under other names.
    for key, row in (("monkey", "monkey"), ("multifit", "multi_fit"), ("multifixed", "multi_fixed"), ("dog", "dog"), ("rat", "rat")):
        m = re.search(r"key: '%s',.*?clGmfe: ([\d.]+), vssGmfe: ([\d.]+)" % key, js)
        assert m, key
        assert float(m.group(1)) == ev.APP_GMFE["cl"][row], key
        assert float(m.group(2)) == ev.APP_GMFE["vdss"][row], key
    # The order in which the entry screen picks a method.
    assert "var ORDER = ['mky', 'multifixed', 'dog', 'rat', 'multifit'];" in js
    assert [s["app_row"] for s in ev.SITUATIONS] == ["monkey", "multi_fixed", "dog", "rat"]
    # Default body weights on the entry screen.
    html = (REPO / "new-compound.html").read_text(encoding="utf-8")
    for el, sp in (("nc-rat-bw", "rat"), ("nc-dog-bw", "dog"), ("nc-mky-bw", "monkey")):
        m = re.search(r'id="%s"[^>]*value="([\d.]+)"' % el, html)
        assert m and float(m.group(1)) == ev.WEIGHT_KG[sp], el
    m = re.search(r'id="nc-human-bw"[^>]*value="([\d.]+)"', html)
    assert m and float(m.group(1)) == ev.HUMAN_KG


def test_cross_species_methods_by_hand():
    one = np.array([8.3])
    # Allometry in either direction is the same law as the human projection.
    assert close(xs.project("cl", "allometry", one, "monkey", "human")[0], ev.scale_single(one, 5.0, 70.0, 0.75)[0])
    assert close(xs.project("cl", "allometry", one, "human", "rat")[0], 8.3 * (70.0 / 0.25) ** 0.25)
    assert close(xs.project("cl", "flow", one, "rat", "dog")[0], 8.3 * 30.9 / 55.2)
    got = xs.project("cl", "unbound", one, "dog", "human", np.array([0.2]), np.array([0.1]))[0]
    assert close(got, 8.3 / 0.2 * 0.1 * (10.0 / 70.0) ** 0.25)
    assert close(xs.project("vdss", "per_kg", one, "rat", "monkey")[0], 8.3)
    assert close(xs.project("vdss", "unbound", one, "rat", "monkey", np.array([0.5]), np.array([0.25]))[0], 4.15)


def test_rule_of_exponents_branches():
    sources = ("rat", "dog", "monkey")
    w = np.array([xs.WEIGHT_KG[sp] for sp in sources])
    # An exact power law with b = 0.65 stays on simple allometry.
    per_kg = (2.0 * w**0.65 / w)[None, :]
    got, b = xs.rule_of_exponents(per_kg, sources, "human")
    assert close(b[0], 0.65, 1e-9) and close(got[0], 2.0 * 70.0**0.65 / 70.0, 1e-9)
    # With b near 0.83 it switches to the MLP correction, which is exact when
    # CL x MLP is itself a power law.
    mlp = np.array([xs.mlp_years(xs.BRAIN_KG[sp], xs.WEIGHT_KG[sp]) for sp in sources])
    per_kg = (3.0 * w**1.3 / mlp / w)[None, :]
    got, b = xs.rule_of_exponents(per_kg, sources, "human")
    assert 0.70 < b[0] <= 1.0
    assert close(got[0], 3.0 * 70.0**1.3 / xs.mlp_years(1.45, 70.0) / 70.0, 1e-9)
    # Sacher's equation gives the textbook human figure of about 93 years.
    assert abs(xs.mlp_years(1.53, 70.0) - 93.4) < 0.5


def test_tang_and_oie_tozer_by_hand():
    sources = ("rat", "dog")
    w = np.array([0.25, 10.0])
    per_kg = (5.0 * w**0.75 / w)[None, :]
    got = xs.tang(per_kg, sources, np.array([0.2]), np.array([0.1]))[0]
    assert close(got, 33.35 * (5.0 / 2.0) ** 0.77 / 70.0, 1e-9)
    # Same binding in both species gives back the source volume.
    v = xs.oie_tozer(np.array([1.5]), np.array([0.3]), np.array([0.3]))[0]
    assert close(v, 1.5, 1e-12)
    # A source volume below plasma plus extracellular space falls back to per kg.
    assert close(xs.oie_tozer(np.array([0.05]), np.array([0.9]), np.array([0.1]))[0], 0.05)


def test_bias_correction_never_uses_the_compound_it_corrects():
    e = np.log10(np.array([2.0] * 9 + [200.0]))
    out = xs.cross_validated_correction(e, ("t",))
    # The outlier's correction is estimated only from the 2-fold errors.
    assert close(out[-1], math.log10(100.0), 1e-9)


def test_cross_species_constants_are_in_step_with_the_interface():
    js = (REPO / "assets" / "translate.js").read_text(encoding="utf-8")
    for sp in xs.SPECIES:
        m = re.search(
            r"key: '%s',\s+label: '[^']+',\s+bw: ([\d.]+),\s+q: ([\d.]+), km: \d+,\s+brain: ([\d.]+),\s+data: '%s'" % (sp, sp), js
        )
        assert m, sp
        assert float(m.group(1)) == xs.WEIGHT_KG[sp], sp
        assert float(m.group(2)) == xs.LIVER_FLOW[sp], sp
        assert float(m.group(3)) == xs.BRAIN_KG[sp], sp
    assert "var DATA_ORDER = ['%s'];" % "', '".join(xs.SPECIES) in js
    m = re.search(r"var OT = \{ vp: ([\d.]+), ve: ([\d.]+), vr: ([\d.]+), rei: ([\d.]+) \};", js)
    assert m and tuple(map(float, m.groups())) == tuple(xs.OIE_TOZER[k] for k in ("vp", "ve", "vr", "rei"))
    assert "33.35 * Math.pow(ft.a / (rat.fu / tgt.fu), 0.77)" in js


# -------------------------------------------------------- pinned table needed

_RESULTS = None


def results():
    global _RESULTS
    if _RESULTS is None:
        try:
            path = ev.fetch_table(HERE / ".cache")
        except Exception as exc:  # offline, proxy, etc.
            raise Skip("pinned table not reachable: %s" % exc)
        assert ev.sha256(path) == ev.DATA_SHA256, "pinned table has changed"
        _RESULTS = ev.strip_private(ev.run(ev.load_table(path)))
    return _RESULTS


def test_species_coverage_matches_the_card():
    counts = results()["coverage_counts"]
    for species, n in ev.CARD_COVERAGE.items():
        assert counts["+".join(species)] == n, species


def test_accuracy_tables_match_the_card():
    for endpoint in ("cl", "vdss"):
        for row in report.reproduction_rows(results(), ev.CARD, endpoint):
            assert row["ok"], (endpoint, row)


def test_committed_results_are_current():
    committed = json.loads((HERE / "results" / "metrics.json").read_text(encoding="utf-8"))
    fresh = results()
    for key in ("scenarios", "situations", "transfer", "app_ranges_reference", "coverage_counts"):
        assert committed[key] == fresh[key], key


def test_model_card_section_is_current():
    committed = json.loads((HERE / "results" / "metrics.json").read_text(encoding="utf-8"))
    html = (REPO / "model-card.html").read_text(encoding="utf-8")
    assert report.splice_card(html, report.card_html(committed)) == html


_CROSS = None


def cross():
    global _CROSS
    if _CROSS is None:
        results()  # skips when the table cannot be reached
        table = xs.load_table(ev.fetch_table(HERE / ".cache"))
        _CROSS = ev.strip_private(xs.run(table))
    return _CROSS


def test_cross_species_human_rows_match_the_main_evaluation():
    # Monkey to human by allometry is the card's monkey row, scored on every
    # compound with monkey and human clearance.
    mine = cross()["scenarios"]["monkey>human"]["endpoints"]["cl"]["methods"]["monkey:allometry"]
    theirs = results()["scenarios"]["monkey|all"]["endpoints"]["cl"]["methods"]["monkey"]
    assert mine["n"] == 122 and close(mine["gmfe"], theirs["gmfe"], 0.05)


def test_committed_cross_species_results_are_current():
    fresh = cross()
    committed = json.loads((HERE / "results" / "cross_species.json").read_text(encoding="utf-8"))
    assert committed["scenarios"] == fresh["scenarios"]
    assert xs.JS_PATH.read_text(encoding="utf-8") == xs.js_module(xs.compact(fresh))
    assert (HERE / "results" / "CROSS_SPECIES.md").read_text(encoding="utf-8") == xs.markdown(fresh)
    table_path = ev.fetch_table(HERE / ".cache")
    assert xs.REFERENCE_PATH.read_text(encoding="utf-8") == xs.reference_module(xs.reference_compounds(table_path))


# -------------------------------------------------------------------- runner


def _wrap_for_pytest():
    """Turn Skip into pytest.skip when running under pytest."""
    try:
        import pytest
    except ImportError:
        return
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):

            def wrapped(fn=fn):
                try:
                    fn()
                except Skip as exc:
                    pytest.skip(str(exc))

            wrapped.__name__ = name
            globals()[name] = wrapped


if __name__ == "__main__":
    failed = 0
    for name, fn in list(globals().items()):
        if not (name.startswith("test_") and callable(fn)):
            continue
        try:
            fn()
            print("ok    ", name)
        except Skip as exc:
            print("skip  ", name, "-", exc)
        except AssertionError as exc:
            failed += 1
            print("FAIL  ", name, exc)
    sys.exit(1 if failed else 0)
else:
    _wrap_for_pytest()
