/**
 * Resolves the effective admin_config (dashboard settings + env fallbacks)
 * and caches it in the shared CONFIG_KV namespace. Without this, every
 * /api/completion and /api/deepgram request pays a D1 round-trip.
 *
 * CONFIG_KV is the worker's general-purpose KV (see src/kv-keys.ts) — this
 * module owns only the `admin_config:*` keys there. The KV binding is
 * optional: callers fall back to the D1 loader when env.CONFIG_KV is
 * undefined (local dev, first deploy before namespace id is pasted in, etc.).
 */

import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb } from "./db";
import { adminConfig, userModelParams } from "./db/schema";
import { KV, KV_TTL_SECONDS } from "./kv-keys";
import adminCfg from "./config.json";

export type ThinkingBudget = "off" | "low" | "medium" | "high";

export interface ModelParams {
  maxOutputTokens: number;
  temperature: number;
  topP: number;
  thinkingBudget: ThinkingBudget;
}

const THINKING_VALUES = ["off", "low", "medium", "high"] as const;

function parseThinking(v: string | undefined): ThinkingBudget {
  return (THINKING_VALUES as readonly string[]).includes(v ?? "")
    ? (v as ThinkingBudget)
    : (adminCfg.modelParams.defaults.thinkingBudget as ThinkingBudget);
}

