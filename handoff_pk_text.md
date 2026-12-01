# Handoff: Label-Text Workstream (PK translation scope)

**Owner:** Nick Wu  |  **Repo:** `allometer-pk-workbench`  |  **Code:** `text/` (see `text/README.md`)
**Supersedes** the eligibility-criteria pipeline from the earlier clinical-trial scope. That code is untouched and unused here.

---

## 1. Status at a glance

| Item | State |
|---|---|
| Extraction of human CL, Vss, t½, protein binding, F, fraction unchanged, 26 flags | Done. 21 checks pass on hand-written and synthetic text |
| Comparison of text values with the table's human CL / Vss (`validate`) | Done on synthetic data. **Not run on the real table** |
| Label property vs scaling error (`mechanism`) | Done. Recovers a planted effect on synthetic data. **Not run on real data** |
| openFDA fetch (`labels.py`) | **Written, never run live.** Sandbox had no network |
| Notebook | Done. Ran on the fictional sample and on a 400-drug synthetic world |
| Results on real data | **None yet.** Do not quote anything from `results/sample/` |

> Fill in after the first real run (all in `results/QA.md` and `results/HUMAN_PK_TEXT_CHECK.md`):
> compounds with a label ____ / 371 · human CL extracted ____ · Vss extracted ____ · within 2-fold of table (CL) ____ · compounds more than 3-fold off ____ · intervals excluding 1 ____ (about ____ expected by chance).

## 2. What this is for

1. **A second look at the human values.** The card lists one data source as a limitation. Labels give a cross-check, with every disagreement listed beside both sentences. Agreement is **not** independence (labels and the Lombardo compilation share underlying studies); it rules out transcription and unit slips.
2. **Where scaling fails.** Which label-derived properties (CYP substrate, renal elimination, high binding, non-linear kinetics, ...) go with larger or more biased allometric error. This is a **diagnostic**: label text is human data and does not exist for a candidate before first-in-human. Its use is to decide which *preclinical* inputs the workbench should ask for.

## 3. Outputs and their shape

| File (in `text/results/`) | Contents |
|---|---|
| `extracted.json` | `{drug name: {values, fu, flags, mentions, label_field, set_id, effective_time}}`. Each value: `value`, `unit`, `confidence` (high/medium/low), `conflict`, `censor`, `is_range`, `raw`, `sentence` |
| `human_pk_text_check.csv` | One row per drug and endpoint: `table_value`, `text_value`, `ratio_text_over_table`, `fold`, `confidence`, `sentence`. Sorted worst first |
| `HUMAN_PK_TEXT_CHECK.md` | Coverage, agreement (within 1.25 / 2-fold, GMFE with CI, bias), top 15 disagreements |
| `MECHANISM_VS_ERROR.md`, `mechanism_vs_error.json` | Per method and property: flagged vs rest GMFE and bias, ratios with 95% bootstrap CI, count excluding 1 against count expected by chance |
| `QA.md` | Label hit rate, quantities found, flag prevalence, names with no label |

Units match `eval/`: CL in mL/min/kg and Vss in L/kg for a 70 kg human; names join to the table on a normalised drug name (`labels.normalize_name`).

## 4. Who needs what

| Who | Needs | Notes |
|---|---|---|
| **Arjun** | The discrepancy CSV | Adjudicate the largest disagreements against the primary source, starting with bupivacaine (6.5 vs 4.3 mL/min/kg is already noted in `eval/README.md`). Decide whether the table's human values get corrected, annotated, or left |
| **Svanik** | `mechanism_vs_error.json` | Check the multiple-testing accounting. If any property is added to `analyze.PRESPECIFIED` after results are seen, the "expected by chance" count is wrong |
| **Joey** | Property list from `MECHANISM_VS_ERROR.md` | Only properties with a **preclinical** input are candidate features for any model |
| **Jeff** | Whether the fu-vs-error result justifies a binding warning | fu per species is already an input on the prediction screen |
| **Joe** | The sentence-level provenance format | If a "cross-check" badge is wanted on the compound pages, `human_pk_text_check.csv` has what it needs |

## 5. Decisions needed

1. **What to do with disagreements.** Correct the human values, flag them, or leave them. Owner: Arjun.
2. **Whether `mechanism` results go on the model card**, and in what words, given point 2 in section 2. Owner: the team.
3. **Which properties become workbench inputs**, if any. Owner: Joe and Jeff, after the real run.

## 6. How to reproduce

```bash
export OPENFDA_KEY=...                  # optional but advisable; free from open.fda.gov
python3 eval/evaluate.py                # fetches the pinned PKSmart table once
python3 text/run.py fetch               # resumable; ~1 request/1.6 s without a key
python3 text/run.py all                 # extract, validate, mechanism, qa
python3 text/test_text.py
```
Then open `text/notebooks/explore_label_text.ipynb` and do the spot-check in cell 3 for about 20 drugs **before** trusting any summary.

## 7. Known limitations and risks

- **Never run on real label text.** Recall and false-positive rates are unknown. `QA.md` reports how much was found, not whether it is right.
- **Fetch may need fixes** (field names confirmed from documentation, not a live call). Some current labels lack openFDA's `openfda` block and will appear as misses.
- **Coverage skews to US-marketed drugs.** A miss is not evidence the drug is unusual.
- **Regular expressions miss tables flattened into prose, unusual units and negation.** Every number is traceable to its sentence for exactly this reason.
- **CYP flags are heuristics.** A sentence naming a drug as substrate of one enzyme and inhibitor of another flags both.
- **Many tests, small groups.** Under 10 on either side is not scored. A few intervals will exclude 1 by chance.
- **Label text is the current version**, not what existed when the human data were published.
- **`metabolic_dominant` is excluded from testing** because it is defined as the complement of `renal_dominant`; testing both double-counts one effect (this was a real bug in the first version).
- This copy of the repo lacked `assets/app.js`, so parity checks in `eval/test_evaluate.py` could not run here. The rest of that file passed.

## 8. Suggested next steps

1. Get a free openFDA key, run `fetch` and `all` on the real table. Fill in the status line in section 1.
2. Spot-check ~20 drugs in the notebook. If extraction is wrong in a systematic way, fix `extract.py` and add a test for it before rerunning.
3. Read the top of `HUMAN_PK_TEXT_CHECK.md` with Arjun and adjudicate against primary sources.
4. Read `MECHANISM_VS_ERROR.md` against the chance count. Report only what clears it, in diagnostic terms.
5. If a property survives and has a preclinical input, propose it to Joe as a screen field.

## 9. Sources

- openFDA drug label API: open.fda.gov/apis/drug/label (field names and limits; rate limits per third-party documentation)
- PKSmart table and evaluation: `eval/README.md` (Seal et al., bioRxiv 2024.02.02.578658; Lombardo et al. 2013 and 2018)
- Animal-to-human toxicology concordance background: IQ consortium database (182 molecules; PPV 43%, NPV 86%); Phase 1 oncology study (108 drugs); 2026 bioRxiv multi-species concordance study. Relevant if the team returns to a safety-endpoint scope
