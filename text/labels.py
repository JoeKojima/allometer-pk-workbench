#!/usr/bin/env python3
"""Fetch the pharmacokinetics section of US drug labels from openFDA.

One record per compound name in the PKSmart table, cached in `text/data/labels.jsonl`
so an interrupted run resumes. Unmatched names are kept in the cache as misses and
listed by `qa`; they are not retried silently.

openFDA limits (third-party documentation, verify at open.fda.gov): about 40 requests
a minute and 1,000 a day without a key, 240 a minute and 120,000 a day with one. A name
can cost up to three requests, so 371 compounds may not fit in one anonymous day:
set OPENFDA_KEY (free) or just rerun tomorrow, the cache resumes.

Known gap: openFDA only name-matches labels that carry its `openfda` block, and some
current labels do not. Those drugs will show up as misses here although a label exists.

Standard library only. Not exercised against the live API in the sandbox it was written
in (no network); `parse_response` is tested on a hand-written payload.
"""

from __future__ import annotations

import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

API = "https://api.fda.gov/drug/label.json"
PK_FIELDS = ("pharmacokinetics", "clinical_pharmacology")  # section 12.3, then section 12

_SALTS = (
    "hydrochloride|hcl|sodium|potassium|calcium|magnesium|mesylate|maleate|tartrate|sulfate|sulphate|"
    "phosphate|acetate|citrate|succinate|fumarate|besylate|bromide|chloride|nitrate|hydrobromide|"
    "dihydrate|monohydrate|anhydrous|hemihydrate|disodium|tosylate|lactate|gluconate|oxalate|"
    "dimesylate|hyclate|mofetil|axetil|medoxomil|disoproxil|etabonate"
)
_SALT_RE = re.compile(r"\b(?:%s)\b" % _SALTS, re.I)


def normalize_name(name: str) -> str:
    """Lower-case, drop bracketed text and salt words: 'Verapamil HCl (Calan)' -> 'verapamil'."""
    n = re.sub(r"[\(\[].*?[\)\]]", " ", name or "")
    n = _SALT_RE.sub(" ", n)
    n = re.sub(r"[^a-z0-9\- ]+", " ", n.lower())
    return re.sub(r"\s+", " ", n).strip()


def parse_response(payload: dict) -> dict | None:
    """Best label in one openFDA response: a human Rx label with the longest PK text."""
    best = None
    for rec in payload.get("results", []):
        of = rec.get("openfda", {}) or {}
        ptype = " ".join(of.get("product_type", []) or [])
        for field in PK_FIELDS:
            parts = rec.get(field) or []
            text = " ".join(parts) if isinstance(parts, list) else str(parts)
            text = re.sub(r"\s+", " ", text).strip()
            if not text:
                continue
            score = (("HUMAN PRESCRIPTION" in ptype.upper()), field == PK_FIELDS[0], len(text))
            if best is None or score > best[0]:
                best = (score, {
                    "text": text, "field": field, "product_type": ptype,
                    "set_id": (of.get("spl_set_id") or [rec.get("set_id", "")])[0] if (of.get("spl_set_id") or rec.get("set_id")) else "",
                    "brand": (of.get("brand_name") or [""])[0], "generic": (of.get("generic_name") or [""])[0],
                    "effective_time": rec.get("effective_time", ""),
                })
            break  # prefer section 12.3 over section 12 within one label
    return best[1] if best else None


class FetchError(RuntimeError):
    """A request failed in a way that retrying the same name later might fix."""


# Spellings and names that differ between the PKSmart table and US labels.
ALIASES = {
    "acetylsalicylic acid": "aspirin", "d-amphetamine": "dextroamphetamine", "paracetamol": "acetaminophen",
    "salbutamol": "albuterol", "adrenaline": "epinephrine", "noradrenaline": "norepinephrine",
    "ciclosporin": "cyclosporine", "busulphan": "busulfan", "thyroxine": "levothyroxine",
    "glyceryl trinitrate": "nitroglycerin", "lignocaine": "lidocaine", "frusemide": "furosemide",
}


def name_variants(name: str) -> list[str]:
    """Ordered query terms for one table name, most literal first, no duplicates.

    Covers locants ("5-Fluorouracil"), British spellings ("Busulphan"), run-together words
    ("Ethinylestradiol") and a short alias table. Metabolites and research compounds will still
    miss, correctly.
    """
    norm = normalize_name(name)
    out = [norm]
    for key in ((name or "").lower().strip(), norm):
        if key in ALIASES:
            out.append(ALIASES[key])
    v = norm.replace("sulph", "sulf").replace("oestr", "estr").replace("paediatr", "pediatr")
    v = re.sub(r"^(?:\d+[a-z]?[- ]|d{1,2}l?-|l-|dl-)", "", v)
    v = re.sub(r"(ethinyl)(estradiol)", r"\1 \2", v)
    out.append(v.strip())
    seen, uniq = set(), []
    for t in out:
        if t and t not in seen:
            seen.add(t)
            uniq.append(t)
    return uniq


