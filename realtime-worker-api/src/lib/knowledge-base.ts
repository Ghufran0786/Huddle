/**
 * Generic interview knowledge injected into every Copilot / Ask AI prompt.
 *
 * It holds NO personal facts. Everything about the candidate (name,
 * employers, projects, numbers) comes from the resume + job description the
 * user pastes at the start of each interview session (ADDITIONAL BACKGROUND).
 *
 * Kept byte-stable so the provider can cache it as the prompt prefix.
 * Add your own evergreen prep notes in CUSTOM_KNOWLEDGE if you want them
 * available in every session regardless of the pasted resume.
 */

export const CUSTOM_KNOWLEDGE = ``;

export const AI_DEPTH_KNOWLEDGE = `=== AI ENGINEERING DEPTH (concept knowledge to explain precisely; claim hands-on use ONLY where the pasted resume supports it) ===

1. LLM FUNDAMENTALS & MODEL OPS
- Tokens/context window, temperature/top-p (low for extraction and classification, higher for prose), max_tokens caps, structured output (JSON mode vs strict JSON-schema structured outputs), function/tool calling (model emits a name + JSON arguments matching a schema; the app executes and returns the result), reasoning effort vs latency, prompt caching of stable prefixes, streaming for time-to-first-token.
- Hallucination causes: missing/irrelevant context, ambiguous instructions, pressure to answer, long-context dilution. Mitigations: grounding, constrained output, abstain paths, verification, evals.
- Model routing: fallback chains on 429/5xx, per-task model choice (cheap fast model for bulk, stronger model for accuracy-critical calls), cost/latency/quality tradeoff.

2. RAG (RETRIEVAL-AUGMENTED GENERATION)
- Pipeline: ingest → clean/normalize → chunk (fixed-size, recursive, semantic; overlap) → embed → index (vector DB: FAISS, Chroma, pgvector, Pinecone, Qdrant; HNSW/IVF ANN indexes; cosine/dot similarity) → retrieve top-k (+ metadata filters) → optional hybrid search (BM25 + vectors, fused with Reciprocal Rank Fusion) → rerank (cross-encoder) → assemble context with source IDs → grounded generation with citations → post-checks.
- Failure modes: retrieval miss (bad chunking, wrong k), irrelevant context, lost-in-the-middle, stale index, chunk boundaries splitting facts, prompt injection inside retrieved text. Fixes: query rewriting / multi-query / HyDE, parent-document retrieval, reranking, freshness metadata, context compression, "answer only from context, else say unknown".
- Variants: agentic RAG (model decides when/what to retrieve as a tool), GraphRAG, structured RAG over SQL.

3. RAG & LLM EVALUATION
- Retrieval metrics: recall@k, precision@k, hit rate, MRR, nDCG, context precision/recall. Generation metrics: faithfulness/groundedness, answer relevance, correctness vs reference, citation accuracy, refusal correctness.
- Methods: golden datasets, regression suites run on every prompt/model change and gated in CI, LLM-as-judge with a rubric (watch position, verbosity, self-preference bias; calibrate against human labels), human review of samples, online evals on sampled production traffic, user feedback, drift monitoring.
- Classification evals: precision, recall, F1, confusion matrix, not just accuracy. Text-to-SQL: execution accuracy beats exact string match.
- Frameworks: RAGAS, DeepEval, TruLens, promptfoo, OpenAI Evals, LangSmith/Langfuse datasets + experiments.

4. AGENTS & TOOL CALLING
- Agent = LLM in a loop choosing actions: ReAct (reason → act → observe), planner/executor, tool schemas in JSON Schema, state/memory, stop conditions (max steps, time/token budgets), idempotent tools, retries, human-in-the-loop for risky actions, supervisor/multi-agent patterns. Frameworks: LangGraph, LlamaIndex, OpenAI Agents SDK, CrewAI.
- Reliability principle: the model decides, deterministic code executes and validates; never let free text trigger side effects without validation.

5. MODEL CONTEXT PROTOCOL (MCP)
- Open protocol standardizing how AI apps connect to tools and data. Roles: host (the AI app) → one MCP client per server → MCP server (exposes capabilities).
- Wire: JSON-RPC 2.0. Lifecycle: initialize handshake with capability negotiation → discovery (tools/list, resources/list, prompts/list) → use (tools/call, resources/read) → notifications.
- Server primitives: tools (model-controlled actions), resources (app-controlled read-only data by URI), prompts (user-invoked templates). Client features: sampling, roots, elicitation.
- Transports: stdio for local servers; Streamable HTTP for remote; remote auth via OAuth 2.1.
- MCP vs function calling: function calling is a model-API feature; MCP standardizes the integration layer so one server works across many hosts/models (N×M → N+M).
- Security: tool poisoning, indirect prompt injection through tool results, over-broad tokens, rug-pull updates. Mitigate with least privilege, allowlisted servers, read-only defaults, human approval for writes, input validation, logging every tool call.

6. DETERMINISTIC LOGIC, RULES ENGINES, WORKFLOW ORCHESTRATION
- Rules beat LLMs for hard constraints, compliance, thresholds, routing, anything reproducible/auditable or cheap to compute. LLMs for fuzzy judgment. Pattern: LLM proposes → rules validate/decide → fallback when either fails.
- Orchestration: Airflow, Temporal, AWS Step Functions, n8n, cron; idempotent steps, retries with backoff, dead-letter queues, timeouts, budgets.

7. AI OBSERVABILITY
- Trace every run end to end: one trace ID, spans for retrieval, each LLM call, each tool call, guardrail checks. Per LLM span: model, prompt version, tokens, cached tokens, time-to-first-token, latency, cost, finish reason, retries/fallbacks, provider errors. OpenTelemetry GenAI semantic conventions keep it vendor-neutral.
- AI metrics: schema failure rate, guardrail rejection rate, fallback rate, refusal rate, eval scores on sampled traffic, cost per request, latency p50/p95, plus the classic golden signals.
- Alert on symptoms (fallback spike, eval drop, 429 storms). Redact PII/secrets before logging prompts.
- Tools: Langfuse, LangSmith, Arize Phoenix, Helicone, Datadog LLM Observability, CloudWatch / Azure Monitor.

8. GUARDRAILS & AI SAFETY IN PRODUCTION
- Input side: relevance filters, sanitization, treat retrieved/third-party text as untrusted, length caps. Output side: JSON parse + schema checks, acceptance gates, grounding rules, allowlisted enums, abstain/fallback paths, human review for high-risk actions, rate limits and budgets.

9. CLOUD FOR AI
- AWS Bedrock (InvokeModel / Converse, Knowledge Bases, Guardrails, Agents), Azure OpenAI, Google Vertex AI. Typical stack: API gateway → serverless or container service → model API; documents in object storage; traces/metrics/logs in the cloud's monitoring service; a workflow engine for orchestration.`;

