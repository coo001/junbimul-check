import assert from "node:assert/strict";
import { test } from "node:test";
import { POST } from "../src/app/api/analyze/route";

test("limits live analysis to five requests per IP per minute and keeps an example fallback", async (context) => {
  let now = 0;
  context.mock.method(performance, "now", () => now);
  const gemini = context.mock.method(globalThis, "fetch", async () => Response.json({
    candidates: [{ finishReason: "STOP", content: { parts: [
      { text: JSON.stringify({ title: "안내", sourceText: "", grades: [], items: [] }) },
    ] } }],
  }));
  const previous = process.env.GEMINI_API_KEY;
  const request = (ip: string, text = "학교 안내") => {
    const body = new FormData();
    body.set("text", text);
    return new Request("http://localhost/api/analyze", {
      method: "POST", body, headers: { "x-vercel-forwarded-for": ip },
    });
  };
  process.env.GEMINI_API_KEY = "local-test-key";
  try {
    assert.equal((await POST(request("192.0.2.1", ""))).status, 400);
    for (let i = 0; i < 5; i++) {
      now = i * 6000;
      assert.equal((await POST(request("192.0.2.1"))).status, 200);
    }
    const blocked = await POST(request("192.0.2.1"));
    assert.equal(blocked.status, 429);
    assert.equal(blocked.headers.get("Retry-After"), "36");
    assert.match((await blocked.json()).error, /예제로 보기/);
    assert.equal(gemini.mock.callCount(), 5);

    now = 30_000;
    assert.equal((await POST(request("192.0.2.2"))).status, 200);
    now = 60_000;
    assert.equal((await POST(request("192.0.2.1"))).status, 200);
    assert.equal((await POST(request("192.0.2.1"))).status, 429);

    delete process.env.GEMINI_API_KEY;
    const fallback = await POST(request("192.0.2.1"));
    assert.equal(fallback.status, 200);
    assert.equal((await fallback.json()).mode, "example");
    assert.equal(gemini.mock.callCount(), 7);
  } finally {
    if (previous === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previous;
  }
});
