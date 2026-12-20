
/**
 * @module finance-day
 */
import { Router } from 'express';
import type { AppContext } from '@/app/composition/app-context';
import { HOME_BOOK, listAccounts, listMonths, readBook, saveTransaction, type LedgerDb, type LedgerTransaction } from './finance-ledger-store';
import { billLists, listBills, listEvents, eventMonths, proposeBills, syncBills } from './finance-bills';
import { goalsWithProgress } from './finance-goals';
import { carryPlan, closeStreak, linkedItems, listCloses, listLines, readMonth } from './finance-month';
import { DAY_MONTHS, buildDay, detectUnusual, findRepeating, forward, recentMonths, withMarks } from './finance-day-model';
import { bookOf, dayOf, route } from './finance-day-kit';
import { figure, monthOf } from './finance-ledger-store';

/** The floor the person planned for this month (the least they want left in cash), as a planned figure. */
async function floorOf(db: LedgerDb, sub: string, bookId: string, month: string) {
  const line = (await listLines(db, sub, bookId, month)).find((l) => l.line === 'floor');
  if (!line || line.plannedCents === null) return null;
  return forward(figure(line.plannedCents, line.currency, line.sourceLabel || 'Your plan', line.source, line.setOn, line.posture), 'planned');
}

/**
 * @description Read everything the day needs and answer it. Only reads.
 * @param db - The pool.
 * @param sub - The caller.
 * @param bookId - The set of records.
 * @param today - YYYY-MM-DD.
 * @returns The answer of GET /api/finance/day.
 */
export async function readDay(db: LedgerDb, sub: string, bookId: string, today: string): Promise<Record<string, unknown>> {
  const book = await readBook(db, sub, bookId);
  const accounts = await listAccounts(db, sub, bookId);
  const transactions = await listMonths(db, sub, bookId, recentMonths(today, DAY_MONTHS));
  const bills = billLists(await listBills(db, sub, bookId), await listEvents(db, sub, bookId, eventMonths(today)), today);
  const closes = await listCloses(db, sub, bookId);
  return buildDay({
    bookId, today, currency: book?.currency || accounts[0]?.currency || 'USD', accounts, linked: await linkedItems(db, sub), transactions,
    bills: { proposed: bills.proposed, overdue: bills.overdue, week: bills.week, later: bills.later },
    goals: await goalsWithProgress(db, sub, bookId, today), month: await readMonth(db, sub, bookId, monthOf(today), today),
    floor: await floorOf(db, sub, bookId, monthOf(today)), closedThrough: book?.closedThrough || null, closes,
    streak: closeStreak(closes, today), bookCreatedAt: null,
  });
}

/**
 * @description After the records changed (an import applied or undone, a transaction typed or
 * changed): propose a bill for each repeating charge the person has no bill for, and mark due dates
 * paid by matching charges. Bounded by stopAt so it fits inside the request that made the change.
 * A failure here never undoes the change that was made; the next change tries again.
 * @param db - The pool.
 * @param sub - The caller.
 * @param today - YYYY-MM-DD.
 * @param stopAt - The clock time (ms) after which nothing new is started.
 * @returns How many bills were proposed, and how many due dates were found paid.
 */
export async function afterRecordsChange(db: LedgerDb, sub: string, today: string, stopAt: number): Promise<{ proposed: number; paid: number }> {
  const txns: LedgerTransaction[] = await listMonths(db, sub, HOME_BOOK, recentMonths(today, DAY_MONTHS));
  const repeating = findRepeating(txns, 'out');
  const proposed = Date.now() < stopAt ? await proposeBills(db, sub, HOME_BOOK, repeating) : 0;
  const settled = Date.now() < stopAt ? await syncBills(db, sub, HOME_BOOK, today, txns, stopAt) : { paid: 0 };
  if (Date.now() < stopAt && txns.length) {
    const marks = detectUnusual(txns, repeating);
    for (const t of txns) {
      if (Date.now() >= stopAt) break;
      const next = withMarks(t.flags, marks.get(t.txnId) || []);
      if (next.changed) await saveTransaction(db, sub, { ...t, flags: next.flags });
    }
  }
  if (Date.now() < stopAt) await carryPlan(db, sub, HOME_BOOK, monthOf(today), today).catch(() => 0);
  return { proposed, paid: settled.paid };
}

/**
 * @description The day's routes. GET / only reads.
 * @param ctx - The application context (its pool is the person's own records).
 * @returns The router mounted at /api/finance/day.
 */
export function createFinanceDayRoutes(ctx: AppContext): Router {
  const router = Router();
  const db = ctx.pool as unknown as LedgerDb;

  /** GET / — where the person stands today, from their own records. */
  router.get('/', route('day', (sub, req) => readDay(db, sub, bookOf(req), dayOf(req))));
  return router;
}
