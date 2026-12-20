'use strict';

const DAY_MS = 86_400_000;
const SPECIAL_CLOSURES = Object.freeze({
  2018: ['2018-12-05'], // George H.W. Bush National Day of Mourning
  2025: ['2025-01-09'], // Jimmy Carter National Day of Mourning
});

/** Format a UTC year/month(1-12)/day into YYYY-MM-DD. */
function ymd(year, month, day) {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Parse YYYY-MM-DD strictly to UTC midnight epoch ms, or throw on invalid calendar date. */
function parseYmd(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error(`Invalid ISO calendar date: ${String(value)}`);
  }
  const ms = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== value) {
    throw new Error(`Invalid calendar date: ${value}`);
  }
  return ms;
}

/** Observed date for a fixed-date US market holiday (Sat -> Fri, Sun -> Mon). */
function observedFixed(year, month, day) {
  const dt = new Date(Date.UTC(year, month - 1, day));
  const dow = dt.getUTCDay();
  if (dow === 6) return new Date(dt.getTime() - DAY_MS).toISOString().slice(0, 10);
  if (dow === 0) return new Date(dt.getTime() + DAY_MS).toISOString().slice(0, 10);
  return ymd(year, month, day);
}

/** Nth weekday (1..5, dow 0=Sun..6=Sat) of a UTC month (1..12). */
function nthWeekday(year, month, dow, nth) {
  const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const offset = (dow - firstDow + 7) % 7;
  return ymd(year, month, 1 + offset + (nth - 1) * 7);
}

/** Last weekday (dow 0=Sun..6=Sat) of a UTC month (1..12). */
function lastWeekday(year, month, dow) {
  const lastDay = new Date(Date.UTC(year, month, 0));
  const back = (lastDay.getUTCDay() - dow + 7) % 7;
  return ymd(year, month, lastDay.getUTCDate() - back);
}

/** Anonymous Gregorian Easter Sunday Computus, returning Good Friday (Easter - 2 days). */
function goodFriday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  const easterMs = Date.UTC(year, month - 1, day);
  return new Date(easterMs - 2 * DAY_MS).toISOString().slice(0, 10);
}

/** Return the set of NYSE full-day holiday YYYY-MM-DD strings observed within a calendar year. */
function nyseHolidaysForYear(year) {
  const y = Math.trunc(Number(year));
  if (!Number.isInteger(y) || y < 1900 || y > 2199) {
    throw new Error(`Unsupported NYSE calendar year: ${year}`);
  }
  const set = new Set([
    observedFixed(y, 1, 1),     // New Year's Day
    nthWeekday(y, 1, 1, 3),     // MLK Jr. Day
    nthWeekday(y, 2, 1, 3),     // Washington's Birthday
    goodFriday(y),              // Good Friday
    lastWeekday(y, 5, 1),       // Memorial Day
    observedFixed(y, 7, 4),     // Independence Day
    nthWeekday(y, 9, 1, 1),     // Labor Day
    nthWeekday(y, 11, 4, 4),    // Thanksgiving Day
    observedFixed(y, 12, 25),   // Christmas Day
  ]);
  if (y >= 2022) set.add(observedFixed(y, 6, 19)); // Juneteenth
  // If next Jan 1 falls on Saturday, NYSE observes it on Dec 31 of the current year.
  const nextNewYear = observedFixed(y + 1, 1, 1);
  if (nextNewYear.startsWith(`${y}-`)) set.add(nextNewYear);
  for (const extra of SPECIAL_CLOSURES[y] || []) set.add(extra);
  return new Set([...set].filter((d) => d.startsWith(`${y}-`)));
}

const yearCache = new Map();
function holidaysCached(year) {
  if (!yearCache.has(year)) yearCache.set(year, nyseHolidaysForYear(year));
  return yearCache.get(year);
}

/** Whether a YYYY-MM-DD date is an open NYSE regular trading session. */
function isNyseTradingDay(value) {
  const ms = parseYmd(value);
  const dt = new Date(ms);
  const dow = dt.getUTCDay();
  if (dow === 0 || dow === 6) return false;
  return !holidaysCached(dt.getUTCFullYear()).has(value);
}

/** List every NYSE trading session YYYY-MM-DD in [startYmd, endYmd] inclusive. */
function nyseSessionDates(startYmd, endYmd) {
  const start = parseYmd(startYmd);
  const end = parseYmd(endYmd);
  if (start > end) return [];
  const out = [];
  for (let ms = start; ms <= end; ms += DAY_MS) {
    const day = new Date(ms).toISOString().slice(0, 10);
    if (isNyseTradingDay(day)) out.push(day);
  }
  return out;
}

/** Previous NYSE trading session strictly before YYYY-MM-DD. */
function previousNyseSession(value) {
  let ms = parseYmd(value) - DAY_MS;
  for (let i = 0; i < 15; i += 1) {
    const day = new Date(ms).toISOString().slice(0, 10);
    if (isNyseTradingDay(day)) return day;
    ms -= DAY_MS;
  }
  throw new Error(`Could not locate previous NYSE session before ${value}`);
}

