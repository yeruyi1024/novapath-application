import type { CoworkContextUsage } from '../types/cowork';

export interface ChatUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number };
  prompt_cache_hit_tokens?: number;
}

const count = (value?: number) => Number.isSafeInteger(value) && value! > 0 ? value! : 0;

export function recordTurn(sessionId: string, previous: CoworkContextUsage | undefined,
  elapsed: number, first: number, usage?: ChatUsage): CoworkContextUsage {
  const stats = previous?.sessionStats;
  const tokens = previous?.tokenUsage;
  const input = count(usage?.prompt_tokens);
  const cached = Math.min(input, count(usage?.prompt_tokens_details?.cached_tokens ?? usage?.prompt_cache_hit_tokens));
  const output = count(usage?.completion_tokens);
  const decode = output ? Math.max(0, elapsed - first) : 0;
  return {
    sessionId, updatedAt: Date.now(), status: 'unknown',
    sessionStats: {
      turns: (stats?.turns ?? 0) + 1, steps: (stats?.steps ?? 0) + 1,
      llmMs: (stats?.llmMs ?? 0) + elapsed, toolMs: 0,
      ttftMs: (stats?.ttftMs ?? 0) + first, ttftSteps: (stats?.ttftSteps ?? 0) + 1,
      decodeMs: (stats?.decodeMs ?? 0) + decode,
      decodeTokens: (stats?.decodeTokens ?? 0) + (decode ? output : 0),
    },
    tokenUsage: input || output ? {
      uncachedInputTokens: (tokens?.uncachedInputTokens ?? 0) + input - cached,
      cacheReadTokens: (tokens?.cacheReadTokens ?? 0) + cached, cacheWriteTokens: 0,
      outputTokens: (tokens?.outputTokens ?? 0) + output,
    } : tokens,
  };
}
