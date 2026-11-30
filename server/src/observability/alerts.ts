// Provider failure alerts (Phase 5).
//
// Every STT / TTS / Gemini failure that exhausts its retry is
// recorded here, so the caregiver dashboard can show it —
// before Phase 5, failures only existed as log lines nobody
// watched. This is an in-memory ring buffer (max 100 events):
// it survives the process, not a restart. Persistent alerting
// (email / SMS on repeated failures) is Phase 7 deploy work, not
// this phase — a restart clearing the list is documented in the
// dashboard, not hidden.

export type AlertProvider = 'stt' | 'tts' | 'llm' | 'transfer' | 'outbound' | 'call_setup';

export interface ProviderFailure {
  provider: AlertProvider;
  callId: string;
  message: string;
  at: string;
}

const MAX_ALERTS = 100;
const failures: ProviderFailure[] = [];

export function recordFailure(provider: AlertProvider, callId: string, message: string): void {
  failures.push({ provider, callId, message, at: new Date().toISOString() });
  if (failures.length > MAX_ALERTS) failures.splice(0, failures.length - MAX_ALERTS);
}

export function getRecentAlerts(limit = 50): ProviderFailure[] {
  return [...failures].reverse().slice(0, limit);
}

/** Failure counts per provider in the last `hours` hours. */
export function getFailureCounts(hours = 24): Record<string, number> {
  const since = Date.now() - hours * 60 * 60 * 1000;
  const counts: Record<string, number> = {};
  for (const f of failures) {
    if (new Date(f.at).getTime() >= since) {
      counts[f.provider] = (counts[f.provider] ?? 0) + 1;
    }
  }
  return counts;
}

/** Test helper — clears the buffer. */
export function clearAlerts(): void {
  failures.length = 0;
}
