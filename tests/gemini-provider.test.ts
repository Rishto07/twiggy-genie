import { afterEach, describe, expect, it, vi } from "vitest";
import { OpenAiCompatibleProvider, sanitizeProviderErrorBody } from "../apps/api/src/genie/provider.js";

function sseStream(events: unknown[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const e of events) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(e)}\n\n`));
      }
      controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      controller.close();
    },
  });
}

describe("Gemini multi-step tool-calling compatibility", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("preserves streamed extra_content.google.thought_signature across chunks", async () => {
    const signature = "sig_test_thought_abc123XYZ==";
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        sseStream([
          {
            choices: [
              {
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      id: "call_gem_1",
                      function: { name: "search_restaurants", arguments: "{\"city\":" },
                      extra_content: { google: { thought_signature: signature } },
                    },
                  ],
                },
              },
            ],
          },
          {
            choices: [
              {
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      function: { arguments: "\"Pune\"}" },
                    },
                  ],
                },
              },
            ],
          },
        ]),
        { status: 200, headers: { "Content-Type": "text/event-stream" } },
      ),
    );

    const provider = new OpenAiCompatibleProvider(
      "gemini",
      "gemini-2.5-flash",
      "fake-key",
      "https://generativelanguage.googleapis.com/v1beta/openai",
      10000,
      0,
    );
    const result = await provider.complete({
      messages: [{ role: "user", content: "find veg food" }],
      tools: [],
      signal: new AbortController().signal,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.toolCalls).toHaveLength(1);
    expect(result.toolCalls[0]).toEqual({
      id: "call_gem_1",
      name: "search_restaurants",
      args: { city: "Pune" },
      extra_content: { google: { thought_signature: signature } },
    });
  });

  it("replays extra_content verbatim while omitting it for providers without it", async () => {
    const capturedBodies: Record<string, unknown>[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      capturedBodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
      return new Response(
        sseStream([{ choices: [{ delta: { content: "ok" } }] }]),
        { status: 200, headers: { "Content-Type": "text/event-stream" } },
      );
    });

    const provider = new OpenAiCompatibleProvider(
      "gemini",
      "gemini-2.5-flash",
      "fake-key",
      "https://generativelanguage.googleapis.com/v1beta/openai",
      10000,
      0,
    );
    const sig = "sig_replay_999";
    await provider.complete({
      messages: [
        { role: "user", content: "search" },
        {
          role: "assistant",
          content: null,
          tool_calls: [
            {
              id: "call_1",
              type: "function",
              function: { name: "search_restaurants", arguments: "{}" },
              extra_content: { google: { thought_signature: sig } },
            },
            {
              id: "call_2",
              type: "function",
              function: { name: "view_cart", arguments: "{}" },
            },
          ],
        },
      ],
      tools: [],
      signal: new AbortController().signal,
    });

    const sent = capturedBodies[0]?.messages as { tool_calls?: Record<string, unknown>[] }[];
    expect(sent[1]?.tool_calls?.[0]?.extra_content).toEqual({ google: { thought_signature: sig } });
    expect("extra_content" in (sent[1]?.tool_calls?.[1] ?? {})).toBe(false);
  });

  it("omits extra_content on Groq tool calls (backward compatible)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        sseStream([
          {
            choices: [
              {
                delta: {
                  tool_calls: [
                    { index: 0, id: "call_groq_1", function: { name: "view_cart", arguments: "{}" } },
                  ],
                },
              },
            ],
          },
        ]),
        { status: 200, headers: { "Content-Type": "text/event-stream" } },
      ),
    );

    const provider = new OpenAiCompatibleProvider(
      "groq",
      "openai/gpt-oss-20b",
      "fake-key",
      "https://api.groq.com/openai/v1",
      10000,
      0,
    );
    const res = await provider.complete({
      messages: [{ role: "user", content: "cart" }],
      tools: [],
      signal: new AbortController().signal,
    });
    expect("extra_content" in (res.toolCalls[0] ?? {})).toBe(false);
  });

  it("sanitizes provider 400 error bodies to prevent leaking keys or bearer tokens", () => {
    const clean = sanitizeProviderErrorBody(
      "Bad request: Bearer eyJhbGciOiJIUzI1NiJ9 AIzaSySecretKey12345 gsk_secret67890 api_key=mysecret",
    );
    expect(clean).not.toContain("eyJhbGciOiJIUzI1NiJ9");
    expect(clean).not.toContain("AIzaSySecretKey12345");
    expect(clean).not.toContain("gsk_secret67890");
    expect(clean).not.toContain("mysecret");
    expect(clean).toContain("[REDACTED]");
  });
});
