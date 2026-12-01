# Evaluation

Scores the Allometer scaling methods against measured human PK on the public PKSmart animal PK
table (371 compounds). It recomputes the model card's accuracy tables independently, then
measures what the range shown next to each projection actually covers.

## Run it

```
python3 eval/evaluate.py                 # fetch the pinned table, write eval/results/
python3 eval/evaluate.py --update-card   # also regenerate the section in model-card.html
python3 eval/cross_species.py            # every direction between rat, dog, monkey and human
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
| `cross_species.py` | Every source-to-target direction among the four species, with bias correction and the named corrections, and the two data files the cross-species screen reads. |
| `report.py` | Formatting only: the Markdown report and the model card section. |
| `test_evaluate.py` | Hand-worked metric checks, parity with the worked example on the prediction screen, a check that the fold errors here match the ones in `app.js`, and the reproduction of the card. |
| `results/REPORT.md` | Full tables. Generated. |
| `results/metrics.json` | The same figures, machine-readable. Generated. |
| `results/CROSS_SPECIES.md`, `results/cross_species.json` | Cross-species tables. Generated. |
| `../assets/cross-species-data.js` | The compact figures the cross-species screen shows, including error quantiles for target attainment. Generated; a test fails if it drifts. |
| `../assets/reference-compounds.js` | Structures and PK for the similar-compound check. Generated. |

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

## Cross-species directions

`cross_species.py` treats each of rat, dog, monkey and human as a target in turn and every other
species, alone or pooled, as a source: 28 combinations, all with at least 59 compounds. Methods
are allometry (b = 0.75 for clearance, 1 for volume), fraction of liver blood flow (Davies and
Morris, 1993), the same laws on unbound values, and the geometric mean across source species.

1. **One species to another is a 2–3× problem in every direction.** Single-species clearance GMFE
   runs from 1.94× (monkey and human, either way) to 2.93× (rat and human). The 80% range is
   ÷× 2.9 to ÷× 4.9 for clearance.
2. **Allometric error is symmetric.** Projecting A from B misses by the same fold as B from A,
   because one is the inverse of the other. Only the bias changes sign: rat over-projects human
   clearance by 1.55× on average, and human under-projects rat by the same factor.
3. **Correcting for plasma binding rarely helps, and sometimes hurts.** For clearance, an unbound
   method measurably beat its plain counterpart (paired 95% interval below 1) in 4 of 28
   combinations, all pooled ones targeting dog or human. Between monkey and human it is 1.30×
   worse (1.09–1.57). The screen uses an unbound method only where it measurably won.
4. **Liver blood flow is no better than allometry.** It ties for monkey and human and loses
   everywhere else, by the most for rat, where it over-projects human clearance 2.4×.
5. **Pooling helps most when the target sits in the middle.** Rat, dog and human together give
   monkey clearance at 1.74× (n = 100), against 1.87× from human alone.

6. **Dividing out the measured bias helps where the bias is large.** Each method is also scored
   with its mean bias in that direction divided out, the bias estimated by 10-fold
   cross-validation so no compound corrects itself. It measurably helped in 45 of 359
   method-direction pairs: rat to human clearance 2.93× → 2.69×, rat to human volume 2.38× →
   2.10×, and every liver-blood-flow projection from rat (3.50× → 2.70× to human). Where the bias
   is small the correction changes nothing. The screen applies it only where it measurably helped.
7. **The named corrections do not beat simple pooling.** The rule of exponents (Mahmood and
   Balian 1996) trails the geometric mean of single-species projections in all four
   three-species combinations, badly towards rat (3.01× against 2.02×). Tang-Mayersohn (2005)
   ties with pooling for human (0.94×–0.99× of its error, every interval spanning 1). Øie-Tozer
   volume measurably beat per-kg volume in one combination of 28 (dog, with monkey, to human).
   They are on the screen because people will ask for them, ranked by what they measured.

PD has no equivalent public dataset, so the screen's PD figures (potency carried over unbound,
turnover scaled by weight to the 0.25, tumor growth carried over unchanged) are shown without
ranges.

`cross_species.py` also writes `assets/reference-compounds.js`: the name, structure and measured
PK of each compound in the table, which the screen's similar-compound check compares against.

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

The evaluation fetches the PKSmart table from `github.com/srijitseal/PKSmart` (Apache-2.0) at
commit `661aa31` rather than committing it. The one derived copy in the repository is
`assets/reference-compounds.js` (names, structures and PK, for the similar-compound check), which
carries the source and licence in its header. If you use it, cite Seal et al.,
"PKSmart: An Open-Source Computational Model to Predict in vivo Pharmacokinetics of Small
Molecules", bioRxiv 2024.02.02.578658.
