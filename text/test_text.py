#!/usr/bin/env python3
"""Checks for the label-text tools. Run with `python3 text/test_text.py` or pytest.

Nothing here needs the network or the PKSmart table. The analysis tests build a synthetic
world in which one property is planted to worsen scaling error, and check that it is found
while unrelated properties mostly are not.
"""
from __future__ import annotations

import math
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / "eval"))

import analyze  # noqa: E402
import evaluate as ev  # noqa: E402
import extract as ex  # noqa: E402
import labels as lb  # noqa: E402


def close(a, b, tol=1e-9):
    return abs(a - b) <= tol


def best(text, kind, **kw):
    return ex.choose(ex.extract_mentions(text), kind, **kw)


# ------------------------------------------------------------- unit handling


def test_clearance_unit_conversions_by_hand():
    assert close(best("Clearance was 14.0 L/h.", "cl")["value"], 14.0 * 1000 / 60 / 70)
    assert close(best("Clearance was 95 mL/min.", "cl")["value"], 95 / 70)
    assert close(best("Clearance was 1,200 mL/min.", "cl")["value"], 1200 / 70)
    assert close(best("Clearance was 1.2 L/min.", "cl")["value"], 1200 / 70)
    assert close(best("Clearance was 0.21 L/h/kg.", "cl")["value"], 0.21 * 1000 / 60)
    assert close(best("Clearance was 7 mL/min/kg.", "cl")["value"], 7.0)
    assert close(best("Clearance was 4200 mL/h.", "cl")["value"], 4200 / 60 / 70)


def test_other_common_unit_spellings():
    assert close(best("Clearance was 7 mL/kg/min.", "cl")["value"], 7.0)
    assert close(best("Clearance was 0.3 L/kg/h.", "cl")["value"], 0.3 * 1000 / 60)
    assert close(best("Mean clearance was 25.3 (± 6.1) L/h.", "cl")["value"], 25.3 * 1000 / 60 / 70)
    assert close(best("Mean clearance was 25.3 ± 6.1 L/h.", "cl")["value"], 25.3 * 1000 / 60 / 70)


def test_volume_and_half_life_units():
    assert close(best("The volume of distribution at steady state was 105 L.", "vss")["value"], 1.5)
    assert close(best("Volume of distribution was 0.35 L/kg.", "vss")["value"], 0.35)
    assert close(best("Vss was 800 mL/kg.", "vss")["value"], 0.8)
    assert close(best("The half-life was 150 minutes.", "t_half")["value"], 2.5)
    assert close(best("The terminal half-life is 6.5 hours.", "t_half")["value"], 6.5)
    assert close(best("The half-life is 2 days.", "t_half")["value"], 48.0)


def test_volume_in_litres_is_not_confused_with_a_rate():
    # "40 L/h" belongs to clearance and must not be read as a 40 L volume.
    assert best("Volume of distribution was 40 L/h.", "vss") is None


def test_range_is_geometric_midpoint_and_flagged():
    v = best("Total body clearance ranged from 10 to 14 mL/min/kg following intravenous dosing.", "cl")
    assert close(v["value"], math.sqrt(140)) and v["is_range"] and v["confidence"] == "high"


# --------------------------------------------------- what must NOT be used


def test_apparent_values_are_rejected():
    t = "After oral administration, the apparent clearance (CL/F) was 30 L/h and Vz/F was 400 L."
    assert best(t, "cl") is None and best(t, "vss") is None
    assert best(t, "cl", min_conf="low")["confidence"] == "low"  # still recorded, never used by default


def test_renal_clearance_and_subpopulations_are_not_the_adult_figure():
    t = "The systemic clearance was 95 mL/min intravenously. Renal clearance was 80 mL/min."
    assert close(best(t, "cl")["value"], 95 / 70)
    t = "In pediatric patients, clearance was 8.0 L/h. In healthy adults, the clearance was 5.0 L/h."
    assert close(best(t, "cl")["value"], 5.0 * 1000 / 60 / 70)
    assert best("In patients with renal impairment, clearance was 2 L/h.", "cl") is None


def test_conflict_is_flagged_not_hidden():
    v = best("Clearance was 4 mL/min/kg in study A. In study B clearance was 8 mL/min/kg.", "cl")
    assert close(v["value"], 6.0) and v["conflict"] and v["n_candidates"] == 2


# ----------------------------------------------------- binding and fractions