def _open(url: str) -> dict:  # one place to patch in tests
    req = urllib.request.Request(url, headers={"User-Agent": "allometer-text/0.1 (research)"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _get(url: str, retries: int = 3, backoff: float = 5.0, sleep=time.sleep) -> dict:
    """GET and parse. 404 means no matches; 400 means openFDA could not parse the query (flagged).
    Server errors (5xx), rate limits (429) and network errors are retried, then raise FetchError."""
    last = None
    for attempt in range(retries):
        try:
            return _open(url)
        except urllib.error.HTTPError as exc:
            if exc.code == 404:
                return {"results": []}
            if exc.code == 400:
                return {"results": [], "bad_query": True}
            last = exc
            if exc.code == 429:
                sleep(30 * (attempt + 1))
            elif exc.code >= 500:
                sleep(backoff * (attempt + 1))
            else:  # 401/403 (bad key) and the like: retrying will not help
                raise FetchError("HTTP %d: %s" % (exc.code, url.split("api_key=")[0])) from exc
        except OSError as exc:  # URLError, timeouts, connection resets
            last = exc
            sleep(backoff * (attempt + 1))
    raise FetchError("gave up after %d tries (%s): %s" % (retries, last, url.split("api_key=")[0]))


def _query(field: str, term: str, api_key: str | None, limit: int = 10) -> dict:
    q = '%s:"%s"' % (field, term)
    url = "%s?search=%s&limit=%d" % (API, urllib.parse.quote(q), limit)
    if api_key:
        url += "&api_key=" + urllib.parse.quote(api_key)
    try:
        return _get(url)
    except FetchError:
        if limit <= 3:
            raise
        # Some queries make the server fail on large payloads; fewer records often gets through.
        return _query(field, term, api_key, limit=3)


def fetch_one(name: str, api_key: str | None = None, sleep: float = 1.6) -> dict:
    variants = name_variants(name)
    plan = [("openfda.generic_name", v) for v in variants]
    plan += [("openfda.substance_name", v) for v in variants[:2]]
    plan.append(("openfda.brand_name", variants[0]))
    seen_results = bad = 0
    for field, term in dict.fromkeys(plan):
        payload = _query(field, term, api_key)
        time.sleep(sleep if not api_key else 0.3)
        seen_results += len(payload.get("results", []))
        bad += bool(payload.get("bad_query"))
        hit = parse_response(payload)
        if hit:
            return {"name": name, "norm": variants[0], "matched": True, "query": '%s:"%s"' % (field, term), **hit}
    # A miss records why: records found but none with PK text points at the label, no records at all
    # points at the name (or at a label openFDA never linked).
    return {"name": name, "norm": variants[0], "matched": False, "query": None, "queries_tried": len(set(plan)),
            "records_seen": seen_results, "bad_queries": bad}


def load_cache(cache: Path) -> list[dict]:
    """One record per name, the latest winning, in first-seen order."""
    if not cache.exists():
        return []
    latest: dict = {}
    with open(cache, encoding="utf-8") as fh:
        for line in fh:
            if line.strip():
                rec = json.loads(line)
                latest[rec["name"]] = rec
    return list(latest.values())


def fetch_all(names, cache: Path, api_key: str | None = None, sleep: float = 1.6, limit: int | None = None,
              retry_misses: bool = False):
    """Fetch and cache one record per name. Returns (records, failed_names).

    A name that fails with a server or network error is reported and left out of the cache, so
    rerunning fetches it. With retry_misses, names cached as misses are queried again (use after
    changing the name variants); matched names are never refetched.
    """
    api_key = api_key or os.environ.get("OPENFDA_KEY")
    cache.parent.mkdir(parents=True, exist_ok=True)
    done = {r["name"] for r in load_cache(cache) if r.get("matched") or not retry_misses}
    todo = [n for n in dict.fromkeys(names) if n not in done]
    if limit is not None:
        todo = todo[:limit]
    failed = []
    for i, name in enumerate(todo, 1):
        try:
            rec = fetch_one(name, api_key, sleep)
        except FetchError as exc:
            failed.append(name)
            print("[labels] %d/%d %-30s ERROR, not cached, rerun to retry (%s)" % (i, len(todo), name[:30], str(exc)[:80]))
            continue
        with open(cache, "a", encoding="utf-8") as fh:
            fh.write(json.dumps(rec) + "\n")
        print("[labels] %d/%d %-30s %s" % (i, len(todo), name[:30], "ok" if rec["matched"] else "no label (%d records seen)" % rec["records_seen"]))
    return load_cache(cache), failed