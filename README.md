# Allometer — animal-to-human PK translation workbench

A clickable interface mockup for Team 16 (Schuylkill River Trading), Penn CIS Senior Design.
Five screens showing how a DMPK group would project human pharmacokinetics from preclinical
animal data and carry that projection into a first-in-human starting dose.

**Live site:** see the repository's GitHub Pages URL.

| Screen | File | What it shows |
| --- | --- | --- |
| 1 · Program workspace | `index.html` | Compound series queue with species coverage, current projections and review state. Search and filters work. |
| + · New projection | `new-compound.html` | Enter a compound's measured animal IV PK and get a human projection. The allometry is computed live from your inputs. |
| ↔ · Cross-species translation | `translate.html` | Measured PK in any of ten animal species, adult humans or four child age groups, projected to any other, with the measured accuracy of that exact direction and bias correction where it helps. Derives CL, VD<sub>ss</sub> and F from a pasted concentration-time profile; translates oral bioavailability; carries PD potency, receptor occupancy, an indirect-response model and Simeoni tumor growth (fit from xenograft data) to the target; samples the measured error to give the chance a regimen hits its target and the dose for 50/80/90%; shows safety margins against toxicology exposure, dose equivalents, and how the same projection did on the most similar public compounds. Translations can be saved, compared, shared as a link, exported to CSV or printed. |
| 2 · Human PK prediction | `prediction.html` | Measured rat/dog/monkey IV PK scaled to human, with every method side by side. Selecting a method updates the projection and triggers an override notice. |
| 3 · First-in-human dose | `dose.html` | Safety-limited dose (NOAEL → HED → MRSD) and exposure-guided dose, derived independently. Takes a compound carried from either screen above via query parameters; NOAELs are entered, since toxicology cannot be derived from PK. |
| 4 · Model card | `model-card.html` | Measured accuracy of each scaling method, species coverage, what the displayed range covers, and known limitations. |

## What is real and what is not

All compound, sponsor and study data is **fictional**, and every screen carries a
`SANDBOX · SAMPLE DATA` badge.

Every methodology figure is **measured** and reproducible — the allometry R², geometric mean
fold error and within-2-fold rates, the species coverage counts, the reproduction of the
published structure-only model, and the licensing position. Those come from the team's own
scoping run (`pk-scoping/FINDINGS.md` in the project folder, not in this repository). The
allometry tables and species coverage counts are also recomputed independently by
`eval/evaluate.py`, which is in this repository.

The three findings the model card leads with are the ones that matter:

1. Linear-space R² is approximately zero; the apparent skill lives in the log transform.
2. There is no uncontaminated held-out test set — 5 of 315 external compounds have all three species.
3. The best-performing method needs monkey data, which exists for only 118 of 371 compounds.

## The arithmetic is real

The entry screen is not a stub. Single-species scaling, the multi-species power law at a fixed
0.75 exponent, and the same law with the exponent fitted to your three points are all computed
from what you type, and the working is printed under the projection so you can check it by hand:

    CL_human = CL_animal × (W_animal / W_human)^0.25

What the entry screen deliberately does *not* do is predict from structure alone. That needs a
trained model rather than arithmetic, and on the reference set it is the weakest method anyway.

Removing a species shows the point the model card makes: delete the monkey row and the tool falls
back to multi-species scaling and tells you the best-performing method is no longer available.
That is the normal case — monkey PK exists for only 118 of 371 compounds in the public corpus.

Compounds you save are kept in your own browser's local storage. Nothing is sent anywhere, and
they are not visible to anyone else.

## Evaluation

`eval/` is a standalone evaluation of the scaling methods on the public PKSmart animal PK table.
It reproduces the model card's accuracy tables, then measures what the card did not have: how
often the range shown next to a projection held the measured human value (a little over half the
time), and how wide a range has to be to hold it 80% or 90% of the time. It generates the "What the
displayed range covers" section of the model card.

```
python3 eval/evaluate.py --update-card
python3 eval/test_evaluate.py
```

Needs numpy. Findings and method notes are in [`eval/README.md`](eval/README.md); full tables are
in [`eval/results/REPORT.md`](eval/results/REPORT.md).

`eval/cross_species.py` does the same for every direction between rat, dog, monkey and human,
not just towards human. It writes [`eval/results/CROSS_SPECIES.md`](eval/results/CROSS_SPECIES.md)
and `assets/cross-species-data.js`, which is where every range on the cross-species screen comes
from.

```
python3 eval/cross_species.py
```

## Running it locally

No build step and no dependencies. Any static server works:

```
python3 -m http.server 8731
```

Then open <http://localhost:8731>.

## Stack

Hand-written HTML and one stylesheet. `assets/app.js` runs the original screens and
`assets/translate.js` the cross-species screen, which also reads two generated data files
(`assets/cross-species-data.js`, `assets/reference-compounds.js`). The similar-compound check
loads RDKit.js (pinned, from jsDelivr) the first time it is used; nothing else is fetched. No framework. Instrument Sans and JetBrains
Mono from Google Fonts; everything else is inline. Light and dark themes follow the system
setting and can be toggled from the header.