def test_binding_to_fu_and_censoring():
    r = ex.extract_drug("Greater than 99% of the drug is bound to plasma proteins.")
    assert close(r["fu"]["value"], 0.01) and r["fu"]["censored"] == "lt" and r["flags"]["high_binding"]
    r = ex.extract_drug("Less than 10% is bound to plasma proteins.")
    assert close(r["fu"]["value"], 0.90) and r["fu"]["censored"] == "gt" and r["flags"]["low_binding"]
    r = ex.extract_drug("Plasma protein binding is approximately 97%.")
    assert close(r["fu"]["value"], 0.03) and r["fu"]["censored"] == ""


def test_bioavailability_and_unchanged_in_urine():
    t = "Absolute oral bioavailability is 45%. Approximately 2% of the dose is excreted unchanged in the urine."
    r = ex.extract_drug(t)
    assert close(r["values"]["f_oral"]["value"], 0.45) and r["values"]["f_oral"]["confidence"] == "high"
    assert close(r["values"]["fe"]["value"], 0.02)
    assert ex.choose(ex.extract_mentions("The relative bioavailability with food was 120%."), "f_oral") is None


# ---------------------------------------------------------------- mechanism


def test_cyp_substrate_vs_perpetrator():
    f = ex.extract_drug("It is extensively metabolized by CYP3A4 and by glucuronidation.")["flags"]
    assert f["cyp3a"] and f["cyp_substrate_any"] and f["ugt"] and f["metabolic_dominant"]
    f = ex.extract_drug("It is a strong inhibitor of CYP3A4. It inhibits CYP2D6-mediated metabolism of other drugs.")["flags"]
    assert not f["cyp3a"] and not f["cyp2d6"] and not f["cyp_substrate_any"]


def test_renal_dominance_from_text_or_fraction():
    f = ex.extract_drug("The drug is primarily eliminated by the kidneys.")["flags"]
    assert f["renal_dominant"] and not f["metabolic_dominant"]
    f = ex.extract_drug("About 70% of the dose is excreted unchanged in urine.")["flags"]
    assert f["renal_dominant"]
    f = ex.extract_drug("Less than 70% of the dose is excreted unchanged in urine.")["flags"]
    assert not f["renal_dominant"]  # an upper bound says nothing about dominance


def test_nonlinear_is_not_triggered_by_proportional():
    assert ex.extract_drug("Exposure increases more than dose-proportionally.")["flags"]["nonlinear"]
    assert not ex.extract_drug("Pharmacokinetics are dose-proportional.")["flags"]["nonlinear"]


# ---------------------------------------------------------------- labels


def test_name_normalisation():
    assert lb.normalize_name("Verapamil HCl (Calan)") == "verapamil"
    assert lb.normalize_name("Amlodipine Besylate") == "amlodipine"
    assert lb.normalize_name("  Warfarin  Sodium ") == "warfarin"


def test_parse_response_prefers_human_rx_and_section_12_3():
    payload = {"results": [
        {"openfda": {"product_type": ["HUMAN OTC DRUG"]}, "pharmacokinetics": ["short text here ok."]},
        {"openfda": {"product_type": ["HUMAN PRESCRIPTION DRUG"], "brand_name": ["B"], "generic_name": ["G"], "spl_set_id": ["abc"]},
         "pharmacokinetics": ["Clearance was 5 mL/min/kg.", "Half-life was 3 hours."],
         "clinical_pharmacology": ["Much longer general section " * 20]},
    ]}
    hit = lb.parse_response(payload)
    assert hit["field"] == "pharmacokinetics" and "HUMAN PRESCRIPTION" in hit["product_type"] and hit["set_id"] == "abc"
    assert lb.parse_response({"results": [{"openfda": {}}]}) is None


# ------------------------------------------------- label fetching, offline


def _http_error(code):
    import urllib.error
    return urllib.error.HTTPError("http://x", code, "err", None, None)


def _scripted(responses):
    """A stand-in for labels._open that returns or raises each scripted item in turn."""
    calls = {"n": 0}

    def fake(url):
        item = responses[min(calls["n"], len(responses) - 1)]
        calls["n"] += 1
        if isinstance(item, Exception):
            raise item
        return item

    return fake, calls


def test_server_errors_are_retried_then_succeed():
    # The failure from the first live run: a transient 500 in the middle of 371 names.
    ok = {"results": [{"pharmacokinetics": ["Clearance was 5 mL/min/kg."]}]}
    fake, calls = _scripted([_http_error(500), _http_error(503), ok])
    orig = lb._open
    lb._open = fake
    try:
        assert lb._get("http://x", sleep=lambda s: None) == ok and calls["n"] == 3
    finally:
        lb._open = orig


def test_persistent_server_error_raises_fetcherror_not_a_crash_with_the_key():
    fake, _ = _scripted([_http_error(500)])
    orig = lb._open
    lb._open = fake
    try:
        try:
            lb._get("http://x?search=a&api_key=SECRET", sleep=lambda s: None)
            assert False, "should have raised"
        except lb.FetchError as exc:
            assert "SECRET" not in str(exc)  # the key must never reach a log
    finally:
        lb._open = orig