function parseIntInRange(v: string | undefined, min: number, max: number, dflt: number): number {
  const n = v !== undefined ? Number.parseInt(v, 10) : NaN;
  if (!Number.isFinite(n)) return dflt;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

function parseFloatInRange(v: string | undefined, min: number, max: number, dflt: number): number {
  const n = v !== undefined ? Number.parseFloat(v) : NaN;
  if (!Number.isFinite(n)) return dflt;
  return Math.min(max, Math.max(min, n));
}

export function globalModelParamsFromMap(map: Map<string, string>): ModelParams {
  const d = adminCfg.modelParams.defaults;
  const r = adminCfg.modelParams.ranges;
  return {
    maxOutputTokens: parseIntInRange(map.get("model_max_output_tokens"), r.maxOutputTokens.min, r.maxOutputTokens.max, d.maxOutputTokens),
    temperature: parseFloatInRange(map.get("model_temperature"), r.temperature.min, r.temperature.max, d.temperature),
    topP: parseFloatInRange(map.get("model_top_p"), r.topP.min, r.topP.max, d.topP),
    thinkingBudget: parseThinking(map.get("model_thinking_budget")),
  };
}

// Shape validator for anything we read back from KV. We strip secret fields
// from what we cache and require callers to re-fetch those from D1 each
// request — an attacker who compromises KV should not get keys for free.
const NonSecretConfigSchema = z.object({
  geminiModel: z.string(),
  customModelName: z.string(),
  customBaseUrl: z.string(),
  useCustom: z.boolean(),
  cfAccountId: z.string(),
  cfGatewayId: z.string(),
  modelMaxOutputTokens: z.number().int(),
  modelTemperature: z.number(),
  modelTopP: z.number(),
  modelThinkingBudget: z.enum(THINKING_VALUES),
});
type NonSecretConfig = z.infer<typeof NonSecretConfigSchema>;

export interface ResolvedConfig {
  geminiModel: string;
  geminiKey: string;
  deepgramKey: string;
  customModelName: string;
  customBaseUrl: string;
  customApiKey: string;
  useCustom: boolean;
  cfAccountId: string;
  cfGatewayId: string;
  cfApiToken: string;
  modelMaxOutputTokens: number;
  modelTemperature: number;
  modelTopP: number;
  modelThinkingBudget: ThinkingBudget;
}

export interface ConfigCacheEnv {
  DB: D1Database;
  CONFIG_KV?: KVNamespace;
  GEMINI_MODEL?: string;
  GOOGLE_GENERATIVE_AI_API_KEY?: string;
  DEEPGRAM_API_KEY?: string;
  CF_ACCOUNT_ID?: string;
  CF_GATEWAY_ID?: string;
  CF_API_TOKEN?: string;
  OPENROUTER_API_KEY?: string;
  AI_MODEL?: string;
  AI_BASE_URL?: string;
}

const DEFAULT_CF_ACCOUNT_ID = "";
const DEFAULT_CF_GATEWAY_ID = "";
const DEFAULT_AI_BASE_URL = "https://openrouter.ai/api/v1";
const DEFAULT_AI_MODEL = "openai/gpt-5.4";

/** OpenAI-compatible model from Worker secrets/vars (OPENROUTER_API_KEY,
 *  AI_MODEL, AI_BASE_URL). admin_config rows in D1 override these. */
function envCustomModel(env: ConfigCacheEnv) {
  const apiKey = env.OPENROUTER_API_KEY?.trim() || "";
  return {
    apiKey,
    model: apiKey ? env.AI_MODEL?.trim() || DEFAULT_AI_MODEL : "",
    baseUrl: apiKey ? env.AI_BASE_URL?.trim() || DEFAULT_AI_BASE_URL : "",
  };
}

/** Reads admin_config from D1. Throws on D1 failure. */
async function readD1Config(env: ConfigCacheEnv): Promise<ResolvedConfig> {
  const db = getDb(env);
  const rows = await db.select().from(adminConfig);
  const map = new Map(rows.map((r) => [r.key, r.value]));

  const envModel = envCustomModel(env);
  const customModelName = map.get("custom_model_name") || envModel.model;
  const customBaseUrl = map.get("custom_base_url") || envModel.baseUrl;
  const customApiKey = map.get("custom_api_key") || envModel.apiKey;
  const useCustom = Boolean(customModelName && customBaseUrl && customApiKey);
  const mp = globalModelParamsFromMap(map);

  return {
    geminiModel: map.get("gemini_model") || env.GEMINI_MODEL || "gemini-2.5-flash-lite",
    geminiKey: map.get("gemini_key") || env.GOOGLE_GENERATIVE_AI_API_KEY || "",
    deepgramKey: map.get("deepgram_key") || env.DEEPGRAM_API_KEY || "",
    customModelName,
    customBaseUrl,
    customApiKey,
    useCustom,
    cfAccountId: map.get("cf_account_id") || env.CF_ACCOUNT_ID || DEFAULT_CF_ACCOUNT_ID,
    cfGatewayId: map.get("cf_gateway_id") || env.CF_GATEWAY_ID || DEFAULT_CF_GATEWAY_ID,
    cfApiToken: map.get("cf_api_token") || env.CF_API_TOKEN || "",
    modelMaxOutputTokens: mp.maxOutputTokens,
    modelTemperature: mp.temperature,
    modelTopP: mp.topP,
    modelThinkingBudget: mp.thinkingBudget,
  };
}

function envFallbackConfig(env: ConfigCacheEnv): ResolvedConfig {
  const d = adminCfg.modelParams.defaults;
  const envModel = envCustomModel(env);
  return {
    geminiModel: env.GEMINI_MODEL || "gemini-2.5-flash-lite",
    geminiKey: env.GOOGLE_GENERATIVE_AI_API_KEY || "",
    deepgramKey: env.DEEPGRAM_API_KEY || "",
    customModelName: envModel.model,
    customBaseUrl: envModel.baseUrl,
    customApiKey: envModel.apiKey,
    useCustom: Boolean(envModel.model && envModel.baseUrl && envModel.apiKey),
    cfAccountId: env.CF_ACCOUNT_ID || DEFAULT_CF_ACCOUNT_ID,
    cfGatewayId: env.CF_GATEWAY_ID || DEFAULT_CF_GATEWAY_ID,
    cfApiToken: env.CF_API_TOKEN || "",
    modelMaxOutputTokens: d.maxOutputTokens,
    modelTemperature: d.temperature,
    modelTopP: d.topP,
    modelThinkingBudget: d.thinkingBudget as ThinkingBudget,
  };
}

// Per-isolate stale-while-revalidate memo of the fully resolved config.
// Every completion used to pay a KV read plus a D1 round-trip before the
// model call. Within MEMO_FRESH_MS the memo is used as-is; up to
// MEMO_STALE_MS it is used while a refresh runs in the background (when the
// caller passes ctx). Admin edits through the dashboard clear it on the
// handling isolate; elsewhere they apply from the next request after
// MEMO_FRESH_MS. Env fallbacks from a failed D1 read are never memoized.
const MEMO_FRESH_MS = 30_000;
const MEMO_STALE_MS = 15 * 60_000;
let memoConfig: { value: ResolvedConfig; loadedAt: number } | null = null;
let configRefresh: Promise<void> | null = null;

type UserParamsRow = typeof userModelParams.$inferSelect;
const USER_PARAMS_MEMO_MAX = 500;
const userParamsMemo = new Map<string, { row: UserParamsRow | null; loadedAt: number }>();

function refreshConfig(env: ConfigCacheEnv): Promise<void> {
  configRefresh ??= resolveConfig(env)
    .then((value) => {
      memoConfig = { value, loadedAt: Date.now() };
    })
    .catch((err) => {
      console.warn("[config-cache] background refresh failed:", err);
    })
    .finally(() => {
      configRefresh = null;
    });
  return configRefresh;
}

export async function getCachedConfig(
  env: ConfigCacheEnv,
  ctx?: ExecutionContext,
): Promise<ResolvedConfig> {
  const age = memoConfig ? Date.now() - memoConfig.loadedAt : Infinity;
  if (memoConfig && age < MEMO_FRESH_MS) return memoConfig.value;
  if (memoConfig && ctx && age < MEMO_STALE_MS) {
    ctx.waitUntil(refreshConfig(env));
    return memoConfig.value;
  }
  try {
    const value = await resolveConfig(env);
    memoConfig = { value, loadedAt: Date.now() };
    return value;
  } catch (err) {
    console.error("[config-cache] D1 load failed, falling back to env:", err);
    return envFallbackConfig(env);
  }
}

async function resolveConfig(env: ConfigCacheEnv): Promise<ResolvedConfig> {
  if (!env.CONFIG_KV) {
    return readD1Config(env);
  }

  const key = KV.adminConfig();
  // KV only stores the non-secret shape; secret fields are loaded from D1
  // every request. We still strictly validate what we read back — a
  // malformed / truncated JSON blob must not reach the hot path.
  let cachedNonSecret: NonSecretConfig | null = null;
  try {
    const raw = await env.CONFIG_KV.get<unknown>(key, "json");
    if (raw) {
      const parsed = NonSecretConfigSchema.safeParse(raw);
      if (parsed.success) {
        cachedNonSecret = parsed.data;
      } else {
        console.warn("[config-cache] KV blob failed schema; refreshing");
      }
    }
  } catch (err) {
    console.warn("[config-cache] KV read failed, falling back to D1:", err);
  }

  if (cachedNonSecret) {
    // We always hit D1 for the secret columns so they never live in KV.
    const fresh = await readD1Config(env);
    return {
      ...fresh,
      geminiModel: cachedNonSecret.geminiModel,
      cfAccountId: cachedNonSecret.cfAccountId,
      cfGatewayId: cachedNonSecret.cfGatewayId,
      modelMaxOutputTokens: cachedNonSecret.modelMaxOutputTokens,
      modelTemperature: cachedNonSecret.modelTemperature,
      modelTopP: cachedNonSecret.modelTopP,
      modelThinkingBudget: cachedNonSecret.modelThinkingBudget,
    };
  }

  const fresh = await readD1Config(env);
  const nonSecret: NonSecretConfig = {
    geminiModel: fresh.geminiModel,
    customModelName: fresh.customModelName,
    customBaseUrl: fresh.customBaseUrl,
    useCustom: fresh.useCustom,
    cfAccountId: fresh.cfAccountId,
    cfGatewayId: fresh.cfGatewayId,
    modelMaxOutputTokens: fresh.modelMaxOutputTokens,
    modelTemperature: fresh.modelTemperature,
    modelTopP: fresh.modelTopP,
    modelThinkingBudget: fresh.modelThinkingBudget,
  };
  try {
    await env.CONFIG_KV.put(key, JSON.stringify(nonSecret), {
      expirationTtl: KV_TTL_SECONDS.adminConfig,
    });
  } catch (err) {
    console.warn("[config-cache] KV write failed:", err);
  }
  return fresh;
}

/**
 * Wipe the cached admin_config entry. Call after any admin_config write so the
 * next request sees fresh values instead of waiting for the TTL.
 */
export async function invalidateConfigCache(env: ConfigCacheEnv): Promise<void> {
  memoConfig = null;
  userParamsMemo.clear();
  if (!env.CONFIG_KV) return;
  try {
    await env.CONFIG_KV.delete(KV.adminConfig());
  } catch (err) {
    console.warn("[config-cache] KV delete failed:", err);
  }
}

/**
 * Returns the effective model generation params for a given user, merging
 * per-user overrides (from `user_model_params`) on top of the global
 * defaults from admin_config. Any NULL column in the override row means
 * "inherit from global".
 *
 * Called on every /api/completion request, so the KV-backed
 * `getCachedConfig` is reused for the global side and only the per-user
 * row is fetched from D1.
 */
async function loadUserParamsRow(
  env: ConfigCacheEnv,
  userId: string,
): Promise<UserParamsRow | null> {
  const [row = null] = await getDb(env)
    .select()
    .from(userModelParams)
    .where(eq(userModelParams.userId, userId));
  if (userParamsMemo.size >= USER_PARAMS_MEMO_MAX) userParamsMemo.clear();
  userParamsMemo.set(userId, { row, loadedAt: Date.now() });
  return row;
}

export async function getEffectiveModelParams(
  env: ConfigCacheEnv,
  userId: string | null | undefined,
  resolved?: ResolvedConfig,
  ctx?: ExecutionContext,
): Promise<ModelParams> {
  const cfg = resolved ?? (await getCachedConfig(env));
  const globals: ModelParams = {
    maxOutputTokens: cfg.modelMaxOutputTokens,
    temperature: cfg.modelTemperature,
    topP: cfg.modelTopP,
    thinkingBudget: cfg.modelThinkingBudget,
  };
  if (!userId) return globals;

  try {
    let row: UserParamsRow | null;
    const memo = userParamsMemo.get(userId);
    const age = memo ? Date.now() - memo.loadedAt : Infinity;
    if (memo && age < MEMO_FRESH_MS) {
      row = memo.row;
    } else if (memo && ctx && age < MEMO_STALE_MS) {
      row = memo.row;
      ctx.waitUntil(loadUserParamsRow(env, userId).catch(() => undefined));
    } else {
      row = await loadUserParamsRow(env, userId);
    }
    if (!row) return globals;

    const r = adminCfg.modelParams.ranges;
    return {
      maxOutputTokens:
        row.maxOutputTokens != null
          ? Math.min(r.maxOutputTokens.max, Math.max(r.maxOutputTokens.min, Math.trunc(row.maxOutputTokens)))
          : globals.maxOutputTokens,
      temperature:
        row.temperature != null
          ? Math.min(r.temperature.max, Math.max(r.temperature.min, row.temperature))
          : globals.temperature,
      topP:
        row.topP != null
          ? Math.min(r.topP.max, Math.max(r.topP.min, row.topP))
          : globals.topP,
      thinkingBudget:
        row.thinkingBudget && (THINKING_VALUES as readonly string[]).includes(row.thinkingBudget)
          ? (row.thinkingBudget as ThinkingBudget)
          : globals.thinkingBudget,
    };
  } catch (err) {
    console.warn("[config-cache] user model params lookup failed:", err);
    return globals;
  }
}
