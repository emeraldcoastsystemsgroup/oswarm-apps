const API = '/api/business-ledger';
const $ = (id) => document.getElementById(id);
const money = (cents) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format((Number(cents) || 0) / 100);
const slugify = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);
let books = []; let book = null; let setupData = null; let activeTab = 'reports'; let lastScheduleC = null; let lastSalesTax = { collected_cents: 0 };

async function call(path, options = {}) {
  const res = await fetch(`${API}${path}`, { credentials: 'same-origin', headers: { 'content-type': 'application/json' }, ...options });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.errors?.join('; ') || body.error || `request failed (${res.status})`);
  return body;
}

const say = (text) => { $('status').textContent = text; };
function cell(tag, text, className) { const n = document.createElement(tag); n.textContent = text; if (className) n.className = className; return n; }
function put(id, node) { $(id).replaceChildren(node); }
const emptyNote = (text) => cell('p', text, 'empty');

function table(headers, rows, totalRow) {
  const wrap = document.createElement('div');
  wrap.style.overflowX = 'auto';
  const t = document.createElement('table');
  const head = t.createTHead().insertRow();
  headers.forEach(([label, num]) => head.append(cell('th', label, num ? 'num' : '')));
  const body = t.createTBody();
  rows.forEach((cells) => {
    const r = body.insertRow();
    cells.forEach(([val, num]) => {
      const td = document.createElement('td');
      if (num) td.className = 'num';
      if (val instanceof Node) td.append(val); else td.textContent = String(val);
      r.append(td);
    });
  });
  if (totalRow) { const r = body.insertRow(); r.className = 'total'; totalRow.forEach(([text, num]) => r.append(cell('td', text, num ? 'num' : ''))); }
  wrap.append(t);
  return wrap;
}