def test_404_is_no_match_and_400_is_flagged():
    orig = lb._open
    try:
        lb._open, _ = _scripted([_http_error(404)])
        assert lb._get("u", sleep=lambda s: None) == {"results": []}
        lb._open, _ = _scripted([_http_error(400)])
        assert lb._get("u", sleep=lambda s: None).get("bad_query") is True
        lb._open, _ = _scripted([_http_error(403)])
        try:
            lb._get("u", sleep=lambda s: None)
            assert False
        except lb.FetchError:
            pass  # a bad key is not retried
    finally:
        lb._open = orig


def test_name_variants_for_the_misses_seen_in_the_first_run():
    assert "fluorouracil" in lb.name_variants("5-Fluorouracil")
    assert "mercaptopurine" in lb.name_variants("6-Mercaptopurine")
    assert "busulfan" in lb.name_variants("Busulphan")
    assert "ethinyl estradiol" in lb.name_variants("Ethinylestradiol")
    assert "dextroamphetamine" in lb.name_variants("d-Amphetamine")
    assert "aspirin" in lb.name_variants("Acetylsalicylic Acid")
    assert lb.name_variants("Verapamil HCl")[0] == "verapamil"  # literal form is always tried first
    assert len(lb.name_variants("Atenolol")) == len(set(lb.name_variants("Atenolol")))


def test_a_failed_name_is_not_cached_and_the_run_continues(tmp_path=None):
    import tempfile
    cache = Path(tempfile.mkdtemp()) / "labels.jsonl"
    orig = lb.fetch_one

    def flaky(name, api_key=None, sleep=0):
        if name == "Fentanyl":
            raise lb.FetchError("HTTP 500")
        return {"name": name, "matched": name != "Nope", "records_seen": 0, **({"text": "t", "field": "pharmacokinetics"} if name != "Nope" else {})}

    lb.fetch_one = flaky
    try:
        recs, failed = lb.fetch_all(["Abacavir", "Fentanyl", "Nope", "Caffeine"], cache, api_key="k")
        assert failed == ["Fentanyl"] and [r["name"] for r in recs] == ["Abacavir", "Nope", "Caffeine"]
        # rerun: only the failed name is attempted
        attempted = []
        lb.fetch_one = lambda name, api_key=None, sleep=0: (attempted.append(name), {"name": name, "matched": True, "text": "t", "records_seen": 0})[1]
        recs, failed = lb.fetch_all(["Abacavir", "Fentanyl", "Nope", "Caffeine"], cache, api_key="k")
        assert attempted == ["Fentanyl"] and not failed
        # retry_misses re-queries the cached miss, never the matched names
        attempted.clear()
        lb.fetch_all(["Abacavir", "Fentanyl", "Nope", "Caffeine"], cache, api_key="k", retry_misses=True)
        assert attempted == ["Nope"]
        # latest record wins, so the retried miss is now a match
        assert {r["name"]: r["matched"] for r in lb.load_cache(cache)}["Nope"] is True
    finally:
        lb.fetch_one = orig


# --------------------------------------------------------------- analysis


def test_rank_correlation_by_hand():
    assert close(analyze.spearman([1, 2, 3, 4], [10, 20, 30, 40]), 1.0)
    assert close(analyze.spearman([1, 2, 3, 4], [4, 3, 2, 1]), -1.0)
    assert close(float(analyze.rankdata([5, 5, 1])[0]), 2.5)  # ties share the average rank


def _world(n=400, seed=7):
    """Synthetic table + label text. Renal-dominant drugs get a +0.30 log10 over-projection
    from every species; nothing else is related to error."""
    rng = np.random.default_rng(seed)
    props = ["cyp_substrate_any", "ugt", "renal_dominant", "nonlinear", "prodrug", "high_binding", "transporter_substrate", "active_metabolite"]
    sentence = {
        "cyp_substrate_any": "It is metabolized by CYP3A4.", "ugt": "It undergoes glucuronidation.",
        "renal_dominant": "It is primarily eliminated by the kidneys.", "nonlinear": "Kinetics are saturable.",
        "prodrug": "It is a prodrug.", "high_binding": "Plasma protein binding is approximately 97%.",
        "transporter_substrate": "It is a substrate of P-gp.", "active_metabolite": "It has an active metabolite.",
    }
    names, rows, extracted = [], [], {}
    for i in range(n):
        name = "drug%03d" % i
        has = {p: bool(rng.random() < 0.35) for p in props}
        text = " ".join(sentence[p] for p in props if has[p]) or "No further information."
        human_cl = float(10 ** rng.normal(0.6, 0.35))
        human_vd = float(10 ** rng.normal(0.0, 0.3))
        row = {"NAME": name, "human_CL_mL_min_kg": human_cl, "human_VDss_L_kg": human_vd}
        for sp in ev.SPECIES:
            e = rng.normal(0.05, 0.22) + (0.30 if has["renal_dominant"] else 0.0)
            row[sp + "_CL_mL_min_kg"] = human_cl * 10 ** e / (ev.WEIGHT_KG[sp] / ev.HUMAN_KG) ** 0.25
            row[sp + "_VDss_L_kg"] = human_vd * 10 ** rng.normal(0.05, 0.2)
        rows.append(row)
        names.append(name)
        extracted[name] = ex.extract_drug(text)
    table = {"name": names, "n": n}
    for c in rows[0]:
        if c != "NAME":
            table[c] = np.array([r[c] for r in rows])
    return table, extracted


