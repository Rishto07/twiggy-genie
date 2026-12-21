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
