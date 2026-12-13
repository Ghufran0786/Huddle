/**
 * The live transcript accumulates the ENTIRE session's speech into one
 * growing string. Sending all of it to Copilot makes the model try to
 * answer every question ever asked (the "it answered my old question
 * again" bug). This helper returns just the most recent slice — the
 * current question the interviewer is asking — so Copilot answers only
 * that.
 */

/**
 * `transcribedText` only holds FINAL Deepgram results. When the hotkey is
 * pressed right as the interviewer stops talking, the newest phrase is often
 * still interim, so the latest complete question in the text is the
 * previous one. Append the trailing interim phrase so Copilot answers what
 * was just said.
 */
export function withPendingSpeech(
  finalText: string,
  segments: ReadonlyArray<{ text: string; isFinal?: boolean }>,
): string {
  const last = segments[segments.length - 1];
  const pending = last && !last.isFinal ? last.text.trim() : "";
  if (!pending) return finalText;
  const base = finalText.trim();
  return base ? `${base} ${pending}` : pending;
}

/** Upper bound on the whole-meeting transcript sent as Copilot context. The
 *  worker trims further, in steps that keep its prompt cache warm. */
export const TRANSCRIPT_CONTEXT_MAX_CHARS = 200_000;

/** The whole session transcript, capped, for Copilot's conversation context. */
export function transcriptContext(full: string): string {
  const text = (full ?? "").trim();
  return text.length > TRANSCRIPT_CONTEXT_MAX_CHARS
    ? text.slice(text.length - TRANSCRIPT_CONTEXT_MAX_CHARS)
    : text;
}

/** How many trailing sentences to treat as "the current question". */
export const RECENT_TRANSCRIPT_SENTENCES = 2;
/** Absolute safety cap on characters, regardless of sentence count. */
export const RECENT_TRANSCRIPT_MAX_CHARS = 600;

/**
 * Extract just the interviewer's most recent question from the full,
 * ever-growing session transcript.
 *
 * The transcript accumulates every sentence spoken during the session. If
 * we send all of it, the model re-answers old questions (exactly the bug
 * seen where a "tell me about X" question got a stale linked-list answer).
 *
 * Strategy: split into sentences and keep only the LAST few. This works
 * regardless of total transcript length (the previous char-tail approach
 * failed for short transcripts under the cap). We prefer the last sentence
 * that actually looks like a question; otherwise we fall back to the last
 * couple of sentences.
 */
export function recentTranscript(
  full: string,
  sentences: number = RECENT_TRANSCRIPT_SENTENCES,
): string {
  const text = (full ?? "").trim();
  if (!text) return "";

  // Split on sentence-ending punctuation, keeping the delimiters attached.
  const parts = text
    .split(/(?<=[.?!])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (parts.length === 0) return text;

  // If the very last sentence is a question, that's almost certainly what
  // the interviewer just asked — return it alone for a crisp prompt.
  const last = parts[parts.length - 1];
  let result: string;
  if (/\?\s*$/.test(last) && last.length >= 12) {
    result = last;
  } else {
    // Otherwise keep the last `sentences` sentences for a bit of context
    // (e.g. a multi-part question, or a statement + question).
    result = parts.slice(-Math.max(1, sentences)).join(" ");
  }

  // Hard safety cap.
  if (result.length > RECENT_TRANSCRIPT_MAX_CHARS) {
    result = result.slice(result.length - RECENT_TRANSCRIPT_MAX_CHARS).trim();
  }
  return result;
}
