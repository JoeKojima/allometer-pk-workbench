# Allometer — animal-to-human PK translation workbench

A clickable interface mockup for Team 16 (Schuylkill River Trading), Penn CIS Senior Design.
Four screens showing how a DMPK group would project human pharmacokinetics from preclinical
animal data and carry that projection into a first-in-human starting dose.

**Live site:** see the repository's GitHub Pages URL.

| Screen | File | What it shows |
| --- | --- | --- |
| 1 · Program workspace | `index.html` | Compound series queue with species coverage, current projections and review state. Search and filters work. |
| 2 · Human PK prediction | `prediction.html` | Measured rat/dog/monkey IV PK scaled to human, with every method side by side. Selecting a method updates the projection and triggers an override notice. |
| 3 · First-in-human dose | `dose.html` | Safety-limited dose (NOAEL → HED → MRSD) and exposure-guided dose, derived independently. Safety factor and starting dose recompute the escalation table. |
| 4 · Model card | `model-card.html` | Measured accuracy of each scaling method, species coverage, and known limitations. |

## What is real and what is not

All compound, sponsor and study data is **fictional**, and every screen carries a
`SANDBOX · SAMPLE DATA` badge.

Every methodology figure is **measured** and reproducible — the allometry R², geometric mean
fold error and within-2-fold rates, the species coverage counts, the reproduction of the
published structure-only model, and the licensing position. Those come from the team's own
scoping run (`pk-scoping/FINDINGS.md` in the project folder, not in this repository).

The three findings the model card leads with are the ones that matter:

1. Linear-space R² is approximately zero; the apparent skill lives in the log transform.
2. There is no uncontaminated held-out test set — 5 of 315 external compounds have all three species.
3. The best-performing method needs monkey data, which exists for only 118 of 371 compounds.

## Running it locally

No build step and no dependencies. Any static server works:

```
python3 -m http.server 8731
```

Then open <http://localhost:8731>.

## Stack

Hand-written HTML, one stylesheet, one script. No framework. Instrument Sans and JetBrains
Mono from Google Fonts; everything else is inline. Light and dark themes follow the system
setting and can be toggled from the header.
