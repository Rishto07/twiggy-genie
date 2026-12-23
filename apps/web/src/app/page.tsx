import Link from "next/link";

export default function HomePage() {
  return (
    <>
      <span className="badge">India AI Open 2026 · Build track</span>
      <h1>Order food in your own words.</h1>
      <p className="lede">
        Describe dinner the way you&apos;d say it to a friend — Twiggy Genie plans the search, checks
        your dietary rules, and prepares checkout. Every safety decision (diet, allergens, budget,
        ETA, consent) is enforced by deterministic backend code, never by hoping a language model
        behaves.
      </p>
      <p>
        <Link href="/register">Create your account</Link> · <Link href="/login">Log in</Link> ·{" "}
        <Link href="/genie">Chat with Genie</Link> · <Link href="/restaurants">Browse restaurants</Link>
      </p>

      <section aria-labelledby="works-heading">
        <h2 id="works-heading">What works right now</h2>
        <div className="grid">
          <div className="card">
            <h3>Genie, your food concierge</h3>
            <p className="muted">
              Streaming, multi-turn conversation that searches, edits the cart and prepares checkout
              through real tools. Understands English, Hindi and Hinglish — “₹300 ke andar kuch
              spicy veg”. Voice input included.
            </p>
          </div>
          <div className="card">
            <h3>Safety you can inspect</h3>
            <p className="muted">
              Diet (veg · jain · eggetarian · nonveg), allergens, budget ceilings and delivery ETA are
              enforced at all five stages — search, cart add, cart edit, preview and final placement.
              Confirmations are single-use, cart-bound and expire in five minutes.
            </p>
          </div>
          <div className="card">
            <h3>The full official dataset</h3>
            <p className="muted">
              120 restaurants and 3,000 dishes across six cities, ingested into PostgreSQL with the
              original identifiers (<code>R001…</code>, <code>D0001…</code>) preserved.
            </p>
          </div>
          <div className="card">
            <h3>Open MCP server</h3>
            <p className="muted">
              Eight typed tools at <code>/mcp</code> (Streamable HTTP, bearer auth) — connect with
              the MCP Inspector or any SDK client using an evaluation token.
            </p>
          </div>
          <div className="card">
            <h3>Orders &amp; live tracking</h3>
            <p className="muted">
              Checkout preview → explicit consent → real order row in PostgreSQL, then a
              server-pushed simulated lifecycle: PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY →
              DELIVERED.
            </p>
          </div>
          <div className="card">
            <h3>Honest evaluation</h3>
            <p className="muted">
              The 40 official intents are scored with positive-evidence methodology — a case only
              passes when the expected action actually happened, verified against final database
              state.
            </p>
          </div>
        </div>
      </section>

      <section aria-labelledby="demo-heading">
        <h2 id="demo-heading">Try the signature flow</h2>
        <div className="card">
          <p className="muted" style={{ marginTop: 0 }}>
            Open <Link href="/genie">Genie</Link>, set a vegetarian profile with peanut avoidance,
            then ask:{" "}
            <em>“Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I&apos;m
            vegetarian.”</em> — watch the tool activity stream, review the checkout preview, and
            confirm explicitly to place a real (simulated) order.
          </p>
        </div>
      </section>
    </>
  );
}
