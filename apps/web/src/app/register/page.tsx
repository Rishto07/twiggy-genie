"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, storeToken } from "@/lib/api";

export default function RegisterPage() {
  const router = useRouter();
  const [form, setForm] = useState({ email: "", password: "", displayName: "", city: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const payload: Record<string, string> = { email: form.email, password: form.password };
      if (form.displayName.trim()) payload.displayName = form.displayName.trim();
      if (form.city.trim()) payload.city = form.city.trim();
      const data = await apiFetch<{ token: string }>("/api/auth/register", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      storeToken(data.token);
      router.push("/profile");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not register");
    } finally {
      setBusy(false);
    }
  }

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((prev) => ({ ...prev, [key]: e.target.value }));

  return (
    <>
      <h1>Create your account</h1>
      <p className="muted">You&apos;ll set dietary preferences, allergens and budget on the next step.</p>
      <form onSubmit={onSubmit} aria-busy={busy}>
        <label>
          Display name
          <input autoComplete="name" value={form.displayName} onChange={set("displayName")} />
        </label>
        <label>
          Email
          <input type="email" required autoComplete="email" value={form.email} onChange={set("email")} />
        </label>
        <label>
          Password (at least 8 characters)
          <input type="password" required autoComplete="new-password" minLength={8} value={form.password} onChange={set("password")} />
        </label>
        <label>
          City (optional)
          <input value={form.city} onChange={set("city")} placeholder="Pune" />
        </label>
        {error ? <p className="error" role="alert">{error}</p> : null}
        <button type="submit" disabled={busy}>{busy ? "Creating account…" : "Register"}</button>
      </form>
    </>
  );
}