/** Next NYSE trading session strictly after YYYY-MM-DD. */
function nextNyseSession(value) {
  let ms = parseYmd(value) + DAY_MS;
  for (let i = 0; i < 15; i += 1) {
    const day = new Date(ms).toISOString().slice(0, 10);
    if (isNyseTradingDay(day)) return day;
    ms += DAY_MS;
  }
  throw new Error(`Could not locate next NYSE session after ${value}`);
}

/** Extract New York wall-clock components (YYYY-MM-DD, day-of-week 0=Sun..6=Sat, minutes since midnight). */
function easternParts(now = new Date()) {
  const dt = now instanceof Date ? now : new Date(now);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
      weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(dt).map((p) => [p.type, p.value]),
  );
  const dowMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  const dow = dowMap[parts.weekday] ?? dt.getUTCDay();
  const minutes = Number(parts.hour) * 60 + Number(parts.minute);
  return { date, dow, minutes, iso: dt.toISOString(), timeEt: `${parts.hour}:${parts.minute} ET` };
}

/**
 * Classify live US Equities (16-24h extended/EXTO) and CME Globex Futures (23h Sun-Fri) session phases
 * along with session-appropriate liquidity, spread ceiling, and execution guardrails.
 */
function classifyMarketSession(now = new Date()) {
  const et = easternParts(now);
  const tradingDay = et.dow >= 1 && et.dow <= 5 && isNyseTradingDay(et.date);
  let equities = { phase: 'WEEKEND_CLOSED', open: false, schwabSession: null, orderType: 'LIMIT', estSlippageBps: null, maxSpreadPct: null, note: 'US equity markets are closed.' };
  if (tradingDay) {
    if (et.minutes >= 570 && et.minutes < 960) {
      equities = { phase: 'REGULAR', open: true, schwabSession: 'NORMAL', orderType: 'LIMIT', estSlippageBps: 7, maxSpreadPct: 0.5, note: 'Peak regular liquidity (09:30–16:00 ET).' };
    } else if (et.minutes >= 240 && et.minutes < 570) {
      equities = { phase: 'PRE_MARKET', open: true, schwabSession: et.minutes >= 420 ? 'SEAMLESS' : 'EXTO', orderType: 'LIMIT', estSlippageBps: 20, maxSpreadPct: 1.0, note: 'Pre-market (04:00–09:30 ET): limit-only; reacts to CPI/Fed/earnings.' };
    } else if (et.minutes >= 960 && et.minutes < 1200) {
      equities = { phase: 'AFTER_HOURS', open: true, schwabSession: 'SEAMLESS', orderType: 'LIMIT', estSlippageBps: 22, maxSpreadPct: 1.0, note: 'After-hours (16:00–20:00 ET): limit-only; earnings volatility.' };
    } else if (et.dow === 5 && et.minutes >= 1200) {
      equities = { phase: 'WEEKEND_CLOSED', open: false, schwabSession: null, orderType: 'LIMIT', estSlippageBps: null, maxSpreadPct: null, note: 'US equities closed for weekend (reopens Sun 20:00 ET overnight / Mon 04:00 ET pre-market).' };
    } else {
      equities = { phase: 'OVERNIGHT_EXTO', open: true, schwabSession: 'EXTO', orderType: 'LIMIT', estSlippageBps: 45, maxSpreadPct: 1.5, note: 'Overnight 24h session (20:00–04:00 ET): thin single-stock books; prefer liquid CME futures.' };
    }
  } else if (et.dow === 0 && et.minutes >= 1200) {
    equities = { phase: 'OVERNIGHT_EXTO', open: true, schwabSession: 'EXTO', orderType: 'LIMIT', estSlippageBps: 45, maxSpreadPct: 1.5, note: 'Sunday evening overnight equity session (20:00+ ET): thin books; prefer CME Globex.' };
  }

  // CME Globex Equity Index / Metals / Energy / Rates Futures: Sun 18:00 ET -> Fri 17:00 ET, daily 17:00-18:00 ET maintenance
  let futures = { phase: 'WEEKEND_CLOSED', open: false, estSlippageBps: null, note: 'CME Globex closed for weekend (reopens Sun 18:00 ET).' };
  const inGlobex = (et.dow === 0 && et.minutes >= 1080) || (et.dow >= 1 && et.dow <= 4) || (et.dow === 5 && et.minutes < 1020);
  if (inGlobex) {
    const maint = et.dow >= 1 && et.dow <= 4 && et.minutes >= 1020 && et.minutes < 1080;
    futures = maint
      ? { phase: 'DAILY_MAINTENANCE', open: false, estSlippageBps: null, note: 'CME Globex daily 60-minute maintenance window (17:00–18:00 ET).' }
      : { phase: 'GLOBEX_OPEN', open: true, estSlippageBps: et.minutes >= 570 && et.minutes < 960 ? 2 : 4, note: 'CME Globex 23h session active (ES, NQ, YM, RTY, GC, CL, ZN).' };
  }

  return {
    asOf: et.iso, dateEt: et.date, timeEt: et.timeEt, equities, futures,
    preferredExecutionVenue: equities.phase === 'REGULAR' ? 'equities_and_futures' : futures.open ? 'futures_globex_primary' : 'closed',
  };
}

module.exports = {
  nyseHolidaysForYear,
  isNyseTradingDay,
  nyseSessionDates,
  previousNyseSession,
  nextNyseSession,
  goodFriday,
  classifyMarketSession,
};
