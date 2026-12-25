type LogField = string | number | boolean | null | undefined;

/**
 * One structured JSON line per event, for request logs and usage monitoring
 * (docs/architecture.md §10: request id, provider, model, latency, tokens).
 *
 * NEVER pass message content, a learner's name, an email address or any other
 * personal data. Identifiers such as a model name or an event code are fine.
 */
export function logEvent(event: string, fields: Record<string, LogField> = {}): void {
  try {
    console.log(JSON.stringify({ ts: new Date().toISOString(), event, ...fields }));
  } catch {
    // Logging must never break a request.
  }
}
