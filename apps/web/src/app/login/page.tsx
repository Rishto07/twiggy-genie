"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { AlertTriangleIcon, EyeIcon, EyeOffIcon, ShieldCheckIcon } from "@/components/Icons";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiFetch("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      router.push("/genie");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not log in. Check your credentials and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <div style={{ textAlign: "center", display: "grid", gap: "0.45rem" }}>
        <h1>Welcome back</h1>
        <p className="muted">Sign in to access Genie, your dietary profile, and order history.</p>
      </div>

      <section className="card" aria-label="Log in form">
        <form className="stack" onSubmit={onSubmit} aria-busy={busy}>
          <div className="field">
            <label htmlFor="login-email">Email</label>
            <input
              id="login-email"
              type="email"
              required
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="login-password">Password</label>
            <div className="input-wrap">
              <input
                id="login-password"
                type={showPassword ? "text" : "password"}
                required
                autoComplete="current-password"
                minLength={8}
                placeholder="At least 8 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                className="input-action"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
              >
                {showPassword ? <EyeOffIcon size={18} /> : <EyeIcon size={18} />}
              </button>
            </div>
          </div>

          {error ? (
            <div className="alert alert-error" role="alert">
              <AlertTriangleIcon size={18} style={{ flexShrink: 0, marginTop: 2 }} />
              <div className="alert-body">{error}</div>
            </div>
          ) : null}

          <button type="submit" className="btn-mango btn-full btn-lg" disabled={busy}>
            {busy ? "Signing in…" : "Log in"}
          </button>
        </form>
      </section>

      <div style={{ textAlign: "center", display: "grid", gap: "0.6rem" }}>
        <p className="muted small">
          New to Twiggy Genie?{" "}
          <Link href="/register" style={{ fontWeight: 650 }}>
            Create an account
          </Link>
        </p>
        <p className="xs muted" style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "0.35rem" }}>
          <ShieldCheckIcon size={14} /> Session stored in an httpOnly cookie — never localStorage.
        </p>
      </div>
    </div>
  );
}
