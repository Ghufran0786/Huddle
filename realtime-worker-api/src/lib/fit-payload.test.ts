import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { clipMiddle, fitBackground, fitChatMessages } from "./fit-payload";

const askBlock = (body: string) =>
  `--- RECENT "ASK AI" WORK (code I just produced) ---\n${body}\n--- END RECENT ASK AI WORK ---`;

describe("clipMiddle", () => {
  it("leaves short text alone", () => {
    assert.equal(clipMiddle("hello", 10), "hello");
  });
  it("keeps head and tail within the cap", () => {
    const out = clipMiddle("A".repeat(500) + "B".repeat(500), 200);
    assert.equal(out.length, 200);
    assert.ok(out.startsWith("A"));
    assert.ok(out.endsWith("B"));
    assert.match(out, /trimmed to fit/);
  });
});

describe("fitBackground", () => {
  it("leaves a background under the cap unchanged", () => {
    const bg = `--- RESUME ---\nme\n\n${askBlock("Q: hi")}`;
    assert.equal(fitBackground(bg, 10_000), bg);
  });

  it("shrinks the Ask AI block first and keeps resume, JD, and the newest Ask AI work", () => {
    const head = `--- RESUME ---\n${"r".repeat(5000)}\n\n--- JOB DESCRIPTION ---\n${"j".repeat(5000)}\n\n`;
    const body = `OLDEST ${"x".repeat(20_000)} NEWEST`;
    const out = fitBackground(head + askBlock(body), 16_000);
    assert.equal(out.length, 16_000);
    assert.ok(out.startsWith(head));
    assert.ok(out.includes("NEWEST"));
    assert.ok(!out.includes("OLDEST"));
    assert.ok(out.endsWith("--- END RECENT ASK AI WORK ---"));
  });

  it("drops the Ask AI block when too little of it would survive", () => {
    const head = `--- RESUME ---\n${"r".repeat(15_000)}\n\n`;
    const out = fitBackground(head + askBlock("y".repeat(3000)), 15_500);
    assert.ok(out.length <= 15_500);
    assert.ok(!out.includes("RECENT \"ASK AI\" WORK"));
    assert.ok(out.startsWith("--- RESUME ---"));
  });

  it("clips a huge background with no Ask AI block to the cap", () => {
    const out = fitBackground("z".repeat(100_000), 64_000);
    assert.equal(out.length, 64_000);
  });
});

describe("fitChatMessages", () => {
  it("keeps the newest turns and starts on a user turn", () => {
    const msgs = Array.from({ length: 30 }, (_, i) => ({
      role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
      text: `m${i}`,
    }));
    msgs.push({ role: "user", text: "latest" });
    const out = fitChatMessages(msgs, 24, 1000);
    assert.ok(out.length <= 24);
    assert.equal(out[0].role, "user");
    assert.equal(out[out.length - 1].text, "latest");
  });

  it("clips an oversized message instead of rejecting it", () => {
    const out = fitChatMessages(
      [
        { role: "user" as const, text: "q" },
        { role: "assistant" as const, text: "a".repeat(50_000) },
        { role: "user" as const, text: "explain in detail" },
      ],
      24,
      24_000,
    );
    assert.equal(out[1].text.length, 24_000);
    assert.equal(out[2].text, "explain in detail");
  });
});
