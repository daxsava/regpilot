/**
 * Structured request logs (one JSON line per request; Vercel captures stdout).
 * No personal data: never log the question text, IP address or answer text.
 */
export interface AskLogRecord {
  route: string;
  questionLength: number;
  entityType: string | null;
  retrievedChunkIds: string[];
  validationErrors: string[]; // error codes of the chosen attempt
  repairAttempts: number;
  relinkedCitations?: number;
  firstPassValid: boolean;
  finalValid: boolean;
  removedCount: number;
  status: string;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  costUSD: number;
}

export function logEvent(event: string, data: Record<string, unknown>): void {
  console.log(JSON.stringify({ event, ts: new Date().toISOString(), ...data }));
}

export function logAsk(record: AskLogRecord): void {
  logEvent("ask", { ...record, costUSD: Number(record.costUSD.toFixed(6)) });
}