function showTab(name) {
  activeTab = name;
  document.querySelectorAll('#tabs .tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  ['reports', 'entry', 'periods', 'reconcile'].forEach((p) => { $(`panel-${p}`).hidden = p !== name; });
  if (name === 'periods' && book) void renderPeriods();
}

async function start() {
  const today = new Date().toISOString().slice(0, 10);
  $('to').value = today; $('je-date').value = today; $('per-key').value = today.slice(0, 7);
  if ($('nec-year')) $('nec-year').value = today.slice(0, 4);
  books = (await call('/books')).books || [];
  if (!books.length) { $('setup').hidden = false; return; }
  const sel = $('bookSelect');
  sel.replaceChildren(...books.map((b) => new Option(b.display_name, b.id)));
  await openBook(books[0]);
}

async function openBook(chosen) {
  book = chosen;
  setupData = await call(`/books/${book.id}/setup`);
  const lineSel = $('line'); const recSel = $('rec-line');
  lineSel.replaceChildren(new Option('Whole company', ''));
  recSel.replaceChildren();
  setupData.business_lines.forEach((b) => { lineSel.append(new Option(b.display_name, b.slug)); recSel.append(new Option(b.display_name, b.slug)); });
  const glSel = $('gl-account');
  if (glSel) {
    const prev = glSel.value;
    glSel.replaceChildren(...(setupData.accounts || []).map((a) => new Option(`${a.code} ${a.name}`, a.code)));
    if (prev && (setupData.accounts || []).some((a) => a.code === prev)) glSel.value = prev;
  }
  $('setup').hidden = true; $('controls').hidden = false; $('tabs').hidden = false;
  resetEntryLines(); showTab(activeTab);
  await render();
}

function readReserveBps() {
  const raw = Number($('tax-reserve-pct')?.value ?? 25);
  const clamped = Number.isFinite(raw) ? Math.min(60, Math.max(0, Math.round(raw))) : 25;
  return clamped * 100;
}

function updateCsvHref() {
  if (!book) return;
  const q = new URLSearchParams({ to: $('to').value });
  if ($('line').value) q.set('business_line', $('line').value);
  $('exportCsv').href = `${API}/books/${book.id}/export/journal.csv?${q}`;
  if ($('exportTbCsv')) $('exportTbCsv').href = `${API}/books/${book.id}/export/trial-balance.csv?${q}`;
  if ($('exportPnlCsv')) $('exportPnlCsv').href = `${API}/books/${book.id}/export/pnl.csv?${q}`;
  if ($('exportBsCsv')) $('exportBsCsv').href = `${API}/books/${book.id}/export/balance-sheet.csv?${q}`;
  updateScheduleCCsvHref();
  update1099CsvHref();
  updateGlCsvHref();
  updateArExportHrefs();
}

function buildArQuery() {
  const q = new URLSearchParams({ to: $('to').value });
  if ($('line').value) q.set('business_line', $('line').value);
  const bucket = $('ar-bucket')?.value || 'all';
  if (bucket && bucket !== 'all') q.set('bucket', bucket);
  const search = ($('ar-search')?.value || '').trim();
  if (search) q.set('q', search);
  return q;
}

function updateArExportHrefs() {
  if (!book) return;
  const q = buildArQuery();
  if ($('exportArCsv')) $('exportArCsv').href = `${API}/books/${book.id}/export/ar-aging.csv?${q}`;
  if ($('exportArJson')) $('exportArJson').href = `${API}/books/${book.id}/export/ar-aging.json?${q}`;
}

function readNecYear() {
  const raw = String($('nec-year')?.value || $('to')?.value?.slice(0, 4) || new Date().getFullYear()).trim();
  return /^\d{4}$/.test(raw) ? raw : String(new Date().getFullYear());
}

function update1099CsvHref() {
  if (!book || !$('export1099Csv')) return;
  const q = new URLSearchParams({ year: readNecYear() });
  if ($('line').value) q.set('business_line', $('line').value);
  $('export1099Csv').href = `${API}/books/${book.id}/export/1099-nec.csv?${q}`;
}

function updateScheduleCCsvHref() {
  if (!book || !$('exportSchedCCsv')) return;
  const q = new URLSearchParams({ to: $('to').value, reserve_bps: String(readReserveBps()) });
  if ($('line').value) q.set('business_line', $('line').value);
  $('exportSchedCCsv').href = `${API}/books/${book.id}/export/schedule-c.csv?${q}`;
}

function updateGlCsvHref() {
  if (!book || !$('exportGlCsv')) return;
  const code = $('gl-account')?.value || '';
  const q = new URLSearchParams({ to: $('to').value });
  if ($('line').value) q.set('business_line', $('line').value);
  if ($('gl-from')?.value) q.set('from', $('gl-from').value);
  if (code) q.set('account_code', code);
  $('exportGlCsv').href = `${API}/books/${book.id}/export/general-ledger.csv?${q}`;
}

async function render(keepStatus = false) {
  updateCsvHref();
  const query = new URLSearchParams({ to: $('to').value });
  if ($('line').value) query.set('business_line', $('line').value);
  try {
    const arQuery = buildArQuery();
    const [pnl, bs, tb, eb, tax, ar, list] = await Promise.all([
      ...['pnl', 'balance-sheet', 'trial-balance', 'earned-budget', 'sales-tax'].map((r) => call(`/books/${book.id}/reports/${r}?${query}`)),
      call(`/books/${book.id}/reports/ar-aging?${arQuery}`),
      call(`/books/${book.id}/entries`),
    ]);
    lastSalesTax = tax;
    renderTiles(pnl, bs, eb); renderPnl(pnl); renderBs(bs); renderTb(tb); renderTaxAr(tax, ar); renderEntries(list.entries);
    await Promise.all([renderScheduleC(), renderForm1099(), renderGeneralLedger()]);
    if (!keepStatus) say('');
  } catch (error) { say(`Could not load the books: ${error.message}`); }
}

function renderTiles(pnl, bs, eb) {
  const tiles = [['Revenue', money(pnl.revenue_cents)], ['Net income', money(pnl.net_income_cents)], ['Cash & assets', money(bs.assets_cents)], [`Marketing budget (${eb.stage.replace('_', ' ')})`, money(eb.available_cents)]];
  $('tiles').replaceChildren(...tiles.map(([label, value]) => { const t = cell('div', '', 'tile'); t.append(cell('b', value), cell('span', label)); return t; }));
}

function renderPnl(pnl) {
  if (!pnl.rows.length) return put('pnl', emptyNote('No income or expenses yet.'));
  put('pnl', table([['Account'], ['Amount', true]], pnl.rows.map((r) => [[`${r.code} ${r.name}`], [money(r.balance_cents), true]]), [['Net income'], [money(pnl.net_income_cents), true]]));
}

function renderBs(bs) {
  const flag = cell('p', bs.balanced ? 'Balanced: assets equal liabilities plus equity.' : 'Out of balance. Check recent entries.', bs.balanced ? 'ok' : 'bad');
  const rows = bs.rows.map((r) => [[`${r.code} ${r.name}`], [money(r.balance_cents), true]]);
  rows.push([['Earnings this year'], [money(bs.current_earnings_cents), true]]);
  const wrap = document.createElement('div'); wrap.append(flag, table([['Account'], ['Balance', true]], rows));
  put('bs', wrap);
}

function renderTb(tb) {
  if (!tb.rows.length) return put('tb', emptyNote('No entries yet.'));
  const rows = tb.rows.map((r) => {
    const btn = cell('button', `${r.code} ${r.name}`, 'link-btn');
    btn.type = 'button';
    btn.dataset.accountCode = r.code;
    btn.addEventListener('click', () => {
      if ($('gl-account')) $('gl-account').value = r.code;
      void renderGeneralLedger();
      $('glCard')?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    });
    return [[btn], [money(r.debit_cents), true], [money(r.credit_cents), true]];
  });
  put('tb', table([['Account'], ['Debits', true], ['Credits', true]], rows, [[tb.balanced ? 'Totals (balanced)' : 'Totals (NOT balanced)'], [money(tb.total_debits_cents), true], [money(tb.total_credits_cents), true]]));
}

async function renderGeneralLedger() {
  if (!book || !$('gl') || !$('gl-account')?.value) return;
  updateGlCsvHref();
  const q = new URLSearchParams({ account_code: $('gl-account').value, to: $('to').value });
  if ($('line').value) q.set('business_line', $('line').value);
  if ($('gl-from')?.value) q.set('from', $('gl-from').value);
  try {
    const gl = await call(`/books/${book.id}/reports/general-ledger?${q}`);
    const summary = cell('div', '', 'gl-summary');
    for (const [k, v] of [
      ['Opening', money(gl.opening_balance_cents)],
      ['Debits', money(gl.total_debits_cents)],
      ['Credits', money(gl.total_credits_cents)],
      ['Closing', money(gl.closing_balance_cents)],
    ]) {
      const chip = cell('span', `${k}: ${v}`, 'badge');
      summary.append(chip);
    }
    const wrap = document.createElement('div');
    wrap.append(summary);
    if (!gl.rows.length) {
      wrap.append(emptyNote('No activity in this account for the selected window.'));
    } else {
      const rows = gl.rows.map((r) => [
        [String(r.entry_number)], [r.entry_date], [r.business_line], [r.description || r.memo || ''],
        [money(r.debit_cents), true], [money(r.credit_cents), true], [money(r.running_balance_cents), true],
      ]);
      wrap.append(table([['#'], ['Date'], ['Line'], ['Description'], ['Debit', true], ['Credit', true], ['Running balance', true]], rows, [
        ['Closing'], [gl.to || ''], [''], [''],
        [money(gl.total_debits_cents), true], [money(gl.total_credits_cents), true], [money(gl.closing_balance_cents), true],
      ]));
    }
    put('gl', wrap);
  } catch (err) {
    put('gl', emptyNote(`Could not load account register: ${err.message}`));
  }
}

const AR_BUCKET_LABELS = { current: 'Current', d1_30: '1–30 days', d31_60: '31–60 days', d61_90: '61–90 days', d90_plus: '90+ days' };

function buildArSummaryChips(ar) {
  const summary = cell('div', '', 'gl-summary');
  const openCount = Number(ar.total_open_count ?? (ar.open || []).length);
  const filteredCount = Number(ar.filtered_count ?? (ar.open || []).length);
  const overdueCents = Number(ar.overdue_total_cents || 0);
  const overdueCount = Number(ar.overdue_count || 0);
  summary.append(
    cell('span', `Open invoices: ${filteredCount} of ${openCount}`, 'badge'),
    cell('span', `Filtered AR: ${money(ar.filtered_total_cents ?? ar.total_open_cents)}`, 'badge'),
    cell('span', `Overdue: ${money(overdueCents)} (${overdueCount})`, `badge ${overdueCents > 0 ? 'bad' : 'ok'}`),
  );
  return summary;
}

function renderTaxAr(tax, ar) {
  const b = ar.buckets || {};
  const rows = [
    [['Sales tax collected (YTD)'], [money(tax.collected_cents), true]],
    [['AR Current'], [money(b.current), true]], [['AR 1–30 days'], [money(b.d1_30), true]],
    [['AR 31–60 days'], [money(b.d31_60), true]], [['AR 61–90 days'], [money(b.d61_90), true]], [['AR 90+ days'], [money(b.d90_plus), true]],
  ];
  const wrap = document.createElement('div');
  wrap.append(buildArSummaryChips(ar), table([['Metric'], ['Amount', true]], rows, [['Total open AR'], [money(ar.total_open_cents), true]]));
  const open = Array.isArray(ar.open) ? ar.open : [];
  if (open.length) {
    const invRows = open.map((r) => [[r.invoice_id], [r.customer_ref], [AR_BUCKET_LABELS[r.bucket] || r.bucket], [String(r.days_past_due || 0), true], [money(r.balance_cents), true]]);
    wrap.append(table([['Invoice'], ['Customer'], ['Bucket'], ['Days overdue', true], ['Balance', true]], invRows, [['Filtered total'], [''], [''], [''], [money(ar.filtered_total_cents ?? ar.total_open_cents), true]]));
  } else if ((ar.filters?.bucket && ar.filters.bucket !== 'all') || ar.filters?.q) {
    wrap.append(emptyNote('No open invoices match this AR filter.'));
  }
  put('taxAr', wrap);
}

async function renderArAging() {
  if (!book || !$('taxAr')) return;
  updateArExportHrefs();
  try {
    const ar = await call(`/books/${book.id}/reports/ar-aging?${buildArQuery()}`);
    renderTaxAr(lastSalesTax, ar);
  } catch (err) {
    put('taxAr', emptyNote(`Could not load AR aging: ${err.message}`));
  }
}

function buildScheduleCSummaryChips(sc) {
  const sa = sc.tax_set_aside;
  const summary = cell('div', '', 'gl-summary');
  const statusLabel = sa.status === 'funded' ? 'Funded' : sa.status === 'no_taxable_profit' ? 'No taxable profit' : `Shortfall: ${money(sa.shortfall_cents)}`;
  const chips = [
    [`Schedule C net profit: ${money(sc.net_profit_cents)}`, 'badge'],
    [`Target (${(sa.reserve_bps / 100).toFixed(0)}%): ${money(sa.recommended_reserve_cents)}`, 'badge'],
    [`1010 reserve: ${money(sa.tax_reserve_balance_cents)}`, 'badge'],
    [statusLabel, `badge ${sa.status === 'shortfall' ? 'bad' : 'ok'}`],
    [`Est. quarterly: ${money(sa.quarterly_installment_cents)}`, 'badge'],
  ];
  for (const [text, cls] of chips) summary.append(cell('span', text, cls));
  return summary;
}

async function renderScheduleC() {
  if (!book || !$('scheduleC')) return;
  updateScheduleCCsvHref();
  const q = new URLSearchParams({ to: $('to').value, reserve_bps: String(readReserveBps()) });
  if ($('line').value) q.set('business_line', $('line').value);
  try {
    const sc = await call(`/books/${book.id}/reports/schedule-c?${q}`);
    lastScheduleC = sc;
    const wrap = document.createElement('div');
    wrap.append(buildScheduleCSummaryChips(sc));
    const stageBtn = $('stageReserveTransfer');
    const canStage = Boolean(sc.tax_set_aside.shortfall_cents > 0 && setupData?.accounts?.some((a) => a.system_role === 'tax_reserve') && setupData?.accounts?.some((a) => a.system_role === 'operating_cash'));
    if (stageBtn) stageBtn.hidden = !canStage;
    if (!sc.tax_lines.length) {
      wrap.append(emptyNote('No Schedule C income or expense activity in this window.'));
    } else {
      const rows = sc.tax_lines.map((t) => [[t.tax_line], [t.label], [t.accounts.map((a) => a.code).join(', ')], [money(t.amount_cents), true]]);
      wrap.append(table([['Line'], ['Schedule C category'], ['Accounts'], ['Amount', true]], rows, [['Line 31'], ['Net profit or loss'], [''], [money(sc.net_profit_cents), true]]));
    }
    wrap.append(cell('p', sc.tax_set_aside.advisory_note, 'sub'));
    put('scheduleC', wrap);
  } catch (err) {
    put('scheduleC', emptyNote(`Could not load Schedule C summary: ${err.message}`));
  }
}

function stageTaxReserveTransfer() {
  const shortfall = lastScheduleC?.tax_set_aside?.shortfall_cents || 0;
  const reserveAcc = setupData?.accounts?.find((a) => a.system_role === 'tax_reserve');
  const cashAcc = setupData?.accounts?.find((a) => a.system_role === 'operating_cash');
  if (shortfall <= 0 || !reserveAcc || !cashAcc) return;
  const lineSlug = $('line').value || setupData?.business_lines?.[0]?.slug || '';
  const dollars = (shortfall / 100).toFixed(2);
  resetEntryLines();
  const rows = [...$('je-lines').querySelectorAll('.je-line')];
  rows[0].querySelector('[data-f="account_id"]').value = reserveAcc.id;
  rows[0].querySelector('[data-f="business_line"]').value = lineSlug;
  rows[0].querySelector('[data-f="debit"]').value = dollars;
  rows[0].querySelector('[data-f="description"]').value = 'Tax reserve set-aside';
  rows[1].querySelector('[data-f="account_id"]').value = cashAcc.id;
  rows[1].querySelector('[data-f="business_line"]').value = lineSlug;
  rows[1].querySelector('[data-f="credit"]').value = dollars;
  rows[1].querySelector('[data-f="description"]').value = 'Transfer to tax reserve savings';
  $('je-memo').value = `Tax reserve set-aside (${(lastScheduleC.tax_set_aside.reserve_bps / 100).toFixed(0)}%)`;
  $('je-confirm').checked = false;
  updateBalanceBadge();
  showTab('entry');
  say(`Staged balanced ${money(shortfall)} transfer to 1010 Tax Reserve Savings — review and confirm to post.`);
}

function build1099SummaryChips(r) {
  const summary = cell('div', '', 'gl-summary');
  for (const [label, val, tone] of [
    [`${r.tax_year} Threshold`, money(r.threshold_cents), ''],
    ['Subcontractor paid', money(r.total_paid_cents), ''],
    ['1099-NEC required', `${r.reportable_vendor_count} (${money(r.reportable_total_cents)})`, r.reportable_vendor_count > 0 ? 'ok' : ''],
    ...(r.unassigned_cents !== 0 ? [['Missing vendor tag', money(r.unassigned_cents), 'bad']] : []),
  ]) {
    summary.append(cell('span', `${label}: ${val}`, tone ? `badge ${tone}` : 'badge'));
  }
  return summary;
}

async function renderForm1099() {
  if (!book || !$('form1099')) return;
  update1099CsvHref();
  const q = new URLSearchParams({ year: readNecYear() });
  if ($('line').value) q.set('business_line', $('line').value);
  try {
    const r = await call(`/books/${book.id}/reports/1099-nec?${q}`);
    const wrap = document.createElement('div');
    wrap.append(build1099SummaryChips(r));
    if (!r.vendors.length) {
      wrap.append(emptyNote('No tagged subcontractor (5200) payments in this tax year yet. Tag a vendor on a 5200 journal line to track 1099-NEC thresholds.'));
    } else {
      const rows = r.vendors.map((v) => [
        [v.vendor_ref], [String(v.payment_count), true], [money(v.total_cents), true],
        [cell('span', v.requires_1099 ? '1099-NEC required' : `Below (${money(v.remaining_to_threshold_cents)} left)`, v.requires_1099 ? 'ok' : 'empty')],
        [v.last_paid_date || ''],
      ]);
      wrap.append(table([['Vendor'], ['Payments', true], ['Total paid', true], ['Status'], ['Last paid']], rows, [
        ['Reportable total'], [String(r.reportable_vendor_count), true], [money(r.reportable_total_cents), true], ['>= threshold'], [''],
      ]));
    }
    wrap.append(cell('p', r.advisory_note, 'sub'));
    put('form1099', wrap);
  } catch (err) {
    put('form1099', emptyNote(`Could not load 1099-NEC worksheet: ${err.message}`));
  }
}

function renderEntries(entries) {
  if (!entries.length) return put('entries', emptyNote('No entries yet.'));
  const rows = entries.slice(0, 30).map((e) => {
    const act = e.reverses_entry_id ? cell('span', 'Reversal', 'empty') : (() => {
      const btn = cell('button', 'Reverse', 'btn secondary small'); btn.type = 'button';
      btn.addEventListener('click', () => void reverseEntry(e.id, e.entry_number, btn));
      return btn;
    })();
    return [[String(e.entry_number)], [e.entry_date], [e.memo || e.event_type || ''], [money(e.total_cents), true], [act]];
  });
  put('entries', table([['#'], ['Date'], ['Memo'], ['Amount', true], ['Action']], rows));
}

async function reverseEntry(entryId, num, btn) {
  if (btn.dataset.armed !== '1') { btn.dataset.armed = '1'; btn.textContent = 'Confirm reverse'; return; }
  btn.disabled = true;
  try {
    await call(`/books/${book.id}/entries/${entryId}/reverse`, { method: 'POST', body: JSON.stringify({ confirm: true, entry_date: $('to').value }) });
    say(`Posted immutable reversal for entry #${num}.`);
    await render(true);
  } catch (err) { say(`Could not reverse entry #${num}: ${err.message}`); btn.disabled = false; btn.dataset.armed = '0'; btn.textContent = 'Reverse'; }
}

function addEntryRow() {
  const row = document.createElement('div'); row.className = 'je-line';
  const acc = document.createElement('select'); acc.setAttribute('aria-label', 'Account'); acc.dataset.f = 'account_id';
  (setupData?.accounts || []).forEach((a) => acc.append(new Option(`${a.code} ${a.name}`, a.id)));
  const bl = document.createElement('select'); bl.setAttribute('aria-label', 'Business line'); bl.dataset.f = 'business_line';
  (setupData?.business_lines || []).forEach((b) => bl.append(new Option(b.display_name, b.slug)));
  const dr = Object.assign(document.createElement('input'), { type: 'number', step: '0.01', min: '0', placeholder: 'Debit $' }); dr.setAttribute('aria-label', 'Debit amount'); dr.dataset.f = 'debit';
  const cr = Object.assign(document.createElement('input'), { type: 'number', step: '0.01', min: '0', placeholder: 'Credit $' }); cr.setAttribute('aria-label', 'Credit amount'); cr.dataset.f = 'credit';
  const desc = Object.assign(document.createElement('input'), { type: 'text', placeholder: 'Description', maxLength: 200 }); desc.setAttribute('aria-label', 'Line description'); desc.dataset.f = 'description';
  const vendor = Object.assign(document.createElement('input'), { type: 'text', placeholder: 'Vendor (1099)', maxLength: 120 }); vendor.setAttribute('aria-label', 'Vendor or 1099 payee'); vendor.dataset.f = 'vendor_ref';
  const rm = cell('button', '×', 'btn secondary small'); rm.type = 'button'; rm.setAttribute('aria-label', 'Remove line'); rm.addEventListener('click', () => { row.remove(); updateBalanceBadge(); });
  [dr, cr].forEach((el) => el.addEventListener('input', updateBalanceBadge));
  row.append(acc, bl, dr, cr, desc, vendor, rm);
  $('je-lines').append(row);
  updateBalanceBadge();
}

function resetEntryLines() { $('je-lines').replaceChildren(); addEntryRow(); addEntryRow(); }

function readEntryLines() {
  return [...$('je-lines').querySelectorAll('.je-line')].map((row) => {
    const val = (f) => row.querySelector(`[data-f="${f}"]`)?.value || '';
    const vendorRef = val('vendor_ref').trim();
    return {
      account_id: val('account_id'), business_line: val('business_line'),
      debit_cents: Math.round((Number(val('debit')) || 0) * 100), credit_cents: Math.round((Number(val('credit')) || 0) * 100),
      description: val('description').trim(), ...(vendorRef ? { vendor_ref: vendorRef } : {}),
    };
  }).filter((l) => l.debit_cents > 0 || l.credit_cents > 0);
}

function updateBalanceBadge() {
  const lines = readEntryLines();
  const dr = lines.reduce((s, l) => s + l.debit_cents, 0); const cr = lines.reduce((s, l) => s + l.credit_cents, 0);
  const diff = dr - cr; const badge = $('je-balance');
  badge.textContent = diff === 0 ? `Balanced (${money(dr)})` : `Out of balance by ${money(Math.abs(diff))}`;
  badge.className = `badge ${diff === 0 && dr > 0 ? 'ok' : 'bad'}`;
}

async function submitEntry(event) {
  event.preventDefault();
  const lines = readEntryLines();
  if (lines.length < 2) { say('Enter at least two debit/credit lines.'); return; }
  try {
    const res = await call(`/books/${book.id}/entries`, { method: 'POST', body: JSON.stringify({ confirm: $('je-confirm').checked, entry_date: $('je-date').value, memo: $('je-memo').value.trim(), lines }) });
    say(`Posted entry #${res.entry_number}.`); $('je-memo').value = ''; $('je-confirm').checked = false; resetEntryLines(); showTab('reports'); await render(true);
  } catch (err) { say(`Entry refused: ${err.message}`); }
}

async function renderPeriods() {
  try {
    const data = await call(`/books/${book.id}/periods`);
    const pRows = (data.periods || []).map((p) => [[p.period_key], [p.status], [String(p.changed_at || '').slice(0, 10)]]);
    put('periods-list', pRows.length ? table([['Month'], ['Status'], ['Updated']], pRows) : emptyNote('All months are currently open.'));
  } catch (err) { say(`Could not load periods: ${err.message}`); }
}

async function submitPeriod(event) {
  event.preventDefault();
  try {
    await call(`/books/${book.id}/periods/${$('per-key').value.trim()}`, { method: 'POST', body: JSON.stringify({ confirm: true, status: $('per-status').value, reason: $('per-reason').value.trim() }) });
    say(`Updated period ${$('per-key').value.trim()} to ${$('per-status').value}.`); $('per-reason').value = ''; await renderPeriods();
  } catch (err) { say(`Period update refused: ${err.message}`); }
}

async function submitReconcile(event) {
  event.preventDefault();
  const bl = $('rec-line').value;
  const rows = $('rec-csv').value.split('\n').map((l) => l.trim()).filter(Boolean).map((line) => {
    const [entry_date, amount, account_code, ...rest] = line.split(',').map((s) => s.trim());
    return { entry_date, amount_cents: Math.round(Number(amount) * 100), account_code, memo: rest.join(', '), business_line: bl };
  });
  try {
    const res = await call(`/books/${book.id}/reconcile/import`, { method: 'POST', body: JSON.stringify({ confirm: $('rec-confirm').checked, rows }) });
    say(`Reconciled and posted ${res.posted_count} bank row(s)${res.errors?.length ? ` (${res.errors.length} skipped)` : ''}.`);
    $('rec-csv').value = ''; $('rec-confirm').checked = false; showTab('reports'); await render(true);
  } catch (err) { say(`Reconciliation refused: ${err.message}`); }
}

async function createBook(event) {
  event.preventDefault();
  const button = event.submitter; button.disabled = true;
  const names = $('lines').value.split('\n').map((s) => s.trim()).filter(Boolean);
  try {
    await call('/books', { method: 'POST', body: JSON.stringify({ confirm: true, slug: slugify($('legal_name').value.trim()) || 'company', display_name: $('legal_name').value.trim(), legal_name: $('legal_name').value.trim(), business_lines: names.map((n) => ({ slug: slugify(n), display_name: n })) }) });
    books = (await call('/books')).books || [];
    $('bookSelect').replaceChildren(...books.map((b) => new Option(b.display_name, b.id)));
    await openBook(books[0]); say('Book created with its chart of accounts.');
  } catch (error) { say(`Could not create the book: ${error.message}`); } finally { button.disabled = false; }
}

$('setup-form').addEventListener('submit', createBook);
$('bookSelect').addEventListener('change', () => { const b = books.find((x) => x.id === $('bookSelect').value); if (b) void openBook(b); });
$('line').addEventListener('change', () => void render(false)); $('to').addEventListener('change', () => void render(false));
$('gl-account')?.addEventListener('change', () => void renderGeneralLedger());
$('gl-from')?.addEventListener('change', () => void renderGeneralLedger());
$('tax-reserve-pct')?.addEventListener('change', () => void renderScheduleC());
$('nec-year')?.addEventListener('change', () => void renderForm1099());
$('ar-bucket')?.addEventListener('change', () => void renderArAging());
$('ar-search')?.addEventListener('input', () => void renderArAging());
$('stageReserveTransfer')?.addEventListener('click', stageTaxReserveTransfer);
$('je-add').addEventListener('click', addEntryRow); $('entry-form').addEventListener('submit', submitEntry);
$('period-form').addEventListener('submit', submitPeriod); $('reconcile-form').addEventListener('submit', submitReconcile);
document.querySelectorAll('#tabs .tab').forEach((btn) => btn.addEventListener('click', () => showTab(btn.dataset.tab)));
start().catch((error) => say(`Could not open the ledger: ${error.message}`));