def test_error_vectors_are_the_ones_evaluate_reports():
    table, _ = _world(60)
    rows, e = analyze._error_vectors(table, "cl", ("monkey",), "monkey")
    i = int(rows[0])
    hand = 10 ** 0 * table["monkey_CL_mL_min_kg"][i] * (5.0 / 70.0) ** 0.25
    assert close(e[0], math.log10(hand / table["human_CL_mL_min_kg"][i]), 1e-12)


def test_planted_effect_is_found_and_nulls_mostly_are_not():
    analyze.N_BOOT = 500  # keep the test quick; the CLI uses the full count
    table, extracted = _world()
    assert "metabolic_dominant" not in analyze.PRESPECIFIED  # mirror image of renal_dominant: would echo the planted effect
    m = analyze.mechanism_vs_error(table, extracted)  # the real configuration, not a hand-picked list
    planted, nulls = [], []
    for block in m["results"]:
        for t in block["tests"]:
            if not t.get("scored"):
                continue
            (planted if (t["flag"] == "renal_dominant" and block["label"].startswith("Clearance")) else nulls).append(t)
    assert len(planted) == 4
    for t in planted:  # +0.30 log10 is a 2x bias; flagged compounds must over-project more, interval clear of 1
        assert t["bias_ratio"] > 1.5 and t["bias_ratio_ci"][0] > 1.0, t
    false_hits = sum(t["bias_excludes_1"] for t in nulls)
    assert false_hits <= 0.15 * len(nulls), (false_hits, len(nulls))  # about 5% expected


def test_small_groups_are_not_scored():
    table, extracted = _world(40)
    for d in extracted.values():
        d["flags"]["prodrug"] = False
    list(extracted.values())[0]["flags"]["prodrug"] = True
    m = analyze.mechanism_vs_error(table, extracted, flags=["prodrug"])
    assert all(not t["scored"] for b in m["results"] for t in b["tests"])


def test_validate_human_finds_a_planted_unit_slip():
    names = ["a", "b", "c"]
    table = {"name": names, "n": 3, "human_CL_mL_min_kg": np.array([3.0, 6.0, 2.0]), "human_VDss_L_kg": np.array([1.0, 1.0, 1.0])}
    ext = {
        "a": ex.extract_drug("Total body clearance was 3.0 mL/min/kg intravenously."),
        "b": ex.extract_drug("Total body clearance was 360 mL/min intravenously."),  # = 5.14, close to 6.0
        "c": ex.extract_drug("Total body clearance was 20 mL/min/kg intravenously."),  # planted: 10-fold off
    }
    v = analyze.validate_human(table, ext)
    assert v["summary"]["cl"]["n"] == 3 and v["summary"]["cl"]["over_3_fold"] == 1
    assert v["rows"][0]["name"] == "c" and v["rows"][0]["fold"] > 9


def test_extraction_on_the_fictional_labels_is_stable():
    import json
    for d in json.load(open(HERE / "data" / "synthetic_labels.json")):
        r = ex.extract_drug(d["pharmacokinetics"])
        if d["name"] == "Exemplarin":
            assert close(r["values"]["cl"]["value"], 14 * 1000 / 60 / 70) and close(r["values"]["vss"]["value"], 1.5)
        if d["name"] == "Oralite":
            assert r["values"]["cl"] is None and r["values"]["vss"] is None


# ------------------------------------------------------------------ runner

if __name__ == "__main__":
    failed = 0
    for name, fn in list(globals().items()):
        if not (name.startswith("test_") and callable(fn)):
            continue
        try:
            fn()
            print("ok    ", name)
        except AssertionError as exc:
            failed += 1
            print("FAIL  ", name, exc)
    sys.exit(1 if failed else 0)