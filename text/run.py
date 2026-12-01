#!/usr/bin/env python3
"""Label-text evidence for the Allometer workbench.

  python3 text/run.py fetch      [--animal-csv F] [--limit N] [--retry-misses]   label PK text from openFDA -> text/data/labels.jsonl
  python3 text/run.py extract                                    numbers + mechanism flags -> text/results/extracted.json
  python3 text/run.py validate   [--animal-csv F]                text values vs the table's human CL / Vss
  python3 text/run.py mechanism  [--animal-csv F]                label properties vs allometric error
  python3 text/run.py qa                                         coverage and extraction diagnostics
  python3 text/run.py all        [--animal-csv F]                extract, validate, mechanism, qa

  add --sample to run everything on the fictional labels and table in text/data/ (results go to
  text/results/sample/). That is a format and plumbing check, not evidence about any drug.
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent / "eval"))

import analyze  # noqa: E402
import evaluate as ev  # noqa: E402
import extract as ex  # noqa: E402
import labels as lb  # noqa: E402


def load_table(args):
    if args.sample:
        return ev.load_table(HERE / "data" / "synthetic_table.csv")
    path = args.animal_csv or ev.fetch_table(HERE.parent / "eval" / ".cache")
    if not args.animal_csv and ev.sha256(path) != ev.DATA_SHA256:
        sys.exit("pinned PKSmart table has changed (sha256 mismatch); refusing to run")
    return ev.load_table(path)


def dirs(args):
    res = HERE / "results" / ("sample" if args.sample else "")
    res.mkdir(parents=True, exist_ok=True)
    return res


def label_records(args):
    if args.sample:
        return [{"name": d["name"], "matched": True, "field": "pharmacokinetics", "text": d["pharmacokinetics"]}
                for d in json.load(open(HERE / "data" / "synthetic_labels.json"))]
    return lb.load_cache(HERE / "data" / "labels.jsonl")


def cmd_fetch(args):
    table = load_table(args)
    recs, failed = lb.fetch_all(table["name"], HERE / "data" / "labels.jsonl", args.api_key, limit=args.limit,
                                retry_misses=args.retry_misses)
    miss = [r for r in recs if not r["matched"]]
    print("[fetch] %d names cached: %d with a label, %d without (%d of those had records but no PK text, %d had none)"
          % (len(recs), len(recs) - len(miss), len(miss), sum(1 for r in miss if r.get("records_seen")),
             sum(1 for r in miss if not r.get("records_seen"))))
    if failed:
        print("[fetch] %d names failed on server or network errors and were not cached; rerun to retry them: %s"
              % (len(failed), ", ".join(failed[:10]) + (" ..." if len(failed) > 10 else "")))


def cmd_extract(args):
    res = dirs(args)
    out = {}
    for r in label_records(args):
        if not r.get("matched") or not r.get("text"):
            continue
        d = ex.extract_drug(r["text"])
        d.update({"label_field": r.get("field"), "set_id": r.get("set_id", ""), "effective_time": r.get("effective_time", ""),
                  "text_chars": len(r["text"])})
        out[r["name"]] = d
    json.dump(out, open(res / "extracted.json", "w"), indent=1, default=str)
    print("[extract] %d drugs -> %s" % (len(out), res / "extracted.json"))


def load_extracted(args):
    p = dirs(args) / "extracted.json"
    if not p.exists():
        sys.exit("run `extract` first")
    return json.load(open(p))


def cmd_validate(args):
    res = dirs(args)
    v = analyze.validate_human(load_table(args), load_extracted(args))
    (res / "HUMAN_PK_TEXT_CHECK.md").write_text(analyze.human_report_md(v), encoding="utf-8")
    with open(res / "human_pk_text_check.csv", "w", newline="", encoding="utf-8") as fh:
        cols = ["name", "endpoint", "table_value", "text_value", "ratio_text_over_table", "fold", "confidence", "conflict", "is_range", "raw", "sentence"]
        w = csv.DictWriter(fh, fieldnames=cols)
        w.writeheader()
        w.writerows(v["rows"])
    print("[validate]", v["coverage"], {k: x.get("n") for k, x in v["summary"].items()})


def cmd_mechanism(args):
    res = dirs(args)
    m = analyze.mechanism_vs_error(load_table(args), load_extracted(args))
    (res / "MECHANISM_VS_ERROR.md").write_text(analyze.mech_report_md(m), encoding="utf-8")
    json.dump(m, open(res / "mechanism_vs_error.json", "w"), indent=1)
    print("[mechanism] %d scored tests; excluding 1: %d GMFE, %d bias (about %.1f expected by chance)" % (
        m["n_scored_tests"], m["n_gmfe_excl_1"], m["n_bias_excl_1"], m["expected_by_chance"]))


def cmd_qa(args):
    res = dirs(args)
    table = load_table(args)
    recs = label_records(args)
    ext = load_extracted(args)
    matched = [r for r in recs if r.get("matched")]
    missed = [r["name"] for r in recs if not r.get("matched")]
    names_in_table = {lb.normalize_name(n) for n in table["name"]}
    no_record = sorted(n for n in table["name"] if lb.normalize_name(n) not in {lb.normalize_name(r["name"]) for r in recs})
    flag_counts = Counter(k for d in ext.values() for k, v in d["flags"].items() if v)
    kinds = Counter(k for d in ext.values() for k, v in d["values"].items() if v)
    conflicts = sum(1 for d in ext.values() for v in d["values"].values() if v and v["conflict"])
    low_only = sum(1 for d in ext.values() if d["n_mentions"] and not any(d["values"].values()))
    L = ["# Extraction QA", "", "Generated by `text/run.py qa`. Do not edit by hand.", "",
         "- Table compounds: %d" % table["n"], "- Names fetched: %d, with a label: %d, no label: %d" % (len(recs), len(matched), len(missed)),
         "- Table names never fetched: %d" % len(no_record),
         "- Average PK text length: %d characters" % (sum(d["text_chars"] for d in ext.values()) // max(1, len(ext))),
         "- Drugs where numbers were seen but none qualified (apparent, renal, sub-population only): %d" % low_only,
         "- Values with conflicting candidates (span over 1.5-fold): %d" % conflicts, "",
         "## Quantities extracted (drugs with at least one qualifying value)", "", "| Quantity | Drugs |", "| --- | --- |"]
    for k in ("cl", "vss", "t_half", "bound_pct", "f_oral", "fe"):
        L.append("| %s | %d |" % (k, kinds.get(k, 0)))
    L += ["", "## Mechanism flags (drugs flagged)", "", "| Flag | Drugs |", "| --- | --- |"]
    for k, n in sorted(flag_counts.items(), key=lambda kv: -kv[1]):
        L.append("| %s | %d |" % (k, n))
    seen_no_pk = [r["name"] for r in recs if not r.get("matched") and r.get("records_seen")]
    none_seen = [r["name"] for r in recs if not r.get("matched") and not r.get("records_seen")]
    L += ["", "## Names with no usable label", "",
          "**Records found but none with PK text** (%d): the label exists; its PK section is missing, empty or under another field. "
          "Worth a look by hand." % len(seen_no_pk), "", ", ".join(seen_no_pk[:40]) or "none", "",
          "**No records at all** (%d): no US label, a name openFDA does not match, or a label it never linked (see `labels.py`). "
          "Metabolites and research compounds belong here." % len(none_seen), "", ", ".join(none_seen[:60]) or "none", ""]
    (res / "QA.md").write_text("\n".join(L) + "\n", encoding="utf-8")
    print("[qa] wrote", res / "QA.md")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("cmd", choices=["fetch", "extract", "validate", "mechanism", "qa", "all"])
    ap.add_argument("--animal-csv", type=Path)
    ap.add_argument("--api-key")
    ap.add_argument("--limit", type=int)
    ap.add_argument("--sample", action="store_true")
    ap.add_argument("--retry-misses", action="store_true", help="fetch: query cached misses again (after changing name variants)")
    a = ap.parse_args(argv)
    steps = {"fetch": cmd_fetch, "extract": cmd_extract, "validate": cmd_validate, "mechanism": cmd_mechanism, "qa": cmd_qa}
    for name in (["extract", "validate", "mechanism", "qa"] if a.cmd == "all" else [a.cmd]):
        steps[name](a)
    return 0


if __name__ == "__main__":
    sys.exit(main())