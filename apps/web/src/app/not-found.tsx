import Link from "next/link";
import { MapPinIcon } from "@/components/Icons";

export default function NotFound() {
  return (
    <div className="empty-state" style={{ margin: "2rem auto", maxWidth: "34rem" }}>
      <span className="empty-icon">
        <MapPinIcon size={24} />
      </span>
      <h1>Page not found</h1>
      <p className="muted">The page you&apos;re looking for doesn&apos;t exist or may have moved.</p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", justifyContent: "center", marginTop: "0.5rem" }}>
        <Link href="/genie" className="btn">
          Open Genie
        </Link>
        <Link href="/restaurants" className="btn btn-secondary">
          Browse restaurants
        </Link>
      </div>
    </div>
  );
}
