# Motion audit and plans

Produced with the `improve-animations` skill (an advisor: it audits and writes plans, it never edits source).
The three plans below were then carried out by hand in the main session, not through `improve-animations execute`,
and are marked DONE. Nothing here was run through `review-animations`: that skill is reserved for the user to
invoke and could not be called from this session.

**Recon.** Plain CSS and one `requestAnimationFrame` loop (`src/main.js`), no motion library. Tokens in
`src/styles/tokens.css`: `--ease-out` cubic-bezier(0.16, 1, 0.3, 1), `--ease-in-out` cubic-bezier(0.65, 0, 0.35, 1),
`--dur-micro` 120ms, `--dur-short` 220ms, `--dur-long` 420ms. Personality: cold, exact, quiet; a marketing page, so
longer explanatory motion is allowed. Frequency: scroll-driven pose is continuous on every visit; the noise-cancelling
switch and the finish chips are occasional; the header action is rare; the intro and the loader run once.

| # | Severity | Category | Location | Finding | Fix summary | Status |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | HIGH | Interruptibility | `src/styles/main.css:47`, `src/main.js:176-189`, `src/main.js:233` | `.chapter` sat over the canvas and took every pointer event, so drag-to-turn never worked. When it did get events, release used exponential smoothing (velocity thrown away) and a hard clamp at +-2.2 | Pass pointer events through `main`; track the pointer 1:1, rubber-band past the limit, hand release velocity to a critically damped spring | DONE ([001](001-drag-reaches-the-model-and-hands-off-velocity.md)) |
| 2 | MEDIUM | Purpose and frequency | `src/scene/stage.js:68-71`, `src/scene/particles.js` | An endless bob, sway and drifting dust on the product. It never responds to anything and runs on every frame forever | Delete both | DONE ([002](002-delete-the-idle-float-and-dust.md)) |
| 3 | MEDIUM | Physicality, Accessibility | `src/styles/main.css:25,62,67,82` | Four controls hover-animate with no `(hover: hover)` gate (sticky hover on touch). Press feedback is inconsistent: `.btn` shifts 1px, the others change only colour | `scale(0.97)` on `:active` at 120ms ease-out everywhere; hover inside `@media (hover: hover) and (pointer: fine)` | DONE ([003](003-press-feedback-and-gated-hover.md)) |

**Cleared (looked at, nothing to fix).** Easing: the entrance and hover curves are ease-out; the only `ease-in-out`
is the loader bar, which is constant motion. No `transition: all`. No animated layout properties (everything on the
giant words and callouts is `transform` and `opacity`). Reduced motion: scroll damping, intro and ANC tween all drop
to immediate, the loader stops, and the CSS sets near-zero durations. The intro (letters, canvas fade, 1.6s model
settle) happens once per visit, which a marketing page can afford.

**Missed opportunities (not built, additive).**
1. The finish note under the chips swaps its sentence instantly while the 3D material tweens over about 250ms. A 120ms opacity cross-fade would match them.
2. The pre-order note appears with no motion where the button was pressed. A 160ms fade and 4px rise would tie it to the button.
3. The progress spine could ease its width. It tracks scroll 1:1 on purpose, so this one is a judgement call and was left alone.

**Order:** 001, then 002, then 003. No dependencies between them.
