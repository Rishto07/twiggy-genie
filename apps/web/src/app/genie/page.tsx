"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { apiFetch, apiStream } from "@/lib/api";
import { ConstraintProof, DietBadge, type ProofRow } from "@/components/ConstraintProof";
import { PortalOverlay } from "@/components/PortalOverlay";
import {
  AlertTriangleIcon,
  BagIcon,
  CheckCircleIcon,
  ClockIcon,
  FlameIcon,
  MenuIcon,
  MessageSquareIcon,
  MicIcon,
  MinusIcon,
  PlusIcon,
  RefreshIcon,
  SendIcon,
  ShieldCheckIcon,
  SparklesIcon,
  TrashIcon,
  VolumeIcon,
  XIcon,
} from "@/components/Icons";

interface ChatMessage {
  role: string;
  content: string;
}
interface ConversationSummary {
  id: string;
  title: string;
  checkoutState: string;
}
interface DishCard {
  id: string;
  name: string;
  pricePaise: number;
  restaurantId: string;
  restaurantName: string;
  vegType?: string;
  jainFriendly?: boolean;
  allergens?: string[];
  allergyInfoUnknown?: boolean;
  spiceLevel?: number;
}
interface CartItem {
  dishId: string;
  name: string;
  quantity: number;
  unitPricePaise: number;
  lineTotalPaise: number;
}
interface CartView {
  cart: { version: number; budgetCeilingPaise?: number | null } | null;
  budget?: {
    effectiveBudgetPaise: number | null;
    remainingBudgetPaise: number | null;
    profileBudgetPaise: number | null;
  };
  restaurant: { name: string } | null;
  eta: { etaMinutes: number } | null;
  items: CartItem[];
  pricing: {
    subtotalPaise: number;
    deliveryFeePaise: number;
    taxPaise: number;
    totalPaise: number;
  };
}
interface PreviewState {
  items: { dishId: string; name: string; quantity: number; unitPricePaise: number; lineTotalPaise: number }[];
  pricing: { totalPaise: number; subtotalPaise?: number; deliveryFeePaise?: number; taxPaise?: number };
  eta?: { etaMinutes: number };
  delivery?: { type?: string; city?: string; line1?: string; label?: string };
  budgetPaise?: number | null;
  requiresHighValueConfirmation?: boolean;
  highValueConfirmed?: boolean;
  expiresAt?: string;
}
interface TraceEntry {
  tool: string;
  ok: boolean;
  durationMs?: number;
  errorCode?: string;
}
interface ProfileSummary {
  diet?: string;
  allergens?: string[];
  defaultBudgetPaise?: number | null;
  city?: string | null;
}

const DIET_LABELS: Record<string, string> = {
  veg: "Veg",
  jain: "Jain",
  eggetarian: "Egg",
  nonveg: "Non-veg",
};

const inr = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN")}`;

const TOOL_LABELS: Record<string, string> = {
  search_restaurants: "Searching available meals",
  get_menu: "Checking menu & compatibility",
  add_to_cart: "Updating your cart",
  view_cart: "Reviewing your cart",
  preview_order: "Preparing checkout preview",
  place_order: "Placing your order",
  track_order: "Checking order status",
  cancel_order: "Updating cancellation",
};

const QUICK_PROMPTS = [
  "Something spicy vegetarian under ₹300",
  "Mild Jain dinner in 30 minutes",
  "₹250 ke andar paneer, moongfali nahi",
  "Where is my latest order?",
];

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
}
type SpeechCtor = new () => SpeechRecognitionLike;

function getSpeechRecognition(): SpeechCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function stateBadge(state: string): { label: string; cls: string } {
  switch (state) {
    case "AWAITING_CONFIRMATION":
      return { label: "Awaiting confirm", cls: "badge badge-warn" };
    case "AWAITING_HIGH_VALUE_CONFIRMATION":
      return { label: "High-value confirm", cls: "badge badge-warn" };
    case "ORDER_PLACED":
      return { label: "Order placed", cls: "badge badge-safe" };
    case "CONFIRMATION_EXPIRED":
      return { label: "Preview expired", cls: "badge badge-danger" };
    case "CART_READY":
      return { label: "Cart ready", cls: "badge badge-info" };
    case "BROWSING":
      return { label: "Browsing", cls: "badge badge-neutral" };
    default:
      return { label: "Ready", cls: "badge badge-neutral" };
  }
}

