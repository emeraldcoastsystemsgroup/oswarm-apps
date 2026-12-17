export function nativePaperFacts(ctx: unknown, sub: string, now: Date): Promise<{
  present: boolean;
  equityToday: number | null;
  equityPriorClose: number | null;
  equityRecordedToday: boolean;
  realizedNet: number | null;
  realizedTrades: number | null;
  realizedWins: number | null;
  realizedLosses: number | null;
} | null>;
