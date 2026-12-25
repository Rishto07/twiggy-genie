"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import {
  AlertTriangleIcon,
  CheckCircleIcon,
  MapPinIcon,
  ShieldCheckIcon,
  SparklesIcon,
  TrashIcon,
} from "@/components/Icons";

interface ProfileView {
  displayName: string | null;
  diet: string | null;
  city: string | null;
  budget: number | null;
  allergens: string[];
}
interface MeResponse {
  user: { id: string; email: string; isEvalUser: boolean };
  preferenceMemoryEnabled?: boolean;
  profile: ProfileView | null;
}
interface Address {
  id: string;
  label: string;
  line1: string;
  city: string;
  isDefault: boolean;
}
interface DerivedMemory {
  enabled: boolean;
  source: string;
  totalOrdersConsidered: number;
  favouriteCuisines: { cuisine: string; count: number }[];
}

const DIET_OPTIONS = [
  { value: "veg", label: "Vegetarian", desc: "Plant-based & dairy" },
  { value: "jain", label: "Jain", desc: "Strict vegetarian, Jain-friendly" },
  { value: "eggetarian", label: "Eggetarian", desc: "Veg plus egg dishes" },
  { value: "nonveg", label: "Non-veg", desc: "All dishes allowed" },
];

const COMMON_ALLERGENS = [
  { id: "peanut", label: "Peanut" },
  { id: "tree_nut", label: "Tree nut" },
  { id: "dairy", label: "Dairy" },
  { id: "gluten", label: "Gluten" },
  { id: "soy", label: "Soy" },
  { id: "sesame", label: "Sesame" },
  { id: "egg", label: "Egg" },
  { id: "shellfish", label: "Shellfish" },
  { id: "fish", label: "Fish" },
];

