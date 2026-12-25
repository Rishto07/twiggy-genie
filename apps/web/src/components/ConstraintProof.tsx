"use client";

import { AlertTriangleIcon, CheckCircleIcon, ShieldCheckIcon, XCircleIcon } from "./Icons";

export type ProofStatus = "pass" | "warn" | "fail";

export interface ProofRow {
  label: string;
  detail: string;
  status: ProofStatus;
}

interface ConstraintProofProps {
  title?: string;
  rows: ProofRow[];
  compact?: boolean;
}

/**
 * Signature Trust Component ("Why this fits"): displays authoritative backend
 * validation facts (never model-invented claims). Always pairs status color
 * with icon + text for WCAG 2.2 AA accessibility and distinguishes unknown
 * metadata from verified safety.
 */
export function ConstraintProof({ title = "Why this fits", rows, compact = false }: ConstraintProofProps) {
  const hasFail = rows.some((r) => r.status === "fail");
  const hasWarn = rows.some((r) => r.status === "warn");
  const summaryLabel = hasFail ? "Blocked" : hasWarn ? "Needs review" : "Verified";
  const summaryClass = hasFail ? "badge badge-danger" : hasWarn ? "badge badge-warn" : "badge badge-safe";

  if (compact) {
    return (
      <div className="proof-strip" aria-label={title}>
        {rows.map((row) => (
          <span
            key={row.label}
            className={
              row.status === "pass"
                ? "badge badge-safe"
                : row.status === "warn"
                  ? "badge badge-warn"
                  : "badge badge-danger"
            }
          >
            {row.status === "pass" ? (
              <CheckCircleIcon size={12} />
            ) : row.status === "warn" ? (
              <AlertTriangleIcon size={12} />
            ) : (
              <XCircleIcon size={12} />
            )}
            <span>{row.label}: {row.detail}</span>
          </span>
        ))}
      </div>
    );
  }

  return (
    <section className="proof-card" aria-label={title}>
      <div className="proof-header">
        <span className="proof-title">
          <ShieldCheckIcon size={15} />
          {title}
        </span>
        <span className={summaryClass}>{summaryLabel}</span>
      </div>
      <ul className="proof-list">
        {rows.map((row) => (
          <li
            key={row.label}
            className={
              row.status === "pass"
                ? "proof-row proof-row-pass"
                : row.status === "warn"
                  ? "proof-row proof-row-warn"
                  : "proof-row proof-row-fail"
            }
          >
            <span className="proof-row-label">
              {row.status === "pass" ? (
                <CheckCircleIcon size={14} />
              ) : row.status === "warn" ? (
                <AlertTriangleIcon size={14} />
              ) : (
                <XCircleIcon size={14} />
              )}
              {row.label}
            </span>
            <span className="proof-row-detail">{row.detail}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function DietBadge({ vegType, jainFriendly }: { vegType: string; jainFriendly?: boolean }) {
  const key = jainFriendly ? "jain" : vegType;
  const cls = key === "veg" || key === "jain" ? "diet-veg" : key === "egg" ? "diet-egg" : "diet-nonveg";
  const label = jainFriendly ? "Jain" : vegType === "veg" ? "Veg" : vegType === "egg" ? "Egg" : "Non-veg";
  return (
    <span className="inline-diet" style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem", fontSize: "0.78rem", fontWeight: 650 }}>
      <span className={`diet-mark ${cls}`} aria-hidden="true" />
      {label}
    </span>
  );
}
