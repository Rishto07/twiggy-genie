"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { apiFetch, apiStream } from "@/lib/api";
import { ConstraintProofChips, type ConstraintProof } from "@/components/constraint-proof";

interface ChatMessage { role: string; content: string }
interface ConversationSummary { id: string; title: string; checkoutState: string }
interface DishCard { id: string; name: string; pricePaise: number; restaurantId: string; restaurantName: string; vegType?: string; allergens?: string[]; spiceLevel?: number }
interface CartItem { dishId: string; name: string; quantity: number; unitPricePaise: number; lineTotalPaise: number }
interface CartView {
  cart: { version: number; budgetCeilingPaise?: number | null } | null;
  budget?: { effectiveBudgetPaise: number | null; remainingBudgetPaise: number | null; profileBudgetPaise: number | null };
  restaurant: { name: string } | null;
  eta: { etaMinutes: number } | null;
  items: CartItem[];
  pricing: { subtotalPaise: number; deliveryFeePaise: number; taxPaise: number; totalPaise: number };
  constraintProof?: ConstraintProof;
}
interface PreviewState {
  items: { dishId: string; name: string; quantity: number; unitPricePaise: number; lineTotalPaise: number }[];
  pricing: { totalPaise: number };
  eta?: { etaMinutes: number };
  constraintProof?: ConstraintProof;
  delivery?: { type?: string; city?: string; line1?: string };
  requiresHighValueConfirmation?: boolean;
  highValueConfirmed?: boolean;
  expiresAt?: string;
}
interface TraceEntry { tool: string; ok: boolean; durationMs?: number; errorCode?: string }

const inr = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN")}`;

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

