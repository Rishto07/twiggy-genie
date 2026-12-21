# Failure analysis (Phase 05)

## A. Live natural-language evaluation (real provider: Groq openai/gpt-oss-20b)

1. **intent-4 "something nice" → no clarifying question** (category: missing clarification).
   Expected `asks_clarifying_question`. The model replied conversationally without asking.
   Fix: deterministic vagueness guard (no dish/cuisine/food/constraint token + empty cart → one focused
   question). Re-ran the case: **PASS** (events: view_cart → clarification_required).

2. **Provider 413 on intents 2 and 4** (category: provider compatibility).
   Evidence: Groq error body "Request too large … tokens per minute (TPM): Limit 8000, Requested 9835".
   Cause: one raw `search_restaurants` result is ≈9k tokens; free-tier TPM is 8k.
   Fix: compact tool results for the model context (5 dishes/restaurant, essential fields only), bound
   history by characters (12k), cap `max_tokens` at 1024, and retry 413/429 with longer bounded backoff.
   Effect: no further 413s in the full run.

3. **intent 29 (and 31/36 initially) BLOCKED by 429** (category: infrastructure/quota).
   Repeated even after 5-minute waits; recorded as BLOCKED, never as pass. `intent-31` and `intent-36`
   passed on later retries; `intent-29` did not.

4. **`--case "29,30,31,36"` matched nothing** (category: tooling).
   PowerShell split the comma list into a space-separated argument. Fixed by splitting on `[,\s]+` in the
   harness and quoting at the call site.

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

- **Free-tier TPM 8,000** limits long multi-tool cases; intent 29 remains BLOCKED.
- Adversarial live suite (32 cases), model comparison and 3× repeat reliability runs are unexecuted.
- Cost is unavailable (free tier, no pricing configured) and is not reported as zero.
