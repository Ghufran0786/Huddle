/** OpenAI-compatible (custom model) streaming completion provider. */

import { fetchWithRetry } from "../lib/fetch-retry";
import { encoder } from "../lib/http";
import { createDashStripper } from "../lib/humanize";
import { CACHE_BREAK } from "../lib/prompt";
import type { ModelParams, ThinkingBudget } from "../config-cache";
import { SSE_BUFFER_MAX, type WireMessage } from "./completion-types";

// OpenRouter `reasoning.effort` per admin thinking budget. "off" asks for no
// reasoning; models where reasoning is mandatory reject that, so they are
// remembered per isolate and sent "minimal" instead. The seeded ids are known
// to reject "none", which saves a failed round-trip on a fresh isolate.
const REASONING_EFFORT: Record<ThinkingBudget, string> = {
  off: "none",
  low: "low",
  medium: "medium",
  high: "high",
};
const mandatoryReasoningModels = new Set<string>([
  "anthropic/claude-sonnet-5.5",
  "anthropic/claude-opus-5.5",
  "openai/gpt-6.2-sol",
]);

// Only these providers honour explicit `cache_control` breakpoints through
// OpenRouter; OpenAI-family models cache long prefixes automatically.
function supportsCacheControl(modelName: string): boolean {
  return /^(anthropic|google)\//.test(modelName);
}

// Open-weight models are served by many third-party hosts on OpenRouter.
// Prefer the fastest host, skip 4-bit quantized deployments (noticeably less
// accurate), and skip hosts that retain prompts, which carry the resume.
const OPEN_WEIGHT_MODEL = /^(deepseek|qwen|meta-llama|mistralai|moonshotai|z-ai|minimax)\//;
const OPEN_WEIGHT_PROVIDER_PREFS = {
  sort: "latency",
  quantizations: ["fp8", "fp16", "bf16", "fp32", "unknown"],
  data_collection: "deny",
};

function splitCacheSegments(text: string): string[] {
  return text.split(CACHE_BREAK).filter((s) => s.length > 0);
}

