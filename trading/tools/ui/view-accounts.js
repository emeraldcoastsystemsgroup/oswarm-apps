/* trading/ui/view-accounts.js — VIEW 'accounts': the LANDING page of the Trading surface (ADR-136 D1).
 *
 * Every account is a tile (one per book, plus one per discovered-but-unbooked Schwab account), a hero
 * total across all of them, the cross-account positions rollup, and the discovered-accounts roster
 * with the Discover button. Click a tile → the 'account' view for that book. Trading control
 * (Start/Stop) calls toggleBook() and book creation calls makeBook() — both defined in
 * view-strategies.js, called here as globals (never defined here).
 *
 * Classic script (no import/export): app.js loads first and provides BOOK/MODE/BOOKS/ACCOUNTS,
 * api(), jbody(), esc/money/pct/dollarPctCell/spinner/fmtDate, bookLabel/bookOf, loadBooks(),
 * navigate()/openAccount(), stale(). The Watchlist panel (ADR-138) is the shared one from
 * view-research.js — loadWatchlistPanel(hostId, false), whose rows navigate through researchSymbol();
 * called here as a global, never defined here. Numbers are never invented: '…' while loading, 'n/a' for a null
 * day change, the row's error in red when the broker read failed, and 'balances unavailable' (never
 * zeros) when GET /summary itself fails. The hero total is labelled for what it covers: the server
 * drops every account whose read failed from totalValue, so when any row errored the hero says
 * 'Total of the N accounts that answered' and names what is not included.
 *
 * CHANGE LOG
 * 2026-10-27 | maintainer@emeraldcoastsystemsgroup.com | Preserve the Accounts dashboard and place exact account strategy controls under Strategies with consistent section navigation.
 * -----------------------------------------------------------------------------
 * SEQ                 | AUTHOR                      | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 2026-10-27 | maintainer@emeraldcoastsystemsgroup.com | Label connected accounts by connection rather than implying their strategy and protection controls are view-only.
 * 2026-10-27 | maintainer@emeraldcoastsystemsgroup.com | Open bookmarkable original-owner account strategy and backstop panels from current broker holdings.
 * 1 | maintainer@emeraldcoastsystemsgroup.com   | Initial — ADR-136 D1 landing view: hero total, one tile per book (+ notTrading discovered accounts), positions rollup, discovered-accounts roster + Discover action. Replaces the legacy "All accounts" summary tab and the discovered-accounts half of the old Accounts tab.
 * 2 | maintainer@emeraldcoastsystemsgroup.com   | Adversarial-review fixes: 'Create book…' (tile) and 'create one →' (roster row) call makeBook(accountId, label) directly instead of navigating to a roster that has no create control; hero labels a partial total honestly ('Total of the N accounts that answered' + red 'Not included: …' line) whenever a summary row errored or a tile ended unavailable; a failed GET /accounts still paints the Paper tile beside the error panel; the re-connect copy points at the cockpit's Settings → Connections; matchSummaryRow never lets a notTrading row attach to a booked tile.
 * 3 | maintainer@emeraldcoastsystemsgroup.com   | ADR-136 D6 event playbooks: ONE GET /events/plans after the tiles paint (allPlans, not a call per tile) marks every tile whose book has an active IPO plan with an 'IPO plan armed' pill under the strategy line; errors (older server) leave the tiles untouched.
 * 4 | maintainer@emeraldcoastsystemsgroup.com   | ADR-138 watchlist: a compact Watchlist panel below the tiles (symbols + quotes, Research → researchSymbol, ✕ remove, add box) painted through the shared loadWatchlistPanel() from view-research.js; independent of GET /accounts so it still fills when the accounts service is down.
 * 5 | maintainer@emeraldcoastsystemsgroup.com   | Strict-CSP cleanup (ADR-136 D2 tail): the Discover button no longer carries a handler attribute - wireDiscovered() binds it by id right after the skeleton paints, alongside the delegated #discovered listener it already owned.
 * 6 | maintainer@emeraldcoastsystemsgroup.com   | The native paper book's tile: GET /accounts now lists it (bookId null, nativePaper {opened, armed}) and GET /summary carries its balances, or a notOpened row. The tile says PAPER and whether its autopilot is armed instead of a trading-book strategy line, and a paper book not started yet reads "Not started yet ..." in plain grey, never zeros or a red error.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | Label daily-change coverage when real balances are known but their daily change is unavailable; no reporting accounts means n/a.
 * 2026-10-25 | maintainer@emeraldcoastsystemsgroup.com | Keep paper capital and paper day change outside the real-capital headline.
  * 8 | maintainer@emeraldcoastsystemsgroup.com | Label native day P&L as open-position scope; closed-trade results and cash flows are not reconstructed.
 * 9 | maintainer@emeraldcoastsystemsgroup.com | Separate account detail and strategy links, show actual authority and open-position gain/loss.
 * 11 | maintainer@emeraldcoastsystemsgroup.com | 1.57.0: the first screen is drawn by view-home.js from saved records (one card per account: state, plan, today, value). This landing stays whole as that screen's closed section "Balances and holdings, read from your broker now" and as the fallback when the saved-record read cannot be made, where one line says why. The skeleton is split so the closed section can draw the balances without a second watchlist or connected-login list; opening the Accounts screen no longer starts the GET /portfolio read that fills each tile's status line.
 * 12 | maintainer@emeraldcoastsystemsgroup.com | 1.58.0: the Accounts screen opens on the portfolio overview (view-overview.js); the saved-record cards are its Trading status tab (?view=accounts&sub=status). Either one, when its saved-record read cannot be made, leaves this landing with the same one line saying why.
 * 10 | maintainer@emeraldcoastsystemsgroup.com | The design standard, UI only: the real-capital hero is drawn only once a real account is connected or its read failed (a dashboard shows no tile without a figure, §5.4), the account tiles are the page's declared work, a tile is a card rather than a button around its own buttons, the connected-login roster with Discover opens from ⚙ Settings instead of the landing, an idle paper tile says it is not started in one sentence without empty balance rows, a paper tile no longer repeats its type, and the positions rollup with no position is not drawn.
 * 13 | maintainer@emeraldcoastsystemsgroup.com | 1.62.11: Download execution CSV saves through the app's own GET attachment link (GET /reconciliation/history/download) once its receipt (GET /reconciliation/history/export) matches the history shown; inside the cockpit frame the Blob download saved nothing and said nothing. The page says the download was requested, or in words why it was not.
 * 14 | maintainer@emeraldcoastsystemsgroup.com | Hash the exact displayed execution CSV and bind its receipt and final GET to that digest; equal-length fill changes refuse instead of becoming a different reviewed file.
 * 15 | maintainer@emeraldcoastsystemsgroup.com | Target the protected attachment at one owned hidden frame: successful Content-Disposition downloads stay native, while a final same-origin JSON refusal is observable and replaces the requested status without navigating the History page.
 */

/* The tile models of the CURRENT paint, in display order — the delegated click handler resolves a
   tile's data-i index against this array (no book refs or ids ever pass through onclick strings). */
