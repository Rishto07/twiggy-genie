"use client";

import type { ReactNode } from "react";
import { AlertTriangleIcon, CheckCircleIcon, MinusIcon, PlusIcon, XIcon } from "./Icons";

export function Toast({
  kind = "success",
  message,
  action,
  onDismiss,
}: {
  kind?: "success" | "error" | "warn";
  message: string;
  action?: ReactNode;
  onDismiss?: () => void;
}) {
  return (
    <div
      className={`toast toast-${kind}`}
      role={kind === "error" ? "alert" : "status"}
      aria-live={kind === "error" ? "assertive" : "polite"}
    >
      {kind === "error" ? (
        <AlertTriangleIcon size={17} style={{ flexShrink: 0 }} />
      ) : (
        <CheckCircleIcon size={17} style={{ flexShrink: 0 }} />
      )}
      <span className="toast-message">{message}</span>
      {action}
      {onDismiss ? (
        <button type="button" className="btn-ghost btn-icon toast-close" onClick={onDismiss} aria-label="Dismiss notification">
          <XIcon size={15} />
        </button>
      ) : null}
    </div>
  );
}

export function SkeletonCard({ height = 140 }: { height?: number }) {
  return <div className="skeleton" style={{ height, borderRadius: "var(--r-md)" }} aria-hidden="true" />;
}

export function EmptyState({
  icon,
  title,
  description,
  actions,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <span className="empty-icon">{icon}</span>
      <h2>{title}</h2>
      <p className="muted small" style={{ maxWidth: "30rem" }}>{description}</p>
      {actions ? <div className="empty-actions">{actions}</div> : null}
    </div>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="alert alert-error" role="alert">
      <AlertTriangleIcon size={18} style={{ flexShrink: 0, marginTop: 2 }} />
      <div className="alert-body" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
        <span>{message}</span>
        {onRetry ? (
          <button type="button" className="btn-secondary btn-sm" onClick={onRetry}>
            Retry
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function PriceTag({ paise, emphasis = false }: { paise: number; emphasis?: boolean }) {
  const formatted = `₹${(paise / 100).toLocaleString("en-IN")}`;
  return emphasis ? (
    <strong className="tabular">{formatted}</strong>
  ) : (
    <span className="tabular" style={{ fontWeight: 700 }}>{formatted}</span>
  );
}

export function QuantityStepper({
  value,
  itemName,
  disabled,
  onChange,
}: {
  value: number;
  itemName: string;
  disabled?: boolean;
  onChange: (nextQty: number) => void;
}) {
  return (
    <div className="qty-stepper" aria-label={`Quantity for ${itemName}`}>
      <button
        type="button"
        disabled={disabled}
        aria-label={`Decrease ${itemName} quantity`}
        onClick={() => onChange(value - 1)}
      >
        <MinusIcon size={14} />
      </button>
      <span className="qty-val" aria-live="polite">{value}</span>
      <button
        type="button"
        disabled={disabled}
        aria-label={`Increase ${itemName} quantity`}
        onClick={() => onChange(value + 1)}
      >
        <PlusIcon size={14} />
      </button>
    </div>
  );
}
