"use client";

import Link from "next/link";
import { AlertTriangleIcon, RefreshIcon } from "@/components/Icons";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="empty-state" style={{ margin: "2rem auto", maxWidth: "34rem" }} role="alert">
      <span className="empty-icon" style={{ background: "var(--danger-soft)", color: "var(--danger)" }}>
        <AlertTriangleIcon size={24} />
      </span>
      <h2>Something went wrong</h2>
      <p className="muted small">
        We ran into an unexpected error rendering this page. Your saved data and cart are safe on the server.
      </p>
      {error.digest ? <p className="xs muted mono">Ref: {error.digest}</p> : null}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", justifyContent: "center", marginTop: "0.5rem" }}>
        <button type="button" onClick={() => reset()}>
          <RefreshIcon size={16} /> Try again
        </button>
        <Link href="/" className="btn btn-secondary">
          Return home
        </Link>
      </div>
    </div>
  );
}
