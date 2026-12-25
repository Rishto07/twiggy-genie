"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { HERO_MEDIA } from "@/lib/cuisineMedia";
import { ConstraintProof } from "@/components/ConstraintProof";
import { ArrowRightIcon, ShieldCheckIcon, SparklesIcon } from "@/components/Icons";

interface ProfileSummary {
  diet?: string;
  allergens?: string[];
  defaultBudgetPaise?: number | null;
  city?: string | null;
}

const SUGGESTED_PROMPTS = [
  "Mild Jain lunch · 30 min",
  "₹250 ke andar paneer, moongfali nahi",
  "Spicy veg dinner under ₹300",
];

const MCP_TOOLS = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
];

const DIET_LABELS: Record<string, string> = {
  veg: "Veg",
  jain: "Jain",
  eggetarian: "Egg",
  nonveg: "Non-veg",
};

export default function HomePage() {
  const router = useRouter();
  const [prompt, setPrompt] = useState("");
  const [profile, setProfile] = useState<ProfileSummary | null>(null);
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await apiFetch<{ user?: { email?: string }; profile?: ProfileSummary }>("/api/auth/me");
        if (!active) return;
        if (res.user?.email) {
          setSignedIn(true);
          if (res.profile) setProfile(res.profile);
        }
      } catch {
        // Guest session
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  function launchGenie(text: string) {
    const trimmed = text.trim();
    router.push(trimmed ? `/genie?q=${encodeURIComponent(trimmed)}` : "/genie");
  }

  return (
    <div className="landing-bleed">
      {/* Active Safety Profile Strip */}
      <div className="profile-bar" role="region" aria-label="Active safety profile">
        <div className="profile-bar-inner">
          <ShieldCheckIcon size={15} />
          {signedIn ? (
            <>
              <span>Your active preferences:</span>
              {profile?.diet ? (
                <span className="profile-pill">{DIET_LABELS[profile.diet] ?? profile.diet}</span>
              ) : null}
              {profile?.allergens?.length ? (
                <span className="profile-pill profile-pill-warn">No {profile.allergens.join(", ")}</span>
              ) : null}
              {profile?.defaultBudgetPaise ? (
                <span className="profile-pill tabular">
                  ₹{Math.round(profile.defaultBudgetPaise / 100).toLocaleString("en-IN")} budget
                </span>
              ) : null}
              {profile?.city ? <span className="profile-pill">{profile.city}</span> : null}
              <Link href="/profile" className="xs" style={{ marginLeft: "auto", fontWeight: 700 }}>
                Edit →
              </Link>
            </>
          ) : (
            <>
              <span>Your diet, allergy exclusions, and budget are checked automatically before you order.</span>
              <Link href="/profile" className="xs" style={{ marginLeft: "auto", fontWeight: 700 }}>
                Set preferences →
              </Link>
            </>
          )}
        </div>
      </div>

      {/* HERO */}
      <section className="hero" aria-labelledby="hero-heading">
        <div className="hero-inner">
          <div className="hero-copy">
            <span className="hero-kicker">Contemporary Indian Food Concierge</span>
            <h1 id="hero-heading" className="hero-title">
              Fresh food, <em>honestly</em> checked for you.
            </h1>
            <p className="lede">
              Describe dinner in English or Hinglish. Twiggy Genie searches real restaurant menus,
              explains why every dish fits your diet and budget, and waits for your explicit yes.
            </p>

            <form
              className="hero-composer"
              onSubmit={(e) => {
                e.preventDefault();
                launchGenie(prompt);
              }}
              aria-label="Start a food order with Genie"
            >
              <label htmlFor="hero-prompt" className="sr-only">
                What would you like to eat?
              </label>
              <input
                id="hero-prompt"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Try “spicy veg dinner under ₹300, no peanuts”"
              />
              <button type="submit" className="btn-mango btn-lg" style={{ flexShrink: 0 }}>
                <SparklesIcon size={17} /> Ask Genie →
              </button>
            </form>

            <div className="hero-prompts" aria-label="Example prompts">
              {SUGGESTED_PROMPTS.map((item) => (
                <button
                  key={item}
                  type="button"
                  className="chip"
                  onClick={() => launchGenie(item)}
                >
                  {item}
                </button>
              ))}
            </div>

            <div className="hero-actions">
              <Link href="/restaurants" className="btn btn-secondary">
                Browse 120 kitchens <ArrowRightIcon size={16} />
              </Link>
              {!signedIn ? (
                <Link href="/register" className="btn btn-ghost">
                  Create account
                </Link>
              ) : (
                <Link href="/orders" className="btn btn-ghost">
                  View my orders
                </Link>
              )}
            </div>
          </div>

          {/* Editorial Indian Food Photography + Illustrative Why this fits */}
          <aside className="hero-photo-card" aria-label="Illustrative example of food matching">
            <div className="hero-photo-wrap">
              <img
                src={HERO_MEDIA.src}
                srcSet={HERO_MEDIA.srcSet}
                sizes={HERO_MEDIA.sizes}
                width={HERO_MEDIA.width}
                height={HERO_MEDIA.height}
                fetchPriority="high"
                decoding="async"
                alt={HERO_MEDIA.alt}
              />
              <span className="hero-photo-caption">{HERO_MEDIA.label} · Not a real dish photo</span>
            </div>
            <div className="hero-photo-body">
              <ConstraintProof
                title="Why this fits (illustrative)"
                rows={[
                  { label: "Diet", detail: "Vegetarian profile applied", status: "pass" },
                  { label: "Allergens", detail: "Peanut excluded", status: "pass" },
                  { label: "Unknown data", detail: "Blocked for restricted users", status: "warn" },
                  { label: "Checkout", detail: "Explicit confirmation required", status: "pass" },
                ]}
              />
            </div>
          </aside>
        </div>
      </section>

      {/* 3-STEP VALUE STRIP */}
      <section className="section-band" aria-labelledby="how-heading">
        <div className="section-heading">
          <h2 id="how-heading">Order naturally. Eat confidently.</h2>
          <p className="muted">
            Tell Genie what you&apos;re craving — your saved rules and explicit confirmation stay in charge.
          </p>
        </div>

        <div className="grid-auto grid-auto-3">
          <article className="step-card">
            <span className="step-num">1</span>
            <h3>Ask in your own words</h3>
            <p className="muted small">
              Order in English, Hindi, or Hinglish with voice entry. Your diet, allergens, and budget stay active across turns.
            </p>
            <div style={{ marginTop: "0.35rem" }}>
              <Link href="/genie" className="small" style={{ fontWeight: 700 }}>
                Open Genie →
              </Link>
            </div>
          </article>

          <article className="step-card">
            <span className="step-num">2</span>
            <h3>See why it fits</h3>
            <p className="muted small">
              Every dish shows clear diet, listed allergen, spice, ETA, and price facts — unknown metadata is flagged honestly.
            </p>
            <div style={{ marginTop: "0.35rem" }}>
              <Link href="/profile" className="small" style={{ fontWeight: 700 }}>
                Set preferences →
              </Link>
            </div>
          </article>

          <article className="step-card">
            <span className="step-num">3</span>
            <h3>Confirm before ordering</h3>
            <p className="muted small">
              Review the exact total and delivery details before placing. Orders over ₹2,000 ask for a second acknowledgment.
            </p>
            <div style={{ marginTop: "0.35rem" }}>
              <Link href="/orders" className="small" style={{ fontWeight: 700 }}>
                Track orders →
              </Link>
            </div>
          </article>
        </div>
      </section>

      {/* COMPACT DEVELOPER & JUDGE MCP DISCLOSURE */}
      <section className="dev-disclosure" aria-label="Developer and MCP interoperability">
        <details>
          <summary>
            <span>For developers &amp; judges · Streamable HTTP MCP (8 tools)</span>
            <span className="badge badge-neutral">Expand details</span>
          </summary>
          <div className="dev-disclosure-body">
            <div className="dark-band-inner">
              <div style={{ display: "grid", gap: "0.75rem" }}>
                <h2 style={{ color: "var(--ink-inverse)", fontSize: "1.45rem" }}>One commerce authority, any MCP client</h2>
                <p className="small" style={{ color: "var(--ink-inverse-muted)" }}>
                  Twiggy Genie calls the exact same authenticated <code className="mono">/mcp</code> tools
                  exposed to external MCP clients — zero privileged shortcuts, zero duplicate rules.
                </p>
                <div className="tool-pill-grid" aria-label="Exposed MCP tools">
                  {MCP_TOOLS.map((tool) => (
                    <span key={tool} className="tool-pill">
                      {tool}
                    </span>
                  ))}
                </div>
              </div>

              <div className="code-panel" aria-label="Example eval token request">
                <div style={{ color: "#98b8a4", marginBottom: "0.5rem" }}>
                  # Mint an isolated eval token &amp; call /mcp
                </div>
                <pre style={{ margin: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{`POST /api/eval/token
{
  "diet": "veg",
  "allergens": ["peanuts"],
  "city": "Pune",
  "budget": 500
}

→ 201 { "token": "..." }
POST /mcp  (Authorization: Bearer <token>)`}</pre>
              </div>
            </div>
          </div>
        </details>
      </section>
    </div>
  );
}
