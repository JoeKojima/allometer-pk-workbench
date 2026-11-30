# Evaluation

Scores the Allometer scaling methods against measured human PK on the public PKSmart animal PK
table (371 compounds). It recomputes the model card's accuracy tables independently, then
measures what the range shown next to each projection actually covers.

## Run it

```
python3 eval/evaluate.py                 # fetch the pinned table, write eval/results/
python3 eval/evaluate.py --update-card   # also regenerate the section in model-card.html
python3 eval/test_evaluate.py            # or: python3 -m pytest eval
```

Needs Python 3.9+ and numpy, and takes a few seconds. The table is downloaded once to
`eval/.cache/` (ignored by git) from the PKSmart repository at a pinned commit and checked
against a SHA-256 hash, so a change upstream stops the run instead of quietly moving the numbers.
To use a copy you already have, pass `--animal-csv path/to/Animal_PK_data.csv`.

## Files

| File | What it is |
| --- | --- |
| `evaluate.py` | Methods, populations and metrics. The methods mirror `assets/app.js`. |
| `report.py` | Formatting only: the Markdown report and the model card section. |
| `test_evaluate.py` | Hand-worked metric checks, parity with the worked example on the prediction screen, a check that the fold errors here match the ones in `app.js`, and the reproduction of the card. |
| `results/REPORT.md` | Full tables. Generated. |
| `results/metrics.json` | The same figures, machine-readable. Generated. |

The section of `model-card.html` between the `eval:begin` and `eval:end` comments is generated
too. Change `report.py` and rerun with `--update-card` instead of editing it in place. A test fails
if the page and `metrics.json` drift apart.

## What it found

Pinned table, run on 30 November 2026. Intervals in parentheses are 95% bootstrap intervals.

1. **The card reproduces.** All seven species-coverage counts match exactly. All twelve accuracy
   rows match: within-2-fold to the decimal, R² and GMFE within 0.01. The small R² differences
   on the rat and dog rows come from the human values. This script takes them from the animal
   table throughout; substituting PKSmart's human-table values where a compound appears there
   (bupivacaine clearance is 6.5 mL/min/kg in one table and 4.3 in the other) gives the card's
   0.034 and 0.040 to three decimals.

2. **The range shown next to a projection holds the measured value a little over half the time.**
   Projection ÷ GMFE to projection × GMFE contained the measured human value for 54–65% of
   compounds, depending on method and endpoint. That is about what one mean absolute error either
   side covers for common error distributions (58% for a normal, 63% for a Laplace). The interface
   says the range is not a confidence interval but does not say what it is.

3. **A range that holds 80% or 90% of the time is much wider.** With monkey data, clearance needs
   ÷× 2.85 for 80% and ÷× 4.29 for 90% (n = 118). With rat only, 90% needs ÷× 11.25 (n = 306).

4. **Every method over-projects clearance on average**, from 1.26× with monkey data to 1.55× with
   rat only, and each interval excludes 1. Over-projected clearance is under-projected exposure,
   which is the unsafe direction for a starting dose. With monkey data, about one compound in ten
   had measured clearance below projection ÷ 3.82.

5. **Rat-only scaling is close to the null.** On all 306 rat compounds, rat single-species
   clearance has GMFE 2.95× (2.67–3.28) against 3.13× for predicting one constant, with 42.8%
   within 2-fold. The interface attaches 2.61× to this row, which is its figure on the 96
   reference compounds.

6. **Monkey is not clearly ahead of the pooled methods.** On the 96, the entry screen's
   fixed-exponent clearance has 1.10 times monkey's GMFE (1.00–1.22), and for volume the
   geometric mean of the three species has 1.03 times (0.95–1.12) and comes out ahead in a
   quarter of resamples. The card's ranking does hold against the fitted power law and the rat
   and dog single-species rows.

7. **The reference set is somewhat easier than the rest of the corpus for rat.** Ranges
   calibrated on the 96 and applied to compounds outside it held 71% of the time for rat
   clearance at a nominal 80% (n = 210) and 68% for rat volume (n = 211). Dog clearance held up
   (81%, n = 149). This is why the model card section calibrates each method on every compound
   it can run on.

## Found while reproducing, not changed here

Three places where the fold error the interface attaches to a row is not the measured fold error
of what that row computes. This change leaves all three alone; they are listed for whoever owns
those numbers.

- The card row "Multi-species, fixed b = 0.75" (R² 0.293, GMFE 2.19×, 58.3%) is the arithmetic
  mean of the three single-species projections. `app.js` computes the geometric mean, which
  measures R² 0.404, GMFE 2.05×, 60.4% on the same compounds.
- For volume, both multi-species rows in `app.js` display the geometric mean of the per-kg
  volumes and attach 1.98× and 2.03×. That quantity measures 1.64× on the reference set. 2.03× is
  the fitted power law's figure, and 1.98× is not on the card.
- `app.js` offers "Multi-species, fitted b" with two species and attaches 2.31×. With two points
  the fit is a line through both. Measured clearance GMFE is 3.20× for rat + dog (n = 192), 2.98×
  for rat + monkey (n = 108) and 21.5× for dog + monkey (n = 100), where the two body weights are
  a factor of two apart and the fitted exponent runs from −1.6 to 3.5 (5th to 95th percentile).
  It is never the recommended row, but it is displayed.

## Limits

- All 371 compounds are marketed or well-studied drugs with clean IV data. Nothing here says how
  the methods do on a novel chemotype. That is the card's third limitation and it still stands.
- A calibrated range carries over to a new compound only if the compound is exchangeable with
  the ones it was calibrated on. Item 7 shows that assumption already bends inside the public
  corpus.
- One data source. Human values come from the same table as the animal values.
- The null baseline is the geometric mean of the same compounds it is scored on, so it is
  slightly flattered.
- The structure-only model is not evaluated. That needs the PKSmart package and its trained
  models, and the card already covers its reproduction.

## Data

The PKSmart table is not copied into this repository. It is fetched from
`github.com/srijitseal/PKSmart` (Apache-2.0) at commit `661aa31`. If you use it, cite Seal et al.,
"PKSmart: An Open-Source Computational Model to Predict in vivo Pharmacokinetics of Small
Molecules", bioRxiv 2024.02.02.578658.
