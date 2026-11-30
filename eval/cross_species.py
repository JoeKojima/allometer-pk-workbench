#!/usr/bin/env python3
"""Measure how well PK carries over between any two species, in any direction.

evaluate.py scores animal-to-human projection. This script treats every
species in the PKSmart table (rat, dog, monkey, human) as a possible target
and every other species, alone or pooled, as a possible source. For each
direction it scores the methods the translation screen computes:

  clearance   allometry     x_t = x_s * (W_s / W_t)^0.25          (b = 0.75)
              unbound       the same on CL / fu, times fu_t
              blood flow    x_t = x_s * Q_t / Q_s                 (fraction of liver blood flow)
              pooled        geometric mean of the allometry projections
              pooled, unbound
  volume      per kg        x_t = x_s                             (b = 1)
              unbound       x_t = x_s * fu_t / fu_s
              pooled        geometric mean of the per-kg values
              pooled, unbound

It writes the full tables to eval/results/, and the compact figures the screen
needs to assets/cross-species-data.js, so that every range the screen shows is
one measured here.

Usage
    python3 eval/cross_species.py                    fetch the pinned table, write results
    python3 eval/cross_species.py --animal-csv FILE  use a local copy of Animal_PK_data.csv

Requires Python 3.9+ and numpy.
"""

from __future__ import annotations

import argparse
import csv
import itertools
import json
import math
import re
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
REPO = HERE.parent
sys.path.insert(0, str(HERE))

import evaluate as ev  # noqa: E402

# ------------------------------------------------------------------ settings

SPECIES = ("rat", "dog", "monkey", "human")
WEIGHT_KG = {**ev.WEIGHT_KG, "human": ev.HUMAN_KG}

# Hepatic blood flow, mL/min/kg. Davies B, Morris T, "Physiological parameters
# in laboratory animals and humans", Pharm Res 1993;10:1093-5.
LIVER_FLOW = {"rat": 55.2, "dog": 30.9, "monkey": 43.6, "human": 20.7}

# Brain weight, kg, for the rule of exponents. Davies and Morris (1993).
BRAIN_KG = {"rat": 0.0018, "dog": 0.072, "monkey": 0.090, "human": 1.45}

# Oie-Tozer body-water volumes, L/kg, and extravascular-to-intravascular
# albumin ratio (Oie and Tozer 1979, human values).
OIE_TOZER = {"vp": 0.0436, "ve": 0.151, "vr": 0.380, "rei": 1.4}

ENDPOINTS = ev.ENDPOINTS
LEVELS = (0.80, 0.90)
QUANTILES = tuple(range(0, 101, 5))
N_FOLDS = 10

# Single-source methods and whether they need fu in both species.
SINGLE = {
    "cl": {"allometry": False, "unbound": True, "flow": False},
    "vdss": {"per_kg": False, "unbound": True, "oie_tozer": True},
}
# The method each unbound variant corrects, for the paired comparison.
UNBOUND_OF = {"cl": "allometry", "vdss": "per_kg"}

JS_PATH = REPO / "assets" / "cross-species-data.js"
REFERENCE_PATH = REPO / "assets" / "reference-compounds.js"


# ------------------------------------------------------------------- loading