let ACCT_TILES = [];
/* Book refs with an ACTIVE event playbook (armed … exits placed) — filled by markEventPlanTiles() from
   one GET /events/plans; tileHtml() reads it so every repaint keeps the pill. */
let ACCT_EVENT_REFS = new Set();

/**
 * @description The balances part of the landing: hero, tiles host and rollup panel, with the watchlist between them unless
 * it is embedded in the first screen's closed section (the watchlist lives on Research).
 * @param {boolean} embedded - true inside the first screen's closed section.
 * @returns {string} HTML.
 */
function accountsBodySkeleton(embedded) {
  return '<div class="panel" id="heroPanel" hidden><div class="hero-total"><span class="n" id="heroTotal">…</span><span class="sub" id="heroSub">Total value · all accounts</span> <span id="heroDay" class="sub"></span></div>' +
      '<div class="err" id="heroMissing" style="font-size:12px;margin-top:6px" hidden></div></div>' +
    '<div class="tiles" id="tiles"' + (embedded ? '' : ' data-ds-work') + '><div style="grid-column:1/-1">' + spinner('Loading accounts…') + '</div></div>' +
    (embedded ? '' : '<div class="panel" id="wlHost">' + spinner('Loading watchlist…') + '</div>') +
    '<div class="panel"><h2>Positions across all accounts</h2><div id="rollup">' + spinner('Reading every account…') + '</div></div>';
}

/**
 * @description The connected-login roster and Discover. They are configuration: they open from the ⚙ Settings screen
 * (openSettings in app.js moves this panel there), not on the landing (UX audit decision intelligent-trades--intelligent-trades-home).
 * @returns {string} HTML.
 */
function rosterPanelHtml() {
  return '<div class="panel" id="rosterPanel" hidden>' +
      '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px"><h2 style="margin:0">Connected Schwab accounts</h2>' +
        '<button class="btn ghost sm" style="margin-left:auto" id="discoverBtn">Discover accounts</button></div>' +
      '<div class="foot" style="margin:0 0 10px">Log into Schwab once from the cockpit (Settings → Connections) and every account under that login pulls in here. Re-run discovery after connecting a new login — and check <strong>all accounts</strong> on Schwab’s consent screen.</div>' +
      '<div id="discovered">' + spinner('Loading accounts…') + '</div>' +
    '</div>';
}

/**
 * @description The static skeleton of the landing page: hero, tiles host, rollup panel, roster panel.
 * Every dynamic region is an id'd host the async steps fill in place.
 * @returns {string} HTML for #main.
 */
function accountsSkeleton() {
  return accountsBodySkeleton(false) + rosterPanelHtml();
}

/**
 * @description Build one tile model per book in BOOKS. Labels, strategy and trading state come from
 * the roster; balances start in the 'loading' state until GET /summary answers.
 * @returns {Array<object>} Tile models (state: 'loading' | 'ok' | 'error' | 'unavailable').
 */
function tileModelsFromBooks() {
  return BOOKS.map((b, i) => {
    const acct = ACCOUNTS.find((a) => a.book && a.book.bookId === b.bookId) || null;
    return {
      ref: b.ref, kind: b.kind, bookId: b.bookId, enabled: b.enabled !== false, notTrading: false, order: i, nativePaper: b.nativePaper || null,
      label: b.ref === 'paper' ? 'Paper (reference book)' : bookLabel(b.ref),
      strategy: b.strategy || null,
      accountType: (acct && acct.accountType) || null,
      accountMasked: b.accountMasked || (acct && acct.accountMasked) || null,
      state: 'loading', note: '', equity: null, cash: null, dayChange: null, dayChangePct: null,
    };
  });
}

/**
 * @description Find the /summary row for a tile. A BOOKED tile matches a booked row on bookId, then
 * ref, then accountMasked — never a notTrading row. A notTrading tile matches a notTrading row on
 * accountMasked ONLY. The final check asserts the two sides agree on notTrading, so a discovered
 * account's read-only row can never stand in for a book's balances. Each row is consumed at most once.
 * @param {Array<object>} rows - summary.accounts.
 * @param {Array<boolean>} used - Per-index consumed flags (mutated).
 * @param {object} m - Tile model.
 * @returns {object|null} The matched row, or null.
 */
function matchSummaryRow(rows, used, m) {
  const booked = (r, k) => !used[k] && !r.notTrading;
  let i = -1;
  if (!m.notTrading) {
    i = rows.findIndex((r, k) => booked(r, k) && m.bookId && r.bookId != null && String(r.bookId) === String(m.bookId));
    if (i < 0) i = rows.findIndex((r, k) => booked(r, k) && r.ref != null && r.ref === m.ref);
    if (i < 0 && m.accountMasked) i = rows.findIndex((r, k) => booked(r, k) && r.accountMasked != null && r.accountMasked === m.accountMasked);
  } else if (m.accountMasked) {
    i = rows.findIndex((r, k) => !used[k] && r.notTrading && r.accountMasked != null && r.accountMasked === m.accountMasked);
  }
  if (i < 0) return null;
  if (Boolean(rows[i].notTrading) !== Boolean(m.notTrading)) return null;
  used[i] = true;
  return rows[i];
}

/**
 * @description Copy one summary row's balances onto a tile model, or mark why there are none.
 * @param {object} m - Tile model (mutated).
 * @param {object|null} row - Matched summary row.
 * @returns {void}
 */
function applySummaryRow(m, row) {
  if (!row) { m.state = 'unavailable'; m.note = 'no balance data for this account'; return; }
  if (row.error) { m.state = 'error'; m.note = String(row.error); return; }
  if (row.notOpened) { m.state = 'idle'; m.note = String(row.message || 'Not started yet.'); return; }
  m.state = 'ok';
  m.equity = row.equity != null ? Number(row.equity) : null;
  m.cash = row.cash != null ? Number(row.cash) : null;
  m.dayChange = row.dayChange != null ? Number(row.dayChange) : null;
  m.dayChangePct = row.dayChangePct != null ? Number(row.dayChangePct) : null;
  if (!m.accountType && row.accountType) m.accountType = row.accountType;
}

/**
 * @description Merge GET /summary into the tile models: fill each book's balances, then append one
 * tile per notTrading row (a discovered account with no book yet).
 * @param {Array<object>} models - Tile models from tileModelsFromBooks() (mutated).
 * @param {object} j - The /summary payload.
 * @returns {void}
 */
function mergeSummaryIntoTiles(models, j) {
  const rows = (j && j.accounts) || [];
  const used = [];
  models.forEach((m) => applySummaryRow(m, matchSummaryRow(rows, used, m)));
  rows.forEach((r, k) => {
    if (used[k] || !r.notTrading) return;
    const acct = ACCOUNTS.find((a) => !a.book && a.accountMasked && a.accountMasked === r.accountMasked) || null;
    const m = {
      ref: null, kind: r.kind || 'live', bookId: null, enabled: false, notTrading: true, order: models.length + k,
      accountId: r.accountId || (acct ? acct.accountId : null), connectionKey:r.connectionKey || (acct && acct.connectionKey), nativeReadOnly:r.nativeReadOnly === true, positions:r.positions || [],
      label: r.label || (acct && acct.nickname) || ('Account ' + (r.accountMasked || '?')),
      strategy: null, accountType: r.accountType || (acct && acct.accountType) || null, accountMasked: r.accountMasked || null,
      state: 'loading', note: '', equity: null, cash: null, dayChange: null, dayChangePct: null,
    };
    applySummaryRow(m, r);
    models.push(m);
  });
}

