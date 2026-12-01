#!/usr/bin/env python3
"""Evaluate the Allometer scaling methods against measured human PK.

Recomputes the model card's accuracy tables from the public PKSmart animal PK
table, then measures four things the card does not yet report:

  1. sampling uncertainty on every figure (bootstrap over compounds);
  2. a paired comparison of each method against the best one;
  3. how often the range the interface displays (projection divided and
     multiplied by the method's GMFE) contains the measured human value;
  4. the fold range that would contain it 80%, 90% and 95% of the time, and
     whether a range calibrated on the reference set still holds on compounds
     outside it.

Each method is also scored on every compound it can be run on, not only on the
96 compounds that happen to have all three species.

Nothing is fitted to human data except the null baseline (one constant) and
the calibrated ranges (one quantile of the fold error per method).

Usage
    python3 eval/evaluate.py                    fetch the pinned table, write eval/results/
    python3 eval/evaluate.py --animal-csv FILE  use a local copy of Animal_PK_data.csv
    python3 eval/evaluate.py --update-card      also regenerate the model card section
    python3 eval/evaluate.py --per-compound F   also write per-compound fold errors to F

Requires Python 3.9+ and numpy.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import itertools
import json
import math
import re
import sys
import urllib.request
import zlib
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
REPO = HERE.parent
sys.path.insert(0, str(HERE))  # so the script runs from any working directory

import report  # noqa: E402

# ---------------------------------------------------------------- data source

# Animal and human IV PK for 371 compounds, as redistributed by the PKSmart
# project (Apache-2.0). Pinned to one commit and checked by hash so that a
# silent upstream edit cannot change the figures.
PKSMART_COMMIT = "661aa31617a3fd4c05ccaaff1ff5ed168163cf68"
DATA_URL = (
    "https://raw.githubusercontent.com/srijitseal/PKSmart/"
    + PKSMART_COMMIT
    + "/data/Animal_PK_data.csv"
)
DATA_SHA256 = "07cabff1591c31de8bf325da3a2dde003c83fb40e78b29dc9af826b68da4a823"

# ------------------------------------------------------- method definitions
# These mirror assets/app.js. test_evaluate.py checks the two stay in step.

SPECIES = ("rat", "dog", "monkey")
WEIGHT_KG = {"rat": 0.25, "dog": 10.0, "monkey": 5.0}
HUMAN_KG = 70.0
CL_EXPONENT = 0.75

ENDPOINTS = {"cl": "CL_mL_min_kg", "vdss": "VDss_L_kg"}

# Fold errors the interface attaches to each method row, and so the half-width
# of the range it displays. Keyed by the row's key in app.js.
APP_GMFE = {
    "cl": {"monkey": 1.87, "multi_fixed": 2.19, "dog": 2.52, "rat": 2.61, "multi_fit": 2.31},
    "vdss": {"monkey": 1.59, "multi_fixed": 1.98, "dog": 1.92, "rat": 2.01, "multi_fit": 2.03},
}
# What each interface row actually computes for volume: the two multi-species
# rows both show the geometric mean of the per-kg volumes.
APP_VDSS_METHOD = {
    "monkey": "monkey",
    "dog": "dog",
    "rat": "rat",
    "multi_fixed": "geo_mean",
    "multi_fit": "geo_mean",
}

# The method the entry screen recommends for each set of measured species, in
# the order app.js tries them, and the species that situation needs. Each is
# scored on every compound that has those species.
SITUATIONS = [
    {"key": "monkey", "label": "Monkey", "species": ("monkey",), "app_row": "monkey"},
    {"key": "rat_dog", "label": "Rat and dog, no monkey", "species": ("rat", "dog"), "app_row": "multi_fixed"},
    {"key": "dog", "label": "Dog only", "species": ("dog",), "app_row": "dog"},
    {"key": "rat", "label": "Rat only", "species": ("rat",), "app_row": "rat"},
]

# Figures printed on model-card.html, for the reproduction check:
# (row label, method key here, R2, GMFE, within 2-fold %).
CARD = {
    "cl": [
        ("Monkey single-species", "monkey", 0.559, 1.87, 60.4),
        ("Multi-species, fixed b = 0.75", "arith_mean", 0.293, 2.19, 58.3),
        ("Multi-species, fitted b", "multi_fit", 0.241, 2.31, 56.2),
        ("Dog single-species", "dog", 0.040, 2.52, 51.0),
        ("Rat single-species", "rat", 0.034, 2.61, 46.9),
        ("Geometric-mean null", "null", 0.000, 2.81, 39.6),
    ],
    "vdss": [
        ("Monkey single-species", "monkey", 0.770, 1.59, 77.1),
        ("Mean of three species, per kg", "arith_mean", 0.604, 1.79, 69.8),
        ("Rat single-species", "rat", 0.521, 2.01, 62.5),
        ("Dog single-species", "dog", 0.436, 1.92, 68.8),
        ("Multi-species, fitted b", "multi_fit", 0.405, 2.03, 66.7),
        ("Geometric-mean null", "null", 0.000, 2.92, 29.2),
    ],
}
CARD_COVERAGE = {
    ("rat",): 307,
    ("dog",): 246,
    ("rat", "dog"): 193,
    ("monkey",): 118,
    ("rat", "monkey"): 108,
    ("dog", "monkey"): 100,
    ("rat", "dog", "monkey"): 96,
}

# ----------------------------------------------------------------- settings

SEED = 20261130
N_BOOT = 10_000
COVERAGE_LEVELS = (0.80, 0.90, 0.95)
ONE_SIDED_LEVELS = (0.90, 0.95)
MIN_N = 20  # populations smaller than this are counted but not scored
LOG2 = math.log10(2.0)
LOG3 = math.log10(3.0)
EPS = 1e-12


# ------------------------------------------------------------------- loading


def fetch_table(cache_dir: Path) -> Path:
    """Download the pinned table once and return the cached path."""
    cache_dir.mkdir(parents=True, exist_ok=True)
    path = cache_dir / ("Animal_PK_data." + PKSMART_COMMIT[:7] + ".csv")
    if not path.exists():
        with urllib.request.urlopen(DATA_URL, timeout=60) as resp:
            path.write_bytes(resp.read())
    return path


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load_table(path: Path) -> dict:
    """Read the table into a name list and one float array per PK column."""
    columns = [
        sp + "_" + suffix for sp in SPECIES + ("human",) for suffix in ENDPOINTS.values()
    ]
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


# --------------------------------------------------------------- populations


def complete(table: dict, who: str) -> np.ndarray:
    """Compounds with both clearance and volume recorded for one species."""
    return ~np.isnan(table[who + "_CL_mL_min_kg"]) & ~np.isnan(table[who + "_VDss_L_kg"])


def population(table: dict, species: tuple, which: str) -> np.ndarray:
    """Boolean mask for one evaluation population.

    The model card counts a compound towards a species combination when it has
    both CL and VDss for every species in it, plus human CL and VDss. The same
    rule is used here so that the counts line up.

      "all"        every compound complete for these species
      "reference"  the card's reference set: complete for all three species
      "outside"    complete for these species but not in the reference set
    """
    mask = complete(table, "human")
    for sp in species:
        mask = mask & complete(table, sp)
    reference = complete(table, "human")
    for sp in SPECIES:
        reference = reference & complete(table, sp)
    if which == "all":
        return mask
    if which == "reference":
        return mask & reference
    if which == "outside":
        return mask & ~reference
    raise ValueError(which)


# ------------------------------------------------------------------- methods


def scale_single(per_kg: np.ndarray, animal_kg: float, human_kg: float, b: float) -> np.ndarray:
    """One-species allometry on a per-kg value: x_h = x_a * (W_a / W_h)^(1 - b)."""
    return per_kg * (animal_kg / human_kg) ** (1.0 - b)


def fit_power_law(weights: np.ndarray, totals: np.ndarray):
    """Least-squares fit of log10(total) = log10(a) + b * log10(W), row by row."""
    x = np.log10(weights)
    y = np.log10(totals)
    xm = x.mean()
    b = ((x - xm) * (y - y.mean(axis=1, keepdims=True))).sum(axis=1) / ((x - xm) ** 2).sum()
    a = 10 ** (y.mean(axis=1) - b * xm)
    return a, b


def geo_mean(a: np.ndarray, axis: int = 1) -> np.ndarray:
    return np.exp(np.log(a).mean(axis=axis))


def predict(table: dict, mask: np.ndarray, endpoint: str, species: tuple) -> dict:
    """Human per-kg projections from the given species, one array per method."""
    suffix = ENDPOINTS[endpoint]
    per_kg = np.stack([table[sp + "_" + suffix][mask] for sp in species], axis=1)
    weights = np.array([WEIGHT_KG[sp] for sp in species])
    out = {}

    if endpoint == "cl":
        singles = np.stack(
            [
                scale_single(per_kg[:, i], weights[i], HUMAN_KG, CL_EXPONENT)
                for i in range(len(species))
            ],
            axis=1,
        )
        for i, sp in enumerate(species):
            out[sp] = singles[:, i]
        if len(species) >= 2:
            totals = per_kg * weights
            # Fixed exponent, as the entry screen does it: geometric mean of the
            # coefficient a across species, then a * W_h^0.75 / W_h. This equals
            # the geometric mean of the single-species projections.
            coeff = geo_mean(totals / weights**CL_EXPONENT)
            out["multi_fixed"] = coeff * HUMAN_KG**CL_EXPONENT / HUMAN_KG
            a, b = fit_power_law(weights, totals)
            out["multi_fit"] = a * HUMAN_KG**b / HUMAN_KG
            out["multi_fit_exponent"] = b
            # Arithmetic mean of the single-species projections. Not what the
            # entry screen computes, but it is the variant that reproduces the
            # card's "Multi-species, fixed b = 0.75" row.
            out["arith_mean"] = singles.mean(axis=1)
    else:
        # Volume scales with exponent 1, so per-kg volume carries over directly.
        for i, sp in enumerate(species):
            out[sp] = per_kg[:, i]
        if len(species) >= 2:
            out["geo_mean"] = geo_mean(per_kg)
            out["arith_mean"] = per_kg.mean(axis=1)
            a, b = fit_power_law(weights, per_kg * weights)
            out["multi_fit"] = a * HUMAN_KG**b / HUMAN_KG
            out["multi_fit_exponent"] = b
    return out


# ------------------------------------------------------------------- metrics


def rng_for(*key) -> np.random.Generator:
    """A generator that depends only on the seed and the key, not call order."""
    return np.random.default_rng([SEED, zlib.crc32("|".join(map(str, key)).encode())])


def point_metrics(e: np.ndarray, log_obs: np.ndarray) -> dict:
    """e is log10(predicted / observed)."""
    ss_tot = ((log_obs - log_obs.mean()) ** 2).sum()
    return {
        "r2_log10": float(1.0 - (e**2).sum() / ss_tot),
        "gmfe": float(10 ** np.abs(e).mean()),
        "within_2x": float((np.abs(e) <= LOG2 + EPS).mean()),
        "within_3x": float((np.abs(e) <= LOG3 + EPS).mean()),
        # Geometric mean of predicted / observed. Above 1 is over-prediction.
        "bias_fold": float(10 ** e.mean()),
    }


def bootstrap_ci(e: np.ndarray, log_obs: np.ndarray, key: tuple) -> dict:
    """95% percentile intervals, resampling compounds with replacement."""
    n = len(e)
    idx = rng_for("boot", *key).integers(0, n, size=(N_BOOT, n))
    eb, lb = e[idx], log_obs[idx]
    ss_tot = ((lb - lb.mean(axis=1, keepdims=True)) ** 2).sum(axis=1)
    draws = {
        "r2_log10": 1.0 - (eb**2).sum(axis=1) / ss_tot,
        "gmfe": 10 ** np.abs(eb).mean(axis=1),
        "within_2x": (np.abs(eb) <= LOG2 + EPS).mean(axis=1),
        "bias_fold": 10 ** eb.mean(axis=1),
    }
    return {k: [float(x) for x in np.percentile(v, [2.5, 97.5])] for k, v in draws.items()}


def wilson(k: int, n: int, z: float = 1.959964) -> list:
    """Wilson score interval for a proportion."""
    if n == 0:
        return [math.nan, math.nan]
    p = k / n
    denom = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom
    return [max(0.0, centre - half), min(1.0, centre + half)]


def calibrated_fold(abs_e: np.ndarray, level: float) -> float:
    """Fold range that contains a new compound's measured value with at least
    the stated probability, if the new compound is exchangeable with these.

    This is the split-conformal quantile: the ceil((n + 1) * level)-th smallest
    absolute log error, which is slightly wider than the plain percentile.
    """
    n = len(abs_e)
    k = math.ceil((n + 1) * level)
    if k > n:
        return math.inf
    return float(10 ** np.sort(abs_e)[k - 1])


def over_prediction_bound(e: np.ndarray, level: float) -> float:
    """Fold f such that the measured value is at least projection / f with the
    stated probability. One-sided, same finite-sample correction as above.

    For clearance this is the direction that matters for safety: measured
    clearance below the projection means exposure above the projection.
    """
    n = len(e)
    k = math.ceil((n + 1) * level)
    if k > n:
        return math.inf
    return float(10 ** np.sort(e)[k - 1])


def coverage_at(abs_e: np.ndarray, fold: float) -> dict:
    k = int((abs_e <= math.log10(fold) + EPS).sum())
    return {"fold": fold, "covered": k, "n": len(abs_e), "rate": k / len(abs_e), "ci95": wilson(k, len(abs_e))}


def paired_vs(abs_e: np.ndarray, abs_e_ref: np.ndarray, key: tuple) -> dict:
    """GMFE ratio of a method to a reference method on the same compounds."""
    d = abs_e - abs_e_ref
    n = len(d)
    idx = rng_for("pair", *key).integers(0, n, size=(N_BOOT, n))
    draws = d[idx].mean(axis=1)
    return {
        "gmfe_ratio": float(10 ** d.mean()),
        "ci95": [float(10**x) for x in np.percentile(draws, [2.5, 97.5])],
        # Share of resamples in which this method has the lower GMFE.
        "share_better": float((draws < 0).mean()),
    }


# ---------------------------------------------------------------- evaluation


def evaluate_scenario(table: dict, species: tuple, which: str) -> dict:
    mask = population(table, species, which)
    result = {"species": list(species), "population": which, "n_complete": int(mask.sum()), "endpoints": {}}
    key = "+".join(species) + "|" + which
    if result["n_complete"] < MIN_N:
        return result

    for endpoint, suffix in ENDPOINTS.items():
        obs_all = table["human_" + suffix][mask]
        ok = obs_all > 0  # one compound has a recorded human clearance of 0.0
        obs = obs_all[ok]
        log_obs = np.log10(obs)
        preds = predict(table, mask, endpoint, species)
        exponents = preds.pop("multi_fit_exponent", None)
        preds["null"] = np.full(len(obs_all), 10 ** log_obs.mean())

        methods, errors = {}, {}
        for name, pred in preds.items():
            e = np.log10(pred[ok]) - log_obs
            errors[name] = np.abs(e)
            m = point_metrics(e, log_obs)
            m["ci95"] = bootstrap_ci(e, log_obs, (key, endpoint, name))
            m["calibrated_fold"] = {
                str(int(level * 100)): calibrated_fold(np.abs(e), level) for level in COVERAGE_LEVELS
            }
            m["over_prediction_bound"] = {
                str(int(level * 100)): over_prediction_bound(e, level) for level in ONE_SIDED_LEVELS
            }
            m["own_gmfe_range"] = coverage_at(np.abs(e), m["gmfe"])
            methods[name] = m

        block = {
            "n": int(ok.sum()),
            "n_dropped_nonpositive_human": int((~ok).sum()),
            "methods": methods,
        }
        if exponents is not None:
            b = exponents[ok]
            block["fitted_exponent"] = {
                "median": float(np.median(b)),
                "p05": float(np.percentile(b, 5)),
                "p95": float(np.percentile(b, 95)),
                "min": float(b.min()),
                "max": float(b.max()),
            }
        block["_abs_errors"] = errors  # stripped before writing
        block["_names"] = [nm for nm, keep in zip(np.array(table["name"])[mask], ok) if keep]
        block["_obs"] = obs
        block["_preds"] = {k: v[ok] for k, v in preds.items()}
        result["endpoints"][endpoint] = block
    return result


def run(table: dict) -> dict:
    scenarios = {}
    for r in (1, 2, 3):
        for species in itertools.combinations(SPECIES, r):
            for which in ("all", "reference", "outside"):
                if len(species) == 3 and which != "reference":
                    continue  # identical to the reference set, or empty
                scenarios["+".join(species) + "|" + which] = evaluate_scenario(table, species, which)

    ref_key = "+".join(SPECIES) + "|reference"
    ref = scenarios[ref_key]

    # Paired comparisons on the reference set, each method against monkey.
    for endpoint in ENDPOINTS:
        block = ref["endpoints"][endpoint]
        errs = block["_abs_errors"]
        for name, m in block["methods"].items():
            if name != "monkey":
                m["vs_monkey"] = paired_vs(errs[name], errs["monkey"], (ref_key, endpoint, name))

    # Coverage of the range the interface displays, for what each row computes,
    # on the reference set.
    app_ranges = {}
    for endpoint in ENDPOINTS:
        errs = ref["endpoints"][endpoint]["_abs_errors"]
        rows = {}
        for row, fold in APP_GMFE[endpoint].items():
            method = row if endpoint == "cl" else APP_VDSS_METHOD[row]
            rows[row] = {"method": method, **coverage_at(errs[method], fold)}
        app_ranges[endpoint] = rows

    # The method the entry screen would pick, on every compound it can run on.
    situations = []
    for sit in SITUATIONS:
        sc = scenarios["+".join(sit["species"]) + "|all"]
        entry = {"key": sit["key"], "label": sit["label"], "species": list(sit["species"]), "app_row": sit["app_row"], "endpoints": {}}
        for endpoint in ENDPOINTS:
            method = sit["app_row"] if endpoint == "cl" else APP_VDSS_METHOD[sit["app_row"]]
            block = sc["endpoints"][endpoint]
            entry["endpoints"][endpoint] = {
                "method": method,
                "n": block["n"],
                "shown_range": coverage_at(block["_abs_errors"][method], APP_GMFE[endpoint][sit["app_row"]]),
                **{k: v for k, v in block["methods"][method].items()},
            }
        situations.append(entry)

    # Does a range calibrated on the reference set hold outside it?
    transfer = {}
    for key, sc in scenarios.items():
        if sc["population"] != "outside" or not sc["endpoints"]:
            continue
        cal = scenarios[key.replace("|outside", "|reference")]
        entry = {}
        for endpoint in ENDPOINTS:
            cal_methods = cal["endpoints"][endpoint]["methods"]
            test_errs = sc["endpoints"][endpoint]["_abs_errors"]
            entry[endpoint] = {}
            for name, m in cal_methods.items():
                if name == "null":
                    continue
                entry[endpoint][name] = {
                    "n_calibration": cal["endpoints"][endpoint]["n"],
                    "levels": {
                        lvl: coverage_at(test_errs[name], fold)
                        for lvl, fold in m["calibrated_fold"].items()
                        if math.isfinite(fold)
                    },
                }
        transfer[key] = entry

    counts = {"+".join(sp): int(population(table, sp, "all").sum()) for sp in CARD_COVERAGE}
    return {
        "scenarios": scenarios,
        "app_ranges_reference": app_ranges,
        "situations": situations,
        "transfer": transfer,
        "coverage_counts": counts,
        "n_compounds": table["n"],
    }


def strip_private(obj):
    """Drop the per-compound arrays kept for cross-scenario calculations, and
    round what is left for writing."""
    if isinstance(obj, dict):
        return {k: strip_private(v) for k, v in obj.items() if not k.startswith("_")}
    if isinstance(obj, list):
        return [strip_private(v) for v in obj]
    if isinstance(obj, float):
        # Six significant figures keep the file small and its diffs readable.
        return float("%.6g" % obj) if math.isfinite(obj) else None
    return obj


def write_per_compound(results: dict, path: Path) -> None:
    ref = results["scenarios"]["+".join(SPECIES) + "|reference"]
    with open(path, "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["name", "endpoint", "method", "observed_human", "predicted_human", "fold_error"])
        for endpoint, block in ref["endpoints"].items():
            for method, pred in block["_preds"].items():
                for name, obs, p in zip(block["_names"], block["_obs"], pred):
                    fold = max(p / obs, obs / p)
                    w.writerow([name, endpoint, method, repr(float(obs)), "%.6g" % p, "%.4f" % fold])


# ----------------------------------------------------------------------- cli


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--animal-csv", type=Path, help="local copy of PKSmart data/Animal_PK_data.csv")
    ap.add_argument("--out", type=Path, default=HERE / "results", help="output folder")
    ap.add_argument("--update-card", action="store_true", help="regenerate the section in model-card.html")
    ap.add_argument("--per-compound", type=Path, help="also write per-compound fold errors (reference set)")
    ap.add_argument("--allow-hash-mismatch", action="store_true", help="run on a table that is not the pinned one")
    args = ap.parse_args(argv)

    path = args.animal_csv or fetch_table(HERE / ".cache")
    digest = sha256(path)
    if digest != DATA_SHA256:
        msg = "Table hash %s does not match the pinned %s." % (digest[:12], DATA_SHA256[:12])
        if not args.allow_hash_mismatch:
            print(msg + " Pass --allow-hash-mismatch to run anyway.", file=sys.stderr)
            return 2
        print("warning: " + msg, file=sys.stderr)

    table = load_table(path)
    results = run(table)
    results["meta"] = {
        "source": DATA_URL,
        "pksmart_commit": PKSMART_COMMIT,
        "table_sha256": digest,
        "weights_kg": {**WEIGHT_KG, "human": HUMAN_KG},
        "clearance_exponent": CL_EXPONENT,
        "seed": SEED,
        "bootstrap_resamples": N_BOOT,
        "coverage_levels": list(COVERAGE_LEVELS),
        "min_n_scored": MIN_N,
    }

    args.out.mkdir(parents=True, exist_ok=True)
    clean = strip_private(results)
    text = json.dumps(clean, indent=1, sort_keys=True)
    text = re.sub(r"\[\s+([^\[\]{}\n]+),\s+([^\[\]{}\n]+)\s+\]", r"[\1, \2]", text)  # pairs on one line
    (args.out / "metrics.json").write_text(text + "\n", encoding="utf-8")
    (args.out / "REPORT.md").write_text(report.markdown(clean, CARD, CARD_COVERAGE), encoding="utf-8")
    print("wrote", args.out / "metrics.json")
    print("wrote", args.out / "REPORT.md")

    if args.per_compound:
        write_per_compound(results, args.per_compound)
        print("wrote", args.per_compound)

    if args.update_card:
        card = REPO / "model-card.html"
        card.write_text(report.splice_card(card.read_text(encoding="utf-8"), report.card_html(clean)), encoding="utf-8")
        print("updated", card)

    print()
    print(report.console_summary(clean, CARD))
    return 0


if __name__ == "__main__":
    sys.exit(main())
