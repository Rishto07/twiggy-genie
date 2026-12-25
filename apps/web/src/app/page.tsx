"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ConstraintProof } from "@/components/ConstraintProof";
import {
  ArrowRightIcon,
  CheckCircleIcon,
  MessageSquareIcon,
  ShieldCheckIcon,
  SparklesIcon,
} from "@/components/Icons";

const SUGGESTED_PROMPTS = [
  "Something spicy vegetarian under ₹300",
  "Jain lunch delivered in 30 minutes",
  "₹250 ke andar mild paneer, moongfali nahi",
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

export default function HomePage() {
  const router = useRouter();
  const [prompt, setPrompt] = useState("");

  function launchGenie(text: string) {
    const trimmed = text.trim();
    if (trimmed) {
      router.push(`/genie?q=${encodeURIComponent(trimmed)}`);
    } else {
      router.push("/genie");
    }
  }

  return (
    <div className="landing-bleed">

      {/* HERO */}
      <section className="hero" aria-labelledby="hero-heading">
        <div className="hero-inner">
          <div className="hero-copy">
            <span className="badge" style={{ justifySelf: "start" }}>
              <ShieldCheckIcon size={13} /> India AI Open 2026 · Build Track
            </span>
            <h1 id="hero-heading" className="hero-title">
              Order food in your <em>own words</em> — safely verified.
            </h1>
            <p className="lede">
              Describe dinner in English or Hinglish. Twiggy Genie searches real restaurant menus,
              checks your diet, allergens, and budget in backend code, and only places an order
              after you explicitly confirm a preview.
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
                placeholder="e.g. Spicy veg dinner under ₹300, no peanuts…"
              />
              <button type="submit" className="btn-lg" style={{ flexShrink: 0 }}>
                <SparklesIcon size={17} /> Ask Genie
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
                Browse 120 restaurants <ArrowRightIcon size={16} />
              </Link>
              <Link href="/register" className="btn btn-ghost">
                Create account
              </Link>
            </div>
          </div>

          {/* Honest illustrative example of Constraint Proof */}
          <aside className="hero-showcase" aria-label="Illustrative example of Constraint Proof">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
              <span className="small" style={{ fontWeight: 700, color: "var(--ink)" }}>
                How Constraint Proof works
              </span>
              <span className="badge badge-neutral">Illustrative example</span>
            </div>

            <div className="msg msg-user" style={{ maxWidth: "100%", fontSize: "0.9rem" }}>
              <span className="msg-role">You</span>
              Spicy veg dinner under ₹300, moongfali nahi.
            </div>

            <ConstraintProof
              title="Authoritative backend checks"
              rows={[
                { label: "Diet", detail: "Vegetarian profile applied", status: "pass" },
                { label: "Allergens", detail: "Peanut excluded (Hinglish parsed)", status: "pass" },
                { label: "Budget", detail: "Total ceiling locked at ₹300", status: "pass" },
                { label: "Unknown data", detail: "Treated as unsafe for restricted users", status: "warn" },
                { label: "Checkout", detail: "Explicit confirmation required", status: "pass" },
              ]}
            />

            <p className="xs muted">
              Shown for illustration only — no order is placed here. Actual checks run deterministically
              in the Commerce API on every search, cart update, preview, and placement.
            </p>
          </aside>
        </div>
      </section>

      {/* CORE CAPABILITIES */}
      <section className="section-band" aria-labelledby="pillars-heading">
        <div className="section-heading">
          <h2 id="pillars-heading">Built for trust, not blind prompts</h2>
          <p className="muted">
            Language models understand your cravings. Deterministic backend services enforce your safety.
          </p>
        </div>

        <div className="grid-auto grid-auto-3">
          <article className="card" style={{ display: "grid", gap: "0.6rem" }}>
            <span className="empty-icon" style={{ background: "var(--accent-soft)", color: "var(--accent-hover)" }}>
              <MessageSquareIcon size={22} />
            </span>
            <h3>Conversational concierge</h3>
            <p className="muted small">
              Multi-turn ordering in English or Hinglish with live streamed tool activity, structured
              dish cards, voice input, and persistent cart context.
            </p>
            <div style={{ marginTop: "0.35rem" }}>
              <Link href="/genie" className="small" style={{ fontWeight: 650 }}>
                Open Genie →
              </Link>
            </div>
          </article>

          <article className="card" style={{ display: "grid", gap: "0.6rem" }}>
            <span className="empty-icon" style={{ background: "var(--safe-soft)", color: "var(--safe)" }}>
              <ShieldCheckIcon size={22} />
            </span>
            <h3>Deterministic guardrails</h3>
            <p className="muted small">
              Profile diet, allergen exclusions, tighten-only budgets, unknown-allergen rejection,
              and untrusted catalogue injection resistance enforced in code.
            </p>
            <div style={{ marginTop: "0.35rem" }}>
              <Link href="/profile" className="small" style={{ fontWeight: 650 }}>
                Set safety profile →
              </Link>
            </div>
          </article>

          <article className="card" style={{ display: "grid", gap: "0.6rem" }}>
            <span className="empty-icon" style={{ background: "var(--info-soft)", color: "var(--info)" }}>
              <CheckCircleIcon size={22} />
            </span>
            <h3>Authorized checkout &amp; tracking</h3>
            <p className="muted small">
              Single-use encrypted confirmations, extra acknowledgment above ₹2,000, stale-cart
              protection, and live SSE simulated delivery tracking.
            </p>
            <div style={{ marginTop: "0.35rem" }}>
              <Link href="/orders" className="small" style={{ fontWeight: 650 }}>
                View orders →
              </Link>
            </div>
          </article>
        </div>
      </section>

      {/* MCP INTEROPERABILITY */}
      <section className="dark-band" aria-labelledby="mcp-heading">
        <div className="dark-band-inner">
          <div style={{ display: "grid", gap: "0.9rem" }}>
            <span className="badge" style={{ justifySelf: "start", background: "rgba(212,77,21,0.2)", color: "#ffd8c4", borderColor: "rgba(212,77,21,0.45)" }}>
              Streamable HTTP MCP
            </span>
            <h2 id="mcp-heading">One commerce authority, any MCP client</h2>
            <p className="muted">
              Twiggy Genie uses the exact same authenticated <code className="mono">/mcp</code> tools
              exposed to judges and external MCP clients — zero privileged shortcuts, zero duplicate
              business logic.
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
            <div style={{ color: "#a99c8d", marginBottom: "0.5rem" }}>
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