/**
 * @description Display order: paper last; live tiles by equity descending once known; tiles without
 * a number after those with one; roster order breaks ties.
 * @param {Array<object>} models - Tile models.
 * @returns {Array<object>} A sorted copy.
 */
function sortTiles(models) {
  return models.slice().sort((a, b) => {
    const ap = a.ref === 'paper' ? 1 : 0, bp = b.ref === 'paper' ? 1 : 0;
    if (ap !== bp) return ap - bp;
    const ae = a.state === 'ok' && a.equity != null, be = b.state === 'ok' && b.equity != null;
    if (ae && be && a.equity !== b.equity) return b.equity - a.equity;
    if (ae !== be) return ae ? -1 : 1;
    return a.order - b.order;
  });
}

/**
 * @description The 'Strategy: …' line — the named strategy (+ apply % when partial) or the
 * production baseline every book runs until one is set.
 * @param {object|null} s - book.strategy.
 * @returns {string} HTML.
 */
function tileStrategyText(s) {
  if (!s || !s.name) return 'Strategy: <span class="ok">Production baseline</span>';
  const pctPart = s.applyPct != null && Number(s.applyPct) !== 100 ? ' @ ' + esc(s.applyPct) + '%' : '';
  return 'Strategy: ' + esc(s.name) + pctPart;
}

/**
 * @description Render one account tile. Buttons carry data-act; the tile carries data-i — the
 * delegated handler in wireTiles() does the routing, so no ref or id is interpolated into JS.
 * @param {object} m - Tile model.
 * @param {number} i - Index into ACCT_TILES.
 * @returns {string} HTML.
 */
function tileHtml(m, i) {
  const loading = m.state === 'loading';
  const pill = m.nativeReadOnly ? '<span class="pill foot">CONNECTED</span>' : m.notTrading ? '<span class="pill" style="margin:0" title="Discovered account — no trading book yet">NO BOOK</span>'
    : m.nativePaper ? '<span class="pill ok" style="margin:0" title="Your own paper book: simulated fills at stored market prices, never a broker order">PAPER</span>'
    : (m.enabled ? '<span class="pill ok" style="margin:0">TRADING</span>' : '<span class="pill foot" style="margin:0">VIEW-ONLY</span>');
  const num = (v) => loading ? '…' : (m.state === 'ok' && v != null ? money(v) : '—');
  const day = loading ? '…' : (m.state !== 'ok' ? '—' : (m.dayChange == null ? '<span class="foot">n/a</span>' : dollarPctCell(m.dayChange, m.dayChangePct)));
  // An idle tile (a paper book not started yet) says so in one sentence; the full guidance stays on the account page and in
  // the tooltip. Its balance rows have no figure yet, so they are not drawn (design standard §4.8, §5.4).
  const idle = m.state === 'idle';
  const firstSentence = (text) => { const t = String(text || ''); const at = t.search(/\.\s/); return at < 0 ? t : t.slice(0, at + 1); };
  const note = (m.state === 'error' || m.state === 'unavailable') ? '<div class="err" style="font-size:12px">' + esc(m.note) + '</div>'
    : idle ? '<div class="foot" style="font-size:12px;margin:0" title="' + esc(m.note) + '">' + esc(firstSentence(m.note)) + '</div>' : '';
  const strat = m.nativeReadOnly ? '<span class="foot">'+esc(m.executionLabel||'Checking trading status…')+'</span><br><span class="foot">'+esc(m.protectionLabel||'Checking watcher status…')+'</span>' : m.notTrading
    ? '<span class="foot">No book yet — create one to trade this account (it starts disabled).</span>'
    : m.nativePaper ? 'Paper autopilot: ' + (m.nativePaper.armed ? '<span class="ok">armed</span>' : '<span class="foot">off</span>')
    : tileStrategyText(m.strategy) +
      (m.ref && ACCT_EVENT_REFS.has(m.ref) ? '<div style="margin-top:4px"><span class="pill warn" style="margin:0;border-color:var(--warn)" title="An event playbook (IPO plan) is armed on this account">IPO plan armed</span></div>' : '');
  const actions = m.nativeReadOnly ? '<a class="btn sm primary" href="'+esc(nativeAccountHref(m))+'" data-act="strategy">Manage strategy →</a><a class="btn sm ghost" href="'+esc(nativeDetailsHref(m))+'" data-act="details">Account details →</a>' : m.notTrading
    ? '<button class="btn sm ghost" data-act="create">Create book…</button>'
    : '<button class="btn sm primary" data-act="open">Open account →</button>' +
      (m.kind === 'live' && m.bookId ? '<button class="btn sm ghost" data-act="toggle">' + (m.enabled ? 'Stop trading' : 'Start trading…') + '</button>' : '');
  // The tile is a card, not a button: its own buttons (Open account →, Manage strategy →) are the controls, so no control
  // sits inside another (UX audit decision intelligent-trades--intelligent-trades-home). A tap on the card still opens it.
  return '<div class="tile' + (m.enabled ? '' : ' view-only') + '" data-i="' + i + '">' +
    '<div class="t-name"><span>' + esc(m.label) + '</span>' + pill + '</div>' + note +
    (idle ? '' : '<div class="t-eq">' + num(m.equity) + '</div>' +
    '<div class="t-row"><span>' + (m.nativeReadOnly ? 'Open-position gain / loss' : 'Day P&amp;L') + '</span><b>' + (m.nativeReadOnly ? detailsMoney(m.state==='ok'?detailsGain(m.positions||[]):null) : day) + '</b></div>' +
    '<div class="t-row"><span>Cash</span><b>' + num(m.cash) + '</b></div>') +
    (m.nativePaper ? '' : '<div class="t-row"><span>Type</span><b>' + esc(m.accountType || m.kind) + '</b></div>') +
    '<div class="t-strat">' + strat + '</div>' +
    '<div class="t-actions">' + actions + '</div>' +
  '</div>';
}

/**
 * @description Paint (or repaint) the tiles host from the models, in display order.
 * @param {Array<object>} models - Tile models.
 * @returns {void}
 */
function paintTiles(models) {
  const host = $('tiles'); if (!host) return;
  ACCT_TILES = sortTiles(models);
  host.innerHTML = ACCT_TILES.length
    ? ACCT_TILES.map(tileHtml).join('')
    : '<div class="panel" style="grid-column:1/-1;margin:0"><div class="foot" style="margin:0">No accounts yet — connect a Schwab login, then press Discover accounts in ⚙ Settings.</div></div>';
}

