import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Twiggy Genie — order food in your own words",
  description: "Twiggy Genie lets you order food using natural language, with deterministic dietary and allergen safety enforced by the backend.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="topbar">
          <Link href="/" className="brand" aria-label="Twiggy Genie home">
            <span className="brand-mark" aria-hidden="true">T</span> Twiggy&nbsp;Genie
          </Link>
          <nav aria-label="Primary">
            <Link href="/genie">Genie</Link>
            <Link href="/restaurants">Restaurants</Link>
            <Link href="/cart">Cart</Link>
            <Link href="/orders">Orders</Link>
            <Link href="/profile">Profile</Link>
            <Link href="/login">Log in</Link>
          </nav>
        </header>
        <main>{children}</main>
        <footer>
          <p>
            Twiggy Genie — AI commerce demo for India AI Open 2026. Delivery is simulated; no real
            food is sold. Safety rules are enforced deterministically in the backend.
          </p>
        </footer>
      </body>
    </html>
  );
}
