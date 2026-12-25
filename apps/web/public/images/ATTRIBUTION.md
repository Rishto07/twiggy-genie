# Editorial Cuisine Imagery Inventory & Attribution

All imagery under `apps/web/public/images/` consists of **original illustrative cuisine assets** generated locally for Twiggy Genie using Nano Banana (`image-generator`) and converted to optimized WebP via Pillow (`PIL 12.3.0`, Lanczos resampling).

## Honesty & Usage Policy

- These images are **illustrative cuisine imagery**, NOT verified photographs of specific restaurant dishes or kitchens.
- Every consumer surface displaying these images clearly notes that they are illustrative.
- Zero external third-party copyrighted stock URLs, watermarks, or trademarks are used.

## Optimization Results (Phase 05)

| File | Dimensions | Original JPEG | Optimized WebP | Reduction | Loading Strategy |
|---|---|---|---|---|---|
| `hero-thali.webp` | `960×720` | `861 KB` | `107 KB` | **-88%** | `fetchPriority="high"`, responsive `srcSet` |
| `hero-thali-640.webp` | `640×480` | — | `47 KB` | — | Mobile `srcSet` variant |
| `cuisine-north-indian.webp` | `960×540` | `823 KB` | `72 KB` | **-92%** | `loading="lazy"` on discovery, `high` on menu hero |
| `cuisine-south-indian.webp` | `960×540` | `773 KB` | `59 KB` | **-93%** | `loading="lazy"` on discovery, `high` on menu hero |
| `cuisine-biryani.webp` | `960×540` | `851 KB` | `80 KB` | **-91%** | `loading="lazy"` on discovery, `high` on menu hero |

**Total primary assets:** `3,309 KB` → `319 KB` (**-91% payload reduction**; plus `47 KB` mobile hero variant).
