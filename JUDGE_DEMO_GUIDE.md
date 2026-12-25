# Twiggy Genie — 90-Second Judge Demo Guide

**Live URL:** https://twiggy-web.onrender.com/  
**MCP Endpoint:** https://twiggy-api-nk06.onrender.com/mcp  
**Eval Token Endpoint:** `POST https://twiggy-api-nk06.onrender.com/api/eval/token`

> Tip: Open `https://twiggy-api-nk06.onrender.com/api/health` ~30 seconds before presenting so Render free tier wakes up.

## 0:00 – 0:15 | Hook & Safety Profile
- Open `https://twiggy-web.onrender.com/`. Point out the **Constraint Proof** example (explicitly labeled illustrative) and warm editorial food-concierge UI.
- Log in (or register any fresh email) and show `/profile`: Vegetarian diet + **Peanut** allergen exclusion + ₹500 budget ceiling. Emphasize these are enforced deterministically by backend code, not prompts.

## 0:15 – 0:45 | Live Natural-Language Ordering (Genie)
- Open `/genie` and send: `Something spicy vegetarian under ₹300, moongfali nahi.`
- Expand **Tool Activity** to show real MCP calls (`search_restaurants`, `add_to_cart`, `preview_order`).
- Highlight the structured **Recommendation Cards** with `DietBadge`, spice level, and allergen metadata (unknown allergen metadata is flagged, never assumed safe).

## 0:45 – 1:10 | Explicit Confirmation & Live Tracking
- Review the **Order Preview** panel showing **Constraint Proof**, itemized pricing, ETA, and 5-minute expiry.
- Click **Confirm & place order** (remind judges: the LLM never receives the confirmation secret and cannot call `place_order`).
- Watch `/orders/<id>` show the 5-stage simulated lifecycle stepper (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`) with live SSE updates.

## 1:10 – 1:30 | MCP Interoperability
```bash
TOKEN=$(curl -s -X POST https://twiggy-api-nk06.onrender.com/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanuts"],"city":"Pune","budget":500}' | node -e "process.stdin.on('data',d=>console.log(JSON.parse(d).token))")

npx @modelcontextprotocol/inspector --cli https://twiggy-api-nk06.onrender.com/mcp \
  --transport http --method tools/list --header "Authorization: Bearer $TOKEN"
```
All 8 exact required tools appear: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
