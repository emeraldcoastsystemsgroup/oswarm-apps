/** CHANGE LOG
 * 2 | maintainer@emeraldcoastsystemsgroup.com | 1.62.7 review: researchBrief and strategyDetail take an optional byte budget and throw PortfolioError 413 answer_too_large when no form fits.
 * 1 | maintainer@emeraldcoastsystemsgroup.com | 1.62.7: describe the shipped JavaScript research views (routes/trading-portfolio-research-brief.js) for source imports and strict compilation.
 */
type Data = Record<string, any>;
/** The most a brief or one-strategy answer may weigh, measured as the kernel measures a tool answer. */
export const RESEARCH_BUDGET: number;
/** At most this many backtest runs in the brief answer, newest first. */
export const BRIEF_RUNS: number;
/** Which research answer a request asks for: no view is the full read the screens use. Throws PortfolioError 400 view_invalid for any other view. */
export function researchView(query: Data | undefined): { kind: 'full' } | { kind: 'brief' } | { kind: 'strategy'; id: unknown };
/** Bytes of {"status":200,"body":<answer>} as compact JSON, as the kernel's observation measures it. */
export function observedBytes(body: unknown): number;
/** One backtest run as a bot reads it, without embedded copies or price history. */
export function briefRun(run: Data): Data;
/** A saved strategy as a bot reads it: identity, model, preset, every saved setting; accountClass for a daily strategy, borrowing and accountRule for an older one. */
export function briefStrategy(strategy: Data, presets: Data): Data;
/** The bot-sized research answer from the full one, within the budget (RESEARCH_BUDGET by default). */
export function researchBrief(full: Data, runs: Data[], budget?: number): Data;
/** One saved strategy in full with its runs, within the budget (RESEARCH_BUDGET by default). */
export function strategyDetail(strategy: Data, runs: Data[], presets: Data, budget?: number): Data;
