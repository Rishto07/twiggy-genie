"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { AlertTriangleIcon, EyeIcon, EyeOffIcon, ShieldCheckIcon } from "@/components/Icons";

export default function RegisterPage() {
  const router = useRouter();
  const [form, setForm] = useState({ email: "", password: "", displayName: "", city: "", diet: "veg" });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const payload: Record<string, string> = {
        email: form.email,
        password: form.password,
        diet: form.diet,
      };
      if (form.displayName.trim()) payload.displayName = form.displayName.trim();
      if (form.city.trim()) payload.city = form.city.trim();
      await apiFetch("/api/auth/register", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      router.push("/profile?welcome=1");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create account");
    } finally {
      setBusy(false);
    }
  }

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((prev) => ({ ...prev, [key]: e.target.value }));

  return (
    <div className="auth-wrap">
      <div style={{ textAlign: "center", display: "grid", gap: "0.45rem" }}>
        <h1>Create your account</h1>
        <p className="muted">Start ordering safely. You can fine-tune allergens, budget, and addresses next.</p>
      </div>

      <section className="card" aria-label="Registration form">
        <form className="stack" onSubmit={onSubmit} aria-busy={busy}>
          <div className="field">
            <label htmlFor="reg-name">Display name (optional)</label>
            <input
              id="reg-name"
              autoComplete="name"
              placeholder="Aarav"
              value={form.displayName}
              onChange={set("displayName")}
            />
          </div>

          <div className="field">
            <label htmlFor="reg-email">Email</label>
            <input
              id="reg-email"
              type="email"
              required
              autoComplete="email"
              placeholder="you@example.com"
              value={form.email}
              onChange={set("email")}
            />
          </div>

          <div className="field">
            <label htmlFor="reg-password">Password (at least 8 characters)</label>
            <div className="input-wrap">
              <input
                id="reg-password"
                type={showPassword ? "text" : "password"}
                required
                autoComplete="new-password"
                minLength={8}
                placeholder="Choose a strong password"
                value={form.password}
                onChange={set("password")}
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

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.75rem" }}>
            <div className="field">
              <label htmlFor="reg-diet">Diet preference</label>
              <select id="reg-diet" value={form.diet} onChange={set("diet")}>
                <option value="veg">Vegetarian</option>
                <option value="jain">Jain</option>
                <option value="eggetarian">Eggetarian</option>
                <option value="nonveg">Non-veg</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="reg-city">City (optional)</label>
              <input id="reg-city" value={form.city} onChange={set("city")} placeholder="Pune" />
            </div>
          </div>

          {error ? (
            <div className="alert alert-error" role="alert">
              <AlertTriangleIcon size={18} style={{ flexShrink: 0, marginTop: 2 }} />
              <div className="alert-body">{error}</div>
            </div>
          ) : null}

          <button type="submit" className="btn-mango btn-full btn-lg" disabled={busy}>
            {busy ? "Creating account…" : "Create account"}
          </button>
        </form>
      </section>

      <div style={{ textAlign: "center", display: "grid", gap: "0.6rem" }}>
        <p className="muted small">
          Already have an account?{" "}
          <Link href="/login" style={{ fontWeight: 650 }}>
            Log in
          </Link>
        </p>
        <p className="xs muted" style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "0.35rem" }}>
          <ShieldCheckIcon size={14} /> Your dietary rules are enforced deterministically on every request.
        </p>
      </div>
    </div>
  );
}
