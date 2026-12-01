#!/usr/bin/env python3
"""Two analyses that put label text next to the Allometer evaluation.

1. `validate_human`: do the human clearance and volume values extracted from label text
   agree with the human columns of the PKSmart table? This is the only second look at
   those values the project has. It is NOT independent confirmation: labels and the
   Lombardo compilation both draw on published human studies, and sometimes the same
   ones. Agreement says "no transcription or unit slip"; disagreement says "go read both
   sentences", which is what the CSV is for.

2. `mechanism_vs_error`: do compounds with a given label-derived property (CYP substrate,
   renal elimination, high protein binding, ...) have larger or more biased allometric
   errors than the rest? A fixed list of properties is tested, so a few intervals will
   exclude 1 by chance; the report says how many to expect.

Reads the table with the repository's own `evaluate.load_table` and projects with its own
`evaluate.predict`, so the errors analysed here are the ones the model card reports.
"""

from __future__ import annotations

import math
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / "eval"))

import evaluate as ev  # noqa: E402
from labels import normalize_name  # noqa: E402

N_BOOT = 4000
SEED = 20261201
MIN_GROUP = 10  # both the flagged group and the rest need at least this many compounds

# Fixed in advance. Adding to this list after looking at results means the "expected by
# chance" count in the report is wrong; change it in a commit that says so.
# `metabolic_dominant` is deliberately absent: extract.py defines it as "metabolised and not
# renal-dominant", so its result is the mirror image of `renal_dominant`, not a second
# finding. Testing both would double-count one effect and inflate the discovery count.
PRESPECIFIED = [
    "cyp_substrate_any", "ugt", "renal_dominant", "nonlinear",
    "prodrug", "high_binding", "transporter_substrate", "active_metabolite",
]

SPECS = [  # endpoint, species used, method key in evaluate.predict, label
    ("cl", ("rat",), "rat", "Clearance, rat single-species"),
    ("cl", ("dog",), "dog", "Clearance, dog single-species"),
    ("cl", ("monkey",), "monkey", "Clearance, monkey single-species"),
    ("cl", ("rat", "dog", "monkey"), "multi_fixed", "Clearance, multi-species fixed b (reference set)"),
    ("vdss", ("rat",), "rat", "Volume, rat single-species"),
    ("vdss", ("monkey",), "monkey", "Volume, monkey single-species"),
]


# ----------------------------------------------------------------- helpers


def by_name(table: dict, extracted: dict) -> dict:
    """Map table row index -> extraction result, matching on normalised drug name."""
    lookup = {normalize_name(k): v for k, v in extracted.items()}
    return {i: lookup[normalize_name(n)] for i, n in enumerate(table["name"]) if normalize_name(n) in lookup}


def _fold(x):
    x = np.asarray(x, dtype=float)
    return np.maximum(x, 1.0 / x)


def _ci(samples, lo=2.5, hi=97.5):
    s = np.asarray(samples)
    s = s[np.isfinite(s)]
    return [float(np.percentile(s, lo)), float(np.percentile(s, hi))] if len(s) else [math.nan, math.nan]


def rankdata(a):
    a = np.asarray(a, dtype=float)
    _, inv, counts = np.unique(a, return_inverse=True, return_counts=True)
    csum = np.cumsum(counts) - (counts - 1) / 2.0
    return csum[inv]


def spearman(x, y):
    rx, ry = rankdata(x), rankdata(y)
    if rx.std() == 0 or ry.std() == 0:
        return math.nan
    return float(np.corrcoef(rx, ry)[0, 1])


# ------------------------------------------------------ 1. validate human values

HUMAN_COL = {"cl": "human_CL_mL_min_kg", "vss": "human_VDss_L_kg"}


