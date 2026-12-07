# Single Replacement Reactions · Guided Bilingual WebXR Chemistry Lab

A clear, hands-on chemistry experiment for students around 15. It runs on **Meta Quest 3 (WebXR)** and in desktop and mobile browsers, in **English and Arabic (الفصحى)**.

**Reaction:** Fe + CuSO₄ → FeSO₄ + Cu. Iron displaces copper because iron is more reactive.

## Run

```bash
npm start            # http://localhost:4173 (no build step)
npm test             # translation + flow tests, then a full-app smoke test (Node)
```

- **Quest 3:** WebXR needs HTTPS. Deploy the folder as a static site (Netlify, Vercel or GitHub Pages; `netlify.toml` is included). For local testing, run `adb reverse tcp:4173 tcp:4173` and open `http://localhost:4173` in the Quest Browser.
- Three.js r166 is bundled in `vendor/three` (MIT licence), so CDN blocks on school networks don't matter. The optional extras load from the internet: the skinned WebXR hand meshes and the Noto Sans Arabic font. Without them, the lab uses capsule hands and system fonts.

## How the experience works

**One bench, one task at a time.** Everything happens at the experiment bench, laid out left to right in the order it is used:

goggles and gloves · beaker with test tube · rack (slot A) · iron nail · dropper · copper sulfate and distilled water · magnifier · reactivity board

The student never needs to walk or turn around. **Return to bench** is always on the panel, the wrist menu, the controller B/Y button, the floor marker and the desktop bar.

| Stage | Hands-on tasks |
|---|---|
| 1 Prepare | What a single replacement reaction is · touch the test tube, copper sulfate, nail and dropper to meet them · goggles and gloves · pick up the tube and snap it into slot A |
| 2 Transfer | Choose the blue copper sulfate (the water bottle explains why it's wrong) · pour to the 8 mL mark (pouring stops by itself) · put the bottle down · fill the dropper · add drops to exactly 10 mL |
| 3 Add iron | Put the dropper down · pick up the iron nail · lower it into the solution |
| 4 Observe | One-day time-lapse in 40 s with a clock (copper within minutes, blue fades over hours) · magnifier close-up |
| 5 Understand | Touch the more reactive metal on the reactivity board · read what happens to the atoms and ions (half-equations) · build the balanced equation by choosing the two products |
| 6 Check | 5 questions, each wrong answer explained · results and report |

### Pouring
- Tilt to pour. The flow starts once the bottle tips past a threshold that depends on how full it is (a full bottle pours at a small tilt, an almost empty one needs a steep tilt), and stops when it is upright again.
- The stream is one connected curved tube that lands inside the target. The bottle level falls and the tube level rises by exactly the same volume, so the picture always matches the experiment state.
- **No spills:** liquid only flows when the bottle mouth is inside the generous zone (12 cm) above an allowed tube. Otherwise nothing comes out and a hint explains why. Water, or the wrong step, never pours.
- A teal ring appears on the tube when it is ready to receive liquid, and a floating gauge shows the volume against the target.
- **Pouring help** (on by default, in Settings): hold the bottle over the tube for a moment and it tips by itself, then levels off at the mark.
- The liquids use a clipping plane to stay level when a container tilts, with a gently sloshing surface and transparent glass with fresnel edges.

### Dropper
- Pick it up, dip the tip in the blue solution, squeeze and release to draw up as much as 3 mL. Over the tube, squeeze to release single 0.05 mL drops. Each drop falls, lands with a ripple and raises the level. The drops stop at exactly 10 mL.
- Squeeze input: hand pinch strength (Quest hand tracking), the free trigger (controllers) or **F** (desktop). With help on, holding the tip in the liquid or over the tube is enough.

### Hands
Hand tracking smooths joint jitter. The grip is a whole-hand fist with hysteresis, so objects don't slip, and a pinch is a separate "squeeze". Controllers are a full fallback.

**What tells the student what to do:**
- The object to use next has a pulsing gold outline, with a short label and arrow right above it ("Pick up the iron nail").
- Objects get a teal outline when a hand or pointer is near, and a white outline while held.
- A ghost tube shows where the tube goes, and the ready ring marks the tube when pouring or drops will land.
- **Mistakes recover gently:** a dropped object returns to its place and the task steps back by one.
- **Guide panel:** the experiment title and equation, stage, a 6-stage progress bar, the current task, one instruction, and feedback. Toolbar: Repeat · Help · Bench · Pause · Language · Menu.

## Scientific accuracy
The reaction is shown at its real pace, compressed honestly: about one day in 40 seconds, with a visible clock. No gas, no bubbling and no dramatic colour change. Copper appears within minutes, and the blue fades slowly to a pale blue-green.

**Pending scientific review:** `docs/SCIENTIFIC_REVIEW_PENDING.md` records two review notes (REVIEW-ISSUE-1 and REVIEW-ISSUE-2). They are **not applied** and are waiting for approval. They are also registered in code as `SCIENTIFIC_REVIEW` in `src/chem/content.js`, and a test checks that they stay pending.

## Languages

`src/i18n/en.js` and `src/i18n/ar.js` have identical structure (the tests enforce this). `src/chem/content.js` holds the language-free structure. Switching language never changes progress. Arabic is fully right-to-left, and formulas always stay left-to-right.

## Narration

Every step has short sentences, shown as subtitles and spoken with the browser's voice for that language, or with recorded mp3 files listed per language in `audio/manifest.json`. If there's no voice for a language, the subtitles still show and a notice appears.

## Performance

Graphics quality adapts automatically, and you can also set it in Settings. If the browser has no GPU access, the lab starts at the lowest level.

## Testing status

- **Node tests (3,377 checks):** translation parity and bidi isolation, all six stages including mistake recovery, pour limit, dropper rules, equation builder, pause, language switching at every step, and confirmation that the review notes are not applied.
- **Headless Chrome playthrough** (`scripts/e2e.py`): the whole experiment played with real mouse and keyboard on the 3D objects, in English and in Arabic. It covers pouring until the flow stops at 8.00 mL (bottle 150 → 142 mL), filling the dropper, switching language mid-task (progress unchanged), drops to exactly 10.000 mL, the nail, the reaction, magnifier, reactivity, ions, equation builder (wrong, then right), quiz, pause and resume, and restart (everything reset). No console errors.
- **Not tested here:** the Meta Quest 3 headset itself (hand tracking, comfort, real frame rate). Test on the device before class.
