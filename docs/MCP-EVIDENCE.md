# MCP Inspector evidence (sanitized)

Client: MCP Inspector 2.13.0 (`--cli` mode), transport `http`, against the locally running
production build (`apps/api/dist/server.js`, real 120/3,000 dataset DB). Tokens are placeholders.

```bash
# 1) mint evaluation token (value never printed here)
TOKEN=$(curl -s -X POST http://127.0.0.1:4000/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanuts"],"city":"Pune","budget":5000}' | jq -r .token)

# 2) discover tools
npx @modelcontextprotocol/inspector --cli http://127.0.0.1:4000/mcp \
  --transport http --method tools/list --header "Authorization: Bearer $TOKEN"
# → tools: search_restaurants, get_menu, add_to_cart, view_cart, preview_order,
#          place_order, track_order, cancel_order  (each with inputSchema + outputSchema)

# 3) search (veg, peanut-allergic profile applied automatically)
npx @modelcontextprotocol/inspector --cli http://127.0.0.1:4000/mcp --transport http \
  --method tools/call --tool-name search_restaurants \
  --tool-arg city=Pune --tool-arg max_price=300 --tool-arg limit=1 \
  --header "Authorization: Bearer $TOKEN"
# → structuredContent.filters = {city:"Pune", diet:"veg", allergens:["peanut"], appliedProfileRestrictions:true}
# → pagination.total = 19, first restaurant R047 "Coastal Point 47", eta.distanceSource = "city_centroid"
```

Sequential ordering flow executed through Inspector (same token; confirmation token captured
programmatically from the preview result and never printed):

```
add_to_cart   dish_id=D0001 quantity=1   → pricing.totalPaise=34300  cart.version=2
preview_order                            → pricing.totalPaise=34300  requiresHighValueConfirmation=false
place_order   confirmation_id=<preview>  → order.status=placed       orderId=<uuid>
track_order   order_id=<uuid>            → order.status=placed       simulator=simulated  cancellable=true
add_to_cart   dish_id=D0002 (non-veg)    → Inspector: {"error":{"code":"tool_is_error",
                                            "message":"Tool 'add_to_cart' returned isError:true."}}
                                            (underlying tool text: DIET_RESTRICTION for the veg user)
```

Also verified with the official SDK TypeScript client (`TwiggyMcpClient`, `apps/api/src/mcp/client.ts`):
initialize negotiated protocol `2025-11-25`, server `twiggy-genie 0.2.0`; unauthenticated initialize
→ HTTP 401 JSON-RPC `-32001`. Claude Desktop/Cursor were not tested here and are not claimed.

---

## Re-verification — 2026-12-22 (production build + real dataset)

Setup: `node apps/api/dist/server.js` (production build) against PostgreSQL with the official
dataset (120/3,000), `/api/health` → `{status:"ok", ready:true, restaurants:120, dishes:3000}`.
Client: MCP Inspector 2.13.0 `--cli`, transport `http`.

### Critical bug found and fixed in this session

The MCP SDK validates `structuredContent` against the `tools/list` `outputSchema`
**client-side, after the server has already executed the tool**. `cartViewSchema.cart` was a
strict zod object, but the real cart carries `budgetCeilingPaise` — so **any client that called
`tools/list` first** (Genie, Inspector, Cursor, any SDK client) received

```
-32602 Structured content does not match the tool's output schema:
data/cart must NOT have additional properties …
```

on `add_to_cart` / `view_cart` — *while the cart had already been mutated*. The previous test
suite never called `listTools()` before `tools/call`, which is why 168 tests passed while the
judge-facing path was broken. Fix: `.passthrough()` on the cart object schema
(`apps/api/src/mcp/server.ts`); every MCP test now calls `listTools()` first, exactly like a
real client; `apps/api/tests/mcp.test.ts` and `mcp-hidden-sim.test.ts` would now catch this
class of bug.

### Measured results (all with `tools/list` called first — validation active)

```
tools/list → search_restaurants, get_menu, add_to_cart, view_cart,
             preview_order, place_order, track_order, cancel_order   (8/8, schema portability: 0 errors)

search_restaurants city=Pune max_price=300 limit=1
  → filters {city:Pune, diet:veg, allergens:[peanut], appliedProfileRestrictions:true}
  → pagination.total=19, restaurant R047, dish flags {suitable:true, allergens:[dairy,gluten]}

add_to_cart    D1152 ×1  → operation=add, safetyStatus=passed, pricing.totalPaise=10000
preview_order            → requiresHighValueConfirmation=false, confirmationToken captured (not printed)
place_order     <token>  → order.status=placed (36-char uuid)
track_order     <uuid>   → status=placed, simulator=simulated
cancel_order    <uuid>   → status=cancelled
replay place_order <used token> → CONFIRMATION_CONSUMED "Confirmation has already been used"

missing bearer token     → HTTP 401
unknown JSON-RPC method  → {"error":{"code":-32601,"message":"Method not found"}}
```

Automated equivalents live in `apps/api/tests/mcp.test.ts` (22 tests) and
`apps/api/tests/mcp-hidden-sim.test.ts` (18 scenarios); the listTools-first sweep over all
eight tools is asserted by the happy-path test. Claude Desktop/Cursor remain untested and are
not claimed.