def validate_human(table: dict, extracted: dict, min_conf: str = "medium") -> dict:
    rank = {"high": 2, "medium": 1, "low": 0}
    idx = by_name(table, extracted)
    rows, summary = [], {}
    for kind, col in HUMAN_COL.items():
        ratios, tiers = [], []
        for i, res in idx.items():
            v = res["values"].get(kind)
            obs = table[col][i]
            if not v or v["censor"] or rank[v["confidence"]] < rank[min_conf]:
                continue
            if not (np.isfinite(obs) and obs > 0 and v["value"] > 0):
                continue
            ratio = v["value"] / obs
            ratios.append(ratio)
            tiers.append(v["confidence"])
            rows.append({
                "name": table["name"][i], "endpoint": kind, "table_value": float(obs), "text_value": float(v["value"]),
                "ratio_text_over_table": float(ratio), "fold": float(_fold(ratio)), "confidence": v["confidence"],
                "conflict": bool(v["conflict"]), "is_range": bool(v["is_range"]), "raw": v["raw"], "sentence": v["sentence"],
            })
        r = np.array(ratios)
        t = np.array(tiers)
        summary[kind] = {"n": int(len(r))}
        if len(r):
            fold = _fold(r)
            rng = np.random.default_rng(SEED)
            boots = [10 ** np.mean(np.abs(np.log10(r[rng.integers(0, len(r), len(r))]))) for _ in range(2000)]
            summary[kind].update({
                "within_1.25": float((fold <= 1.25).mean()), "within_2": float((fold <= 2).mean()),
                "gmfe": float(10 ** np.mean(np.abs(np.log10(r)))), "gmfe_ci": _ci(boots),
                "bias": float(10 ** np.mean(np.log10(r))),
                "high_n": int((t == "high").sum()),
                "high_within_2": float((fold[t == "high"] <= 2).mean()) if (t == "high").any() else None,
                "over_3_fold": int((fold > 3).sum()),
            })
    rows.sort(key=lambda r: -r["fold"])
    cover = {
        "table_compounds": int(table["n"]),
        "with_label_text": int(len(idx)),
        "with_cl": int(sum(1 for r in idx.values() if r["values"].get("cl"))),
        "with_vss": int(sum(1 for r in idx.values() if r["values"].get("vss"))),
        "with_fu": int(sum(1 for r in idx.values() if r.get("fu"))),
    }
    return {"coverage": cover, "summary": summary, "rows": rows}


# --------------------------------------------------- 2. mechanism vs. error


def _error_vectors(table: dict, endpoint: str, species: tuple, method: str):
    mask = ev.population(table, species, "all")
    preds = ev.predict(table, mask, endpoint, species)[method]
    obs = table["human_" + ev.ENDPOINTS[endpoint]][mask]
    rows = np.where(mask)[0]
    ok = (obs > 0) & (preds > 0) & np.isfinite(obs) & np.isfinite(preds)
    return rows[ok], np.log10(preds[ok] / obs[ok])


def _group_stats(e: np.ndarray, flag: np.ndarray):
    g, r = e[flag], e[~flag]
    return {
        "gmfe_flagged": float(10 ** np.mean(np.abs(g))), "gmfe_rest": float(10 ** np.mean(np.abs(r))),
        "bias_flagged": float(10 ** np.mean(g)), "bias_rest": float(10 ** np.mean(r)),
    }


