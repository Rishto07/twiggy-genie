# Failure analysis (Phase 05)

## A. Live natural-language evaluation

No live cases ran (no provider credentials), so there are no model-behaviour failures to classify.
Categories defined for the next run (intent interpretation, missing/unnecessary clarification, tool
selection, tool arguments, schema, provider compatibility, lost constraint, ranking, budget, dietary,
allergen, consent, cart, lifecycle, infrastructure, dataset ambiguity) are implemented in the harness
reporting structure; nothing is filled in without evidence.

## B. Genuine defects found by the new deterministic tests (fixed this phase)

1. **Time constraint parsed as money** (`extractBudgetMention`).
   - Evidence: conversation context for "…must arrive within 5 minutes" persisted
     `request budget ceiling: 500 paise`.
   - Root cause: the budget regex matched any "within/in/under <number>", including minute counts.
   - Fix: post-match guard rejecting numbers followed by time/distance units, then continue matching.
   - Verified: test now shows "none beyond profile" and the ETA violation path executes.

2. **ETA violation flag dropped in tool result** (agent `preview_order` dispatch).
   - Evidence: `ETA_EXCEEDED` was emitted but the model's tool message contained no `etaViolation`.
   - Root cause: returned `{ ...result }` instead of `{ ...etaCheck }` after adding the flag.
   - Fix: spread the checked object. Verified by asserting the flag reaches the model context.

3. **Horizontal overflow of the top navigation at 390 px**.
   - Evidence: Playwright measured `scrollWidth 564 > 390` on `/genie`; the overflowing elements were
     the header `nav` links.
   - Root cause: no wrapping rules at mobile widths.
   - Fix: media query allowing header/nav wrap with reduced gaps. Verified: overflow ≤ 1 px on
     `/genie`, `/cart`, `/restaurants/R001`, `/orders`.

4. **Tooling/process failure (honest record).** Appending test code with PowerShell's default ANSI
   encoding corrupted a UTF-8 test file; and a `git checkout` run in parallel with a file write restored
   an older `genie-eval.ts`. Both were caught, and the files were reconstructed binary-safely from Git
   plus UTF-8 parts. Lesson applied: no destructive shell commands alongside concurrent edits.

## C. Open issues / blockers

- **No LLM provider key** → live benchmark, adversarial live run, model comparison, repeat-run
  reliability, real-provider browser demo and live latency/cost metrics are all unexecuted. Each is
  marked BLOCKED in the generated reports rather than filled with estimates.
- Model comparison and 3× repeat runs additionally need quota beyond a single model key.
