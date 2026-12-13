/**
 * Formats recent Ask AI exchanges into a plain-text context block that can
 * be folded into the Copilot BACKGROUND. This lets the Copilot (spoken
 * answer) mode know about code/answers the user just generated in Ask AI —
 * so when the interviewer asks a follow-up ("explain this code", "why did
 * you use X"), Copilot can answer instantly from that context.
 */

import type { ChatMessage } from "@/hooks/useAskChat";

/** How many recent turns (user + assistant) to include, at most. */
export const ASK_CONTEXT_MAX_TURNS = 16; // ~8 exchanges; covers the 5-10 requested
/** Hard cap on characters so we never blow up the Copilot prompt. */
export const ASK_CONTEXT_MAX_CHARS = 8000;

/** Truncate a single message body so one huge answer can't dominate. */
function clip(text: string, max: number): string {
  const t = text.trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max)}…`;
}

/**
 * Build the Ask AI context block. Returns an empty string when there's no
 * usable history, so callers can conditionally append it.
 */
export function buildAskContextBlock(messages: ChatMessage[]): string {
  if (!Array.isArray(messages) || messages.length === 0) return "";

  // Keep only finished, non-empty turns (skip the streaming placeholder).
  const usable = messages.filter(
    (m) => !m.pending && typeof m.text === "string" && m.text.trim().length > 0,
  );
  if (usable.length === 0) return "";

  const recent = usable.slice(-ASK_CONTEXT_MAX_TURNS);

  const lines: string[] = [];
  for (const m of recent) {
    const who = m.role === "user" ? "Interviewer/Question" : "Answer I gave";
    const hadImage =
      m.role === "user" && Array.isArray(m.images) && m.images.length > 0
        ? " [screenshot attached]"
        : "";
    lines.push(`${who}${hadImage}: ${clip(m.text, 2500)}`);
  }

  let block = lines.join("\n\n");
  if (block.length > ASK_CONTEXT_MAX_CHARS) {
    // Trim from the FRONT so the most recent exchanges survive.
    block = `…${block.slice(block.length - ASK_CONTEXT_MAX_CHARS)}`;
  }

  return `--- RECENT "ASK AI" WORK (code/solutions I just produced on screen; use this to answer follow-ups about that code — what it does, why I chose this approach, complexity, tradeoffs) ---
${block}
--- END RECENT ASK AI WORK ---`;
}