/**
 * @description ONE call after the tiles paint (never a fetch per tile): GET /events/plans returns
 * allPlans for the user; every book with an active plan (eventPlanActive, view-strategies.js) goes
 * into ACCT_EVENT_REFS and the tiles repaint with the 'IPO plan armed' pill. Any error — an older
 * server without the route included — leaves the tiles exactly as they are.
 * @param {number} token - RENDER_TOKEN at dispatch time.
 * @returns {Promise<void>}
 */
async function markEventPlanTiles(token) {
  let j;
  try { j = await api('/events/plans'); } catch { return; }   // route missing / down: no badge, no noise
  if (stale(token)) return;
  const refs = new Set((j.allPlans || j.plans || []).filter((p) => eventPlanActive(p) && p.bookRef).map((p) => p.bookRef));
  if (!refs.size) return;
  ACCT_EVENT_REFS = refs;
  paintTiles(ACCT_TILES);
}

/**
 * @description The label a new book is offered under — account type + masked number ('CASH …8271'),
 * falling back to the caller's display name when neither is known. Shared by the tile and the roster
 * row so both create-book paths name the account the same way.
 * @param {string|null} accountType - e.g. 'CASH', 'MARGIN', 'IRA'.
 * @param {string|null} accountMasked - e.g. '…8271'.
 * @param {string|null} fallback - Display name to use when both are missing.
 * @returns {string} The label.
 */
function discoveredLabel(accountType, accountMasked, fallback) {
  const parts = [accountType, accountMasked].filter((x) => x != null && x !== '');
  return parts.length ? parts.join(' ') : (fallback || 'this account');
}

/**
 * @description Create a trading book for a discovered account by calling makeBook() from
 * view-strategies.js (prompts for a label, POSTs /accounts/books, reloads BOOKS, re-renders this
 * view). Fails loudly — never silently — when the account id is unknown or the module did not load.
 * @param {string|null} accountId - The discovered account's id (from ACCOUNTS).
 * @param {string} label - Human label offered as the book's default name.
 * @returns {void}
 */
function requestBook(accountId, label) {
  if (!accountId) { alert('This account is not in the discovered roster yet — run Discover accounts, then create its book.'); return; }
  if (typeof makeBook !== 'function') { alert('Book creation is unavailable — the Strategies module did not load.'); return; }
  makeBook(accountId, label);
}

/**
 * @description Route a click/keypress on a tile: inner buttons act on the tile's model; the tile
 * itself opens the account — or, for an unbooked account, starts book creation (the one thing an
 * unbooked account can do here).
 * @param {Element} tile - The .tile element.
 * @param {string} action - 'open' | 'toggle' | 'create'.
 * @returns {void}
 */
function tileAction(tile, action) {
  const m = ACCT_TILES[Number(tile.getAttribute('data-i'))]; if (!m) return;
  if (m.nativeReadOnly) { NATIVE_STRATEGY_ACCOUNTS=ACCT_TILES.filter(a=>a.nativeReadOnly);if(action==='strategy')nativeAccountView(m);else nativeAccountDetailsView(m); return; }
  if (action === 'create' || m.notTrading) { requestBook(m.accountId, discoveredLabel(m.accountType, m.accountMasked, m.label)); return; }
  if (action === 'toggle') {
    if (typeof toggleBook === 'function') toggleBook(m.bookId, !m.enabled);
    else alert('Trading control is unavailable — the Strategies module did not load.');
    return;
  }
  openAccount(m.ref, m.kind);
}

/**
 * @description One delegated listener on #tiles (survives every repaint). Inner buttons stop the
 * tile's own click; Enter/Space on a focused tile opens it.
 * @returns {void}
 */
function wireTiles() {
  const host = $('tiles'); if (!host) return;
  host.addEventListener('click', (e) => {
    const tile = e.target.closest('.tile'); if (!tile || !host.contains(tile)) return;
    const btn = e.target.closest('[data-act]');
    if(btn?.tagName==='A'&&(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey))return;
    if (btn) { e.stopPropagation(); e.preventDefault(); tileAction(tile, btn.getAttribute('data-act')); return; }
    tileAction(tile, 'open');
  });
  host.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    if (!e.target.classList || !e.target.classList.contains('tile')) return;
    e.preventDefault(); tileAction(e.target, 'open');
  });
}

/**
 * @description What the hero total actually covers. The server sums only the accounts whose read
 * succeeded, so an `error` row (or a tile that ended 'unavailable') means totalValue is a PARTIAL
 * figure: answered = rows without error; missing = labels of every tile that has no balances.
 * @param {object} j - The /summary payload.
 * @param {Array<object>} models - Tile models after mergeSummaryIntoTiles().
 * @returns {{partial: boolean, answered: number, missing: Array<string>}} Coverage.
 */
function heroCoverage(j, models) {
  const rows = (j && j.accounts) || [];
  const errored = rows.filter((r) => r.error).length;
  const answered = rows.length - errored;
  const missing = models.filter((m) => m.state === 'error' || m.state === 'unavailable').map((m) => m.label);
  if (errored && !missing.length) missing.push(errored + (errored === 1 ? ' account whose read failed' : ' accounts whose reads failed'));
  return { partial: errored > 0 || missing.length > 0, answered, missing };
}

/**
 * @description Fill the hero: the total, the day change (or 'n/a'), and an HONEST label — 'Total
 * value · all accounts' only when every account answered; otherwise 'Total of the N accounts that
 * answered' plus a red 'Not included: …' line naming the accounts the server left out.
 * @param {object|null} j - The /summary payload, or null when it failed.
 * @param {Error|null} err - The failure, when j is null.
 * @param {Array<object>} models - Tile models after the summary merge (coverage source).
 * @returns {void}
 */
function paintHero(j, err, models) {
  const t = $('heroTotal'), d = $('heroDay'), s = $('heroSub'), miss = $('heroMissing'); if (!t || !d) return;
  // A dashboard shows no tile it has no figure for (design standard §5.4; UX audit decision intelligent-trades--intelligent-trades-home):
  // the real-capital total stays hidden until a real (non-paper) account is connected or a read of one failed.
  const panel = $('heroPanel');
  if (panel) panel.hidden = !heroHasRealAccount(j, err);
  if (err || !j) {
    t.innerHTML = '<span class="err" style="font-size:16px">balances unavailable</span>';
    d.innerHTML = err ? '<span class="err">' + esc(err.message) + '</span>' : '';
    if (miss) { miss.hidden = true; miss.textContent = ''; }
    return;
  }
  if (j.capital && j.capital.real) {
    const real = j.capital.real, paper = j.capital.paper;
    t.textContent = real.equity == null ? '—' : money(real.equity);
    d.innerHTML = real.dayChange == null ? 'day change unavailable' : dollarPctCell(real.dayChange, null) + (real.dayChangeBasis === 'open-positions' ? ' · open-position day P&amp;L' : real.dayChangeBasis === 'mixed' ? ' · mixed-source day P&amp;L' : ' today') + (real.dayChangePartial ? ' · partial day change' : '');
    if (s) s.textContent = 'Connected real capital' + (real.partial ? ' · partial balances' : '') + (paper.equity == null ? '' : ' · paper ' + money(paper.equity) + ' shown separately') + (real.dayChangeBasis === 'open-positions' ? '. Closed-trade results and cash flows are not reconstructed in this day P&L.' : '');
    if (miss) { miss.hidden = !real.partial; miss.textContent = real.partial ? 'Some real account balances are unavailable. Review each account below.' : ''; }
    return;
  }
  const cov = heroCoverage(j, models || []);
  t.textContent = j.totalValue != null ? money(j.totalValue) : '—';
  const dayRows = j.accounts || [], dayKnown = dayRows.filter((row) => !row.error && row.dayChange != null).length;
  d.innerHTML = j.totalDayChange == null || !dayKnown ? 'day change n/a' : dollarPctCell(j.totalDayChange, null) + ' today' +
    (dayKnown < dayRows.length ? ' · ' + dayKnown + ' of ' + dayRows.length + ' accounts report day change' : '');
  if (s) s.textContent = cov.partial ? 'Total of the ' + cov.answered + (cov.answered === 1 ? ' account' : ' accounts') + ' that answered' : 'Total value · all accounts';
  if (miss) { miss.hidden = !cov.partial; miss.textContent = cov.partial ? 'Not included: ' + cov.missing.join(', ') : ''; }
}

