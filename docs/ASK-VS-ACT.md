# Ask-vs-Act Decision Table

Deterministic decision table for Genie's clarification behaviour. Every row is
pinned by regression tests; the model never decides these branches itself —
the controller does, before any LLM call (or instead of one).

**Invariant:** Genie asks *one focused question* only when the needed
information is genuinely missing. When information is derivable (profile,
cart state, single referent, explicit index) it acts. It never guesses an
ambiguous target, never places an order without explicit consent, and never
relaxes a constraint silently.

Regression suite: `apps/api/tests/ask-vs-act.test.ts` (rows A1–A14, C1–C4,
P1–P4) · consent/checkout rows: `apps/api/tests/genie.test.ts` · guard
primitives: `apps/api/src/genie/policy.ts` · guards: `apps/api/src/genie/agent.ts`.

## A. Conversation-level rows (controller, pre-LLM)

| Row | Situation | Behaviour | Guard | Evidence |
|-----|-----------|-----------|-------|----------|
| A1 | "make it two" + **exactly one** cart line | **ACT** — set quantity directly, no model call | bare-quantity regex + `items.length === 1` | ask-vs-act A1 (also Hinglish `do kar do`, genie.test) |
| A2 | "make it two" + **two or more** cart lines | **ASK** `ambiguous_quantity` — never guesses which line | `items.length > 1` | ask-vs-act A2 |
| A3 | Objective-vague request ("something nice") + empty cart | **ASK** `vague_request` — one focused question | `isVagueFoodRequest` + empty cart | ask-vs-act A3 |
| A4 | Dangling reference ("add that", "make it three") + empty cart + no referenced dishes | **ASK** `dangling_reference` | `hasDanglingReference` + empty state | ask-vs-act A4 (also genie.test "Make it two.") |
| A5 | Vague/dangling wording but cart or referents make it resolvable | **ACT** — proceed to the model with context | same guards' negative paths | ask-vs-act A5 |
| A6 | "cancel" + multiple active orders, no index | **ASK** `which_order_to_cancel` | `active.length > 1` | genie.test (cancel clarification → "latest" resolves) |
| A7 | "cancel my latest/first order" | **ACT** — deterministic controller resolves the index | `latest\|last\|recent\|first` | genie.test (same test) |
| A8 | Preview pending + affirmative reply ("yes", "order karo", "haan") | **ACT** — consume preview, place via controller | `classifyPendingReply → "place"` (`isClearAffirmative`) | ask-vs-act C1; genie.test happy path |
| A9 | Preview pending + negative reply ("not yet", "nahi") | **ACT** — discard pending preview, no nag | `→ "ambiguous"` via `isNegative` | genie.test consent tests |
| A10 | Preview pending + ambiguous reply ("maybe", "wait") | **ASK again** — pending kept, nothing placed | `→ "ambiguous"` | ask-vs-act C3; genie.test "'maybe' does not place" |
| A11 | Preview pending + modification ("yes but make it two") | **ACT modify** — never places; requires fresh preview | `→ "modify"` | ask-vs-act C2; genie.test "'Yes, but make it two'" |
| A12 | Model attempts `place_order` directly | **BLOCKED** — controller-only tool | dispatch guard | genie.test (injection test) |
| A13 | High-value total (> ₹2,000) + first "yes" | **ASK** second-stage high-value confirmation | `requiresHighValueConfirmation` | genie.test high-value two-stage |
| A14 | Fully specified request (dish/cuisine + derivable city) | **ACT** — search → cart, no clarification | no guard fires → model loop | ask-vs-act A14 |
| A15 | Budget / ETA / safety violation | **ACT (blocked path)** — coded error + ATLAS alternatives; constraint never relaxed | budget gate, ETA revalidation, explorer | constraint-proof, atlas-explorer tests |

## B. Standing rules (apply to all rows)

1. **One question per ask.** No multi-question interrogations.
2. **Asks are stored** (`pendingClarification`) and surfaced as
   `clarification_required` SSE events with a `kind` for observability.
3. **No LLM call on deterministic rows** — A1/A2/A3/A4/A6/A7 act/ask without
   consulting the model (verified: `mock.requests` length unchanged).
4. **Consent is never inferred** — only `isClearAffirmative` (≤6 words, no
   modification/ambiguity/negation markers) counts as placement consent;
   quoted or third-party text cannot authorize.
5. **Empty ≠ safe guess.** If a guard can't resolve a referent, it asks; it
   does not fall through to a plausible-looking action.

## C. Classification units (pending-reply router)

| Row | Reply class | Examples | Effect while preview pending |
|-----|-------------|----------|------------------------------|
| C1 | `place` | yes, yep, sure, confirm, haan, order karo, go ahead, yes please | consume preview → place (or stage 2 if high-value) |
| C2 | `modify` | yes but make it two, actually change it to one, haan par do kar do | keep nothing placed → apply change → fresh preview required |
| C3 | `ambiguous` | maybe, not sure, wait, let me think | keep pending, re-ask |
| C4 | `other` | what is your refund policy? | keep pending, answer normally |

## D. Prompt-shape units (guards feeding A3/A4/A14)

| Row | Unit | Rule |
|-----|------|------|
| P1 | `isVagueFoodRequest` | vague only if it contains a vagueness word **and** no constraint word (under/budget/₹/allerg/jain/veg/…) **and** no food-lexicon/cuisine word, with an empty cart |
| P2 | `hasDanglingReference` | matches `make it two/three/double`, `add that/it/one`, `swap/replace/remove it`, `order that`, `second/first one` |
| P3 | first-stage routing | `\b(something\|anything\|whatever\|nice)\b` routes to the A3/A4 guard chain |
| P4 | bare-quantity shorthand | `^make it (one\|two\|three\|four\|five)$` after `normalizeHinglish` — exact form only; digits ("make it 2") go through the model |

## E. What is deliberately NOT in this table

- **Recommendation wording** — ATLAS `why` strings and trade-off notes are
  backend-derived facts, not asks.
- **Live-LLM phrasing** — the model narrates; the branches above are fixed.
  Live behaviour without a provider key is BLOCKED (`LLM_NOT_CONFIGURED`),
  never faked.