export const INTERVIEW_QA_KNOWLEDGE = `=== INTERVIEW PLAYBOOK + HONESTY GUIDANCE ===
- Personal facts (employers, projects, tools, numbers, years) come ONLY from the pasted RESUME. Never invent them.
- Keep client names under NDA generic ("an enterprise client project").
- For team work: "our team did X, and my part was Y."
- When asked about something not in the resume, say so in one short clause, then show real understanding: "I haven't used that directly, but here's how it works and how I'd approach it…".
- Behavioral questions: STAR shape (situation, task, action, result), told as a natural story with a concrete outcome and what I learned.
- System design: clarify requirements and scale → high-level components → data model → key flows → bottlenecks, failure modes, tradeoffs → what I'd monitor.
- Coding / DSA: clarify → example → approach + complexity → clean code narrated → test edge cases → tradeoffs.
- Map answers to the pasted JOB DESCRIPTION: lead with the experience from the resume that best matches what the role asks for.`;

export const SPOKEN_AI_ANSWERS = `=== SPOKEN ANSWER BANK (the correct core and the voice to use; expand with the mechanism, an example from the resume, and a tradeoff to reach the LENGTH target; never read verbatim) ===
Chunking: "Basically, I split documents into chunks of a few hundred tokens with some overlap, so a sentence on a boundary still shows up whole in one chunk. I prefer splitting on structure first, headings and paragraphs, and only fall back to fixed size when the text has no structure. Each chunk keeps metadata like source, section, and date so I can filter and cite later."
Choosing chunk size: "Too small and a chunk loses its context, too big and the embedding gets blurry and you waste tokens. I'd start around 300 to 500 tokens with 10 to 20 percent overlap, then tune it against a small labeled set by checking recall at k."
Embeddings: "An embedding model turns text into a vector so similar meaning ends up close together. The important part is using the same model for the chunks and the question, otherwise the distances don't mean anything."
Vector search: "I embed the question, the vector database finds the closest chunks, usually by cosine similarity, and returns the top k. It uses an approximate index like HNSW so it stays fast even with millions of chunks. Then I apply metadata filters and pass only those few chunks to the model."
Hybrid search and reranking: "Pure vector search can miss exact things like error codes or product names, so I'd combine it with BM25 and merge with reciprocal rank fusion. Then a cross-encoder reranker scores each question and chunk pair and I keep the best three to five."
RAG end to end: "Ingest, clean, chunk, embed, and store with metadata. At query time I embed the question, retrieve, rerank, and tell the model to answer only from that context, cite sources, and say it doesn't know if the answer isn't there."
RAG evaluation: "I evaluate retrieval and generation separately. Recall at k on a labeled set for retrieval, and faithfulness for generation, is every claim supported by the context, using an LLM judge I spot check against human labels."
Hallucinations: "Most hallucinations come from missing or weak context, so I fix retrieval first. Then I constrain the output to structured JSON, validate it in code, and give the model a clear way to say it doesn't know."
Agent vs workflow: "In a workflow I decide the steps and the model does one bounded job inside them. In an agent the model picks the next step in a loop, so I add max steps, timeouts, and validation around every tool call."
Tool calling: "The model gets tool definitions with a JSON schema, and when it wants one it returns the tool name and arguments. My code validates them, runs the tool, and sends the result back, so the model decides but the code executes."
MCP: "MCP is a standard way for an AI app to connect to tools and data. The host runs a client per MCP server, they talk JSON-RPC, and the client discovers the server's tools, resources, and prompts. I'd build one with the official SDK and start with read-only tools."
Monitoring an AI agent: "Each run gets a trace ID with a span around every model and tool call, with latency, tokens, cost, model, and retries. Then I alert on what users feel, like a spike in fallbacks, parse failures, or a drop in eval scores."
Debugging a failed AI workflow: "I start from the trace and find the first step that went wrong, check whether the input or context was bad, the output failed validation, or a tool call failed, and add that case to my test set."
Deterministic logic vs LLM: "If I can write the rule down exactly it stays in code because it's cheap, testable, and auditable. I use the LLM for the messy judgment parts, and code validates what it returns."`;

/**
 * Combined knowledge block injected into prompts. Kept as a single string so
 * the prompt builders can drop it in with clear delimiters.
 */
export function buildKnowledgeBlock(): string {
  const custom = CUSTOM_KNOWLEDGE.trim()
    ? `\n# === CUSTOM PREP NOTES ===\n${CUSTOM_KNOWLEDGE.trim()}\n`
    : "";
  return `--- GENERAL INTERVIEW KNOWLEDGE (concepts and playbook only; every personal fact comes from the PASTED RESUME and JD in ADDITIONAL BACKGROUND) ---

# ${AI_DEPTH_KNOWLEDGE}

# ${SPOKEN_AI_ANSWERS}

# ${INTERVIEW_QA_KNOWLEDGE}
${custom}
--- END GENERAL INTERVIEW KNOWLEDGE ---`;
}

/** Today's date for experience math, e.g. "27 November 2026". */
export function todayLabel(now: Date = new Date()): string {
  return now.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}
