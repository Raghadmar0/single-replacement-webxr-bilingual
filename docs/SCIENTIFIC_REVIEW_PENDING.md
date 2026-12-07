# Scientific review notes — PENDING APPROVAL (do not implement yet)

| | |
|---|---|
| Source | Automated scientific review, 14 November 2026: reference experiment scenario compared with the Chemistry 1 textbook |
| Approver | Ms. Majidah Al-Thaqafi (أ. ماجدة الثقفي) |
| Status | **PENDING.** These notes are not an approved change request. |
| Rule | Keep the existing approved content until official approval. Then apply each approved correction to **both** languages, and to the equations, animations, observations, instructions and quiz, all at once. |

The machine-readable copy of this list is `SCIENTIFIC_REVIEW` in `src/chem/content.js`. Search the code for `REVIEW-ISSUE-1` and `REVIEW-ISSUE-2` to find every related place.

---

## Issue 1: Scene 1.3, hydrogen replacement (`REVIEW-ISSUE-1`)

- **Current content (kept):** the third answer option says that hydrogen is replaced *from acids only*.
- **Review finding:** this conflicts with Chemistry 1, page 127, where lithium displaces hydrogen from **water**.
- **Proposed correction (not applied):** remove "from acids only"; make sure no explanation implies hydrogen can only be displaced from acids; keep the answer structure and context.

**Where it is in the projects:**

| Project | Location | Finding |
|---|---|---|
| Original Arabic project (first upload, `index.html`) | line 61: `Cu(s) + HCl(aq) → NR`<br>line 64: `Zn(s) + 2HCl(aq) → ZnCl₂(aq) + H₂(g)`<br>line 241: steel / acids quiz question | Hydrogen-from-acid reactions and the related quiz. The exact sentence "from acids only" was **not found** in this file. It is probably in the scenario document's scene 1.3 text. |
| Current Fe + CuSO₄ lab (`src/`) | `src/chem/content.js` → `SERIES_SYMBOLS` (`H` row); `src/i18n/en.js` + `ar.js` → `elements.H` | Hydrogen appears only as the "(H)" reference row of the reactivity series. **No statement about where hydrogen can be displaced from.** Nothing to change. |

## Issue 2: Scenes 2.2 and 4.1, lead + copper(II) sulfate (`REVIEW-ISSUE-2`)

- **Current content (kept):** lead reacts with copper(II) sulfate. The observation text says copper deposits on the lead **and the blue colour fades**.
- **Review finding:** PbSO₄ is insoluble, so a solid forms on the lead. The reaction is slow, and the blue should **barely fade over a 10-minute observation**.
- **Proposed correction (not applied):**
  - Show `Pb(s) + CuSO₄(aq) → PbSO₄(s) + Cu(s)`.
  - Show the insoluble PbSO₄ solid.
  - Don't show the blue colour fading quickly, and don't exaggerate the reaction.
  - Make the visuals match the 10-minute observation period.

**Where it is in the projects:**

| Project | Location | Finding |
|---|---|---|
| Original Arabic project (`index.html`) | line 58: `tests[0]` = `{metal:'Pb', solution:'CuSO₄', evidence:'ترسّب النحاس على الرصاص ويبهت اللون الأزرق', eq:'Pb(s) + CuSO₄(aq) → PbSO₄(s) + Cu(s)'}` and the colour-fade animation that uses it | **Affected.** The equation already shows PbSO₄(s), but the observation text and the colour fade are what the review questions. Kept unchanged. |
| Current Fe + CuSO₄ lab (`src/`) | `content.js` → `SERIES_SYMBOLS` (`Pb` row); `en.js` / `ar.js` → `elements.Pb`, `posters.ions.pb` | Lead appears only in the reactivity series and the ions poster. **There is no lead reaction scene.** Nothing to change. |

---

## Checklist once approval arrives

1. Change `status` to `approved` in `SCIENTIFIC_REVIEW` (`src/chem/content.js`) and record the approval date.
2. Apply the approved wording to `src/i18n/en.js` **and** `src/i18n/ar.js` together. `npm test` fails if they diverge.
3. If a lead scene is reinstated, add a reaction profile in `src/chem/reaction.js`:
   - a slow, surface-limited deposit;
   - a white PbSO₄ solid layer;
   - blue colour almost unchanged over 10 minutes;
   - equation `Pb(s) + CuSO₄(aq) → PbSO₄(s) + Cu(s)`.
4. Update the observation text, quiz answers and explanations so they agree with the animation.
5. Re-run `npm test` and the browser playthrough in both languages.