/**
 * @description Whether the real-capital hero has anything real to show: a failed read (it says so), a measured or partial
 *   real-capital group, or any non-paper account row. Paper money never counts as real capital.
 * @param {object|null} j - The /summary payload, or null when it failed.
 * @param {Error|null} err - The failure, when j is null.
 * @returns {boolean} true when the hero should be drawn.
 */
function heroHasRealAccount(j, err) {
  if (err || !j) return true;
  const real = j.capital && j.capital.real;
  if (real && (real.equity != null || real.partial)) return true;
  return (j.accounts || []).some((row) => row && row.kind !== 'paper' && row.ref !== 'paper');
}

/**
 * @description The cross-account positions rollup (top 60 by market value), or the empty/error line.
 * @param {object|null} j - The /summary payload.
 * @param {Error|null} err - The failure, when j is null.
 * @returns {void}
 */
function paintRollup(j, err) {
  const host = $('rollup'); if (!host) return;
  if (err || !j) { host.innerHTML = '<div class="err">' + esc(err ? err.message : 'summary unavailable') + '</div>'; return; }
  const rows = (j.positionsRollup || []).slice(0, 60);
  // With no open position anywhere the rollup panel has no figure, so it is not drawn (design standard §5.4).
  const panel = host.closest ? host.closest('.panel') : null; if (panel) panel.hidden = !rows.length;
  if (!rows.length) { host.innerHTML = '<div class="foot" style="margin:0">No open positions across accounts.</div>'; return; }
  host.innerHTML = '<table><thead><tr><th>Symbol</th><th class="num">Qty</th><th class="num">Market value</th><th>Held in</th></tr></thead><tbody>' +
    rows.map((p) =>
      '<tr><td><strong>' + esc(p.symbol) + '</strong></td><td class="num">' + esc(p.qty) + '</td><td class="num">' + money(p.marketValue) + '</td>' +
      '<td class="foot">' + (p.perBook || []).map((x) => esc(bookLabel(x.ref)) + ' (' + esc(x.qty) + ')').join(' · ') + '</td></tr>').join('') +
    '</tbody></table>';
}

/**
 * @description One row of the discovered-accounts roster. The book column links into the account
 * view when a book exists (kind resolved through bookOf — the roster's book stub carries none);
 * otherwise it offers 'create one →', which carries the row's ACCOUNTS index (data-i) so the
 * delegated handler resolves the accountId from the model — never from an onclick string.
 * @param {object} a - A discovered account from GET /accounts.
 * @param {number} i - Index into ACCOUNTS.
 * @returns {string} HTML.
 */
function discoveredRow(a, i) {
  const book = a.book || null;
  const seen = a.lastSeenAt || a.lastSeen;
  const bookCell = a.nativeReadOnly ? '<span class="foot">Connected Schwab account</span>' : book
    ? '<a href="#" data-open-ref="' + esc(book.ref) + '">' + esc(bookLabel(book.ref)) + '</a>' + (book.enabled ? '' : ' <span class="foot">(disabled)</span>')
    : '<span class="foot">no book — <a href="#" data-act="create" data-i="' + i + '">create one →</a></span>';
  return '<tr><td><strong>' + esc(a.accountMasked || '?') + '</strong>' + (a.nickname ? ' <span class="foot">' + esc(a.nickname) + '</span>' : '') + '</td>' +
    '<td>' + esc(a.broker || '—') + (a.connectionMissing ? ' <span class="err" title="This Schwab login is no longer connected. Re-connect Schwab from the cockpit: Settings → Connections.">login missing — reconnect Schwab</span>' : '') + '</td>' +
    '<td>' + esc(a.accountType || '—') + '</td>' +
    '<td class="foot">' + (seen ? esc(fmtDate(seen)) : '—') + '</td>' +
    '<td>' + bookCell + '</td></tr>';
}

/**
 * @description Paint the discovered-accounts table from ACCOUNTS.
 * @returns {void}
 */
function paintDiscovered() {
  const host = $('discovered'); if (!host) return;
  const rows = ACCOUNTS.map(discoveredRow).join('');
  host.innerHTML = '<table><thead><tr><th>Account</th><th>Broker</th><th>Type</th><th>Last seen</th><th>Book</th></tr></thead><tbody>' +
    (rows || '<tr><td colspan="5" class="foot">No accounts discovered yet — hit “Discover accounts” (needs a connected Schwab login).</td></tr>') +
    '</tbody></table>';
}

/**
 * @description Binds the Discover button and one delegated listener on #discovered for the book links
 * and the create-book action. 'create one →' resolves its ACCOUNTS entry by data-i and calls makeBook()
 * through requestBook(). No action reaches the markup as a handler attribute (strict CSP).
 * @returns {void}
 */
function wireDiscovered() {
  // Strict CSP: the Discover button carries no handler attribute - it is bound here, right after the
  // skeleton paints (renderAccountsView calls this on every entry, so the binding is never missed).
  const db = $('discoverBtn'); if (db) db.onclick = discoverAccounts;
  const host = $('discovered'); if (!host) return;
  host.addEventListener('click', (e) => {
    const a = e.target.closest('a'); if (!a || !host.contains(a)) return;
    e.preventDefault();
    if (a.getAttribute('data-act') === 'create') {
      const acct = ACCOUNTS[Number(a.getAttribute('data-i'))]; if (!acct) return;
      requestBook(acct.accountId, discoveredLabel(acct.accountType, acct.accountMasked, acct.nickname));
      return;
    }
    const ref = a.getAttribute('data-open-ref'); if (!ref) return;
    const b = bookOf(ref);
    openAccount(ref, b ? b.kind : (ref === 'paper' ? 'paper' : 'live'));
  });
}

