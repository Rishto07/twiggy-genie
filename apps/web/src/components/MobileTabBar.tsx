"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CompassIcon, ReceiptIcon, SparklesIcon, UserIcon } from "./Icons";

const TAB_ITEMS = [
  { href: "/genie", label: "Genie", icon: SparklesIcon },
  { href: "/restaurants", label: "Market", icon: CompassIcon },
  { href: "/orders", label: "Orders", icon: ReceiptIcon },
  { href: "/profile", label: "Profile", icon: UserIcon },
];

/**
 * Mobile-native 4-destination bottom tab bar (<860px).
 * Gives one-tap access to the highest-frequency routes without opening a drawer.
 * Cart remains reachable via the top header bag icon and Genie's live cart sheet.
 */
export function MobileTabBar() {
  const pathname = usePathname();

  return (
    <nav className="mobile-tab-bar" aria-label="Quick navigation">
      {TAB_ITEMS.map(({ href, label, icon: Icon }) => {
        const active = pathname === href || pathname?.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            className="mobile-tab-item"
            aria-current={active ? "page" : undefined}
          >
            <span className="mobile-tab-icon" aria-hidden="true">
              <Icon size={20} />
            </span>
            <span>{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
