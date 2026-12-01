# Label-text evidence for the Allometer workbench

Reads the pharmacokinetics section of US drug labels, extracts human PK numbers and mechanism
flags with their source sentences, and sets them next to the evaluation in `eval/`. Standard
library plus numpy; reuses `eval/evaluate.py` for the table and the projections, so the errors
analysed here are the ones the model card reports.

## Why this, given what the model card says

Two of the card's limitations are about data, and text can speak to both:

| Limitation on the card | What this adds |
| --- | --- |
| One source: human values come from the same table as the animal values. | `validate` extracts human CL and Vss from label text and compares them with the table's human columns, listing every disagreement with both sentences. (The README already notes one: bupivacaine clearance is 6.5 in one table and 4.3 in the other.) |
| Reference compounds are easier than real candidates; the applicability flag sees structure only. | `mechanism` asks which properties (CYP substrate, renal elimination, high binding, non-linear kinetics, ...) go with larger or more biased scaling error, as a hypothesis for what the workbench should ask users for. |

It does not touch the NOAEL gap on the dose screen (the tool "does not know the toxicology
findings behind the NOAEL"); that needs toxicology text, which is not on openFDA labels in any
usable form.

## Files

| File | What it is |
| --- | --- |
| `extract.py` | Regex extraction of CL, Vss, half-life, protein binding, bioavailability, fraction excreted unchanged, and 26 mechanism flags. Every number keeps its sentence and a confidence tier. |
| `labels.py` | openFDA label fetcher with a resumable cache, name normalisation, and a miss list. |
| `analyze.py` | `validate_human` and `mechanism_vs_error`, plus the report formatting. |
| `run.py` | CLI: `fetch`, `extract`, `validate`, `mechanism`, `qa`, `all`. |
| `test_text.py` | 21 checks. Unit conversions by hand, what must not be extracted, and a synthetic world with one planted effect. |
| `notebooks/explore_label_text.ipynb` | Spot-check extractions against their sentences, text-vs-table scatter, error by property. |
| `data/synthetic_*.{json,csv}` | **Fictional** drugs and table for plumbing checks. Not evidence about any compound. |
| `results/sample/` | Output of `run.py --sample all`. Real runs write to `results/`. |

## Run it

```
python3 text/run.py fetch        # needs the network; resumable; see rate limits below
python3 text/run.py all          # extract, validate, mechanism, qa
python3 text/test_text.py        # no network, a few seconds
python3 text/run.py --sample all # the fictional end-to-end check
```

`fetch` and `validate` read the table the same way `eval/evaluate.py` does (pinned commit, SHA-256
checked, or `--animal-csv`). openFDA allows about 40 requests a minute and 1,000 a day without a
key and far more with a free one (third-party documentation, check open.fda.gov). A name can cost
up to three requests, so set `OPENFDA_KEY` or rerun the next day; the cache resumes.

## Rules the extractor follows

- Never use an apparent value (CL/F, Vz/F), renal or creatinine clearance, or a sentence about
  children, renal or hepatic impairment, the elderly, women, or a named ethnicity as the
  healthy-adult figure. They are kept at low confidence and are not used unless asked for.
- Ranges become the geometric midpoint and are marked. Bounds ("greater than 99% bound") are
  kept as censored and excluded from any comparison. Several values that disagree by more than
  1.5-fold are flagged `conflict` and the median is reported.
- Per-weight conversions assume 70 kg, matching `evaluate.HUMAN_KG`.
- `metabolic_dominant` is defined as metabolised and not renal-dominant. It is the mirror image
  of `renal_dominant`, so the analysis does not test it separately (see below).

## What is and is not verified

Verified: all 21 checks pass; the sample runs end to end; on a synthetic world with a planted
2x over-projection for renal-dominant drugs the analysis recovers it (bias ratio 2.0, interval
clear of 1) and 2 of the 44 unrelated tests exclude 1, against about 2.2 expected (at the default 4,000 resamples; the count moves by one or two with fewer).

**Not verified:**

- The live openFDA fetch. It was written from documentation and never run, because the sandbox
  it was written in had no network. `parse_response` is tested on a hand-written payload only.
  Field names (`pharmacokinetics`, `clinical_pharmacology`, `openfda.generic_name`) were
  confirmed from the openFDA documentation, not from a live call.
- Recall on real label text. The tests use fictional, hand-written paragraphs. Real labels contain
  tables flattened into prose, unusual units and negations this does not handle. The first real
  run needs the spot-check protocol in the notebook (read the sentence next to the number for ~20
  drugs) before any summary is believed. `QA.md` reports how much was found, not whether it is right.
- The PKSmart table itself. This repository copy did not include `assets/app.js`, so the
  parity checks in `eval/test_evaluate.py` could not run here; the rest of that file passed.

## Reading the results

1. **The mechanism analysis is a diagnostic, not a predictor.** Label text describes human
   metabolism and elimination, which a candidate heading into first-in-human does not have. A
   flag that explains error in the corpus becomes a workbench feature only if its inputs exist
   before humans: unbound fraction per species (already on the prediction screen), hepatocyte
   stability, CYP phenotyping, urinary recovery in animals. Use it to decide what to ask for.
2. **Agreement is not independence.** Labels and the Lombardo compilation both draw on published
   human studies, sometimes the same ones. Agreement rules out transcription and unit slips and
   nothing else.
3. **The tests are many and the groups small.** Fewer than 10 compounds on either side are not
   scored. The report states how many intervals would exclude 1 by chance; count against that
   before reading any single row. The property list is fixed in `analyze.PRESPECIFIED`; adding to
   it after seeing results makes that count wrong, so do it in a commit that says so.
4. **Coverage is biased toward US-marketed drugs.** A drug with no US label is a miss, and so is
   one openFDA did not link (some current labels lack its `openfda` block).
5. **Label text is the current version**, not the text at the time the human data were published.
6. **CYP flags are heuristics.** A sentence that calls a drug both a substrate of one enzyme and
   an inhibitor of another will flag both.

## Found while building, not changed

- The first version of the analysis tested `metabolic_dominant` alongside `renal_dominant`. On a
  synthetic world the planted renal effect reappeared as a "significant" mirror effect, which
  would have shown up as a second finding on real data. It is now left out of the tested list,
  and `test_planted_effect_is_found_and_nulls_mostly_are_not` runs on the real configuration so
  a derived flag cannot slip back in.