/**
 * @description Discover accounts: re-enumerate every connected Schwab login's accounts, report the
 * outcome, then re-render the landing page so the roster and tiles reflect it.
 * @returns {Promise<void>}
 */
async function discoverAccounts() {
  const btn = $('discoverBtn');
  if (btn) { btn.disabled = true; btn.textContent = 'Discovering…'; }
  try {
    const r = await api('/accounts/discover', jbody('POST', {}));
    const errs = (r && r.errors) || [];
    alert('Discovery: ' + (r.accounts != null ? r.accounts : '?') + ' account(s) across ' + (r.connections != null ? r.connections : '?') + ' login(s)' +
      (errs.length ? '\nErrors:\n' + errs.join('\n') : ''));
  } catch (e) {
    alert('Discovery failed: ' + e.message);
  }
  navigate('accounts', { sub: null });
}

/**
 * @description The one tile the landing page can still offer when GET /accounts fails: the paper
 * reference book, which needs no roster to open (openAccount('paper','paper')). Balances are marked
 * unavailable — never zeros. Trading state comes from the last roster boot loaded, if any.
 * @returns {object} A tile model.
 */
function paperFallbackTile() {
  const known = bookOf('paper');
  return {
    ref: 'paper', kind: 'paper', bookId: known ? known.bookId : null, enabled: known ? known.enabled !== false : true,
    notTrading: false, order: 0, accountId: null, label: 'Paper (reference book)', strategy: known ? known.strategy || null : null,
    accountType: 'paper', accountMasked: null, state: 'unavailable', note: 'balances unavailable — accounts service down',
    equity: null, cash: null, dayChange: null, dayChangePct: null,
  };
}

/**
 * @description Degraded paint when GET /accounts itself fails: an error panel explaining that the
 * accounts service is unavailable, the Paper tile so the page is still usable, and every other host
 * marked unavailable (no summary attempt — it lives behind the same service).
 * @param {Error} err - The loadBooks() failure.
 * @param {Element} [panelHost] - Where the error panel goes: #main, or the first screen's closed section.
 * @returns {void}
 */
function paintAccountsUnavailable(err, panelHost) {
  const msg = err && err.message ? err.message : 'unknown error';
  (panelHost || main).insertAdjacentHTML('afterbegin', '<div class="panel err">The accounts service is unavailable (GET /accounts failed: ' + esc(msg) + '). ' +
    'Live accounts, books and balances cannot be listed right now; the Paper reference book is still open below. Use Refresh to retry.</div>');
  paintTiles([paperFallbackTile()]);
  paintHero(null, err, []);
  paintRollup(null, err);
  const host = $('discovered'); if (host) host.innerHTML = '<div class="err">Discovered accounts unavailable: ' + esc(msg) + '</div>';
}

/**
 * @description Fill the Watchlist panel (ADR-138) through the shared loader in view-research.js. Rows
 * there call researchSymbol(sym) (inline = false). Says so plainly when that module did not load —
 * never a spinner that spins forever.
 * @returns {void}
 */
function paintWatchlistHost() {
  const host = $('wlHost'); if (!host) return;
  if (typeof loadWatchlistPanel === 'function') { loadWatchlistPanel('wlHost', false); return; }
  host.innerHTML = '<h2>Watchlist</h2><div class="foot" style="margin:0">Watchlist unavailable — the Research module did not load.</div>';
}

/**
 * @description VIEW 'accounts'. The portfolio overview (view-overview.js) takes the render, or the Trading status tab
 * (view-home.js) when the address says sub=status, when it can read the person's saved records. A bookmark that names an
 * account, or a read that cannot be made, gets this landing instead; a failed read is said in one line above it.
 * @param {number} token - RENDER_TOKEN at dispatch time.
 * @returns {Promise<void>}
 */
async function renderAccountsView(token) {
  const status = SUB === 'status';
  const screen = status ? (typeof renderHomeView === 'function' ? renderHomeView : null) : (typeof renderOverviewView === 'function' ? renderOverviewView : null);
  if (screen && await screen(token)) return;
  if (stale(token)) return;
  main.innerHTML = accountsSkeleton();
  const failed = status ? (typeof HOME !== 'undefined' && HOME.failed) : (typeof OVERVIEW !== 'undefined' && OVERVIEW.failed);
  if (failed) main.insertAdjacentHTML('afterbegin', '<div class="panel foot" id="homeFallback" role="status">Saved activity could not be read, so balances read from your broker are shown instead. Reason: ' + esc(String(failed).replace(/[.\s]+$/, '')) + '.</div>');
  await fillAccountsLanding(token, false);
}

/**
 * @description Fill the landing's balances: refresh the roster, show one tile per book immediately, then fill balances from
 * GET /summary. Every async step checks stale(token) before painting so a navigation away can never be overpainted. A failed
 * roster load degrades to paintAccountsUnavailable() instead of blanking the page. The watchlist is its own route, so it is
 * kicked off before the roster load and fills either way. Embedded in the first screen's closed section, the watchlist and
 * the connected-login list are that screen's own, so they are not wired a second time.
 * @param {number} token - RENDER_TOKEN at dispatch time.
 * @param {boolean} embedded - true inside the first screen's closed section.
 * @returns {Promise<void>}
 */
async function fillAccountsLanding(token, embedded) {
  wireTiles();
  if (!embedded) { wireDiscovered(); paintWatchlistHost(); }
  try {
    await loadBooks();
  } catch (e) {
    if (!stale(token) && $('tiles')) paintAccountsUnavailable(e, embedded ? $('homeBrokerBody') : main);
    return;
  }
  if (stale(token) || !$('tiles')) return;
  ACCT_EVENT_REFS = new Set();
  const models = tileModelsFromBooks();
  paintTiles(models);
  paintDiscovered();
  markEventPlanTiles(token);             // async — one call; repaints the tiles with the IPO pill when any plan is active
  let summary = null;
  try {
    summary = await api('/summary');
  } catch (e) {
    if (stale(token)) return;
    models.forEach((m) => { m.state = 'unavailable'; m.note = 'balances unavailable'; });
    paintTiles(models); paintHero(null, e, models); paintRollup(null, e);
    return;
  }
  if (stale(token) || !$('tiles')) return;
  mergeSummaryIntoTiles(models, summary);
  paintTiles(models); paintHero(summary, null, models); paintRollup(summary, null);
  if (!embedded && typeof showFocusedNativeAccount === 'function' && showFocusedNativeAccount(models)) return;
  if (typeof loadNativeDashboardState === 'function') loadNativeDashboardState(token);
}