def mechanism_vs_error(table: dict, extracted: dict, flags=PRESPECIFIED) -> dict:
    idx = by_name(table, extracted)
    out = {"flags": list(flags), "min_group": MIN_GROUP, "n_boot": N_BOOT, "results": [], "fu": []}
    for endpoint, species, method, label in SPECS:
        rows, e = _error_vectors(table, endpoint, species, method)
        have = np.array([int(r) in idx for r in rows])
        rows, e = rows[have], e[have]
        block = {"label": label, "n_with_label": int(len(rows)), "tests": []}
        rng = np.random.default_rng(SEED + len(out["results"]))
        for name in flags:
            flag = np.array([bool(idx[int(r)]["flags"].get(name)) for r in rows])
            n1, n0 = int(flag.sum()), int((~flag).sum())
            t = {"flag": name, "n_flagged": n1, "n_rest": n0}
            if n1 < MIN_GROUP or n0 < MIN_GROUP:
                t["scored"] = False
                block["tests"].append(t)
                continue
            s = _group_stats(e, flag)
            ratios, bias_ratios = [], []
            for _ in range(N_BOOT):
                b = rng.integers(0, len(e), len(e))
                eb, fb = e[b], flag[b]
                if fb.sum() < 3 or (~fb).sum() < 3:
                    continue
                ratios.append(10 ** (np.mean(np.abs(eb[fb])) - np.mean(np.abs(eb[~fb]))))
                bias_ratios.append(10 ** (np.mean(eb[fb]) - np.mean(eb[~fb])))
            t.update(s)
            t.update({
                "scored": True,
                "gmfe_ratio": s["gmfe_flagged"] / s["gmfe_rest"], "gmfe_ratio_ci": _ci(ratios),
                "bias_ratio": s["bias_flagged"] / s["bias_rest"], "bias_ratio_ci": _ci(bias_ratios),
            })
            t["gmfe_excludes_1"] = not (t["gmfe_ratio_ci"][0] <= 1.0 <= t["gmfe_ratio_ci"][1])
            t["bias_excludes_1"] = not (t["bias_ratio_ci"][0] <= 1.0 <= t["bias_ratio_ci"][1])
            block["tests"].append(t)
        # unbound fraction, continuous
        fu = np.array([(idx[int(r)]["fu"] or {}).get("value", math.nan) if not (idx[int(r)]["fu"] or {}).get("censored") else math.nan for r in rows])
        good = np.isfinite(fu)
        if good.sum() >= 3 * MIN_GROUP:
            lf, ee = np.log10(fu[good]), e[good]
            boots = []
            for _ in range(N_BOOT):
                b = rng.integers(0, len(ee), len(ee))
                boots.append(spearman(lf[b], ee[b]))
            out["fu"].append({"label": label, "n": int(good.sum()), "rho_signed": spearman(lf, ee),
                              "rho_signed_ci": _ci(boots), "rho_abs": spearman(lf, np.abs(ee))})
        out["results"].append(block)
    scored = [t for b in out["results"] for t in b["tests"] if t.get("scored")]
    out["n_scored_tests"] = len(scored)
    out["n_gmfe_excl_1"] = sum(t["gmfe_excludes_1"] for t in scored)
    out["n_bias_excl_1"] = sum(t["bias_excludes_1"] for t in scored)
    out["expected_by_chance"] = 0.05 * len(scored)
    return out


# ---------------------------------------------------------------- reporting


def _pct(x):
    return "%.0f%%" % (100 * x)


