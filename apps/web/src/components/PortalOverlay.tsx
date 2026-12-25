"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

// Ref-counted scroll lock so overlapping overlays restore cleanly.
let activeScrollLocks = 0;
let prevBodyOverflow = "";
let prevHtmlOverflow = "";

function lockDocumentScroll() {
  if (typeof document === "undefined") return;
  if (activeScrollLocks === 0) {
    prevBodyOverflow = document.body.style.overflow;
    prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
  }
  activeScrollLocks += 1;
}

function unlockDocumentScroll() {
  if (typeof document === "undefined") return;
  activeScrollLocks = Math.max(0, activeScrollLocks - 1);
  if (activeScrollLocks === 0) {
    document.body.style.overflow = prevBodyOverflow;
    document.documentElement.style.overflow = prevHtmlOverflow;
  }
}

interface PortalOverlayProps {
  open: boolean;
  onClose: () => void;
  ariaLabel: string;
  backdropClassName: string;
  panelClassName: string;
  panelId?: string;
  closeAtMedia?: string;
  initialFocusRef?: React.RefObject<HTMLElement | null>;
  children: ReactNode;
}

export function PortalOverlay({
  open,
  onClose,
  ariaLabel,
  backdropClassName,
  panelClassName,
  panelId,
  closeAtMedia,
  initialFocusRef,
  children,
}: PortalOverlayProps) {
  const [mounted, setMounted] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open || !mounted) return;

    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    lockDocumentScroll();

    const frameId = window.requestAnimationFrame(() => {
      const target = initialFocusRef?.current;
      if (target && panelRef.current?.contains(target)) {
        target.focus();
        return;
      }
      const first = panelRef.current?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
      first?.focus();
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
        return;
      }

      if (e.key === "Tab" && panelRef.current) {
        const focusables = Array.from(
          panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        ).filter((el) => el.offsetParent !== null || el === document.activeElement);

        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }

        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (!active || !panelRef.current.contains(active)) {
          e.preventDefault();
          (e.shiftKey ? last : first)?.focus();
          return;
        }

        if (e.shiftKey && active === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);

    let mediaQuery: MediaQueryList | null = null;
    const onMediaChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        onCloseRef.current();
      }
    };

    if (closeAtMedia && typeof window.matchMedia === "function") {
      mediaQuery = window.matchMedia(closeAtMedia);
      if (mediaQuery.matches) {
        onCloseRef.current();
      } else {
        mediaQuery.addEventListener("change", onMediaChange);
      }
    }

    return () => {
      window.cancelAnimationFrame(frameId);
      window.removeEventListener("keydown", onKeyDown);
      if (mediaQuery) {
        mediaQuery.removeEventListener("change", onMediaChange);
      }
      unlockDocumentScroll();
      if (previouslyFocused && previouslyFocused.isConnected) {
        const style = window.getComputedStyle(previouslyFocused);
        if (style.visibility !== "hidden" && style.display !== "none") {
          previouslyFocused.focus();
        }
      }
    };
  }, [open, mounted, closeAtMedia, initialFocusRef]);

  if (!open || !mounted) return null;

  return createPortal(
    <div
      className={backdropClassName}
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div id={panelId} ref={panelRef} className={panelClassName}>
        {children}
      </div>
    </div>,
    document.body,
  );
}