def load_table(path: Path) -> dict:
    """PK and fraction unbound in plasma for every species, as float arrays."""
    columns = [sp + "_" + suffix for sp in SPECIES for suffix in ENDPOINTS.values()]
    columns += [sp + "_fup" for sp in SPECIES]
    names, data = [], {c: [] for c in columns}
    with open(path, newline="", encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            names.append(row["NAME"])
            for c in columns:
                raw = row[c].strip()
                data[c].append(float(raw) if raw else math.nan)
    table = {c: np.array(v, dtype=float) for c, v in data.items()}
    table["name"] = names
    table["n"] = len(names)
    return table


def has(table: dict, column: str) -> np.ndarray:
    v = table[column]
    return ~np.isnan(v) & (v > 0)


# ------------------------------------------------------------------- methods


def project(endpoint: str, method: str, x_s, src: str, tgt: str, fu_s=None, fu_t=None):
    """One source species to one target, on per-kg values."""
    if endpoint == "cl":
        if method == "allometry":
            return x_s * (WEIGHT_KG[src] / WEIGHT_KG[tgt]) ** (1.0 - ev.CL_EXPONENT)
        if method == "unbound":
            return x_s / fu_s * fu_t * (WEIGHT_KG[src] / WEIGHT_KG[tgt]) ** (1.0 - ev.CL_EXPONENT)
        if method == "flow":
            return x_s * LIVER_FLOW[tgt] / LIVER_FLOW[src]
    else:
        if method == "per_kg":
            return x_s
        if method == "unbound":
            return x_s * fu_t / fu_s
        if method == "oie_tozer":
            return oie_tozer(x_s, fu_s, fu_t)
    raise ValueError((endpoint, method))


def mlp_years(brain_kg, body_kg):
    """Maximum life-span potential, Sacher's equation."""
    return 185.4 * brain_kg**0.636 * body_kg**-0.225


def rule_of_exponents(per_kg: np.ndarray, sources: tuple, tgt: str):
    """Mahmood and Balian (1996). Fit simple allometry across the sources; if
    the exponent is 0.71-1.0 refit on CL x MLP, above 1.0 on CL x brain weight.

    Returns the per-kg projection and the fitted simple exponent, row by row.
    """
    w = np.array([WEIGHT_KG[sp] for sp in sources])
    totals = per_kg * w
    wt = WEIGHT_KG[tgt]
    a, b = ev.fit_power_law(w, totals)
    simple = a * wt**b / wt
    mlp = np.array([mlp_years(BRAIN_KG[sp], WEIGHT_KG[sp]) for sp in sources])
    a2, b2 = ev.fit_power_law(w, totals * mlp)
    with_mlp = a2 * wt**b2 / mlp_years(BRAIN_KG[tgt], wt) / wt
    brain = np.array([BRAIN_KG[sp] for sp in sources])
    a3, b3 = ev.fit_power_law(w, totals * brain)
    with_brain = a3 * wt**b3 / BRAIN_KG[tgt] / wt
    return np.where(b <= 0.70, simple, np.where(b <= 1.0, with_mlp, with_brain)), b


def tang(per_kg: np.ndarray, sources: tuple, fu_rat, fu_human):
    """Tang and Mayersohn (2005), human only: CL = 33.35 mL/min x (a / Rfu)^0.77,
    where a is the simple-allometry coefficient (mL/min, kg) and
    Rfu = fu_rat / fu_human."""
    w = np.array([WEIGHT_KG[sp] for sp in sources])
    a, _ = ev.fit_power_law(w, per_kg * w)
    return 33.35 * (a / (fu_rat / fu_human)) ** 0.77 / WEIGHT_KG["human"]


def oie_tozer(vss_s, fu_s, fu_t):
    """Oie and Tozer (1979): infer the tissue unbound fraction from the source
    species and carry it to the target, with human per-kg body-water volumes
    assumed for every species. Falls back to per kg where the source volume is
    too small to imply any tissue binding."""
    o = OIE_TOZER
    fixed = lambda fu: o["vp"] * (1 + o["rei"]) + fu * o["vp"] * (o["ve"] / o["vp"] - o["rei"])
    room = vss_s - fixed(fu_s)
    with np.errstate(divide="ignore", invalid="ignore"):
        fut = o["vr"] * fu_s / room
        out = fixed(fu_t) + o["vr"] * fu_t / fut
    return np.where(room > 0, out, vss_s)


# What each binding-dependent method stands in for, for the paired comparison.
def counterpart(endpoint: str, name: str) -> str:
    if name in ("pooled_unbound", "tang"):
        return "pooled"
    return name.split(":")[0] + ":" + UNBOUND_OF[endpoint]


# ---------------------------------------------------------------- evaluation


def score(e: np.ndarray, log_obs: np.ndarray, key: tuple) -> dict:
    m = ev.point_metrics(e, log_obs)
    m["n"] = len(e)
    m["gmfe_ci95"] = ev.bootstrap_ci(e, log_obs, key)["gmfe"]
    m["calibrated_fold"] = {str(int(lv * 100)): ev.calibrated_fold(np.abs(e), lv) for lv in LEVELS}
    # Signed error quantiles, log10(projected / measured), for sampling.
    m["quantiles"] = [float(x) for x in np.percentile(e, QUANTILES)]
    return m


def cross_validated_correction(e: np.ndarray, key: tuple) -> np.ndarray:
    """Errors after dividing out the mean bias, the bias estimated without the
    compound being corrected (10-fold)."""
    folds = ev.rng_for("fold", *key).permutation(len(e)) % N_FOLDS
    out = np.empty_like(e)
    for f in range(N_FOLDS):
        test = folds == f
        out[test] = e[test] - e[~test].mean()
    return out


def assess(e: np.ndarray, log_obs: np.ndarray, key: tuple) -> dict:
    m = score(e, log_obs, key)
    e_cv = cross_validated_correction(e, key)
    bc = score(e_cv, log_obs, key + ("bias-corrected",))
    bc["vs_uncorrected"] = ev.paired_vs(np.abs(e_cv), np.abs(e), key + ("bias-corrected",))
    m["bias_corrected"] = bc
    return m


def evaluate_scenario(table: dict, sources: tuple, target: str) -> dict:
    """All methods from these source species to this target species."""
    key = "+".join(sources) + ">" + target
    out = {"sources": list(sources), "target": target, "endpoints": {}}
    for endpoint, suffix in ENDPOINTS.items():
        base = has(table, target + "_" + suffix)
        for sp in sources:
            base = base & has(table, sp + "_" + suffix)
        fu = base & has(table, target + "_fup")
        for sp in sources:
            fu = fu & has(table, sp + "_fup")

        block = {"n": int(base.sum()), "n_unbound": int(fu.sum()), "methods": {}}
        if block["n"] < ev.MIN_N:
            out["endpoints"][endpoint] = block
            continue

        def preds(mask, unbound):
            got = {}
            singles = []
            fu_t = table[target + "_fup"][mask]
            per_kg = np.stack([table[sp + "_" + suffix][mask] for sp in sources], axis=1)
            for i, sp in enumerate(sources):
                x = per_kg[:, i]
                fu_s = table[sp + "_fup"][mask]
                for method, needs_fu in SINGLE[endpoint].items():
                    if needs_fu != unbound:
                        continue
                    got[sp + ":" + method] = project(endpoint, method, x, sp, target, fu_s, fu_t)
                plain = UNBOUND_OF[endpoint]
                singles.append(project(endpoint, "unbound" if unbound else plain, x, sp, target, fu_s, fu_t))
            if len(sources) >= 2:
                got["pooled_unbound" if unbound else "pooled"] = ev.geo_mean(np.stack(singles, axis=1))
            if endpoint == "cl" and not unbound and len(sources) >= 3:
                got["rule_of_exponents"], _ = rule_of_exponents(per_kg, sources, target)
            if endpoint == "cl" and unbound and target == "human" and "rat" in sources and len(sources) >= 2:
                got["tang"] = tang(per_kg, sources, table["rat_fup"][mask], fu_t)
            return got

        log_obs = np.log10(table[target + "_" + suffix][base])
        plain = preds(base, False)
        for name, p in plain.items():
            e = np.log10(p) - log_obs
            block["methods"][name] = assess(e, log_obs, (key, endpoint, name))
        null = np.full(len(log_obs), log_obs.mean())
        block["null_gmfe"] = float(10 ** np.abs(null - log_obs).mean())

        # Methods that need no binding data, best first on the same compounds.
        block["rank"] = sorted(plain, key=lambda k: block["methods"][k]["gmfe"])

        # Binding-dependent methods, each compared with the plain method it
        # would replace, on the compounds that have fu in every species involved.
        block["unbound"] = {}
        if block["n_unbound"] >= ev.MIN_N:
            log_obs_fu = np.log10(table[target + "_" + suffix][fu])
            plain_fu = preds(fu, False)
            for name, p in preds(fu, True).items():
                e = np.log10(p) - log_obs_fu
                m = assess(e, log_obs_fu, (key, endpoint, name))
                ref = counterpart(endpoint, name)
                e_ref = np.abs(np.log10(plain_fu[ref]) - log_obs_fu)
                m["replaces"] = ref
                m["vs_plain"] = ev.paired_vs(np.abs(e), e_ref, (key, endpoint, name))
                block["unbound"][name] = m
        out["endpoints"][endpoint] = block
    return out


def run(table: dict) -> dict:
    scenarios = {}
    for target in SPECIES:
        others = [sp for sp in SPECIES if sp != target]
        for r in range(1, len(others) + 1):
            for sources in itertools.combinations(others, r):
                scenarios["+".join(sources) + ">" + target] = evaluate_scenario(table, sources, target)
    return {"scenarios": scenarios, "n_compounds": table["n"]}


# -------------------------------------------------------------------- output


def compact(results: dict) -> dict:
    """What the screen needs: per scenario and endpoint, the ranked methods and
    each one's n, GMFE, within-2-fold, bias, calibrated 80% and 90% folds and
    signed error quantiles, uncorrected and with the bias divided out."""

    def core(m):
        return {
            "n": m["n"],
            "gmfe": round(m["gmfe"], 2),
            "w2": round(m["within_2x"] * 100, 1),
            "bias": round(m["bias_fold"], 3),
            "f80": round(m["calibrated_fold"]["80"], 2),
            "f90": round(m["calibrated_fold"]["90"], 2),
            "q": [round(x, 3) for x in m["quantiles"]],
        }

    def slim(m):
        s = core(m)
        bc = m["bias_corrected"]
        s["bc"] = core(bc)
        s["bc"]["ratio"] = round(bc["vs_uncorrected"]["gmfe_ratio"], 2)
        s["bc"]["ratio_hi"] = round(bc["vs_uncorrected"]["ci95"][1], 2)
        return s

    out = {}
    for key, sc in results["scenarios"].items():
        entry = {}
        for endpoint, block in sc["endpoints"].items():
            if not block["methods"]:
                continue
            ub = {}
            for name, m in block["unbound"].items():
                s = slim(m)
                s["replaces"] = m["replaces"]
                s["ratio"] = round(m["vs_plain"]["gmfe_ratio"], 2)
                s["ratio_hi"] = round(m["vs_plain"]["ci95"][1], 2)
                ub[name] = s
            entry[endpoint] = {
                "rank": block["rank"],
                "methods": {k: slim(v) for k, v in block["methods"].items()},
                "unbound": ub,
            }
        if entry:
            out[key] = entry
    return out


def reference_compounds(path: Path) -> list:
    """Every compound in the table with its structure and measured PK, for the
    similar-compound lookup on the screen."""
    out = []
    with open(path, newline="", encoding="utf-8") as fh:
        for row in csv.DictReader(fh):
            pk = {}
            for sp in SPECIES:
                vals = [row[sp + "_" + ENDPOINTS["cl"]], row[sp + "_" + ENDPOINTS["vdss"]], row[sp + "_fup"]]
                if any(v.strip() for v in vals):
                    pk[sp] = [float("%.4g" % float(v)) if v.strip() else None for v in vals]
            out.append({"name": row["NAME"], "smiles": row["smiles_r"], "pk": pk})
    return out


def reference_module(compounds: list) -> str:
    body = json.dumps(compounds, separators=(",", ":"), ensure_ascii=False)
    return (
        "/* Generated by eval/cross_species.py. Do not edit.\n"
        "   Structures and measured IV PK ([CL mL/min/kg, VDss L/kg, fu]) for the compounds in the\n"
        "   PKSmart animal PK table, github.com/srijitseal/PKSmart (Apache-2.0), commit " + ev.PKSMART_COMMIT[:7] + ".\n"
        "   Seal et al., bioRxiv 2024.02.02.578658. */\n"
        "window.ALLOMETER_REFERENCE = " + body + ";\n"
    )


def js_module(data: dict) -> str:
    body = json.dumps(data, sort_keys=True, separators=(",", ":"))
    return (
        "/* Generated by eval/cross_species.py from the pinned PKSmart table. Do not edit.\n"
        "   Measured accuracy of each cross-species method, keyed 'sources>target'. */\n"
        "window.ALLOMETER_CROSS_SPECIES = " + body + ";\n"
    )


def markdown(results: dict) -> str:
    names = {"rat": "Rat", "dog": "Dog", "monkey": "Monkey", "human": "Human"}
    label = {
        "allometry": "allometry, b = 0.75",
        "flow": "fraction of liver blood flow",
        "per_kg": "per kg",
        "unbound": "unbound",
        "oie_tozer": "Øie-Tozer",
        "pooled": "pooled",
        "pooled_unbound": "pooled, unbound",
        "rule_of_exponents": "rule of exponents",
        "tang": "Tang-Mayersohn",
    }

    def mname(k):
        if ":" in k:
            sp, m = k.split(":")
            return names[sp] + ", " + label[m]
        return label[k]

    lines = [
        "# Cross-species accuracy",
        "",
        "Generated by `eval/cross_species.py`. Every direction between rat, dog, monkey and human in",
        "the pinned PKSmart table. GMFE is the geometric mean fold error, with a 95% bootstrap",
        "interval. The 80% and 90% columns are the fold range that held the measured value that often",
        "(split-conformal quantile); these are the ranges the translation screen shows. Bias above 1",
        "means the method over-projects. Directions with fewer than %d compounds are not scored." % ev.MIN_N,
        "",
    ]
    for endpoint, title in (("cl", "Clearance"), ("vdss", "Volume of distribution")):
        lines += ["## " + title, ""]
        for target in SPECIES:
            lines += ["### To " + names[target].lower(), ""]
            lines += [
                "| Measured in | Method | n | GMFE | Within 2-fold | Bias | 80% | 90% | Bias-corrected GMFE |",
                "| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
            ]
            for key, sc in results["scenarios"].items():
                if sc["target"] != target:
                    continue
                block = sc["endpoints"][endpoint]
                src = " + ".join(names[s] for s in sc["sources"])
                if not block["methods"]:
                    lines.append("| %s | not scored | %d | | | | | | |" % (src, block["n"]))
                    continue
                rows = [(k, block["methods"][k], "") for k in block["rank"]]
                for k, m in block["unbound"].items():
                    r = m["vs_plain"]
                    rows.append((k, m, " (%.2f× of %s, %.2f–%.2f)" % (r["gmfe_ratio"], mname(m["replaces"]), r["ci95"][0], r["ci95"][1])))
                for i, (k, m, note) in enumerate(rows):
                    bc = m["bias_corrected"]
                    lines.append(
                        "| %s | %s%s | %d | %.2f× (%.2f–%.2f) | %.1f%% | %.2f× | ÷× %.2f | ÷× %.2f | %.2f× (%.2f× of uncorrected, %.2f–%.2f) |"
                        % (
                            src if i == 0 else "",
                            mname(k),
                            note,
                            m["n"],
                            m["gmfe"],
                            m["gmfe_ci95"][0],
                            m["gmfe_ci95"][1],
                            m["within_2x"] * 100,
                            m["bias_fold"],
                            m["calibrated_fold"]["80"],
                            m["calibrated_fold"]["90"],
                            bc["gmfe"],
                            bc["vs_uncorrected"]["gmfe_ratio"],
                            bc["vs_uncorrected"]["ci95"][0],
                            bc["vs_uncorrected"]["ci95"][1],
                        )
                    )
                lines.append("| | null (one constant) | | %.2f× | | | | | |" % block["null_gmfe"])
            lines.append("")
    lines += [
        "Unbound rows are scored on the compounds with fraction unbound in every species involved, and",
        "the figure in parentheses is their GMFE as a multiple of the plain method's on those same",
        "compounds, with a 95% paired bootstrap interval. The screen uses an unbound method in place",
        "of its plain one only when the upper end of that interval is below 1.",
        "",
        "Bias-corrected GMFE divides each projection by the method's mean bias in that direction,",
        "with the bias estimated by 10-fold cross-validation so that no compound corrects itself.",
        "The figure in parentheses compares it with the uncorrected method on the same compounds.",
        "The screen offers the correction where the upper end of that interval is below 1.",
        "",
        "Rule of exponents (Mahmood and Balian 1996) needs three source species. Tang-Mayersohn",
        "(2005) applies only to human, from two or more species including rat. Øie-Tozer (1979)",
        "assumes human per-kg body-water volumes in every species.",
        "",
    ]
    return "\n".join(lines)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--animal-csv", type=Path, help="local copy of PKSmart data/Animal_PK_data.csv")
    ap.add_argument("--out", type=Path, default=HERE / "results", help="output folder")
    args = ap.parse_args(argv)

    path = args.animal_csv or ev.fetch_table(HERE / ".cache")
    digest = ev.sha256(path)
    if digest != ev.DATA_SHA256:
        print("Table hash %s does not match the pinned %s." % (digest[:12], ev.DATA_SHA256[:12]), file=sys.stderr)
        return 2

    results = run(load_table(path))
    results["meta"] = {
        "source": ev.DATA_URL,
        "table_sha256": digest,
        "weights_kg": WEIGHT_KG,
        "liver_flow_ml_min_kg": LIVER_FLOW,
        "clearance_exponent": ev.CL_EXPONENT,
        "seed": ev.SEED,
        "bootstrap_resamples": ev.N_BOOT,
        "min_n_scored": ev.MIN_N,
    }
    clean = ev.strip_private(results)

    args.out.mkdir(parents=True, exist_ok=True)
    text = json.dumps(clean, indent=1, sort_keys=True)
    text = re.sub(r"\[\s+([^\[\]{}\n]+),\s+([^\[\]{}\n]+)\s+\]", r"[\1, \2]", text)
    (args.out / "cross_species.json").write_text(text + "\n", encoding="utf-8")
    (args.out / "CROSS_SPECIES.md").write_text(markdown(clean), encoding="utf-8")
    JS_PATH.write_text(js_module(compact(clean)), encoding="utf-8")
    REFERENCE_PATH.write_text(reference_module(reference_compounds(path)), encoding="utf-8")
    for p in (args.out / "cross_species.json", args.out / "CROSS_SPECIES.md", JS_PATH, REFERENCE_PATH):
        print("wrote", p)
    return 0


if __name__ == "__main__":
    sys.exit(main())
