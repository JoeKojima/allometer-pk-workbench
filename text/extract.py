#!/usr/bin/env python3
"""Pull human PK numbers and mechanism flags out of drug-label text.

Input is the pharmacokinetics section of a label (plain text). Output is, per drug:

  * human clearance, volume of distribution, half-life, plasma protein binding,
    bioavailability and fraction excreted unchanged, each with the sentence it came
    from, converted to the units the Allometer table uses (mL/min/kg, L/kg, 70 kg);
  * boolean mechanism flags (CYP substrate, glucuronidation, renal elimination,
    non-linear kinetics and so on).

Design rules, in order of importance:

  1. Every number keeps its source sentence. Nothing here is a silent lookup.
  2. When the text is ambiguous the value is kept but marked low confidence, never
     guessed. Apparent values (CL/F, Vz/F), renal or creatinine clearance and
     sub-population values (children, renal impairment, ...) are never used as the
     healthy-adult figure.
  3. Regular expressions, not a language model: the behaviour is checkable by hand,
     like the allometry. The cost is recall. `qa` reports how much was found.

Standard library only.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from statistics import median

HUMAN_KG = 70.0

# ----------------------------------------------------------------- numbers

_NUM = r"(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)"
_PM = r"(?:\s*\(?\s*(?:±|\+/-|\+-)\s*\d+(?:\.\d+)?\s*\)?)?"
_RANGE = r"(?:\s*(?:to|-|–|and)\s*" + _NUM + r")?"
_QTY = _NUM + _PM + _RANGE  # groups: first number, optional second number


def _f(s: str) -> float:
    return float(s.replace(",", ""))


# unit pattern -> factor to the standard unit. Longer alternatives first.
_CL_UNITS = [
    (r"mL\s*/\s*min\s*/\s*kg", 1.0),
    (r"mL\s*/\s*kg\s*/\s*min", 1.0),
    (r"L\s*/\s*h(?:r|our)?\s*/\s*kg", 1000.0 / 60.0),
    (r"L\s*/\s*kg\s*/\s*h(?:r|our)?", 1000.0 / 60.0),
    (r"mL\s*/\s*min(?!\s*/)", 1.0 / HUMAN_KG),
    (r"L\s*/\s*h(?:r|our)?(?!\s*/)", 1000.0 / 60.0 / HUMAN_KG),
    (r"L\s*/\s*min(?!\s*/)", 1000.0 / HUMAN_KG),
    (r"mL\s*/\s*h(?:r|our)?(?!\s*/)", 1.0 / 60.0 / HUMAN_KG),
]
_VD_UNITS = [
    (r"L\s*/\s*kg", 1.0),
    (r"mL\s*/\s*kg", 1.0 / 1000.0),
    (r"L(?![\w/])", 1.0 / HUMAN_KG),
]
_T_UNITS = [
    (r"min(?:ute)?s?", 1.0 / 60.0),
    (r"h(?:our|r)?s?(?![a-z])", 1.0),
    (r"days?", 24.0),
]


def _unit_re(units):
    return "(" + "|".join("(?:%s)" % u for u, _ in units) + ")"


def _factor(unit_text: str, units) -> float:
    for pat, fac in units:
        if re.fullmatch(pat, unit_text.strip(), flags=re.I):
            return fac
    raise ValueError("unit not recognised: %r" % unit_text)


_CL_Q = re.compile(_QTY + r"\s*" + _unit_re(_CL_UNITS), re.I)
_VD_Q = re.compile(_QTY + r"\s*" + _unit_re(_VD_UNITS))  # case-sensitive: "L", not "l"
_T_Q = re.compile(_QTY + r"\s*" + _unit_re(_T_UNITS), re.I)

# ------------------------------------------------------------ sentence level

_SPLIT = re.compile(r"(?<=[.;!?])\s+(?=[A-Z(\[])|\n+")


def sentences(text: str) -> list[str]:
    text = re.sub(r"\s+", " ", text.replace("\u00a0", " ")).strip()
    return [s.strip() for s in _SPLIT.split(text) if len(s.strip()) > 3]


_POPULATION = re.compile(
    r"\b(pediatric|paediatric|children|child|adolescents?|infants?|neonat\w*|elderly|geriatric|"
    r"older (?:adults|subjects|patients)|renal(?:ly)? impair\w*|hepatic(?:ally)? impair\w*|"
    r"renal insufficiency|cirrhosis|hemodialysis|haemodialysis|dialysis|end-stage|"
    r"patients with|subjects with|women|females?|obese|obesity|pregnan\w*|japanese|chinese|"
    r"asian|black|race|ethnic\w*|poor metaboli[sz]ers?|CYP2\w+ \w+ metaboli[sz]ers?)\b",
    re.I,
)
_APPARENT = re.compile(r"\bCL\s*/\s*F\b|\bapparent\b|\boral clearance\b|\bV(?:d|z|ss|c)?\s*/\s*F\b", re.I)
_PARTIAL_CL = re.compile(r"\b(renal|creatinine|hepatic|biliary|nonrenal|non-renal|intrinsic|metabolic|"
                         r"unbound|free|blood)\s+clearance\b|\bclearance of creatinine\b|\bCL\s*(?:r|R|H|int)\b", re.I)
_TOTAL_CL = re.compile(r"\b(total|systemic|plasma|total[- ]body|whole[- ]body)\s+(?:body\s+)?clearance\b", re.I)
_IV = re.compile(r"\bintravenous\w*\b|\bIV\b|\binfusion\b|\bbolus\b", re.I)
_ORAL = re.compile(r"\boral(?:ly)?\b|\bafter (?:a )?(?:single )?dose of [^.]{0,30}\btablets?\b", re.I)
_RELATIVE = re.compile(r"\brelative\b|\bfood\b|\bfed\b|\bfasted\b|\bformulation\b|\bsuspension\b", re.I)

_CENS_LT = re.compile(r"(less than|<|under|below|up to|no more than|not more than|only)\s*$", re.I)
_CENS_GT = re.compile(r"(greater than|more than|>|over|above|at least|exceeds?|in excess of)\s*$", re.I)


def _censor(before: str):
    b = before[-20:]
    if _CENS_LT.search(b):
        return "lt"
    if _CENS_GT.search(b):
        return "gt"
    return ""


@dataclass
class Mention:
    kind: str  # cl, vss, t_half, bound_pct, f_oral, fe
    value: float  # standard units (see UNITS)
    raw: str  # the matched quantity as written
    censor: str  # "", "lt" or "gt"
    is_range: bool
    qualifiers: list = field(default_factory=list)
    confidence: str = "medium"  # high, medium, low
    sentence: str = ""


UNITS = {"cl": "mL/min/kg", "vss": "L/kg", "t_half": "h", "bound_pct": "%", "f_oral": "fraction", "fe": "fraction"}


def _mid(a: str, b: str | None) -> tuple[float, bool]:
    x = _f(a)
    if b is None:
        return x, False
    y = _f(b)
    return math.sqrt(x * y) if x > 0 and y > 0 else (x + y) / 2.0, True


def _qualifiers(sent: str) -> list:
    q = []
    if _POPULATION.search(sent):
        q.append("population:" + _POPULATION.search(sent).group(1).lower())
    if _APPARENT.search(sent):
        q.append("apparent")
    if _PARTIAL_CL.search(sent):
        q.append("partial_clearance")
    if _RELATIVE.search(sent):
        q.append("relative_or_food")
    return q


def _confidence(kind: str, sent: str, quals: list) -> str:
    if quals:
        return "low"
    if kind == "cl" and (_TOTAL_CL.search(sent) or (_IV.search(sent) and not _ORAL.search(sent))):
        return "high"
    if kind == "vss" and re.search(r"steady[- ]state|\bVss\b", sent, re.I):
        return "high"
    return "medium"


# ------------------------------------------------------ the extraction itself

_KW = {
    "cl": re.compile(r"\bclearance\b|\bCL\b(?!\s*/\s*F)|\bCL\s*/\s*F\b", re.I),
    "vss": re.compile(r"volume of distribution|\bV(?:d|ss|z|c)\b(?!\s*/\s*F)|\bV(?:d|ss|z|c)\s*/\s*F\b|distribution volume", re.I),
    "t_half": re.compile(r"half[- ]life|\bt\s*(?:1/2|½|1⁄2)\b|\bt½\b", re.I),
}
_WINDOW = 140


def _after(sent: str, m: re.Match) -> str:
    return sent[m.end(): m.end() + _WINDOW]


def _first_qty(rx: re.Pattern, units, window: str):
    q = rx.search(window)
    if not q:
        return None
    lo, hi = q.group(1), q.group(2)
    value, is_range = _mid(lo, hi)
    unit_txt = q.group(3)
    return value * _factor(unit_txt, units), q.group(0).strip(), is_range, q.start()


def extract_mentions(text: str) -> list[Mention]:
    out: list[Mention] = []
    for sent in sentences(text):
        quals = _qualifiers(sent)
        for kind, kw, rx, units in (
            ("cl", _KW["cl"], _CL_Q, _CL_UNITS),
            ("vss", _KW["vss"], _VD_Q, _VD_UNITS),
            ("t_half", _KW["t_half"], _T_Q, _T_UNITS),
        ):
            for m in kw.finditer(sent):
                got = _first_qty(rx, units, _after(sent, m))
                if got is None:
                    continue
                value, raw, is_range, start = got
                before = sent[: m.end() + start]
                out.append(
                    Mention(kind, value, raw, _censor(before), is_range, list(quals),
                            _confidence(kind, sent, quals) if kind != "t_half" else ("low" if quals else "medium"),
                            sent)
                )
                break  # one value per keyword type per sentence
        out.extend(_percent_mentions(sent, quals))
    return out


_BOUND = [
    re.compile(_QTY + r"\s*%[^.]{0,50}?\b(?:protein[- ]bound|bound)\b", re.I),
    re.compile(r"protein[- ]binding[^.]{0,80}?" + _QTY + r"\s*%", re.I),
    re.compile(r"\bbound to (?:human )?(?:plasma |serum )?(?:proteins?|albumin)[^.]{0,50}?" + _QTY + r"\s*%", re.I),
    re.compile(r"\bbinds? to (?:human )?(?:plasma |serum )?(?:proteins?|albumin)[^.]{0,50}?" + _QTY + r"\s*%", re.I),
]
_FBIO = re.compile(r"bioavailab\w*[^.]{0,80}?" + _QTY + r"\s*%", re.I)
_FE = [
    re.compile(_QTY + r"\s*%[^.]{0,80}?(?:excreted|eliminated|recovered|found)[^.]{0,40}?unchanged", re.I),
    re.compile(r"unchanged[^.]{0,60}?" + _QTY + r"\s*%", re.I),
]


def _percent_mentions(sent: str, quals: list) -> list[Mention]:
    res = []
    for rx in _BOUND:
        m = rx.search(sent)
        if m:
            v, rg = _mid(m.group(1), m.group(2))
            res.append(Mention("bound_pct", v, m.group(0)[:80], _censor(sent[: m.start(1)]), rg,
                               list(quals), "low" if quals else "medium", sent))
            break
    m = _FBIO.search(sent)
    if m:
        v, rg = _mid(m.group(1), m.group(2))
        qs = list(quals)
        confidence = "low" if qs else "medium"
        if re.search(r"\babsolute\b", sent, re.I) and not qs:
            confidence = "high"
        res.append(Mention("f_oral", v / 100.0, m.group(0)[:80], _censor(sent[: m.start(1)]), rg, qs, confidence, sent))
    for rx in _FE:
        m = rx.search(sent)
        if m:
            v, rg = _mid(m.group(1), m.group(2))
            res.append(Mention("fe", v / 100.0, m.group(0)[:80], _censor(sent[: m.start(1)]), rg,
                               list(quals), "low" if quals else "medium", sent))
            break
    return res


# ---------------------------------------------------------------- selection

_RANK = {"high": 2, "medium": 1, "low": 0}


def choose(mentions: list[Mention], kind: str, min_conf: str = "medium") -> dict | None:
    """Best value for one kind: the median of the top confidence tier that qualifies.

    Returns None when nothing qualifies. `conflict` is True when the candidates in the
    tier span more than 1.5-fold, so the number should be read in its sentences.
    """
    cands = [m for m in mentions if m.kind == kind and _RANK[m.confidence] >= _RANK[min_conf]]
    if not cands:
        return None
    top = max(_RANK[m.confidence] for m in cands)
    tier = [m for m in cands if _RANK[m.confidence] == top]
    vals = sorted(m.value for m in tier)
    pos = [v for v in vals if v > 0]
    conflict = bool(pos) and len(pos) > 1 and pos[-1] / pos[0] > 1.5
    med = median(vals)
    nearest = min(tier, key=lambda m: abs(m.value - med))
    return {
        "value": med, "unit": UNITS[kind], "confidence": nearest.confidence, "n_candidates": len(tier),
        "conflict": conflict, "censor": nearest.censor, "is_range": nearest.is_range,
        "raw": nearest.raw, "sentence": nearest.sentence,
    }


# ------------------------------------------------------------ mechanism flags

_CYP = {
    "cyp3a": r"cyp\s*3a(?:4|5|4/5|4\s*and\s*3a5)?\b",
    "cyp2d6": r"cyp\s*2d6\b",
    "cyp2c9": r"cyp\s*2c9\b",
    "cyp2c19": r"cyp\s*2c19\b",
    "cyp1a2": r"cyp\s*1a2\b",
    "cyp2b6": r"cyp\s*2b6\b",
    "cyp2c8": r"cyp\s*2c8\b",
}
_METAB_WORD = re.compile(r"metaboli[sz]\w*|substrate|oxidi[sz]\w*|biotransform\w*|mediated by|catalys\w*|demethyl\w*|hydroxylat\w*", re.I)
_PERPETRATOR = re.compile(r"\b(inhibit\w*|induc\w*|inducer|inhibitor)\b", re.I)
# Wording that says the drug itself is the one being metabolised. "inhibits CYP2D6-mediated
# metabolism of other drugs" has none of it, so it is treated as perpetrator-only.
_SUBSTRATE_CUE = re.compile(
    r"\bsubstrates?\b|(?:is|are|was|were|being|extensively|primarily|mainly|predominantly|largely)\s+metaboli[sz]ed"
    r"|metaboli[sz]ed\s+(?:by|via|primarily|mainly|extensively|predominantly)|\bmetabolism of (?:this drug|the drug|\w+) is\b",
    re.I,
)

_FLAG_PATTERNS = {
    "ugt": r"glucuronid\w*|\bUGT\d\w*\b",
    "sulfation": r"\bsulf(?:ate|ation|ated|otransferase)\w*\b",
    "hydrolysis": r"esterase\w*|hydroly[sz]\w*|amidase\w*",
    "aldehyde_oxidase": r"aldehyde oxidase",
    "mao": r"\bMAO(?:-?[AB])?\b|monoamine oxidase",
    "transporter_substrate": r"\b(?:P-?gp|P-glycoprotein|BCRP|OATP\w*|OCT\d|OAT\d|MATE\d?|NTCP|BSEP)\b",
    "prodrug": r"\bprodrug\b|\bpro-drug\b",
    "active_metabolite": r"(?:pharmacologically |clinically )?active metabolite",
    "nonlinear": r"non-?linear\w*|dose-dependent|saturable|saturation of|concentration-dependent|more than dose[- ]proportional|less than dose[- ]proportional",
    "autoinduction": r"auto-?induc\w*|time-dependent",
    "enterohepatic": r"enterohepatic",
    "extensive_metabolism": r"extensively metaboli[sz]ed|(?:primarily|mainly|predominantly|largely|principally|mostly|extensive)[^.]{0,40}metaboli[sz]\w*|undergoes (?:extensive )?(?:first-pass|hepatic)",
    "renal_route_text": r"(?:primarily|mainly|predominantly|largely|principally|mostly)[^.]{0,40}(?:eliminated|excreted|cleared|removed)[^.]{0,40}(?:kidney|renal|urine)|(?:renal|urinary) (?:excretion|elimination) is the (?:major|primary|main)",
    "biliary_fecal": r"\bbile\b|\bbiliary\b|\bfec(?:al|es)\b|\bfaec\w+",
}
_FLAG_RE = {k: re.compile(v, re.I) for k, v in _FLAG_PATTERNS.items()}
FLAG_NAMES = ["cyp_substrate_any"] + sorted(_CYP) + sorted(_FLAG_PATTERNS) + ["renal_dominant", "metabolic_dominant"]


def mechanism_flags(text: str, fe: float | None = None, fe_censor: str = "") -> dict:
    flags = {k: False for k in FLAG_NAMES}
    for sent in sentences(text):
        has_metab = bool(_METAB_WORD.search(sent))
        perp_only = bool(_PERPETRATOR.search(sent)) and not _SUBSTRATE_CUE.search(sent)
        for name, pat in _CYP.items():
            if re.search(pat, sent, re.I) and has_metab and not perp_only:
                flags[name] = True
        for name, rx in _FLAG_RE.items():
            if rx.search(sent):
                if name == "transporter_substrate" and not re.search(r"substrate|transport", sent, re.I):
                    continue
                flags[name] = True
    flags["cyp_substrate_any"] = any(flags[n] for n in _CYP)
    renal = flags["renal_route_text"] or (fe is not None and fe_censor != "lt" and fe >= 0.5)
    flags["renal_dominant"] = bool(renal)
    flags["metabolic_dominant"] = bool(
        (flags["extensive_metabolism"] or flags["cyp_substrate_any"]) and not renal
        and not (fe is not None and fe_censor != "gt" and fe >= 0.4)
    )
    return flags


# --------------------------------------------------------------- per drug

def extract_drug(text: str) -> dict:
    """Everything this module can say about one drug's label text."""
    mentions = extract_mentions(text)
    best = {k: choose(mentions, k) for k in ("cl", "vss", "t_half", "bound_pct", "f_oral", "fe")}
    fe = best["fe"]
    flags = mechanism_flags(text, fe["value"] if fe else None, fe["censor"] if fe else "")
    fu = None
    if best["bound_pct"]:
        b = best["bound_pct"]
        fu = {"value": max(0.001, 1.0 - b["value"] / 100.0),
              "censored": {"gt": "lt", "lt": "gt"}.get(b["censor"], ""),  # >99% bound means fu < 0.01
              "confidence": b["confidence"], "sentence": b["sentence"]}
    flags["high_binding"] = bool(fu and fu["value"] <= 0.10 and fu["censored"] != "gt")
    flags["low_binding"] = bool(fu and fu["value"] >= 0.50 and fu["censored"] != "lt")
    return {"values": best, "fu": fu, "flags": flags, "n_mentions": len(mentions),
            "mentions": [m.__dict__ for m in mentions]}


if __name__ == "__main__":
    import json
    import sys

    print(json.dumps(extract_drug(sys.stdin.read()), indent=2, default=str))