function GenieWorkspace() {
  const searchParams = useSearchParams();
  const initialQuery = searchParams?.get("q") ?? "";

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [trace, setTrace] = useState<TraceEntry[]>([]);
  const [cards, setCards] = useState<DishCard[]>([]);
  const [cart, setCart] = useState<CartView | null>(null);
  const [profile, setProfile] = useState<ProfileSummary | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [checkoutState, setCheckoutState] = useState<string>("IDLE");
  const [input, setInput] = useState(initialQuery);
  const [busy, setBusy] = useState(false);
  const [authNeeded, setAuthNeeded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [cartSheetOpen, setCartSheetOpen] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const scrollAreaRef = useRef<HTMLDivElement | null>(null);
  const stickToBottomRef = useRef(true);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const lastAssistantRef = useRef("");
  const historyCloseRef = useRef<HTMLButtonElement | null>(null);
  const cartCloseRef = useRef<HTMLButtonElement | null>(null);

  const [voiceState, setVoiceState] = useState<"idle" | "recording">("idle");
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [speakReplies, setSpeakReplies] = useState(false);

  function startVoice() {
    const Ctor = getSpeechRecognition();
    if (!Ctor) {
      setVoiceNotice("Voice input isn't supported in this browser. Type your message instead.");
      return;
    }
    const rec = new Ctor();
    rec.lang = "en-IN";
    rec.interimResults = true;
    rec.continuous = false;
    rec.onresult = (event) => {
      let transcript = "";
      for (let i = 0; i < event.results.length; i++) transcript += event.results[i]?.[0]?.transcript ?? "";
      setInput(transcript);
    };
    rec.onerror = (event) => {
      setVoiceNotice(event.error === "not-allowed" ? "Microphone permission was denied." : `Voice input error: ${event.error}`);
      setVoiceState("idle");
    };
    rec.onend = () => setVoiceState("idle");
    recognitionRef.current = rec;
    setVoiceNotice("Listening… review and edit the transcript before sending.");
    rec.start();
    setVoiceState("recording");
  }
  function stopVoice() {
    recognitionRef.current?.stop();
    setVoiceState("idle");
  }
  function cancelVoice() {
    recognitionRef.current?.abort();
    recognitionRef.current = null;
    setVoiceState("idle");
    setVoiceNotice(null);
  }
  function stopSpeaking() {
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
  }

  const refreshCart = useCallback(async () => {
    try {
      setCart(await apiFetch<CartView>("/api/cart"));
    } catch {
      setCart(null);
    }
  }, []);

  const openConversation = useCallback(async (id: string) => {
    setActiveId(id);
    setError(null);
    setHistoryOpen(false);
    try {
      const detail = await apiFetch<{
        conversation: { checkoutState: string };
        messages: ChatMessage[];
        state: { pendingPreview?: PreviewState };
        cart: CartView;
      }>(`/api/conversations/${id}`);
      setMessages(detail.messages);
      setCheckoutState(detail.conversation.checkoutState);
      setCart(detail.cart);
      setPreview(detail.state.pendingPreview ?? null);
      setTrace([]);
      setCards([]);
      stickToBottomRef.current = true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open conversation");
    }
  }, []);

  const loadConversations = useCallback(async () => {
    try {
      const data = await apiFetch<{ conversations: ConversationSummary[] }>("/api/conversations");
      setConversations(data.conversations);
      setAuthNeeded(false);
      return data.conversations;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (/auth|401|unauthor/i.test(msg)) setAuthNeeded(true);
      return [];
    }
  }, []);

  useEffect(() => {
    void (async () => {
      const list = await loadConversations();
      apiFetch<{ profile?: ProfileSummary }>("/api/profile")
        .then((res) => {
          if (res.profile) setProfile(res.profile);
        })
        .catch(() => null);
      const first = list[0];
      if (first && !initialQuery) await openConversation(first.id);
      else await refreshCart();
    })();
  }, [loadConversations, openConversation, refreshCart, initialQuery]);

  // Respect user scrolling up — only auto-scroll when already near the bottom.
  useEffect(() => {
    const el = scrollAreaRef.current;
    if (!el || !stickToBottomRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, trace]);

  function onScrollMessages() {
    const el = scrollAreaRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottomRef.current = distanceFromBottom < 80;
  }

  async function newConversation() {
    setError(null);
    setNotice(null);
    setHistoryOpen(false);
    try {
      const created = await apiFetch<{ conversation: ConversationSummary }>("/api/conversations", {
        method: "POST",
        body: JSON.stringify({ title: "New conversation" }),
      });
      await loadConversations();
      await openConversation(created.conversation.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start a conversation");
    }
  }

  function handleEvent(event: Record<string, unknown>) {
    const type = String(event.type ?? "");
    if (type === "assistant_text_delta") {
      const text = String(event.text ?? "");
      lastAssistantRef.current += text;
      setMessages((prev) => {
        const last = prev[prev.length - 1];
        if (last?.role === "assistant" && last.content) {
          return [...prev.slice(0, -1), { role: "assistant", content: last.content + text }];
        }
        return [...prev, { role: "assistant", content: text }];
      });
    } else if (type === "tool_started") {
      setTrace((prev) => [...prev, { tool: String(event.tool), ok: true }]);
    } else if (type === "tool_completed") {
      const tool = String(event.tool);
      const result = event.result as Record<string, unknown> | undefined;
      setTrace((prev) => {
        const next = [...prev];
        for (let i = next.length - 1; i >= 0; i--) {
          if (next[i]?.tool === tool && next[i]?.durationMs === undefined) {
            next[i] = {
              tool,
              ok: true,
              durationMs: typeof event.durationMs === "number" ? event.durationMs : undefined,
            };
            return next;
          }
        }
        return [...prev, { tool, ok: true, durationMs: typeof event.durationMs === "number" ? event.durationMs : undefined }];
      });
      if (result && (tool === "search_restaurants" || tool === "get_menu")) {
        const found: DishCard[] = [];
        if (tool === "search_restaurants") {
          for (const r of (result.restaurants as { name?: string; dishes?: Record<string, unknown>[] }[] | undefined) ?? []) {
            for (const d of r.dishes ?? []) {
              if (d.suitable === false) continue;
              found.push({
                id: String(d.id),
                name: String(d.name),
                pricePaise: Number(d.pricePaise),
                restaurantId: String(d.restaurantId),
                restaurantName: String(r.name ?? ""),
                vegType: String(d.vegType ?? ""),
                jainFriendly: Boolean(d.jainFriendly),
                allergens: d.allergens as string[] | undefined,
                allergyInfoUnknown: Boolean(d.allergyInfoUnknown),
                spiceLevel: Number(d.spiceLevel ?? 0),
              });
            }
          }
        } else {
          const restaurant = result.restaurant as { name?: string } | undefined;
          for (const d of (result.dishes as Record<string, unknown>[] | undefined) ?? []) {
            if (d.suitable === false) continue;
            found.push({
              id: String(d.id),
              name: String(d.name),
              pricePaise: Number(d.pricePaise),
              restaurantId: String(d.restaurantId),
              restaurantName: String(restaurant?.name ?? ""),
              vegType: String(d.vegType ?? ""),
              jainFriendly: Boolean(d.jainFriendly),
              allergens: d.allergens as string[] | undefined,
              allergyInfoUnknown: Boolean(d.allergyInfoUnknown),
              spiceLevel: Number(d.spiceLevel ?? 0),
            });
          }
        }
        if (found.length) setCards(found.slice(0, 8));
      }
      if (tool === "preview_order" && result && typeof result === "object" && "pricing" in result) {
        setPreview(result as unknown as PreviewState);
      }
    } else if (type === "tool_failed") {
      const tool = String(event.tool);
      const errObj = event.error as { code?: string; message?: string } | undefined;
      setTrace((prev) => [...prev, { tool, ok: false, errorCode: errObj?.code }]);
      setError(errObj?.message ?? `${tool} failed`);
    } else if (type === "order_preview") {
      setPreview(event.preview as PreviewState);
      setCheckoutState("AWAITING_CONFIRMATION");
    } else if (type === "confirmation_required") {
      setCheckoutState("AWAITING_CONFIRMATION");
    } else if (type === "high_value_confirmation_required") {
      setCheckoutState("AWAITING_HIGH_VALUE_CONFIRMATION");
    } else if (type === "order_placed") {
      setCheckoutState("ORDER_PLACED");
      setPreview(null);
      setNotice("Order placed! Visit Orders to track live simulated delivery.");
      void refreshCart();
    } else if (type === "cart_updated") {
      void refreshCart();
      if (event.previewInvalidated) {
        setPreview(null);
        setCheckoutState("CART_READY");
        setError("Your cart changed, so the previous preview is no longer valid.");
      }
    } else if (type === "error") {
      setError(`${String(event.code ?? "ERROR")}: ${String(event.message ?? "Something went wrong")}`);
      if (event.code === "CONFIRMATION_EXPIRED") {
        setPreview(null);
        setCheckoutState("CONFIRMATION_EXPIRED");
      }
    } else if (type === "message_completed") {
      if (speakReplies && typeof window !== "undefined" && "speechSynthesis" in window && lastAssistantRef.current.trim()) {
        window.speechSynthesis.speak(new SpeechSynthesisUtterance(lastAssistantRef.current));
      }
      lastAssistantRef.current = "";
      void loadConversations();
    }
  }

  async function send(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    setError(null);
    setNotice(null);
    setInput("");
    stickToBottomRef.current = true;
    lastAssistantRef.current = "";
    setMessages((prev) => [...prev, { role: "user", content: trimmed }]);
    let conversationId = activeId;
    try {
      if (!conversationId) {
        const created = await apiFetch<{ conversation: ConversationSummary }>("/api/conversations", {
          method: "POST",
          body: JSON.stringify({ title: trimmed.slice(0, 60) }),
        });
        conversationId = created.conversation.id;
        setActiveId(conversationId);
        await loadConversations();
      }
      setBusy(true);
      const controller = new AbortController();
      abortRef.current = controller;
      await apiStream(
        `/api/conversations/${conversationId}/messages`,
        { content: trimmed },
        handleEvent,
        controller.signal,
      );
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setError(err instanceof Error ? err.message : "Could not send message");
      }
    } finally {
      setBusy(false);
      abortRef.current = null;
      await refreshCart();
    }
  }

  async function confirm() {
    if (!activeId || busy) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await apiStream(`/api/conversations/${activeId}/confirm`, {}, handleEvent, controller.signal);
    } catch (err) {
      if ((err as Error).name !== "AbortError") setError(err instanceof Error ? err.message : "Confirmation failed");
    } finally {
      setBusy(false);
      abortRef.current = null;
      await refreshCart();
    }
  }

  async function setQty(dishId: string, quantity: number) {
    setError(null);
    try {
      await apiFetch(`/api/cart/items/${dishId}`, { method: "PATCH", body: JSON.stringify({ quantity }) });
      await refreshCart();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update cart");
    }
  }

  async function addCard(card: DishCard) {
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/api/cart/items", { method: "POST", body: JSON.stringify({ dishId: card.id, quantity: 1 }) });
      setNotice(`Added ${card.name} to cart.`);
      await refreshCart();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add to cart");
    }
  }

  const hvPending = checkoutState === "AWAITING_HIGH_VALUE_CONFIRMATION";
  const awaiting = checkoutState === "AWAITING_CONFIRMATION" || hvPending;
  const cartItemCount = cart?.items?.reduce((sum, i) => sum + i.quantity, 0) ?? 0;
  const badge = stateBadge(checkoutState);

  const previewProofRows: ProofRow[] = preview
    ? [
        { label: "Safety gate", detail: "Diet & allergens passed", status: "pass" },
        {
          label: "Total payable",
          detail: inr(preview.pricing.totalPaise),
          status:
            preview.budgetPaise !== undefined && preview.budgetPaise !== null && preview.pricing.totalPaise > preview.budgetPaise
              ? "fail"
              : "pass",
        },
        ...(preview.eta
          ? [{ label: "Estimated ETA", detail: `~${preview.eta.etaMinutes} min`, status: "pass" as const }]
          : []),
        {
          label: "Authorization",
          detail: hvPending
            ? "High-value 2nd confirmation required (>₹2,000)"
            : awaiting
              ? "Awaiting your explicit confirmation"
              : "Ask Genie to preview when ready",
          status: hvPending || awaiting ? "warn" : "pass",
        },
      ]
    : [];

  function renderCartContents() {
    return (
      <div style={{ display: "grid", gap: "0.85rem" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
          <h3 style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}>
            <BagIcon size={17} /> Live cart
          </h3>
          <button
            type="button"
            className="btn-ghost btn-icon"
            onClick={() => void refreshCart()}
            aria-label="Refresh cart"
          >
            <RefreshIcon size={16} />
          </button>
        </div>

        {cart?.restaurant ? (
          <p className="xs muted">
            From <strong style={{ color: "var(--ink)" }}>{cart.restaurant.name}</strong>
            {cart.eta ? ` · ~${cart.eta.etaMinutes} min` : ""}
          </p>
        ) : null}

        {cart && cart.items.length > 0 ? (
          <>
            <ul className="clean" style={{ display: "grid", gap: "0.65rem" }}>
              {cart.items.map((item) => (
                <li
                  key={item.dishId}
                  style={{
                    padding: "0.65rem",
                    border: "1px solid var(--line)",
                    borderRadius: "var(--r-sm)",
                    background: "var(--bg)",
                    display: "grid",
                    gap: "0.45rem",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
                    <strong className="small" style={{ overflowWrap: "anywhere" }}>{item.name}</strong>
                    <span className="small tabular" style={{ fontWeight: 700, flexShrink: 0 }}>
                      {inr(item.lineTotalPaise)}
                    </span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
                    <div className="qty-stepper">
                      <button
                        type="button"
                        aria-label={`Decrease ${item.name}`}
                        onClick={() => void setQty(item.dishId, item.quantity - 1)}
                      >
                        <MinusIcon size={14} />
                      </button>
                      <span className="qty-val">{item.quantity}</span>
                      <button
                        type="button"
                        aria-label={`Increase ${item.name}`}
                        onClick={() => void setQty(item.dishId, item.quantity + 1)}
                      >
                        <PlusIcon size={14} />
                      </button>
                    </div>
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      aria-label={`Remove ${item.name}`}
                      onClick={() => void setQty(item.dishId, 0)}
                      style={{ color: "var(--danger)", minHeight: 32, padding: "0.2rem 0.45rem" }}
                    >
                      <TrashIcon size={14} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>

            <div style={{ borderTop: "1px solid var(--line)", paddingTop: "0.65rem", display: "grid", gap: "0.25rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between" }} className="small muted">
                <span>Subtotal</span>
                <span className="tabular">{inr(cart.pricing.subtotalPaise)}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }} className="small muted">
                <span>Delivery &amp; tax</span>
                <span className="tabular">{inr(cart.pricing.deliveryFeePaise + cart.pricing.taxPaise)}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", marginTop: "0.2rem" }}>
                <strong>Total</strong>
                <strong className="tabular">{inr(cart.pricing.totalPaise)}</strong>
              </div>
              {cart.budget?.effectiveBudgetPaise !== null && cart.budget?.effectiveBudgetPaise !== undefined ? (
                <p className="xs muted" style={{ marginTop: "0.2rem" }}>
                  Budget {inr(cart.budget.effectiveBudgetPaise)} ·{" "}
                  <strong style={{ color: "var(--safe)" }}>
                    {inr(Math.max(0, cart.budget.remainingBudgetPaise ?? 0))} left
                  </strong>
                </p>
              ) : null}
            </div>

            <Link href="/cart" className="btn btn-full">
              Review &amp; checkout
            </Link>
          </>
        ) : (
          <div style={{ textAlign: "center", padding: "1.25rem 0.5rem", display: "grid", gap: "0.5rem" }}>
            <p className="small muted">Your cart is empty.</p>
            <Link href="/restaurants" className="btn btn-secondary btn-sm">
              Browse menus
            </Link>
          </div>
        )}
      </div>
    );
  }

  function renderHistoryList() {
    return (
      <div style={{ display: "grid", gap: "0.7rem" }}>
        <button type="button" className="btn-full" onClick={() => void newConversation()}>
          <PlusIcon size={16} /> New chat
        </button>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.4rem" }}>
          <span className="xs muted" style={{ fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em" }}>
            History
          </span>
          <span className="xs muted tabular">{conversations.length}</span>
        </div>
        {conversations.length === 0 ? (
          <p className="xs muted">No conversations yet.</p>
        ) : (
          <ul className="clean conv-list">
            {conversations.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className="conv-item"
                  onClick={() => void openConversation(c.id)}
                  aria-current={c.id === activeId ? "true" : undefined}
                >
                  {c.title}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  if (authNeeded) {
    return (
      <div className="empty-state" style={{ maxWidth: "34rem", margin: "2.5rem auto" }}>
        <span className="empty-icon" style={{ background: "var(--accent-soft)", color: "var(--accent-hover)" }}>
          <SparklesIcon size={24} />
        </span>
        <h1>Sign in to chat with Genie</h1>
        <p className="muted small">
          Genie reads your saved diet, allergen exclusions, city, and budget to keep every recommendation safe.
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", justifyContent: "center" }}>
          <Link href="/login" className="btn">Log in</Link>
          <Link href="/register" className="btn btn-secondary">Create account</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="genie-page-wrap" style={{ paddingBottom: cartItemCount > 0 ? "5.25rem" : 0 }}>
      {/* Active Safety Profile Strip (Phase 01 Defect #8 fix) */}
      <div className="genie-profile-strip" role="region" aria-label="Active safety rules">
        <div className="genie-profile-pills">
          <ShieldCheckIcon size={15} />
          <span>Active rules:</span>
          {profile?.diet ? (
            <span className="profile-pill">{DIET_LABELS[profile.diet] ?? profile.diet}</span>
          ) : (
            <span className="profile-pill">Profile diet</span>
          )}
          {profile?.allergens?.length ? (
            <span className="profile-pill profile-pill-warn">No {profile.allergens.join(", ")}</span>
          ) : null}
          {profile?.defaultBudgetPaise ? (
            <span className="profile-pill tabular">
              ₹{Math.round(profile.defaultBudgetPaise / 100).toLocaleString("en-IN")} ceiling
            </span>
          ) : null}
          {profile?.city ? <span className="profile-pill">{profile.city}</span> : null}
        </div>
        <Link href="/profile" className="xs" style={{ fontWeight: 700 }}>
          Edit profile →
        </Link>
      </div>

      {/* Mobile / Tablet compact action bar (no duplicate READY badge) */}
      <div className="genie-mobile-bar">
        <button
          type="button"
          className="btn-secondary btn-sm mobile-history-btn"
          onClick={() => setHistoryOpen(true)}
          aria-expanded={historyOpen}
          aria-controls="genie-history-drawer"
        >
          <MenuIcon size={16} /> Chats ({conversations.length})
        </button>
        <button
          type="button"
          className="btn-secondary btn-sm mobile-cart-trigger"
          onClick={() => setCartSheetOpen(true)}
          aria-expanded={cartSheetOpen}
          aria-controls="genie-cart-sheet"
        >
          <BagIcon size={16} /> Draft cart {cartItemCount > 0 ? `(${cartItemCount})` : ""}
        </button>
      </div>

      <div className="genie-shell">
        {/* Desktop Sidebar */}
        <aside className="genie-sidebar card" aria-label="Conversations" style={{ padding: "1rem" }}>
          {renderHistoryList()}
        </aside>

        {/* Main Chat Workspace */}
        <section className="genie-main-card" aria-label="Genie conversation">
          <div style={{ display: "grid", gap: "0.3rem" }}>
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
              <h1 style={{ fontSize: "clamp(1.45rem, 2.8vw, 1.95rem)", display: "inline-flex", alignItems: "center", gap: "0.45rem" }}>
                <SparklesIcon size={21} style={{ color: "var(--brand)" }} /> Genie
              </h1>
              {/* Single authoritative workspace state badge (Phase 01 Defect #1 fix) */}
              <span className={badge.cls} role="status" aria-live="polite">
                <ShieldCheckIcon size={13} /> {badge.label}
              </span>
            </div>
            <p className="muted small">
              Tell me what you feel like eating. I check menus, prices, and allergies before you confirm.
            </p>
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
              <div className="alert-body">
                {notice}{" "}
                {checkoutState === "ORDER_PLACED" ? (
                  <Link href="/orders" style={{ fontWeight: 700, color: "inherit" }}>View orders →</Link>
                ) : null}
              </div>
            </div>
          ) : null}

          <div
            ref={scrollAreaRef}
            onScroll={onScrollMessages}
            className="genie-messages"
            role="log"
            aria-live="polite"
            aria-label="Conversation messages"
          >
            {messages.length === 0 ? (
              <div style={{ display: "grid", gap: "0.85rem", padding: "1.25rem 0.25rem" }}>
                <p className="muted">
                  Ask in English or Hinglish. I&apos;ll search real dishes, explain safety checks, and wait for your confirmation before placing any order.
                </p>
                <div className="chip-row" aria-label="Suggested requests">
                  {QUICK_PROMPTS.map((q) => (
                    <button key={q} type="button" className="chip" onClick={() => void send(q)}>
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {messages.map((m, i) => (
              <div key={i} className={`msg ${m.role === "user" ? "msg-user" : "msg-assistant"}`}>
                <span className="msg-role">{m.role === "user" ? "You" : "Genie"}</span>
                <div className="msg-body">{m.content}</div>
              </div>
            ))}

            {busy && (messages.length === 0 || messages[messages.length - 1]?.role === "user") ? (
              <div className="msg msg-assistant" style={{ display: "inline-flex", alignItems: "center", gap: "0.5rem" }}>
                <span className="pulse-dot" /> Thinking &amp; checking available options…
              </div>
            ) : null}
          </div>

          {/* Live MCP Tool Activity */}
          {trace.length > 0 ? (
            <details className="tool-activity">
              <summary>
                <ShieldCheckIcon size={15} style={{ color: "var(--accent)" }} />
                <span>
                  {trace.some((t) => !t.ok)
                    ? "Tool activity (with issues)"
                    : TOOL_LABELS[trace[trace.length - 1]?.tool ?? ""] ?? "MCP tool activity"}
                </span>
                <span className="badge badge-neutral" style={{ marginLeft: "auto" }}>
                  {trace.length} {trace.length === 1 ? "call" : "calls"}
                </span>
              </summary>
              <ul className="clean tool-activity-list">
                {trace.map((t, i) => (
                  <li key={i} className="tool-activity-row">
                    <span>
                      <strong style={{ color: t.ok ? "var(--safe)" : "var(--danger)" }}>
                        {t.ok ? "✓" : "✕"}
                      </strong>{" "}
                      <span className="mono">{t.tool}</span>
                      {t.errorCode ? <span className="xs muted"> ({t.errorCode})</span> : null}
                    </span>
                    {t.durationMs !== undefined ? (
                      <span className="xs muted tabular">{t.durationMs} ms</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}

          {/* Structured Recommendation Cards */}
          {cards.length > 0 ? (
            <section aria-label="Recommended dishes" style={{ display: "grid", gap: "0.7rem" }}>
              <h2 style={{ fontSize: "1.15rem" }}>Compatible dishes</h2>
              <div className="rec-grid">
                {cards.map((card) => (
                  <article key={card.id} className="rec-card">
                    <div className="rec-card-top">
                      <div className="rec-card-head">
                        <h3 style={{ fontSize: "0.98rem", overflowWrap: "anywhere" }}>{card.name}</h3>
                        <strong className="tabular" style={{ flexShrink: 0 }}>{inr(card.pricePaise)}</strong>
                      </div>
                      <p className="xs muted" style={{ overflowWrap: "anywhere" }}>
                        {card.restaurantName}
                      </p>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem", alignItems: "center", marginTop: "0.2rem" }}>
                        {card.vegType ? <DietBadge vegType={card.vegType} jainFriendly={card.jainFriendly} /> : null}
                        {card.spiceLevel !== undefined ? (
                          <span className="badge badge-neutral">
                            <FlameIcon size={11} /> Spice {card.spiceLevel}/5
                          </span>
                        ) : null}
                        {card.allergyInfoUnknown ? (
                          <span className="badge badge-warn">Allergens unknown</span>
                        ) : card.allergens?.length ? (
                          <span className="badge badge-warn">{card.allergens.join(", ")}</span>
                        ) : (
                          <span className="badge badge-safe">No listed allergens</span>
                        )}
                      </div>
                    </div>
                    <div className="rec-card-actions">
                      <button type="button" className="btn-sm" onClick={() => void addCard(card)}>
                        <PlusIcon size={14} /> Add
                      </button>
                      <Link href={`/restaurants/${card.restaurantId}`} className="btn btn-secondary btn-sm">
                        Menu
                      </Link>
                      <button
                        type="button"
                        className="btn-ghost btn-sm"
                        onClick={() => void send(`Show me something similar to ${card.name}`)}
                      >
                        Similar
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          ) : null}

          {/* Order Preview & Explicit Confirmation */}
          {preview ? (
            <section
              className="card"
              aria-label="Order preview"
              style={{ borderColor: "var(--accent-soft-border)", background: "var(--accent-soft)", display: "grid", gap: "0.9rem" }}
            >
              <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                <h2 style={{ fontSize: "1.25rem" }}>Order preview</h2>
                {preview.expiresAt ? (
                  <span className="badge badge-warn">
                    <ClockIcon size={12} /> Expires {new Date(preview.expiresAt).toLocaleTimeString("en-IN")}
                  </span>
                ) : null}
              </div>

              <ul className="clean" style={{ display: "grid", gap: "0.35rem" }}>
                {preview.items?.map((item) => (
                  <li key={item.dishId} style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }} className="small">
                    <span>{item.name} × {item.quantity}</span>
                    <strong className="tabular">{inr(item.lineTotalPaise)}</strong>
                  </li>
                ))}
              </ul>

              <ConstraintProof title="Why this fits" rows={previewProofRows} />

              <div style={{ display: "flex", flexWrap: "wrap", gap: "0.6rem", alignItems: "center" }}>
                {awaiting ? (
                  hvPending ? (
                    <button type="button" className="btn-lg" disabled={busy} onClick={() => void confirm()}>
                      Confirm high-value order ({inr(preview.pricing.totalPaise)})
                    </button>
                  ) : (
                    <button type="button" className="btn-lg" disabled={busy} onClick={() => void confirm()}>
                      Confirm &amp; place order ({inr(preview.pricing.totalPaise)})
                    </button>
                  )
                ) : (
                  <p className="small muted">Ask Genie to preview the order to enable confirmation here (e.g. &ldquo;order it&rdquo;).</p>
                )}
              </div>
            </section>
          ) : null}

          {/* Unclipped Wrapping Composer (Phase 01 Defect #2 fix) */}
          <form
            className="composer-box"
            onSubmit={(e) => {
              e.preventDefault();
              void send(input);
            }}
          >
            <div className="composer-input-row">
              <label htmlFor="genie-input" className="sr-only">
                Message Genie
              </label>
              <textarea
                id="genie-input"
                className="composer-textarea"
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void send(input);
                  }
                }}
                placeholder="Ask to swap a dish, change quantity, or add a rule…"
              />
              {busy ? (
                <button type="button" className="btn-secondary" onClick={() => abortRef.current?.abort()}>
                  Stop
                </button>
              ) : (
                <button type="submit" className="btn-mango" disabled={!input.trim()} aria-label="Send message">
                  <SendIcon size={16} /> Send
                </button>
              )}
            </div>

            <div className="composer-toolbar">
              <div className="composer-tools">
                {voiceState === "idle" ? (
                  <button type="button" className="btn-ghost btn-sm" onClick={startVoice} aria-label="Start voice input">
                    <MicIcon size={15} /> Voice
                  </button>
                ) : (
                  <>
                    <span className="badge badge-danger" role="status" aria-live="polite">
                      <span className="pulse-dot danger" /> Recording
                    </span>
                    <button type="button" className="btn-secondary btn-sm" onClick={stopVoice}>Stop</button>
                    <button type="button" className="btn-ghost btn-sm" onClick={cancelVoice}>Cancel</button>
                  </>
                )}

                <label className="checkbox-row xs" style={{ minHeight: 34, padding: "0 0.4rem" }}>
                  <input
                    type="checkbox"
                    checked={speakReplies}
                    onChange={(e) => {
                      setSpeakReplies(e.target.checked);
                      if (!e.target.checked) stopSpeaking();
                    }}
                  />
                  <VolumeIcon size={14} /> Speak
                </label>
              </div>
              <span className="xs muted">Enter to send</span>
            </div>
            {voiceNotice ? <p className="xs muted" role="status">{voiceNotice}</p> : null}
          </form>
        </section>

        {/* Desktop Live Cart */}
        <aside className="genie-cart-desktop card" aria-label="Live cart" style={{ padding: "1.1rem" }}>
          {renderCartContents()}
        </aside>
      </div>

      {/* Mobile Conversation Drawer */}
      <PortalOverlay
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        ariaLabel="Conversation history"
        backdropClassName="drawer-backdrop"
        panelClassName="drawer-panel"
        panelId="genie-history-drawer"
        closeAtMedia="(min-width: 1160px)"
        initialFocusRef={historyCloseRef}
      >
        <div className="drawer-header">
          <h2 style={{ fontSize: "1.15rem", display: "inline-flex", alignItems: "center", gap: "0.4rem" }}>
            <MessageSquareIcon size={18} /> Conversations
          </h2>
          <button
            ref={historyCloseRef}
            type="button"
            className="btn-ghost btn-icon"
            aria-label="Close conversations"
            onClick={() => setHistoryOpen(false)}
          >
            <XIcon size={20} />
          </button>
        </div>
        {renderHistoryList()}
      </PortalOverlay>

      {/* Mobile Cart Bottom Sheet */}
      <PortalOverlay
        open={cartSheetOpen}
        onClose={() => setCartSheetOpen(false)}
        ariaLabel="Live cart"
        backdropClassName="sheet-backdrop"
        panelClassName="sheet-panel"
        panelId="genie-cart-sheet"
        closeAtMedia="(min-width: 900px)"
        initialFocusRef={cartCloseRef}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button
            ref={cartCloseRef}
            type="button"
            className="btn-ghost btn-icon"
            aria-label="Close cart"
            onClick={() => setCartSheetOpen(false)}
          >
            <XIcon size={20} />
          </button>
        </div>
        {renderCartContents()}
      </PortalOverlay>

      {/* Sticky Reachable Cart Bar (Mobile / Tablet, sits cleanly above MobileTabBar) */}
      {cart && cartItemCount > 0 ? (
        <div className="genie-sticky-cart-cta" role="region" aria-label="Cart summary">
          <div>
            <div className="small" style={{ fontWeight: 700 }}>
              {cartItemCount} {cartItemCount === 1 ? "item" : "items"} · <span className="tabular">{inr(cart.pricing.totalPaise)}</span>
            </div>
            {cart.restaurant ? <div className="xs" style={{ color: "var(--ink-inverse-muted)" }}>{cart.restaurant.name}</div> : null}
          </div>
          <button type="button" className="btn-mango btn-sm" onClick={() => setCartSheetOpen(true)}>
            Review →
          </button>
        </div>
      ) : null}
    </div>
  );
}

export default function GeniePage() {
  return (
    <Suspense
      fallback={
        <div style={{ display: "grid", gap: "1rem" }}>
          <div className="skeleton" style={{ height: 48, width: "40%" }} />
          <div className="skeleton" style={{ height: 360 }} />
        </div>
      }
    >
      <GenieWorkspace />
    </Suspense>
  );
}
