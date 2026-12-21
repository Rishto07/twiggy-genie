import Link from "next/link";

export default function HomePage() {
  return (
    <>
      <span className="badge">India AI Open 2026 · Build track</span>
      <h1>Order food in your own words.</h1>
      <p className="lede">
        Twiggy Genie will let you describe dinner the way you&apos;d say it to a friend — and order it
        through a safe, verified checkout. Dietary restrictions, allergies and budget are enforced by
        deterministic backend rules, never by hoping a language model behaves.
      </p>
      <p>
        <Link href="/register">Create your account</Link> · <Link href="/login">Log in</Link> ·{" "}
        <Link href="/genie">Chat with Genie</Link> · <Link href="/profile">Set up your profile</Link>
      </p>

      <section aria-labelledby="status-heading">
        <h2 id="status-heading">What&apos;s built so far</h2>
        <div className="grid">
          <div className="card">
            <h3>Accounts &amp; profiles</h3>
            <p className="muted">Secure registration, login, dietary preferences, allergens, default budget and delivery addresses — live in Phase 01.</p>
          </div>
          <div className="card">
            <h3>Restaurant catalogue</h3>
            <p className="muted">The official 120-restaurant / 3,000-dish dataset is ingested into PostgreSQL with original IDs preserved.</p>
          </div>
          <div className="card">
            <h3>Conversational ordering</h3>
            <p className="muted"><span className="badge">Coming in later phases</span></p>
            <p className="muted">Chat, MCP commerce tools and checkout are planned on this foundation — not faked here.</p>
          </div>
        </div>
      </section>
    </>
  );
}