/** Show the current caller's real holdings without offering unsupported live order controls. */
function nativeAccountView(model) {
  if (typeof RENDER_TOKEN === 'number') RENDER_TOKEN += 1;
  main.onclick = null; main.onchange = null; main.onsubmit = null;
  if (typeof setNativeAccountAddress === 'function') setNativeAccountAddress(model);
  if (model.state !== 'ok') {
    $('main').innerHTML = nativeStrategyNavigation()+'<div class="panel"><button class="btn ghost sm" id="nativeAccountBack">← All account strategies</button><h2>Schwab account unavailable</h2><p class="err">' + esc(model.note || 'The account read did not complete. Refresh or check your connection.') + '</p></div>';
    wireNativeStrategyNavigation();$('nativeAccountBack').onclick = () => navigate('strategies', {sub:'accounts'});
    return;
  }
  const rows = (model.positions || []).map(p => '<tr><td>' + esc(p.symbol) + '</td><td>' + esc(String(p.qty)) + '</td><td>' + money(p.marketValue) + '</td></tr>').join('');
  const choices=NATIVE_STRATEGY_ACCOUNTS.some(a=>nativeAccountsMatch(a,model))?NATIVE_STRATEGY_ACCOUNTS:[model];
  $('main').innerHTML = nativeStrategyNavigation()+'<div class="panel native-account-breadcrumb"><button class="btn ghost" id="nativeAccountBack">← All account strategies</button><label>Manage strategy for<select id="nativeStrategyAccount">'+choices.map((a,i)=>'<option value="'+i+'"'+(nativeAccountsMatch(a,model)?' selected':'')+'>'+esc(a.label)+'</option>').join('')+'</select></label><strong>'+esc(model.label)+'</strong><span class="sub">Schwab · REAL MONEY</span></div><div id="nativeAccountManagement"><section class="panel">Reading this account’s strategy and watcher status…</section></div><details class="panel native-secondary" id="nativeAccountHoldings"><summary>Holdings &amp; execution history</summary><div class="native-form-actions"><button class="btn" id="nativeHistoryOpen">View execution history</button><button class="btn" id="nativeReconcileOpen">Reconcile ledger</button></div><div style="overflow-x:auto"><table><thead><tr><th>Symbol</th><th>Quantity</th><th>Market value</th></tr></thead><tbody>'+(rows||'<tr><td colspan="3">Schwab reports no open positions.</td></tr>')+'</tbody></table></div></details>';
  wireNativeStrategyNavigation();
  $('nativeAccountBack').onclick = () => navigate('strategies', {sub:'accounts'});
  $('nativeStrategyAccount').onchange=e=>{const account=choices[Number(e.target.value)];if(account)nativeAccountView(account);};
  if ($('nativeHistoryOpen')) $('nativeHistoryOpen').onclick = () => nativeHistoryView(model);
  if ($('nativeReconcileOpen')) $('nativeReconcileOpen').onclick = () => nativeReconciliationView(model);
  if (typeof loadNativeAccountManagement === 'function') {
    loadNativeAccountManagement(model,RENDER_TOKEN);
  }
}

/** Account-bound venue evidence; a failed chunk never becomes an empty or complete history. */
async function nativeHistoryView(model) {
  const token = RENDER_TOKEN;
  $('main').innerHTML = '<div class="panel"><button class="btn ghost sm" id="historyBack">← Holdings</button><h2>' + esc(model.label) + ' execution history</h2><p id="nativeHistoryStatus">Reading the last year of Schwab equity fills…</p><div id="nativeHistoryBody"></div></div>';
  $('historyBack').onclick = () => { ++RENDER_TOKEN; nativeAccountView(model); $('nativeAccountHoldings').open=true; };
  const host = $('nativeHistoryBody');
  try {
    if (!model.accountId || !model.connectionKey) throw new Error('The account connection is unavailable. Refresh the Accounts page.');
    const end = Date.now(), start = end - 365 * 86400000;
    const trades = new Map(); let unsupported = 0, binding = null;
    for (let from=start; from<end; from+=55*86400000) {
      const to = Math.min(from+55*86400000,end);
      const query = new URLSearchParams({accountId:model.accountId,connection:model.connectionKey,from:new Date(from).toISOString(),to:new Date(to).toISOString()});
      const result = await api('/reconciliation/history?' + query);
      if (stale(token) || $('nativeHistoryBody') !== host) return;
      if (!Array.isArray(result.transactions) || !Array.isArray(result.unsupported) || !result.accountBinding || result.accountId !== model.accountId) throw new Error('Schwab history did not contain verifiable account evidence.');
      if (binding && binding !== result.accountBinding) throw new Error('The account binding changed during the history read. Retry.');
      binding = result.accountBinding; unsupported += result.unsupported.length;
      for (const row of result.transactions) {
        const prior = trades.get(row.transactionId);
        if (prior && JSON.stringify(prior) !== JSON.stringify(row)) throw new Error('Schwab returned conflicting copies of a fill.');
        trades.set(row.transactionId,row);
      }
    }
    const rows = [...trades.values()].sort((a,b) => a.tradeDate.localeCompare(b.tradeDate) || a.transactionId.localeCompare(b.transactionId));
    if ($('nativeHistoryStatus')) $('nativeHistoryStatus').textContent = 'Schwab execution history · read only.';
    host.innerHTML = '<p>Schwab · ' + rows.length + ' equity executions · through ' + esc(new Date(end).toLocaleString()) + '. This history does not certify that the ledger is reconciled.</p>' +
      (unsupported ? '<p class="err">' + unsupported + ' records require review because they are not unambiguous equity fills. Automatic reconciliation is withheld.</p>' : '') +
      '<button class="btn sm" id="downloadNativeHistory">Download execution CSV</button><p id="nativeHistoryDownload" role="status"></p><div style="overflow-x:auto"><table><thead><tr><th>Date</th><th>Side</th><th>Symbol</th><th>Quantity</th><th>Price</th><th>Fees</th></tr></thead><tbody>' +
      rows.slice().reverse().map(row => '<tr><td>' + esc(row.tradeDate) + '</td><td>' + esc(row.side) + '</td><td>' + esc(row.symbol) + '</td><td>' + esc(String(row.qty)) + '</td><td>' + money(row.price) + '</td><td>' + money(row.fees) + '</td></tr>').join('') + '</tbody></table></div>';
    // A page inside the cockpit frame saves no Blob download: the browser saves the app's own GET attachment link, once its
    // receipt matches this history (account, binding, rows, unsupported records, size and the exact link).
    let fileFrame = null;
    $('downloadNativeHistory').onclick = async () => {
      if (fileFrame) { fileFrame.remove(); fileFrame = null; }
      const button = $('downloadNativeHistory'), said = $('nativeHistoryDownload');
      const columns = ['accountId','accountBinding','windowFrom','windowTo','unsupportedRecords','transactionId','orderId','symbol','side','qty','price','fees','netAmount','tradeDate','activityAt'];
      const quote = value => '"' + String(value == null ? '' : value).replace(/"/g,'""') + '"';
      const csv = [columns.join(','), ...rows.map(row => columns.map(key => quote(({accountId:model.accountId,accountBinding:binding,windowFrom:new Date(start).toISOString(),windowTo:new Date(end).toISOString(),unsupportedRecords:unsupported,...row})[key])).join(','))].join('\r\n');
      const selectors = new URLSearchParams({accountId:model.accountId,connection:model.connectionKey,from:new Date(start).toISOString(),to:new Date(end).toISOString(),digits:String(model.accountMasked || '').replace(/[^0-9]/g,'')});
      button.disabled = true; said.textContent = 'Preparing the execution CSV…';
      try {
        if (!globalThis.crypto?.subtle) throw new Error('This browser cannot verify the execution file. Open Trading over HTTPS or localhost and try again.');
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(csv));
        if (stale(token) || $('downloadNativeHistory') !== button) return;
        const sha256 = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2,'0')).join('');
        selectors.set('sha256',sha256);
        const url = '/api/trading/reconciliation/history/download?' + selectors;
        const receipt = await api('/reconciliation/history/export?' + selectors);
        if (stale(token) || $('downloadNativeHistory') !== button) return;
        if (receipt.status !== 'ready' || receipt.accountId !== model.accountId || receipt.accountBinding !== binding || receipt.rows !== rows.length || receipt.unsupportedRecords !== unsupported ||
          receipt.bytes !== new TextEncoder().encode(csv).length || receipt.sha256 !== sha256 || receipt.downloadUrl !== url) throw new Error('the file does not match the history shown. View the execution history again.');
        const target = document.createElement('iframe');
        target.hidden = true; target.name = 'trading-history-file-' + token; target.dataset.historyDownload = '';
        target.onload = () => {
          if (stale(token) || fileFrame !== target || $('downloadNativeHistory') !== button) return;
          try {
            if (target.contentWindow.location.href !== new URL(receipt.downloadUrl, location.href).href) return;
            const refusal = JSON.parse(target.contentDocument.body.textContent || '{}');
            if (typeof refusal.error !== 'string') return;
            const words = String(refusal.message || 'The file request was refused. View the execution history again.');
            said.textContent = 'Execution CSV not downloaded: ' + words.charAt(0).toUpperCase() + words.slice(1);
          } catch { /* A native attachment has no readable error document; the browser owns its save. */ }
        };
        fileFrame = target; host.append(target);
        const link = document.createElement('a');
        link.href = receipt.downloadUrl; link.target = target.name; link.hidden = true; document.body.append(link); link.click(); link.remove();
        said.textContent = 'Download requested for ' + rows.length + ' equity execution' + (rows.length === 1 ? '' : 's') + ' · ' + receipt.name + '.';
      } catch (error) {
        if (stale(token) || $('downloadNativeHistory') !== button) return;
        const words = String(error && error.message || 'the file could not be prepared.');
        said.textContent = 'Execution CSV not downloaded: ' + words.charAt(0).toUpperCase() + words.slice(1);
      } finally { if ($('downloadNativeHistory') === button) button.disabled = false; }
    };
  } catch (error) {
    if (!stale(token) && $('nativeHistoryBody') === host && $('nativeHistoryStatus')) $('nativeHistoryStatus').textContent = 'Execution history unavailable.';
    if (!stale(token) && $('nativeHistoryBody') === host) host.innerHTML = '<p class="err">' + esc(error.message || 'Execution history could not be verified.') + '</p><p>No reconciliation or ledger changes were made.</p>';
  }
}