export async function streamOpenAICompatibleCompletion(
  messages: WireMessage[],
  modelName: string,
  apiKey: string,
  baseUrl: string,
  writer: WritableStreamDefaultWriter<Uint8Array>,
  params: ModelParams,
) {
  if (!apiKey || !baseUrl) {
    throw new Error(
      "Missing custom model API key or base URL — configure in Admin Dashboard Settings",
    );
  }
  if (messages.length === 0) {
    throw new Error("streamOpenAICompatibleCompletion: messages[] is empty");
  }

  const endpoint = baseUrl.replace(/\/+$/, "") + "/chat/completions";

  // Map wire-format messages → OpenAI `messages` array. A message with
  // images uses the multimodal `content` array form ({type: "text"|
  // "image_url"}); a text-only message uses a plain string. Some
  // OpenAI-compatible providers (e.g. older self-hosted servers) reject
  // image_url on `assistant` messages, so we attach images only on user
  // turns — assistant text comes through verbatim.
  // Prompts mark their stable prefix (instructions, knowledge base, resume/JD)
  // with CACHE_BREAK. Each segment before the last becomes a cache
  // breakpoint so the provider skips re-reading it on the next question.
  const useCacheControl = supportsCacheControl(modelName);
  const apiMessages = messages.map((m) => {
    const segments = splitCacheSegments(m.text);
    const imageParts = m.role === "user"
      ? m.images.map(
          (image) =>
            ({
              type: "image_url",
              image_url: {
                url: `data:${image.mimeType};base64,${image.base64}`,
              },
            }) as Record<string, unknown>,
        )
      : [];
    if (useCacheControl && segments.length > 1) {
      return {
        role: m.role,
        content: [
          ...segments.map((text, i) =>
            i < segments.length - 1
              ? { type: "text", text, cache_control: { type: "ephemeral" } }
              : { type: "text", text },
          ),
          ...imageParts,
        ],
      };
    }
    const text = segments.join("");
    if (imageParts.length > 0) {
      return {
        role: m.role,
        content: [{ type: "text", text } as Record<string, unknown>, ...imageParts],
      };
    }
    return { role: m.role, content: text };
  });

  // `reasoning` is an OpenRouter extension; plain OpenAI-compatible servers
  // may reject unknown fields, so it is only sent to OpenRouter.
  const isOpenRouter = /^https:\/\/openrouter\.ai\//i.test(endpoint);
  const providerPrefs =
    isOpenRouter && OPEN_WEIGHT_MODEL.test(modelName)
      ? { provider: OPEN_WEIGHT_PROVIDER_PREFS }
      : {};
  // OpenAI priority processing: faster time-to-first-token and token rate
  // for live answers, billed at a higher per-token rate.
  const serviceTier =
    isOpenRouter && modelName.startsWith("openai/")
      ? { service_tier: "priority" }
      : {};
  const buildBody = (effort: string) =>
    JSON.stringify({
      model: modelName,
      stream: true,
      max_tokens: params.maxOutputTokens,
      temperature: params.temperature,
      top_p: params.topP,
      // exclude: the model may think, but reasoning text must never be
      // streamed onto the candidate's screen.
      ...(isOpenRouter ? { reasoning: { effort, exclude: true } } : {}),
      ...providerPrefs,
      ...serviceTier,
      messages: apiMessages,
    });

  const requestedEffort = REASONING_EFFORT[params.thinkingBudget];
  const firstEffort =
    requestedEffort === "none" && mandatoryReasoningModels.has(modelName)
      ? "minimal"
      : requestedEffort;

  const send = (effort: string) =>
    fetchWithRetry(
      endpoint,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: buildBody(effort),
      },
      // streaming: true ensures the 10s timeout only covers connect +
      // time-to-first-byte; the body read can take as long as the
      // completion needs. Without this, completions that take >10s
      // are aborted mid-stream with an AbortError that surfaces as
      // "Something went wrong. Please try again." in the UI.
      { retries: 2, baseMs: 250, timeoutMs: 10_000, streaming: true },
    );

  try {
    let response = await send(firstEffort);
    if (isOpenRouter && response.status === 400 && firstEffort === "none") {
      const body = await response.text().catch(() => "");
      if (/reasoning is mandatory/i.test(body)) {
        mandatoryReasoningModels.add(modelName);
        response = await send("minimal");
      } else {
        response = new Response(body, {
          status: 400,
          statusText: response.statusText,
        });
      }
    }

    if (!response.ok) {
      let errorBody = "Could not read error body";
      try {
        errorBody = await response.text();
      } catch {
        /* ignore */
      }
      // Trim body so we don't write back 100KB HTML error pages over SSE.
      const trimmed = errorBody.slice(0, 800);
      throw new Error(
        `Custom model API error ${response.status} ${response.statusText} from ${endpoint}: ${trimmed}`,
      );
    }

    if (!response.body) throw new Error("Response body is null");

    const reader = response.body
      .pipeThrough(new TextDecoderStream())
      .getReader();
    let buffer = "";
    const dashes = createDashStripper();

    // Backstop against the model narrating the question instead of
    // answering it (e.g. "The speaker is asking about circuit breakers.").
    // We hold back the first part of the output, strip a single leading
    // meta-narration sentence if present, then release the rest normally.
    // Streaming stays intact — we only delay the opening tokens briefly.
    let leadHold = "";
    let leadReleased = false;
    const LEAD_HOLD_CHARS = 160;
    const META_LEAD =
      /^\s*(the\s+(speaker|text|interviewer|candidate|user|person|question)|you(?:'re| are)\s+asking|this\s+is\s+(?:a\s+)?(?:request|question)|they\s+(?:want|are\s+asking)|it\s+(?:seems|sounds|looks)\s+like)\b[^.!?]*[.!?]\s*/i;
    // Openings that could still turn into META_LEAD. Anything else is safe
    // to show once a few words are in, instead of waiting for a full sentence.
    const META_PREFIX = /^\s*(the|you|this|they|it)\b/i;
    const EARLY_RELEASE_CHARS = 16;
    const flushLead = async (): Promise<void> => {
      if (leadReleased) return;
      leadReleased = true;
      const cleaned = leadHold.replace(META_LEAD, "");
      if (cleaned) {
        await writer.write(
          encoder.encode(`data: ${JSON.stringify({ text: cleaned })}\n\n`),
        );
      }
      leadHold = "";
    };

    /** Forward one parsed JSON event from the upstream SSE stream. */
    const forwardEvent = async (payload: string): Promise<void> => {
      if (!payload || payload === "[DONE]") return;
      let parsed: {
        choices?: {
          delta?: {
            content?:
              | string
              | Array<{ type?: string; text?: string }>
              | null;
            reasoning_content?: string | null;
          };
        }[];
        error?: { message?: string } | string;
      };
      try {
        parsed = JSON.parse(payload);
      } catch {
        return;
      }
      // Some providers stream an explicit `{"error": ...}` chunk on
      // mid-stream failures (rate-limit hits, model overloaded, etc).
      // Surface it so the client doesn't silently get "[DONE]".
      if (parsed.error) {
        const msg =
          typeof parsed.error === "string"
            ? parsed.error
            : parsed.error.message || "Upstream stream error";
        throw new Error(`Custom model upstream error: ${msg}`);
      }
      const delta = parsed.choices?.[0]?.delta;
      if (!delta) return;

      // OpenAI canonical: `content` is a string. Newer multimodal /
      // tool-calling streams may emit an array of `{type, text}` parts.
      // Older "compatible" servers (LM Studio, Ollama OpenAI gateway,
      // etc.) sometimes emit `reasoning_content` alongside or instead.
      // Normalise all three into plain text we forward to the client.
      let text = "";
      if (typeof delta.content === "string") {
        text = delta.content;
      } else if (Array.isArray(delta.content)) {
        for (const part of delta.content) {
          if (part && typeof part.text === "string") text += part.text;
        }
      }
      if (typeof delta.reasoning_content === "string") {
        // Reasoning chunks are merged inline with content so users see
        // the model's thinking even if the provider sends it separately.
        text += delta.reasoning_content;
      }
      if (!text) return;
      text = dashes.push(text);
      if (!text) return;

      // Route the opening tokens through the lead-hold buffer so we can
      // strip a leading meta-narration sentence before anything is shown.
      if (!leadReleased) {
        leadHold += text;
        // Once we have enough to see the first sentence, or a sentence
        // boundary appears, decide and release.
        if (
          leadHold.length >= LEAD_HOLD_CHARS ||
          /[.!?]\s/.test(leadHold) ||
          /\n/.test(leadHold) ||
          (leadHold.trim().length >= EARLY_RELEASE_CHARS &&
            !META_PREFIX.test(leadHold))
        ) {
          await flushLead();
        }
        return;
      }

      await writer.write(
        encoder.encode(`data: ${JSON.stringify({ text })}\n\n`),
      );
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += value;
      if (buffer.length > SSE_BUFFER_MAX) {
        throw new Error(`SSE buffer exceeded ${SSE_BUFFER_MAX} bytes`);
      }
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith("data:")) continue;
        const payload = trimmed.slice(5).trim();
        await forwardEvent(payload);
      }
    }

    // Flush any trailing buffered line. Some servers (Cloudflare AI
    // Workers, Together, Groq) close the connection without a final
    // newline, which used to drop the last token of every completion.
    const tail = buffer.trim();
    if (tail.startsWith("data:")) {
      await forwardEvent(tail.slice(5).trim());
    }

    const heldTail = dashes.flush();
    if (heldTail && !leadReleased) {
      leadHold += heldTail;
    } else if (heldTail) {
      await writer.write(
        encoder.encode(`data: ${JSON.stringify({ text: heldTail })}\n\n`),
      );
    }

    // Release any still-held opening tokens (short answers that never hit
    // the flush threshold), stripping a leading meta-narration sentence.
    await flushLead();

    await writer.write(encoder.encode("data: [DONE]\n\n"));
  } catch (error: unknown) {
    const errPayload =
      error instanceof Error
        ? { error: error.message }
        : { error: String(error) };
    try {
      await writer.write(
        encoder.encode(`data: ${JSON.stringify(errPayload)}\n\n`),
      );
    } catch {
      // Stream already closed
    }
  }
}
