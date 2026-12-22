"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";

interface ProfileView {
  displayName: string | null;
  diet: string | null;
  city: string | null;
  budget: number | null;
  allergens: string[];
}
interface MeResponse {
  user: { id: string; email: string; isEvalUser: boolean };
  profile: ProfileView | null;
}
interface Address {
  id: string;
  label: string;
  line1: string;
  city: string;
  isDefault: boolean;
}

export default function ProfilePage() {
  const router = useRouter();
  const [me, setMe] = useState<MeResponse | null>(null);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [diet, setDiet] = useState("veg");
  const [city, setCity] = useState("");
  const [budget, setBudget] = useState("");
  const [allergensText, setAllergensText] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [addressLine, setAddressLine] = useState("");
  const [addressCity, setAddressCity] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [meData, addrData] = await Promise.all([
        apiFetch<MeResponse>("/api/auth/me"),
        apiFetch<{ addresses: Address[] }>("/api/addresses"),
      ]);
      setMe(meData);
      setAddresses(addrData.addresses);
      setDiet(meData.profile?.diet ?? "veg");
      setCity(meData.profile?.city ?? "");
      setBudget(meData.profile?.budget !== null && meData.profile?.budget !== undefined ? String(meData.profile.budget) : "");
      setAllergensText((meData.profile?.allergens ?? []).join(", "));
      setDisplayName(meData.profile?.displayName ?? "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load profile");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const budgetValue = budget.trim() === "" ? null : Number(budget);
      if (budgetValue !== null && (!Number.isInteger(budgetValue) || budgetValue <= 0)) {
        throw new Error("Budget must be a positive whole-rupee amount, or empty.");
      }
      await apiFetch("/api/profile", {
        method: "PATCH",
        body: JSON.stringify({
          displayName: displayName.trim() || undefined,
          diet,
          city: city.trim() || undefined,
          budget: budgetValue,
          allergens: allergensText.split(",").map((a) => a.trim()).filter(Boolean),
        }),
      });
      setNotice("Profile saved.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save profile");
    }
  }

  async function addAddress(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await apiFetch("/api/addresses", {
        method: "POST",
        body: JSON.stringify({ line1: addressLine, city: addressCity, label: "Home", isDefault: addresses.length === 0 }),
      });
      setAddressLine("");
      setAddressCity("");
      setNotice("Address saved.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add address");
    }
  }

  async function logout() {
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Token may already be expired; clear locally regardless.
    }
    router.push("/login");
  }

  if (loading) return <p>Loading your profile…</p>;
  if (!me) {
    return (
      <>
        <h1>Your profile</h1>
        {error ? <p className="error" role="alert">{error}</p> : null}
        <p>Please <a href="/login">log in</a> or <a href="/register">register</a> to manage your preferences.</p>
      </>
    );
  }

  return (
    <>
      <h1>Your profile</h1>
      {me ? <p className="muted">Signed in as {me.user.email}{me.user.isEvalUser ? " (evaluation user)" : ""}</p> : null}
      {error ? <p className="error" role="alert">{error}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}

      <section className="card" aria-labelledby="prefs-heading">
        <h2 id="prefs-heading">Food preferences</h2>
        <form onSubmit={saveProfile}>
          <label>
            Display name
            <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
          </label>
          <label>
            Diet
            <select value={diet} onChange={(e) => setDiet(e.target.value)}>
              <option value="veg">Vegetarian (veg)</option>
              <option value="jain">Jain</option>
              <option value="eggetarian">Eggetarian</option>
              <option value="nonveg">Non-vegetarian</option>
            </select>
          </label>
          <label>
            City
            <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="Pune" />
          </label>
          <label>
            Default budget per order (₹, whole rupees; leave empty for none)
            <input inputMode="numeric" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="500" />
          </label>
          <label>
            Allergens (comma-separated, e.g. peanut, dairy)
            <input value={allergensText} onChange={(e) => setAllergensText(e.target.value)} />
          </label>
          <button type="submit">Save preferences</button>
        </form>
      </section>

      <section className="card" aria-labelledby="addr-heading">
        <h2 id="addr-heading">Delivery addresses</h2>
        {addresses.length === 0 ? (
          <p className="muted">No addresses yet.</p>
        ) : (
          <ul className="clean">
            {addresses.map((a) => (
              <li key={a.id}>
                <strong>{a.label}</strong> — {a.line1}, {a.city} {a.isDefault ? <span className="badge">Default</span> : null}
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={addAddress}>
          <label>
            Address line
            <input required value={addressLine} onChange={(e) => setAddressLine(e.target.value)} />
          </label>
          <label>
            City
            <input required value={addressCity} onChange={(e) => setAddressCity(e.target.value)} />
          </label>
          <button type="submit" className="secondary">Add address</button>
        </form>
      </section>

      <section className="card" aria-labelledby="genie-heading">
        <h2 id="genie-heading">Conversational ordering</h2>
        <p className="muted">
          Your diet, allergens, city and budget here are applied automatically when you order
          through <Link href="/genie">Genie</Link> or any MCP client — the same account, the same
          safety rules.
        </p>
      </section>

      <p>
        <button type="button" className="secondary" onClick={logout}>Log out</button>
      </p>
    </>
  );
}