/** Preview current venue evidence and confirm only proved historical native-ledger closes. */
async function nativeReconciliationView(model) {
  const token=RENDER_TOKEN;
  $('main').innerHTML='<div class="panel"><button class="btn ghost sm" id="reconcileBack">← Holdings</button><h2>'+esc(model.label)+' ledger reconciliation</h2><p>Compare the native historical ledger with current Schwab holdings and the last year of executions. Corrections record past sales; they do not place orders or turn on trading. Legacy automation has a separate ledger.</p><div id="nativeReconcileBody" role="status">Verifying account, book and execution history…</div></div>';
  $('reconcileBack').onclick=()=>{++RENDER_TOKEN;nativeAccountView(model);$('nativeAccountHoldings').open=true;};
  const host=$('nativeReconcileBody'),selector={accountId:model.accountId,connection:model.connectionKey};
  const current=()=>!stale(token)&&$('nativeReconcileBody')===host;
  try {
    const report=await api('/reconciliation/preview',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(selector)});
    if(!current())return;
    if(report.accountId!==model.accountId||!Array.isArray(report.symbols)||!Array.isArray(report.corrections))throw new Error('The reconciliation preview could not be verified.');
    if(report.status==='no-ledger'){host.innerHTML='<p>No filled engine ledger was found for this account. Manual holdings will not be enrolled automatically.</p>';return;}
    const exceptions=report.symbols.filter(s=>s.action==='refuse');
    host.innerHTML='<p>'+report.corrections.length+' verified historical closes to record · '+exceptions.length+' symbols need review.</p>'+(!report.corrections.length&&!exceptions.length?'<p>The native ledger matches the verified venue history and holdings.</p>':'')+
      (exceptions.length?'<p class="err">Review exceptions will remain unchanged. Missing purchases, transfers and ambiguous matches require separate investigation.</p>':'')+
      '<div style="overflow-x:auto"><table><thead><tr><th>Symbol</th><th>Result</th><th>Detail</th></tr></thead><tbody>'+report.symbols.map(s=>'<tr><td>'+esc(s.symbol)+'</td><td>'+esc(s.action==='book'?'Verified close':s.action==='refuse'?'Needs review':'Matches')+'</td><td>'+esc(s.reason||(s.action==='book'?s.corrections.map(c=>c.filled_qty+' shares sold at '+c.filled_avg_price+' on '+c.created_at).join('; '):'Ledger '+s.ledgerNet+' · Schwab '+s.venueQty))+'</td></tr>').join('')+'</tbody></table></div>'+
      (report.corrections.length?'<p><label><input type="checkbox" id="nativeReconcileConfirm"> I reviewed these historical closes and want to record them in the native ledger.</label></p><button class="btn" id="nativeReconcileApply" disabled>Record verified closes</button>':'');
    if(!$('nativeReconcileApply'))return;
    const apply=$('nativeReconcileApply');
    $('nativeReconcileConfirm').onchange=()=>{apply.disabled=!$('nativeReconcileConfirm').checked;};
    apply.onclick=async()=>{
      apply.disabled=true;
      try {
        const result=await api('/reconciliation/apply',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...selector,fingerprint:report.fingerprint,confirm:true})});
        if(!current())return;
        host.innerHTML='<p>'+esc(String(result.bookedRows))+' historical closes recorded in the native ledger. No broker orders were placed.</p><p>'+esc(String(result.reviewExceptions))+' review exceptions remain. Run another preview to verify the current ledger.</p><button class="btn sm" id="nativeReconcileAgain">Preview again</button>';
        $('nativeReconcileAgain').onclick=()=>nativeReconciliationView(model);
      }catch(error){if(current()){host.innerHTML='<p class="err">'+esc(error.message||'The repair could not be verified.')+'</p><p>Refresh the preview before retrying. A committed repair is idempotent on the next comparison.</p><button class="btn sm" id="nativeReconcileAgain">Refresh preview</button>';$('nativeReconcileAgain').onclick=()=>nativeReconciliationView(model);}}
    };
  }catch(error){if(current())host.innerHTML='<p class="err">'+esc(error.message||'Reconciliation preview unavailable.')+'</p><p>No historical ledger changes were requested.</p>';}
}
