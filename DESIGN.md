# Twiggy Genie — Verdant Market Design System (`DESIGN.md`)

> Approved creative direction: **Concept A — Verdant Market** (selected in Phase 02, Stitch project `7144110029825241005`).
> Implemented on branch `feature/verdant-market` without altering the `v1.0.0` release or production deployment.

---

## 1. Design Principles

1. **Fresh Market Editorial Authority** — Contemporary Indian food market warmth balanced with calm, trustworthy hospitality. No generic AI chat clones or loud promotional clutter.
2. **Honest Safety Visibility** — Active diet, allergen exclusions, budget ceiling, and city are always legible. Unknown allergen metadata is explicitly flagged, never guessed safe.
3. **Consent Before Commerce** — Every confirmation step stays explicit, single-use, and bound to an authoritative backend preview. No shortcut CTA bypasses review.
4. **Mobile-Native Reachability** — Primary destinations sit in a safe-area-aware bottom tab bar on `<860px` viewports. Composers and checkout actions are never clipped or obscured.
5. **Zero External Font Flake** — Refined serif + humanist sans stacks with explicit Devanagari fallbacks render instantaneously with zero network dependency and zero CLS.

---

## 2. Semantic Color Tokens

### Surfaces
| Token | Hex | Role |
|---|---|---|
| `--bg` | `#FAF9F5` | Fresh porcelain page canvas |
| `--bg-subtle` | `#F1F5F2` | Soft sage-tinted secondary canvas, history sidebar, hover fill |
| `--surface` | `#FFFFFF` | Cards, sticky header, drawers, bottom sheets |
| `--surface-elevated` | `#FFFFFF` | Composers, form fields, active conversation cards |
| `--surface-sunk` | `#E6EFE9` | Warm sage surface, shimmer base, active safety bar |
| `--surface-dark` | `#133827` | Deep botanical green authority band & editorial showcase |
| `--surface-dark-soft` | `#1B4A34` | Hover & pill surfaces inside dark botanical sections |

### Ink & Borders
| Token | Hex | Role |
|---|---|---|
| `--ink` | `#13221A` | Primary headings, body emphasis |
| `--ink-secondary` | `#394C42` | Body copy, secondary nav, ledes |
| `--ink-muted` | `#526358` | Metadata, helper text, placeholders |
| `--ink-inverse` | `#FAF9F5` | Primary ink on botanical green |
| `--ink-inverse-muted` | `#CFE0D6` | Secondary ink on botanical green |
| `--line` | `#DCE4DE` | Hairline borders and section dividers |
| `--line-strong` | `#BDD0C4` | Input borders, interactive card hover |

### Brand Accents
| Token | Hex | Role |
|---|---|---|
| `--brand` | `#133827` | Deep botanical green — primary brand, headings, active pills, dark CTAs |
| `--brand-hover` | `#0E2B1E` | Dark green hover state |
| `--brand-soft` | `#E6EFE9` | Warm sage — active safety bar, "Why this fits" fill, soft buttons |
| `--brand-soft-border` | `#BDD0C4` | Sage pill & card border |
| `--mango` | `#F2B705` | Mango yellow — focused primary CTA fill (paired with `#133827` ink for AA+ contrast) |
| `--mango-hover` | `#DDA602` | Mango CTA hover |
| `--mango-soft` | `#FDF5D8` | Warning & review highlight fill |
| `--mango-ink` | `#7D5200` | High-contrast amber text for italic accents and warnings on light surfaces |

> **Accessibility rule:** Mango yellow (`#F2B705`) is a focused **surface accent**, never default body or link text on light porcelain backgrounds.

### Semantic Status (Always Paired with Icon + Text)
| Role | Foreground | Soft BG | Border | Usage |
|---|---|---|---|---|
| Safe / Pass | `#185C37` | `#E6EFE9` | `#B5D3C0` | Verified checks, open status, veg/jain mark |
| Warn / Review | `#7D5200` | `#FDF5D8` | `#EED48A` | Unknown allergen metadata, pending confirmation |
| Danger / Fail | `#A61F1F` | `#FCE8E8` | `#ECB5B5` | Blocked dish, closed restaurant, errors |
| Info | `#1C4E80` | `#E8F1FA` | `#B4CDE8` | Cart ready, preparing/delivery status |

---

## 3. Typography Scale

