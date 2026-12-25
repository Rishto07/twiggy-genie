import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div>
          <strong style={{ color: "var(--ink)" }}>Twiggy Genie</strong> · India AI Open 2026 (Build Track)
          <div className="xs muted" style={{ marginTop: "0.2rem" }}>
            Deterministic dietary, allergen, budget &amp; confirmation safety over Streamable HTTP MCP. Simulated delivery only.
          </div>
        </div>
        <nav className="footer-links" aria-label="Footer">
          <Link href="/genie">Genie</Link>
          <Link href="/restaurants">Restaurants</Link>
          <Link href="/cart">Cart</Link>
          <Link href="/orders">Orders</Link>
          <Link href="/profile">Profile</Link>
        </nav>
      </div>
    </footer>
  );
}
