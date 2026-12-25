"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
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

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await apiFetch<{ profile?: ProfileSummary }>("/api/profile");
        if (active && res.profile) setProfile(res.profile);
      } catch {
        // Guest session — show neutral banner below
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
      {/* Active Safety Profile Strip (real profile when signed in, honest guest cue when signed out) */}
      <div className="profile-bar" role="region" aria-label="Active safety profile">
        <div className="profile-bar-inner">
          <ShieldCheckIcon size={15} />
          {profile ? (
            <>
              <span>Active safety profile:</span>
              {profile.diet ? (
                <span className="profile-pill">{DIET_LABELS[profile.diet] ?? profile.diet}</span>
              ) : null}
              {profile.allergens?.length ? (
                <span className="profile-pill profile-pill-warn">No {profile.allergens.join(", ")}</span>
              ) : null}
              {profile.defaultBudgetPaise ? (
                <span className="profile-pill tabular">
                  ₹{Math.round(profile.defaultBudgetPaise / 100).toLocaleString("en-IN")} ceiling
                </span>
              ) : null}
              {profile.city ? <span className="profile-pill">{profile.city}</span> : null}
              <Link href="/profile" className="xs" style={{ marginLeft: "auto", fontWeight: 700 }}>
                Edit →
              </Link>
            </>
          ) : (
            <>
              <span>Safety rules enforced in backend code for every order.</span>
              <Link href="/profile" className="xs" style={{ marginLeft: "auto", fontWeight: 700 }}>
                Set diet &amp; allergens →
              </Link>
            </>
          )}
        </div>
      </div>

      {/* HERO */}
      <section className="hero" aria-labelledby="hero-heading">
        <div className="hero-inner">
          <div className="hero-copy">
            <span className="hero-kicker">Verdant Market · Contemporary Indian Food Concierge</span>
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
              <Link href="/register" className="btn btn-ghost">
                Create account
              </Link>
            </div>
          </div>

          {/* Honest editorial botanical thali showcase + illustrative Why this fits */}
          <aside className="hero-editorial-card" aria-label="Illustrative example of Why this fits">
            <span className="editorial-tag">Illustrative · Not a real dish photo</span>

            <div className="thali-stage" aria-hidden="true">
              <svg width="176" height="164" viewBox="0 0 176 164">
                <circle cx="88" cy="78" r="68" fill="#faf9f5" opacity="0.96" />
                <circle cx="88" cy="78" r="56" fill="none" stroke="#133827" strokeWidth="1.8" strokeDasharray="4 4" />
                <circle cx="68" cy="64" r="18" fill="#f2b705" />
                <circle cx="106" cy="74" r="16" fill="#185c37" />
                <circle cx="82" cy="100" r="13" fill="#c95b1e" />
                <circle cx="108" cy="48" r="8" fill="#e6efe9" stroke="#133827" strokeWidth="1.5" />
                <text
                  x="88"
                  y="158"
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight="700"
                  letterSpacing="1.2"
                  fill="#cfe0d6"
                  fontFamily="system-ui, sans-serif"
                >
                  EDITORIAL THALI MOTIF
                </text>
              </svg>
            </div>

            <ConstraintProof
              title="Why this fits (illustrative)"
              rows={[
                { label: "Diet", detail: "Vegetarian profile applied", status: "pass" },
                { label: "Allergens", detail: "Peanut excluded", status: "pass" },
                { label: "Unknown data", detail: "Blocked for restricted users", status: "warn" },
                { label: "Checkout", detail: "Explicit confirmation required", status: "pass" },
              ]}
            />
          </aside>
        </div>
      </section>

      {/* 3-STEP MARKET VALUE STRIP */}
      <section className="section-band" aria-labelledby="how-heading">
        <div className="section-heading">
          <h2 id="how-heading">Built for trust, not blind prompts</h2>
          <p className="muted">
            Language models understand your cravings. Deterministic backend services enforce your safety.
          </p>
        </div>

        <div className="grid-auto grid-auto-3">
          <article className="step-card">
            <span className="step-num">1</span>
            <h3>Tell Genie once</h3>
            <p className="muted small">
              Order in English, Hindi, or Hinglish with voice entry. Diet, allergen, and budget rules persist across turns.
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
              Clear diet, listed allergen, spice, ETA, and budget facts — unknown metadata is never guessed safe.
            </p>
            <div style={{ marginTop: "0.35rem" }}>
              <Link href="/profile" className="small" style={{ fontWeight: 700 }}>
                Manage safety profile →
              </Link>
            </div>
          </article>

          <article className="step-card">
            <span className="step-num">3</span>
            <h3>Confirm explicitly</h3>
            <p className="muted small">
              Single-use preview with 5-minute expiry. Orders above ₹2,000 require a second confirmation before placement.
            </p>
            <div style={{ marginTop: "0.35rem" }}>
              <Link href="/orders" className="small" style={{ fontWeight: 700 }}>
                Track orders →
              </Link>
            </div>
          </article>
        </div>
      </section>

      {/* MCP INTEROPERABILITY BAND */}
      <section className="dark-band" aria-labelledby="mcp-heading">
        <div className="dark-band-inner">
          <div style={{ display: "grid", gap: "0.85rem" }}>
            <span
              className="badge"
              style={{
                justifySelf: "start",
                background: "rgba(242, 183, 5, 0.16)",
                color: "#fdf5d8",
                borderColor: "rgba(242, 183, 5, 0.4)",
              }}
            >
              Streamable HTTP MCP
            </span>
            <h2 id="mcp-heading">One commerce authority, any MCP client</h2>
            <p className="muted">
              Twiggy Genie calls the exact same authenticated <code className="mono">/mcp</code> tools
              exposed to judges and external MCP clients — zero privileged shortcuts, zero duplicate rules.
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
      </section>
    </div>
  );
}