export default function ProfilePage() {
  const router = useRouter();
  const [me, setMe] = useState<MeResponse | null>(null);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [memory, setMemory] = useState<DerivedMemory | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [diet, setDiet] = useState("veg");
  const [city, setCity] = useState("");
  const [budget, setBudget] = useState("");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [customAllergen, setCustomAllergen] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [memoryEnabled, setMemoryEnabled] = useState(true);
  const [addressLabel, setAddressLabel] = useState("Home");
  const [addressLine, setAddressLine] = useState("");
  const [addressCity, setAddressCity] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [meData, addrData, memData] = await Promise.all([
        apiFetch<MeResponse>("/api/auth/me"),
        apiFetch<{ addresses: Address[] }>("/api/addresses"),
        apiFetch<DerivedMemory>("/api/preferences/derived").catch(() => null),
      ]);
      setMe(meData);
      setAddresses(addrData.addresses);
      setMemory(memData);
      setDiet(meData.profile?.diet ?? "veg");
      setCity(meData.profile?.city ?? "");
      setBudget(
        meData.profile?.budget !== null && meData.profile?.budget !== undefined
          ? String(meData.profile.budget)
          : "",
      );
      setAllergens(meData.profile?.allergens ?? []);
      setDisplayName(meData.profile?.displayName ?? "");
      setMemoryEnabled(meData.preferenceMemoryEnabled ?? memData?.enabled ?? true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load profile");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function toggleAllergen(id: string) {
    setAllergens((prev) => (prev.includes(id) ? prev.filter((a) => a !== id) : [...prev, id]));
  }

  function addCustomAllergen() {
    const cleaned = customAllergen.trim().toLowerCase().replace(/\s+/g, "_");
    if (!cleaned || allergens.includes(cleaned)) {
      setCustomAllergen("");
      return;
    }
    setAllergens((prev) => [...prev, cleaned]);
    setCustomAllergen("");
  }

  async function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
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
          allergens,
          preferenceMemoryEnabled: memoryEnabled,
        }),
      });
      setNotice("Food safety preferences saved.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save profile");
    } finally {
      setSaving(false);
    }
  }

  async function addAddress(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/api/addresses", {
        method: "POST",
        body: JSON.stringify({
          label: addressLabel.trim() || "Home",
          line1: addressLine.trim(),
          city: addressCity.trim(),
          isDefault: addresses.length === 0,
        }),
      });
      setAddressLine("");
      setAddressCity("");
      setNotice("Delivery address added.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add address");
    }
  }

  async function deleteAddress(id: string) {
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/addresses/${id}`, { method: "DELETE" });
      setNotice("Address removed.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove address");
    }
  }

  async function disableMemory() {
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/api/preferences/memory", { method: "DELETE" });
      setMemoryEnabled(false);
      setNotice("Preference memory turned off.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update preference memory");
    }
  }

  async function logout() {
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Session may already be expired
    }
    router.push("/login");
  }

  if (loading) {
    return (
      <div style={{ display: "grid", gap: "1rem", maxWidth: "48rem", margin: "0 auto" }}>
        <div className="skeleton" style={{ height: 42, width: "50%" }} />
        <div className="skeleton" style={{ height: 220 }} />
        <div className="skeleton" style={{ height: 180 }} />
      </div>
    );
  }

  if (!me) {
    return (
      <div className="empty-state" style={{ maxWidth: "34rem", margin: "2rem auto" }}>
        <span className="empty-icon">
          <ShieldCheckIcon size={24} />
        </span>
        <h1>Sign in to manage your profile</h1>
        <p className="muted small">
          Your dietary rules, allergen exclusions, budget ceiling, and delivery addresses are stored securely per account.
        </p>
        {error ? <p className="xs" style={{ color: "var(--danger)" }}>{error}</p> : null}
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", justifyContent: "center" }}>
          <Link href="/login" className="btn">Log in</Link>
          <Link href="/register" className="btn btn-secondary">Create account</Link>
        </div>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: "52rem", margin: "0 auto", display: "grid", gap: "1.25rem" }}>
      <div className="page-header-row" style={{ marginBottom: 0 }}>
        <div>
          <h1>Your profile</h1>
          <p className="muted small" style={{ marginTop: "0.3rem", overflowWrap: "anywhere" }}>
            Signed in as <strong>{me.user.email}</strong>
            {me.user.isEvalUser ? <span className="badge badge-info" style={{ marginLeft: "0.5rem" }}>Eval user</span> : null}
          </p>
        </div>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <Link href="/genie" className="btn btn-soft btn-sm">
            <SparklesIcon size={15} /> Open Genie
          </Link>
          <button type="button" className="btn-secondary btn-sm" onClick={() => void logout()}>
            Log out
          </button>
        </div>
      </div>

      {error ? (
        <div className="alert alert-error" role="alert">
          <AlertTriangleIcon size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div className="alert-body">{error}</div>
        </div>
      ) : null}
      {notice ? (
        <div className="alert alert-success" role="status">
          <CheckCircleIcon size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div className="alert-body">{notice}</div>
        </div>
      ) : null}

      {/* FOOD SAFETY PREFERENCES */}
      <section className="card" aria-labelledby="prefs-heading">
        <div style={{ display: "grid", gap: "0.35rem", marginBottom: "1.25rem" }}>
          <h2 id="prefs-heading" style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem" }}>
            <ShieldCheckIcon size={20} style={{ color: "var(--safe)" }} /> Food safety preferences
          </h2>
          <p className="muted small">
            Enforced deterministically on every search, cart update, preview, and order across Web, Genie, and MCP.
          </p>
        </div>

        <form className="stack" onSubmit={saveProfile}>
          <div className="field">
            <label htmlFor="profile-name">Display name</label>
            <input
              id="profile-name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Your name"
            />
          </div>

          <div className="field">
            <span className="field-label" style={{ fontSize: "0.875rem", fontWeight: 650 }}>Diet</span>
            <div className="diet-grid" role="group" aria-label="Dietary preference">
              {DIET_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className="diet-option"
                  aria-pressed={diet === opt.value}
                  onClick={() => setDiet(opt.value)}
                >
                  <strong style={{ fontSize: "0.92rem" }}>{opt.label}</strong>
                  <span className="xs muted" style={{ fontWeight: 400 }}>{opt.desc}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <span className="field-label" style={{ fontSize: "0.875rem", fontWeight: 650 }}>
              Allergens to exclude
            </span>
            <div className="chip-row" role="group" aria-label="Common allergens">
              {COMMON_ALLERGENS.map((item) => {
                const selected = allergens.includes(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`chip${selected ? " danger-active" : ""}`}
                    aria-pressed={selected}
                    onClick={() => toggleAllergen(item.id)}
                  >
                    {selected ? "✕ " : "+ "}{item.label}
                  </button>
                );
              })}
            </div>
            <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.4rem" }}>
              <input
                aria-label="Add custom allergen"
                value={customAllergen}
                onChange={(e) => setCustomAllergen(e.target.value)}
                placeholder="Add another allergen (e.g. mustard)…"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addCustomAllergen();
                  }
                }}
              />
              <button type="button" className="btn-secondary" onClick={addCustomAllergen}>
                Add
              </button>
            </div>
            {allergens.length > 0 ? (
              <p className="xs muted">
                Active exclusions: <strong>{allergens.join(", ")}</strong>. Dishes with unknown allergen metadata are automatically blocked.
              </p>
            ) : (
              <p className="xs muted">No allergens excluded.</p>
            )}
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "0.85rem" }}>
            <div className="field">
              <label htmlFor="profile-city">Default city</label>
              <input id="profile-city" value={city} onChange={(e) => setCity(e.target.value)} placeholder="Pune" />
            </div>
            <div className="field">
              <label htmlFor="profile-budget">Default order budget (₹)</label>
              <input
                id="profile-budget"
                inputMode="numeric"
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
                placeholder="500 (leave empty for none)"
              />
            </div>
          </div>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={memoryEnabled}
              onChange={(e) => setMemoryEnabled(e.target.checked)}
            />
            <span>Allow preference memory derived from my own past orders</span>
          </label>

          <div>
            <button type="submit" disabled={saving}>
              {saving ? "Saving…" : "Save preferences"}
            </button>
          </div>
        </form>
      </section>

      {/* PREFERENCE MEMORY */}
      <section className="card" aria-labelledby="memory-heading" style={{ display: "grid", gap: "0.75rem" }}>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
          <h2 id="memory-heading">Preference memory</h2>
          <span className={`badge ${memoryEnabled ? "badge-safe" : "badge-neutral"}`}>
            {memoryEnabled ? "Enabled" : "Disabled"}
          </span>
        </div>
        <p className="muted small">
          Inspectable taste history derived strictly from your own non-cancelled orders. You can turn it off anytime.
        </p>
        {memory && memory.favouriteCuisines.length > 0 ? (
          <div className="chip-row">
            {memory.favouriteCuisines.map((c) => (
              <span key={c.cuisine} className="badge badge-info">
                {c.cuisine} · {c.count} {c.count === 1 ? "order" : "orders"}
              </span>
            ))}
          </div>
        ) : (
          <p className="xs muted">
            {memory?.totalOrdersConsidered
              ? `${memory.totalOrdersConsidered} orders analysed.`
              : "No past orders yet — once you place an order, favourite cuisines appear here."}
          </p>
        )}
        {memoryEnabled ? (
          <div>
            <button type="button" className="btn-secondary btn-sm" onClick={() => void disableMemory()}>
              Turn off preference memory
            </button>
          </div>
        ) : null}
      </section>

      {/* DELIVERY ADDRESSES */}
      <section className="card" aria-labelledby="addr-heading" style={{ display: "grid", gap: "1rem" }}>
        <h2 id="addr-heading" style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem" }}>
          <MapPinIcon size={20} style={{ color: "var(--accent)" }} /> Delivery addresses
        </h2>
        {addresses.length === 0 ? (
          <p className="muted small">No saved street addresses yet. Orders will use your profile city for ETA estimates.</p>
        ) : (
          <ul className="clean" style={{ display: "grid", gap: "0.6rem" }}>
            {addresses.map((a) => (
              <li
                key={a.id}
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "0.5rem",
                  padding: "0.75rem 0.9rem",
                  border: "1px solid var(--line)",
                  borderRadius: "var(--r-sm)",
                  background: "var(--bg)",
                }}
              >
                <div style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                  <strong>{a.label}</strong> — {a.line1}, {a.city}{" "}
                  {a.isDefault ? <span className="badge badge-safe">Default</span> : null}
                </div>
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  aria-label={`Delete ${a.label} address`}
                  onClick={() => void deleteAddress(a.id)}
                  style={{ color: "var(--danger)" }}
                >
                  <TrashIcon size={15} /> Remove
                </button>
              </li>
            ))}
          </ul>
        )}

        <form className="stack" onSubmit={addAddress} style={{ paddingTop: "0.5rem", borderTop: "1px solid var(--line)" }}>
          <h3>Add an address</h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "0.75rem" }}>
            <div className="field">
              <label htmlFor="addr-label">Label</label>
              <input id="addr-label" value={addressLabel} onChange={(e) => setAddressLabel(e.target.value)} placeholder="Home / Work" />
            </div>
            <div className="field">
              <label htmlFor="addr-city">City</label>
              <input id="addr-city" required value={addressCity} onChange={(e) => setAddressCity(e.target.value)} placeholder="Pune" />
            </div>
          </div>
          <div className="field">
            <label htmlFor="addr-line">Street address</label>
            <input id="addr-line" required value={addressLine} onChange={(e) => setAddressLine(e.target.value)} placeholder="Flat 402, Baner Road" />
          </div>
          <div>
            <button type="submit" className="btn-secondary">Add address</button>
          </div>
        </form>
      </section>
    </div>
  );
}
