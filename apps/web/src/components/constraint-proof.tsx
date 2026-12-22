"use client";

/**
 * Constraint Proof chips — renders the backend-derived proof attached to cart
 * and checkout responses. Statuses are trivalent and computed server-side:
 *   known_compatible (green ✓) · known_incompatible (red ✗) · unknown (amber ?)
 * Unknown is never shown as safe (e.g. unrecorded allergen metadata).
 */

export type ProofStatus = "known_compatible" | "known_incompatible" | "unknown";

export interface ProofSection {
  status: ProofStatus;
  detail: string;
}

export interface ConstraintProof {
  source: string;
  diet: ProofSection & { profile?: string | null };
  allergens: ProofSection & { avoided?: string[]; conflicts?: string[]; unknownMetadataDishes?: string[] };
  budget: ProofSection & { totalPaise: number; ceilingPaise: number | null; remainingPaise: number | null };
  eta: ProofSection & { etaMinutes?: number | null; withinLimitMinutes?: number | null; simulated?: boolean };
  restaurant: ProofSection & { available?: boolean | null };
  price: ProofSection & { totalPaise?: number; source?: string };
}

const MARK: Record<ProofStatus, string> = {
  known_compatible: "✓",
  known_incompatible: "✗",
  unknown: "?",
};

function Chip({ label, section }: { label: string; section: ProofSection }) {
  const cls = section.status === "known_compatible" ? "ok" : section.status === "known_incompatible" ? "bad" : "unknown";
  return (
    <span className={`proof-chip ${cls}`} title={section.detail}>
      <span aria-hidden="true">{MARK[section.status]}</span> {label}
    </span>
  );
}

export function ConstraintProofChips({ proof }: { proof: ConstraintProof | undefined | null }) {
  if (!proof) return null;
  return (
    <div className="proof" role="group" aria-label="Constraint proof">
      <span className="proof-title">Constraint proof</span>
      <Chip label="Diet" section={proof.diet} />
      <Chip label="Allergens" section={proof.allergens} />
      <Chip label="Budget" section={proof.budget} />
      <Chip label="ETA" section={proof.eta} />
      <Chip label="Restaurant" section={proof.restaurant} />
      <Chip label="Price" section={proof.price} />
      <span className="proof-source">derived by backend</span>
    </div>
  );
}
