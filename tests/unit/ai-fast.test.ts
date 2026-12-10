import { describe, it, expect, vi, beforeEach } from "vitest";

type Sent = { model: string; body: { generationConfig?: { thinkingConfig?: Record<string, unknown> } } };
const sent: Sent[] = [];
const ok = (text: string) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status: 200 });

async function load(model: string, reject?: RegExp) {
  vi.resetModules();
  process.env.GEMINI_API_KEY = "test";
  process.env.GEMINI_MODEL = model;
  sent.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: { body: string }) => {
    const m = decodeURIComponent(String(url).match(/models\/([^:]+):/)![1]);
    const body = JSON.parse(init.body);
    sent.push({ model: m, body });
    if (reject && reject.test(m) && body.generationConfig?.thinkingConfig) return new Response(JSON.stringify({ error: { message: "Thinking level is not supported for this model." } }), { status: 400 });
    return ok('{"a":1}');
  }));
  return import("@/lib/ai/gemini");
}

describe("fast AI writing", () => {
  beforeEach(() => vi.unstubAllGlobals());
  it("asks 3.x Flash for low thinking and 2.5 for none", async () => {
    let g = await load("gemini-3.8-flash");
    await g.geminiJson("x", { fast: true });
    expect(sent[0].body.generationConfig?.thinkingConfig).toEqual({ thinkingLevel: "low" });
    g = await load("gemini-2.5-flash");
    await g.geminiJson("x", { fast: true });
    expect(sent[0].body.generationConfig?.thinkingConfig).toEqual({ thinkingBudget: 0 });
  });
  it("leaves lite models and normal (analysis) calls alone", async () => {
    let g = await load("gemini-3.5-flash-lite");
    await g.geminiJson("x", { fast: true });
    expect(sent[0].body.generationConfig?.thinkingConfig).toBeUndefined();
    g = await load("gemini-3.8-flash");
    await g.geminiJson("x");
    expect(sent[0].body.generationConfig?.thinkingConfig).toBeUndefined();
  });
  it("if a model rejects the thinking setting, retries the same model without it (and doesn't drop the model)", async () => {
    const g = await load("gemini-3.8-flash", /3\.8/);
    const r = await g.geminiJson<{ a: number }>("x", { fast: true });
    expect(r.model).toBe("gemini-3.8-flash");
    expect(r.data.a).toBe(1);
    expect(sent.map((s) => Boolean(s.body.generationConfig?.thinkingConfig))).toEqual([true, false]);
  });
});
