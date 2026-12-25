"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { BagIcon, MenuIcon, SparklesIcon, XIcon } from "./Icons";
import { PortalOverlay } from "./PortalOverlay";

const NAV_ITEMS = [
  { href: "/genie", label: "Genie" },
  { href: "/restaurants", label: "Restaurants" },
  { href: "/cart", label: "Cart" },
  { href: "/orders", label: "Orders" },
  { href: "/profile", label: "Profile" },
];

export function SiteHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [cartCount, setCartCount] = useState(0);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const me = await apiFetch<{ user: { email: string } }>("/api/auth/me");
        if (!active) return;
        setUserEmail(me.user.email);
        const cart = await apiFetch<{ items: { quantity: number }[] }>("/api/cart").catch(() => null);
        if (!active) return;
        const count = cart?.items?.reduce((sum, item) => sum + item.quantity, 0) ?? 0;
        setCartCount(count);
      } catch {
        if (active) {
          setUserEmail(null);
          setCartCount(0);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [pathname]);

  const closeMenu = () => setMenuOpen(false);

  async function handleLogout() {
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Session may already be expired
    }
    setUserEmail(null);
    setCartCount(0);
    setMenuOpen(false);
    router.push("/login");
  }

  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link href="/" className="brand" aria-label="Twiggy Genie home">
          <span className="brand-mark" aria-hidden="true">
            <SparklesIcon size={18} />
          </span>
          <span>Twiggy Genie</span>
        </Link>

        <nav className="nav-desktop" aria-label="Primary">
          {NAV_ITEMS.map((item) => {
            const isActive = pathname === item.href || (item.href !== "/" && pathname?.startsWith(`${item.href}/`));
            return (
              <Link
                key={item.href}
                href={item.href}
                className="nav-link"
                aria-current={isActive ? "page" : undefined}
              >
                {item.label}
                {item.href === "/cart" && cartCount > 0 ? (
                  <span className="cart-count" aria-label={`${cartCount} items in cart`}>
                    {cartCount}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </nav>

        <div className="nav-actions">
          {userEmail ? (
            <button type="button" className="btn-secondary btn-sm" onClick={() => void handleLogout()}>
              Log out
            </button>
          ) : (
            <>
              <Link href="/login" className="btn btn-ghost btn-sm">
                Log in
              </Link>
              <Link href="/register" className="btn btn-sm">
                Get started
              </Link>
            </>
          )}
        </div>

        <div className="nav-mobile-controls">
          <Link href="/cart" className="btn btn-ghost btn-icon" aria-label={`Cart${cartCount > 0 ? `, ${cartCount} items` : ""}`} style={{ position: "relative" }}>
            <BagIcon size={20} />
            {cartCount > 0 ? (
              <span
                className="cart-count"
                style={{ position: "absolute", top: 2, right: 2, minWidth: 16, height: 16, fontSize: "0.66rem" }}
              >
                {cartCount}
              </span>
            ) : null}
          </Link>
          <button
            type="button"
            className="btn-ghost btn-icon"
            onClick={() => setMenuOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={menuOpen}
            aria-controls="mobile-nav-drawer"
          >
            <MenuIcon size={22} />
          </button>
        </div>
      </div>

      <PortalOverlay
        open={menuOpen}
        onClose={closeMenu}
        ariaLabel="Navigation menu"
        backdropClassName="drawer-backdrop"
        panelClassName="drawer-panel"
        panelId="mobile-nav-drawer"
        closeAtMedia="(min-width: 860px)"
        initialFocusRef={closeButtonRef}
      >
        <div className="drawer-header">
          <span className="brand" style={{ fontSize: "1.1rem" }}>
            <span className="brand-mark" style={{ width: 28, height: 28 }}>
              <SparklesIcon size={15} />
            </span>
            Twiggy Genie
          </span>
          <button
            ref={closeButtonRef}
            type="button"
            className="btn-ghost btn-icon"
            onClick={closeMenu}
            aria-label="Close navigation menu"
          >
            <XIcon size={20} />
          </button>
        </div>

        <nav className="drawer-nav" aria-label="Mobile navigation">
          <Link
            href="/"
            className="nav-link"
            aria-current={pathname === "/" ? "page" : undefined}
            onClick={closeMenu}
          >
            Home
          </Link>
          {NAV_ITEMS.map((item) => {
            const isActive = pathname === item.href || pathname?.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className="nav-link"
                aria-current={isActive ? "page" : undefined}
                onClick={closeMenu}
              >
                {item.label}
                {item.href === "/cart" && cartCount > 0 ? (
                  <span className="cart-count" style={{ marginLeft: "auto" }}>
                    {cartCount}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </nav>

        <div style={{ marginTop: "auto", paddingTop: "1rem", borderTop: "1px solid var(--line)", display: "grid", gap: "0.5rem", flexShrink: 0 }}>
          {userEmail ? (
            <>
              <p className="muted small" style={{ overflowWrap: "anywhere" }}>
                Signed in as {userEmail}
              </p>
              <button type="button" className="btn-secondary btn-full" onClick={() => void handleLogout()}>
                Log out
              </button>
            </>
          ) : (
            <>
              <Link href="/register" className="btn btn-full" onClick={closeMenu}>
                Create account
              </Link>
              <Link href="/login" className="btn btn-secondary btn-full" onClick={closeMenu}>
                Log in
              </Link>
            </>
          )}
        </div>
      </PortalOverlay>
    </header>
  );
}