- **Display (`--font-display`):** `"Fraunces", "Iowan Old Style", "Palatino Linotype", Georgia, "Noto Serif Devanagari", serif`
- **Body / UI (`--font-sans`):** `"Manrope", "Noto Sans Devanagari", "Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif`
- **Monospace (`--font-mono`):** `ui-monospace, SFMono-Regular, "Cascadia Code", Menlo, Consolas, monospace`

| Role | Size | Weight | Line Height | Tracking |
|---|---|---|---|---|
| Hero H1 | `clamp(2.25rem, 5.4vw, 3.85rem)` | 650 | 1.04 | `-0.028em` |
| Page H1 | `clamp(1.8rem, 4vw, 2.75rem)` | 650 | 1.1 | `-0.02em` |
| Section H2 | `clamp(1.3rem, 2.5vw, 1.8rem)` | 650 | 1.16 | `-0.015em` |
| Card H3 | `1.05rem–1.15rem` | 700 | 1.3 | `-0.01em` |
| Body | `1rem` (16px) | 450 | 1.55 | `0` |
| Small / UI | `0.875rem` | 500–650 | 1.45 | `0` |
| XS / Meta | `0.78rem` | 600–700 | 1.35 | `0.02em` |
| Numbers | `font-variant-numeric: tabular-nums` | — | — | Required for prices, ETAs, totals, quantities |

---

## 4. Spacing, Radii, Elevation & Layout

- **Spacing scale:** `4px`, `8px`, `12px`, `16px`, `20px`, `24px`, `32px`, `40px`, `48px`, `64px`
- **Radii:** `--r-xs: 6px`, `--r-sm: 10px`, `--r-md: 14px`, `--r-lg: 18px`, `--r-xl: 24px`, `--r-pill: 999px`
- **Elevation:**
  - `--shadow-xs`: `0 1px 2px rgba(19, 34, 26, 0.04)`
  - `--shadow-sm`: `0 2px 10px rgba(19, 34, 26, 0.06), 0 1px 2px rgba(19, 34, 26, 0.04)`
  - `--shadow-md`: `0 12px 30px rgba(19, 56, 39, 0.09), 0 2px 8px rgba(19, 34, 26, 0.04)`
  - `--shadow-lg`: `0 22px 54px rgba(19, 34, 26, 0.16), 0 4px 16px rgba(19, 34, 26, 0.06)`
- **Layout containers:** `--container: 1240px`, `--container-narrow: 760px`, `--header-h: 64px`, `--mobile-tab-h: 64px`
- **Verified breakpoints:** `320px`, `390px`, `430px`, `768px`, `820px`, `1024px`, `1440px`, `1920px`
  - `<860px`: Mobile top bar + 4-destination bottom tab bar (`Genie`, `Market`, `Orders`, `Profile`) + hamburger drawer for account actions.
  - `900px–1159px`: Genie 2-column (`Chat | Live cart`).
  - `1160px+`: Genie 3-column (`History | Chat | Live cart`).

---

## 5. Iconography & Imagery

- **Icons:** 1.85–1.9px rounded-stroke inline SVG icons (`Icons.tsx`). Consistent `14–22px` sizing, `aria-hidden="true"` on decorative icons.
- **Imagery honesty rule:** Never attach unverified stock photos as real restaurant dishes. Homepage uses an editorial geometric **thali motif** explicitly labeled *"Illustrative · Not a real dish photo"*.

---

## 6. Component States & Motion

- Every interactive control supports default, hover, active press (`scale(0.985)`), keyboard `:focus-visible` (`3px solid var(--brand)` with `2px` offset, or mango ring on dark surfaces), disabled (`opacity: 0.55`), and loading states.
- **Motion:** `--ease: cubic-bezier(0.22, 1, 0.36, 1)`, `--t-fast: 140ms`, `--t-base: 220ms`, with full `@media (prefers-reduced-motion: reduce)` override.
- **Overlays:** All drawers and bottom sheets mount via `OverlayPortal` (`createPortal(..., document.body)`) with Escape handling, scroll lock, and focus restoration.

---

## 7. Accessibility & Content Rules

- Target **WCAG 2.2 AA** contrast on all light and dark surfaces.
- Minimum touch target `40–44px` on interactive mobile controls.
- Plain, reassuring copy instead of raw MCP/technical jargon by default; technical tool names and latencies live inside expandable disclosure panels.
- Explicit distinction between **compatible**, **incompatible**, and **unknown** dietary/allergen metadata.
