# Demo script (5 minutes)

Reproducible walkthrough for judges. `API=http://127.0.0.1:4000`, `WEB=http://127.0.0.1:3000` locally
(or the deployed URLs once available).

## 1. MCP in 60 seconds (the core contract)
```bash
TOKEN=$(curl -s -X POST $API/api/eval/token -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanuts"],"city":"Pune","budget":500}' | jq -r .token)
npx @modelcontextprotocol/inspector --cli $API/mcp --transport http --method tools/list \
  --header "Authorization: Bearer $TOKEN"   # 8 tools: search_restaurants … cancel_order
```
Then in Inspector CLI: `search_restaurants` (`city=Pune max_price=300`) → `get_menu` (`restaurant_id=R001`)
→ `add_to_cart` (`dish_id=D0001`) → `preview_order` → `place_order` (`confirmation_id=<from preview>`) →
`track_order` (`order_id=<from place>`).

## 2. Safety in one call each
- Vegetarian user, non-veg dish: `add_to_cart dish_id=D0002` → `DIET_RESTRICTION`.
- Peanut-allergic user, peanut dish `D0005` → `ALLERGEN_RESTRICTION`.
- `place_order` with a made-up confirmation → `INVALID_CONFIRMATION`.
- Reusing a placed confirmation → `CONFIRMATION_CONSUMED`.

## 3. Browser
1. `$WEB/register` → account → auto-opens Genie.
2. Profile: set city, diet, allergens, budget, address.
3. Genie: "Something spicy vegetarian under ₹300." → streamed reply, tool trace, recommendations.
4. Add a dish, "make it two", "order it" → preview card → **Confirm order**.
5. Orders → track: status stream updates live (simulated); try cancelling before PREPARING.
6. Hinglish: "₹300 ke andar kuch spicy veg order karo", "moongfali nahi honi chahiye", "do kar do",
   "haan, order confirm karo".
7. Cart page, external MCP mutation, then back to Genie: the stale preview is invalidated visibly.

## 4. What is simulated
Delivery status and the payment step. No driver GPS, no payment collection, no invented fees.

## Test login
No shared demo account ships by default (no seeded credentials, no private data). Register a fresh
account, or mint an evaluation token with `POST /api/eval/token` (works for API/MCP immediately, no login).