def human_report_md(v: dict) -> str:
    c, s = v["coverage"], v["summary"]
    L = ["# Human PK from label text vs the PKSmart table", "", "Generated by `text/run.py validate`. Do not edit by hand.", "",
         "Agreement is a transcription and unit check, not independent confirmation: labels and the Lombardo "
         "compilation both draw on published human studies. Disagreements are listed so both sentences can be read.", "",
         "## Coverage", "",
         "| Table compounds | With label text | CL extracted | Vss extracted | Protein binding extracted |", "| --- | --- | --- | --- | --- |",
         "| %(table_compounds)d | %(with_label_text)d | %(with_cl)d | %(with_vss)d | %(with_fu)d |" % c, "",
         "## Agreement (medium and high confidence, uncensored, healthy-adult sentences only)", "",
         "| Endpoint | n | Within 1.25-fold | Within 2-fold | GMFE (95% CI) | Bias | More than 3-fold off | High-confidence n / within 2-fold |",
         "| --- | --- | --- | --- | --- | --- | --- | --- |"]
    for kind, name in (("cl", "Clearance"), ("vss", "Volume of distribution")):
        x = s.get(kind, {})
        if not x.get("n"):
            L.append("| %s | 0 | | | | | | |" % name)
            continue
        hi = "%d / %s" % (x["high_n"], _pct(x["high_within_2"]) if x["high_within_2"] is not None else "n/a")
        L.append("| %s | %d | %s | %s | %.2fx (%.2f-%.2f) | %.2fx | %d | %s |" % (
            name, x["n"], _pct(x["within_1.25"]), _pct(x["within_2"]), x["gmfe"], x["gmfe_ci"][0], x["gmfe_ci"][1],
            x["bias"], x["over_3_fold"], hi))
    L += ["", "Bias is the geometric mean of text value divided by table value; above 1 means the label number is larger.", "",
          "## Largest disagreements (read these)", "",
          "| Compound | Endpoint | Table | Text | Fold | Conf. | Sentence |", "| --- | --- | --- | --- | --- | --- | --- |"]
    for r in v["rows"][:15]:
        L.append("| %s | %s | %.3g | %.3g | %.1fx | %s | %s |" % (
            r["name"], r["endpoint"], r["table_value"], r["text_value"], r["fold"], r["confidence"], r["sentence"][:160].replace("|", "/")))
    return "\n".join(L) + "\n"


def mech_report_md(m: dict) -> str:
    L = ["# Label-derived properties vs allometric error", "", "Generated by `text/run.py mechanism`. Do not edit by hand.", "",
         "Properties come from **human** label text, so this is a diagnostic of where scaling fails, not a predictor "
         "that exists before a compound reaches humans. Ratios compare flagged compounds with the rest on the same method; "
         "above 1 means flagged compounds are worse (GMFE) or over-project more (bias).", "",
         "%d tests were scored. At a 95%% interval about %.1f would exclude 1 by chance in each column; observed: "
         "%d for GMFE, %d for bias." % (m["n_scored_tests"], m["expected_by_chance"], m["n_gmfe_excl_1"], m["n_bias_excl_1"]),
         "Groups under %d compounds on either side are not scored. Intervals are %d-resample percentile bootstraps over compounds."
         % (m["min_group"], m["n_boot"]), ""]
    for b in m["results"]:
        L += ["## %s (n with a label = %d)" % (b["label"], b["n_with_label"]), "",
              "| Property | Flagged / rest | GMFE flagged vs rest | GMFE ratio (95% CI) | Bias ratio (95% CI) |", "| --- | --- | --- | --- | --- |"]
        for t in b["tests"]:
            if not t.get("scored"):
                L.append("| %s | %d / %d | not scored | | |" % (t["flag"], t["n_flagged"], t["n_rest"]))
                continue
            gs = "**" if t["gmfe_excludes_1"] else ""
            bs = "**" if t["bias_excludes_1"] else ""
            L.append("| %s | %d / %d | %.2fx vs %.2fx | %s%.2f (%.2f-%.2f)%s | %s%.2f (%.2f-%.2f)%s |" % (
                t["flag"], t["n_flagged"], t["n_rest"], t["gmfe_flagged"], t["gmfe_rest"],
                gs, t["gmfe_ratio"], *t["gmfe_ratio_ci"], gs, bs, t["bias_ratio"], *t["bias_ratio_ci"], bs))
        L.append("")
    if m["fu"]:
        L += ["## Unbound fraction (continuous)", "", "Spearman correlation of log10(fu) with signed log error; negative means "
              "lower fu goes with more under-projection. Censored values (for example '>99% bound') excluded.", "",
              "| Method | n | rho, signed error (95% CI) | rho, absolute error |", "| --- | --- | --- | --- |"]
        for f in m["fu"]:
            L.append("| %s | %d | %.2f (%.2f to %.2f) | %.2f |" % (f["label"], f["n"], f["rho_signed"], *f["rho_signed_ci"], f["rho_abs"]))
    return "\n".join(L) + "\n"