export default function GeniePage() {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [trace, setTrace] = useState<TraceEntry[]>([]);
  const [cards, setCards] = useState<DishCard[]>([]);
  const [cart, setCart] = useState<CartView | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [checkoutState, setCheckoutState] = useState<string>("IDLE");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const lastAssistantRef = useRef("");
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
    // Transcript lands in the editable input; it is never submitted or ordered automatically.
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
    setVoiceNotice("Listening… speak now. Review and edit the transcript before sending.");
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
    setInput("");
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
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open conversation");
    }
  }, []);

  const loadConversations = useCallback(async () => {
    try {
      const data = await apiFetch<{ conversations: ConversationSummary[] }>("/api/conversations");
      setConversations(data.conversations);
      return data.conversations;
    } catch {
      return [];
    }
  }, []);

  useEffect(() => {
    void (async () => {
      const list = await loadConversations();
      const first = list[0];
      if (first) await openConversation(first.id);
      else await refreshCart();
    })();
  }, [loadConversations, openConversation, refreshCart]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, trace, cards]);

  async function newConversation() {
    setError(null);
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
            next[i] = { tool, ok: true, durationMs: typeof event.durationMs === "number" ? event.durationMs : undefined };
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
              found.push({ id: String(d.id), name: String(d.name), pricePaise: Number(d.pricePaise), restaurantId: String(d.restaurantId), restaurantName: String(r.name ?? ""), vegType: String(d.vegType ?? ""), allergens: d.allergens as string[], spiceLevel: Number(d.spiceLevel ?? 0) });
            }
          }
        } else {
          const restaurant = result.restaurant as { name?: string } | undefined;
          for (const d of (result.dishes as Record<string, unknown>[] | undefined) ?? []) {
            if (d.suitable === false) continue;
            found.push({ id: String(d.id), name: String(d.name), pricePaise: Number(d.pricePaise), restaurantId: String(d.restaurantId), restaurantName: String(restaurant?.name ?? ""), vegType: String(d.vegType ?? ""), allergens: d.allergens as string[], spiceLevel: Number(d.spiceLevel ?? 0) });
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
    setInput("");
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
      await apiStream(`/api/conversations/${conversationId}/messages`, { content: trimmed }, handleEvent, controller.signal);
    } catch (err) {
      if ((err as Error).name !== "AbortError") setError(err instanceof Error ? err.message : "Could not send message");
    } finally {
      setBusy(false);
      abortRef.current = null;
      await refreshCart();
    }
  }

  async function confirm() {
    if (!activeId || busy) return;
    setError(null);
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
    try {
      await apiFetch(`/api/cart/items/${dishId}`, { method: "PATCH", body: JSON.stringify({ quantity }) });
      await refreshCart();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update cart");
    }
  }

  async function addCard(card: DishCard) {
    setError(null);
    try {
      await apiFetch("/api/cart/items", { method: "POST", body: JSON.stringify({ dishId: card.id, quantity: 1 }) });
      await refreshCart();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add to cart");
    }
  }

  const hvPending = checkoutState === "AWAITING_HIGH_VALUE_CONFIRMATION";
  const awaiting = checkoutState === "AWAITING_CONFIRMATION" || hvPending;

  return (
    <div className="genie-layout">
      <aside className="genie-side" aria-label="Conversations">
        <button type="button" onClick={() => void newConversation()}>+ New conversation</button>
        <ul className="clean">
          {conversations.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className={c.id === activeId ? "" : "secondary"}
                onClick={() => void openConversation(c.id)}
                aria-current={c.id === activeId ? "true" : undefined}
              >
                {c.title}
              </button>
            </li>
          ))}
        </ul>
        <p className="muted">State: {checkoutState}</p>
      </aside>

      <section className="genie-main" aria-label="Genie conversation">
        <h1>Genie</h1>
        <p className="muted">Tell me what you&apos;re hungry for — I&apos;ll search real restaurants, mind your diet, allergies and budget, and only place an order after you confirm a preview.</p>
        {error ? <p className="error" role="alert">{error}</p> : null}

        <div className="genie-messages" role="log" aria-live="polite">
          {messages.length === 0 ? <p className="muted">Try: “Something spicy vegetarian under ₹300.”</p> : null}
          {messages.map((m, i) => (
            <div key={i} className={m.role === "user" ? "msg-user" : "msg-assistant"}>
              <p>{m.content}</p>
            </div>
          ))}
          {trace.length > 0 ? (
            <details className="tool-trace">
              <summary>Tool activity</summary>
              <ul className="clean">
                {trace.map((t, i) => (
                  <li key={i}>{t.ok ? "✓" : "✗"} {t.tool}{t.durationMs !== undefined ? ` — ${t.durationMs} ms` : ""}{t.errorCode ? ` (${t.errorCode})` : ""}</li>
                ))}
              </ul>
            </details>
          ) : null}
          <div ref={bottomRef} />
        </div>

        {cards.length > 0 ? (
          <section aria-label="Recommendations">
            <h2>Recommended for you</h2>
            <div className="grid">
              {cards.map((card) => (
                <article key={card.id} className="card">
                  <h3>{card.name}</h3>
                  <p className="muted">{card.restaurantName} · {card.vegType} · spice {card.spiceLevel}/5 · {card.allergens?.length ? `allergens: ${card.allergens.join(", ")}` : "no listed allergens"}</p>
                  <p><strong>{inr(card.pricePaise)}</strong></p>
                  <button type="button" className="secondary" onClick={() => void addCard(card)}>Add</button>{" "}
                  <Link href={`/restaurants/${card.restaurantId}`}>View menu</Link>
                </article>
              ))}
            </div>
          </section>
        ) : null}

        {preview ? (
          <section className="card" aria-label="Order preview">
            <h2>Order preview</h2>
            <ul className="clean">
              {preview.items?.map((item) => (
                <li key={item.dishId}>{item.name} × {item.quantity} — {inr(item.lineTotalPaise)}</li>
              ))}
            </ul>
            <p><strong>Total payable: {inr(preview.pricing.totalPaise)}</strong>{preview.eta ? ` · ETA about ${preview.eta.etaMinutes} min` : ""}</p>
            <ConstraintProofChips proof={preview.constraintProof} />
            <p className="muted">Safety checks passed. {preview.expiresAt ? `Preview expires ${new Date(preview.expiresAt).toLocaleTimeString("en-IN")}.` : ""}</p>
            {awaiting ? (
              hvPending ? (
                <button type="button" disabled={busy} onClick={() => void confirm()}>
                  Confirm high-value order
                </button>
              ) : (
                <button type="button" disabled={busy} onClick={() => void confirm()}>
                  Confirm order
                </button>
              )
            ) : (
              <p className="muted">Ask Genie to preview the order to confirm it here (e.g. “order it”).</p>
            )}
          </section>
        ) : null}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send(input);
          }}
        >
          <label>
            Message Genie
            <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Something spicy vegetarian under ₹300…" aria-label="Message Genie" />
          </label>
          <div>
            <button type="submit" disabled={busy}>{busy ? "Working…" : "Send"}</button>{" "}
            {busy ? (
              <button type="button" className="secondary" onClick={() => abortRef.current?.abort()}>Stop</button>
            ) : null}{" "}
            {voiceState === "idle" ? (
              <button type="button" className="secondary" onClick={startVoice} aria-label="Start voice input">🎤 Voice</button>
            ) : (
              <>
                <span role="status" aria-live="polite">● Recording</span>{" "}
                <button type="button" className="secondary" onClick={stopVoice}>Stop</button>{" "}
                <button type="button" className="secondary" onClick={cancelVoice}>Cancel</button>
              </>
            )}{" "}
            <label style={{ display: "inline-flex", gap: ".35rem", alignItems: "center" }}>
              <input type="checkbox" checked={speakReplies} onChange={(e) => { setSpeakReplies(e.target.checked); if (!e.target.checked) stopSpeaking(); }} />
              Speak replies
            </label>{" "}
            <button type="button" className="secondary" onClick={stopSpeaking} aria-label="Stop speaking">Mute</button>
          </div>
          {voiceNotice ? <p className="muted" role="status">{voiceNotice}</p> : null}
        </form>
      </section>

      <aside className="genie-cart" aria-label="Live cart">
        <h2>Cart</h2>
        {cart?.restaurant ? <p className="muted">From {cart.restaurant.name}{cart.eta ? ` · ETA ${cart.eta.etaMinutes} min` : ""}</p> : null}
        {cart && cart.items.length > 0 ? (
          <>
            <ul className="clean">
              {cart.items.map((item) => (
                <li key={item.dishId}>
                  <strong>{item.name}</strong> × {item.quantity} — {inr(item.lineTotalPaise)}
                  <div>
                    <button type="button" className="secondary" aria-label={`Decrease ${item.name}`} onClick={() => void setQty(item.dishId, item.quantity - 1)}>−</button>{" "}
                    <button type="button" className="secondary" aria-label={`Increase ${item.name}`} onClick={() => void setQty(item.dishId, item.quantity + 1)}>+</button>{" "}
                    <button type="button" className="secondary" onClick={() => void setQty(item.dishId, 0)}>Remove</button>
                  </div>
                </li>
              ))}
            </ul>
            <p>Subtotal {inr(cart.pricing.subtotalPaise)} · Delivery {inr(cart.pricing.deliveryFeePaise)} · Tax {inr(cart.pricing.taxPaise)}</p>
            <p><strong>Total {inr(cart.pricing.totalPaise)}</strong></p>
            <ConstraintProofChips proof={cart.constraintProof} />
            {cart.budget ? (
              <p className="muted">
                {cart.budget.effectiveBudgetPaise !== null
                  ? `Budget ceiling ${inr(cart.budget.effectiveBudgetPaise)} · remaining ${inr(Math.max(0, cart.budget.remainingBudgetPaise ?? 0))}`
                  : "No budget ceiling set"}
              </p>
            ) : null}
          </>
        ) : (
          <p className="muted">Cart is empty.</p>
        )}
        <button type="button" className="secondary" onClick={() => void refreshCart()}>Refresh cart</button>{" "}
        <Link href="/cart">Full cart page</Link>
      </aside>
    </div>
  );
}
