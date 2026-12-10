/** CHANGE LOG
 * 17 | maintainer@emeraldcoastsystemsgroup.com | 1.82.5: execute bulk `remove` and `putback` (plus multi-row `pin`, `save`, and `markApplied`) via one `CareerJobActions.batchStatus(...)` call instead of 1-by-1 `CareerBulkQueue` items, pass `exclude=` from `CareerPendingWrites.pendingOverlay()` on `GET /jobs` in `fetchAll()`, release row/bulk controls immediately upon `careerWaiting`, and add a 1-click Auto-submit on Chrome icon button (`data-table-autosubmit`) on every active row with a prepared résumé.
 * 16 | maintainer@emeraldcoastsystemsgroup.com | 1.82.4: decorate CAPTCHA-blocked rows (`failedCaptcha` / CAPTCHA `failedReason`) with `data-captcha-blocked="true"`, `title`, and `data-captcha-tip` (`CAPTCHA_RESTART_TIP`) on both the `!` Status button and Open action button.
 * 15 | maintainer@emeraldcoastsystemsgroup.com | 1.82.1: add per-job question answering + 1-click resubmit on errored rows and bulk selections (`?N` row button `data-table-questions`, `!` issue shortcut, and bulk `Answer questions` `data-bulk="answerQuestions"` opening strictly one job's unique questions at a time via `CareerAnswersReview.openForJobs`).
 * 14 | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: add super-slim sortable 3-icon `Status` column (`!` Issue, `⚠` Warning, `✓` Complete), default Prepared Table view to Status order so failed attempts lead, replace verbose multi-line date prose in Table cells with compact `Saved` / `Prepared` / `Submitted` short dates (keeping full details in `title` tooltips), and wire Complete rows to gray out in place while keeping view-only document review (`?documents=1` in Applications) one click away.
 * 13 | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: default New matches Table view to Date posted (newest first), add explicit Sort selector (`#jtSortBar`) in the table filter bar and sync `#sort` in "Sort and filter", hide finished-only status clutter in `#bulkProgress`, and show specific action labels + companies instead of vague "Other changes".
 * 12 | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: add desktop Table view on New matches (`STAGE_ACTIONS.matches` with Posted column, Min match filter, and compact single-line 📌 / Save / Open / Dismiss icons + bulk Save selected), replace the `Open` word button with a single-line icon button across Table rows, and swap to an animated In-Progress spinner icon (`data-in-progress="true"`) whenever background generation is running or queued.
 * 11 | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: unify bulk/row actions (`Submit with Chrome`, `Submit with Orbit`, `Mark as submitted`, and mutually exclusive `Prepare résumé` vs `Regenerate résumé`), rename `Getting ready` -> `Prepared`, remove duplicate Stage filter, and render compact single-line `📌` icon pins.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Lane CAREER-CONCURRENT (Roger, 2026-11-25: "when im batch running resumes and trying to look for jobs i cant post them .. hit save... ect.."): the bulk queue's own writes are batch work (careerBatch, and CareerJobActions.batch for promote and prepare), and it is told how many of the person's changes are waiting to save (tools/career-pending-writes.js), so it starts no preparation until they have. Guard: tests/career-concurrent-writes.test.mjs.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Lane CAREER-REGEN (Roger, 2026-11-21: 200 applications by Monday; his open jobs need new documents): Generate again (N), a bulk action of Saved and Getting ready in the Table and the List, where N counts the selected jobs that have documents and are not applied or removed; it hands them to tools/career-regenerate.js, which asks once and queues them in his store. The List's rows of those stages can now always be selected (Generate again needs no computer); its bar offers Fill in several on my Chrome (while offered) and Generate again. Guard: tests/career-regenerate-browser.test.mjs.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Lane APPLY-BATCH (Roger, 2026-11-21: "i really need to be able to post 200 resumes by monday"): Fill in several on my Chrome, the bulk action of Saved and Getting ready when his Job Apply computer reports browser-apply (the filled button of Getting ready). It hands every selected job to tools/career-apply-batch.js, whose approval sheet says which still need documents and offers Prepare them (this table's own Prepare applications for those jobs). The List can select too: while the action is offered, each List row of those stages has the same checkbox (the page draws it, CareerJobsTable.picks), the selection is this module's, and the List's bar offers only Fill in several on my Chrome.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | 1.68.9: Bulk Send names the person's chosen Job Apply connected device when asking to send approved applications.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | 1.68.1 (Roger, 2026-11-16: "when i click prepare application i still need the option of 'Other experience · optional — Agentic Federal | oshal (open-source)' to be selectable. this is not a choice in bulk edit"): Prepare applications asks first. One step lists the person's Other experience as the application page does ("Other experience · optional", each entry with its organization), under "Include in every selected application", with the count in its title and its button ("Prepare 4 applications") and the jobs left out; the entries the person prepared their last application with are ticked (GET /experience-bank?summary=1 last). Nothing is queued until Prepare is pressed; Cancel, Escape or a failed read queue nothing and say so. Each queued preparation carries exactly the ticked entries (CareerBulkQueue saves them on the job's tailoring before it is prepared), and the line after says which. Guard: tests/career-prepare-other-experience-browser.test.mjs.
 * 1 | maintainer@emeraldcoastsystemsgroup.com | 1.68.0 (Roger, 2026-11-16, 194 saved jobs on My jobs: "a consolidated job view where i can select multiple rows on a table and push all the applications to prepare application that i select ... bulk select for all of the subsequent screens as well"; and "the job location doesnt transfer to the my jobs page and i cant look at jobs near me"). A Table view beside the List on Saved, Getting ready, Removed, Applied, Interviewing, Offer and Closed, remembered per person in their own browser storage. One row per job with Company, Title, Location, Match, Stage, Saved and Résumé; every column sorts; filters for distance (within 10, 25, 50 or 100 miles, or Remote), résumé and stage. A checkbox on each row, select all of what the filters show (indeterminate when part is chosen, Shift for a range) and a running count. A bar with the stage's bulk actions: Saved prepares applications, removes, or moves to Getting ready; Getting ready sends from the person's computer, prepares again or removes; Removed puts back or prepares; Applications move between Interviewing, Offer and Closed. Prepare and every move run through CareerBulkQueue (each job's own writes, at most two preparations at a time), with progress on each row and overall, Cancel for what is queued, Resume after a pause and Clear. Send reads each job's exact packet, then asks once with the count and the companies and sends nothing until the person ticks the approval and presses Send. At phone width the table is a selectable list with the same actions. Guard: tests/career-jobs-table-browser.test.mjs.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.38 (see career-job-lists.js 36): readComputer is public, so the bar's Fill in several on my Chrome is read again once the person picks the computer Career applies from on My jobs.
 * 8 | maintainer@emeraldcoastsystemsgroup.com | Add sortable Prepared column and phone prepared line ("Prepared Dec 4, 3:20 PM" / "Not prepared" + earlier-day "Older date — Generate again" marker) plus "posted N days ago" age display across Table rows and phone cards.
 * 10 | maintainer@emeraldcoastsystemsgroup.com | 1.81.5: keep pinned jobs at the top of Table and Phone card views regardless of active column sort, with one-click row/card pin toggles (`data-table-pin`) and bulk Pin/Unpin actions.
 * 9 | maintainer@emeraldcoastsystemsgroup.com | 1.81.3: show "Résumé generated <Mon D, YYYY>" and "Cover letter dated <Mon D, YYYY>" on unapplied earlier-day packets in the Prepared column and phone cards without any "Older date — Generate again" badge.
 */
(function (root) {
  'use strict';
  const API = '/api/career-hunter';
  const CAPTCHA_RESTART_TIP = 'Blocked by CAPTCHA — stay available at your browser to solve the CAPTCHA within the 5-minute window so Career can pick back up and continue automatically.';
  const CAPTCHA_RE = /\bcaptcha\b|verify you are human|check that you are a person|solve the (?:site['’]s )?(?:captcha )?check|site['’]s check/i;
  const isCaptchaJob = (job) => job?.failedCaptcha === true || (job?.failedApply === true && CAPTCHA_RE.test(String(job?.failedReason || '')));
  const DONE = new Set(['applied', 'interview', 'offer', 'rejected']), READY = new Set(['promoted', 'generated', 'deferred']);
  const DETAIL_FAILURES = new Set(['job_details_unavailable', 'job_context_unavailable']);
  /** The stages a job can be in, in the order a job moves, as a person reads them. */
  const STAGE_ORDER = ['Saved', 'Prepared', 'Applied', 'Interviewing', 'Offer', 'Closed', 'Removed'];
  const STATUS_STAGE = { applied: 'Applied', interview: 'Interviewing', offer: 'Offer', rejected: 'Closed', dismissed: 'Removed' };
  /** Moves a job can make, the body its own page or row sends, and the word for it done. */
  const MOVES = {
    queue: { label: 'Prepared', body: { status: 'promoted', favorite: true }, done: 'Moved to Prepared' },
    interview: { label: 'Interviewing', body: { status: 'interview' }, done: 'Moved to Interviewing' },
    offer: { label: 'Offer', body: { status: 'offer' }, done: 'Moved to Offer' },
    rejected: { label: 'Closed', body: { status: 'rejected' }, done: 'Moved to Closed' },
  };
  /** Each stage's bulk actions; the first named is the stage's filled button. */
  const STAGE_ACTIONS = {
    matches: { buttons: ['save', 'prepare', 'remove'], moves: [] },
    saved: { buttons: ['prepare', 'fill', 'send', 'markApplied', 'regenerate', 'remove', 'archive'], moves: [] },
    queue: { buttons: ['fill', 'send', 'markApplied', 'prepare', 'regenerate', 'remove', 'archive'], moves: [] },
    dismissed: { buttons: ['putback', 'prepare', 'archive'], moves: [] }, status: { buttons: ['archive'], moves: ['interview', 'offer', 'rejected'] },
    interview: { buttons: ['archive'], moves: ['offer', 'rejected'] }, offer: { buttons: ['archive'], moves: ['interview', 'rejected'] },
    closed: { buttons: ['archive'], moves: ['interview', 'offer'] },
  };
  const LABELS = { answerQuestions: 'Answer questions', save: 'Save selected', prepare: 'Prepare applications', remove: 'Remove', archive: 'Remove & archive', putback: 'Put back in Saved', send: 'Submit with Orbit', fill: 'Submit with Chrome', markApplied: 'Mark as submitted', regenerate: 'Regenerate résumé', pin: 'Pin', unpin: 'Unpin' };
  /** The stages whose List rows can be selected, for Fill in several on my Chrome and Generate again. */
  const LIST_PICKS = new Set(['saved', 'queue']);
  const MILES = [10, 25, 50, 100], PER = 300, MOST = 2000;
  const APPLICATIONS_STAGES = new Set(['status', 'interview', 'offer', 'closed']);
  const BASE_COLUMNS = [['status', 'Status'], ['company', 'Company'], ['title', 'Title'], ['location', 'Location'], ['match', 'Match'], ['saved', 'Saved']];
  const MATCH_COLUMNS = [['company', 'Company'], ['title', 'Title'], ['location', 'Location'], ['match', 'Match'], ['posted', 'Posted']];
  const isMatchesStage = () => Boolean(S.deps && S.deps.stage === 'matches');
  const isApplicationsStage = () => Boolean(S.deps && APPLICATIONS_STAGES.has(S.deps.stage));
  const tableAllowed = () => Boolean(S.deps && STAGE_ACTIONS[S.deps.stage] && !(S.deps.stage === 'matches' && phone.matches));
  function showPreparedColumn(rows) {
    const st = S.deps && S.deps.stage;
    if (st === 'matches') return false;
    if (st && st !== 'saved' && st !== 'dismissed') return true;
    return (rows || S.rows).some((job) => Boolean(job.has_resume || job.prepared_at || job.resume_generated_at || job.generated_at || (root.CareerJobActions?.activeGeneration?.(job.id, job)?.active) || (S.queue && S.queue.latest(job.id))));
  }
  function activeColumns(rows) {
    if (isMatchesStage()) return MATCH_COLUMNS;
    const cols = showPreparedColumn(rows) ? [...BASE_COLUMNS, ['prepared', 'Prepared']] : [...BASE_COLUMNS];
    if (isApplicationsStage()) cols.push(['submitted', 'Submitted']);
    return cols;
  }
  const esc = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (id) => root.document.getElementById(id);
  const S = { deps: null, layout: 'list', rows: [], questionsByJob: new Map(), selected: new Set(), anchor: null, sort: { key: 'match', dir: -1 },
    filter: { within: '', resume: '', stage: '', attempt: '', minMatch: '', days: '' }, home: null, epoch: 0, queue: null, error: '', loading: false, reloadTimer: null, genPollTimer: null, ended: new Set(), computer: null, fill: false, availability: null, shift: false, busy: false };
  const phone = typeof root.matchMedia === 'function' ? root.matchMedia('(max-width: 640px)') : { matches: false, addEventListener() {} };

  /** @description Read a remembered value from the person's own storage; '' when the browser refuses. */
  function recall(key) { try { return key ? root.localStorage.getItem(key) || '' : ''; } catch (_) { return ''; } }
  /** @description Remember a value in the person's own storage; nothing happens when the browser refuses. */
  function keep(key, value) { try { if (key) root.localStorage.setItem(key, value); } catch (_) { /* the view still switches for this visit */ } }
  const viewKey = () => (S.deps && S.deps.owner ? 'career-jobs-view:v1:' + S.deps.owner : '');

  /** @description The stage a job is in, in a person's words. @param {object} job @returns {string} */
  function stageOf(job) { return STATUS_STAGE[job.status] || ((job.has_resume || job.status === 'generated') ? 'Prepared' : 'Saved'); }
  /** @description The words for an engine reason, the paste words for a job Career could not read. */
  function reasonWords(code, job) {
    const actions = root.CareerJobActions; if (!actions) return '';
    return DETAIL_FAILURES.has(code) && !/\S/.test(String(job.description || '')) ? actions.DETAILS_NEEDED : actions.message(code);
  }
  /** @description Whether Career says it cannot read this job until its description is pasted. */
  function unread(job) { return Boolean((root.CareerJobActions && root.CareerJobActions.detailsNeeded(job)) || (typeof job.details_needed === 'string' && job.details_needed.trim())); }

  /**
   * @description A job's résumé, as the job's own record says it: prepared, being prepared, failed with its reason, or not yet.
   * @param {object} job A job from GET /jobs.
   * @returns {{kind:string, word:string, reason:string}}
   */
  function resumeOf(job) {
    const board = job.board || {}, draft = board.generationDraft || {};
    if (draft.state === 'requested' && !(board.requestId === draft.requestId && board.completedAt)) return { kind: 'running', word: 'Preparing…', reason: '' };
    if (job.has_resume) return { kind: 'done', word: 'Prepared', reason: '' };
    if (board.phase === 'failed' && board.completedAt) return { kind: 'failed', word: 'Failed', reason: reasonWords(board.error, job) };
    if (unread(job)) return { kind: 'none', word: 'Needs the job description', reason: '' };
    return { kind: 'none', word: 'Not prepared', reason: '' };
  }
  /** @description The queue's word for a job's résumé while it is queued, preparing or just ended; otherwise the job's own. */
  function resumeShown(job) {
    const item = S.queue && S.queue.latest(job.id);
    // A preparation the queue saw finish reads Prepared at once; the stage is read again a moment later.
    if (item && item.kind === 'prepare' && (['queued', 'running', 'failed'].includes(item.state) || (item.state === 'done' && !job.has_resume))) {
      const said = root.CareerBulkQueue.words(item);
      // A row says why only when it failed; waiting is said once, in the overall line.
      return { kind: item.state, word: said.word, reason: item.state === 'failed' ? said.reason : '' };
    }
    return resumeOf(job);
  }
  /** @description The words of a move or send the queue holds for a job, shown in its Stage cell, or ''. */
  function stageNote(job) {
    const item = S.queue && S.queue.latest(job.id);
    if (!item || item.kind === 'prepare' || !['queued', 'running', 'failed'].includes(item.state)) return '';
    const said = root.CareerBulkQueue.words(item);
    return item.state === 'queued' ? 'Queued: ' + (item.label || said.word) : said.word + (said.reason ? ': ' + said.reason : '');
  }

  /**
   * @description Where a job is, for the Location column: Remote, the place with its distance from home, or Location unknown.
   * @param {object} job A job with location, workplaceType and distanceMiles.
   * @returns {{word:string, miles:number|null, remote:boolean}}
   */
  function placeOf(job) {
    const remote = job.workplaceType === 'remote' || (job.workplaceType == null && Number(job.remote) === 1);
    const miles = Number.isFinite(Number(job.distanceMiles)) && job.distanceMiles !== null && job.distanceMiles !== '' ? Number(job.distanceMiles) : null;
    if (remote) return { word: 'Remote', miles: null, remote: true };
    const where = String(job.location || '').trim(), hybrid = job.workplaceType === 'hybrid' ? ' · Hybrid' : '';
    if (!where) return { word: 'Location unknown' + hybrid, miles, remote: false };
    // Miles as the List says them (career-job-place.js): one decimal at most, "from home".
    return { word: where + hybrid + (miles != null ? ' · ' + Number(miles.toFixed(1)) + ' mi from home' : ''), miles, remote: false };
  }
  function shortDate(ms) {
    if (!Number.isFinite(ms)) return '—';
    const d = new Date(ms), sameYear = d.getFullYear() === new Date().getFullYear();
    return new Intl.DateTimeFormat(undefined, sameYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: '2-digit' }).format(d);
  }
  function fullDate(ms) { return Number.isFinite(ms) ? new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(ms)) : ''; }
  /** @description When the person saved the job, as a time; null when unknown. */
  function savedTime(job) { const at = Date.parse((job.board && job.board.savedAt) || ''); return Number.isFinite(at) ? at : null; }
  function savedWords(job) { const at = savedTime(job); return at == null ? '—' : shortDate(at); }
  function submittedTime(job) { return parseUtcMs(job.applied_at); }
  function submittedWords(job) { const at = submittedTime(job); return at == null ? '—' : shortDate(at); }
  function postedTime(job) {
    const raw = String(job.posted_date || job.posted_at || job.first_seen_at || '').trim();
    const ms = !raw ? NaN : /^\d{4}-\d{2}-\d{2}$/.test(raw) ? Date.parse(raw + 'T00:00:00Z') : parseUtcMs(raw);
    return Number.isFinite(ms) ? ms : null;
  }
  function postedWords(job) { const at = postedTime(job); return at == null ? '—' : shortDate(at); }
  function shortPay(job) {
    const a = Number(job.salary_min), b = Number(job.salary_max);
    if (!a && !b) return '';
    const sym = job.salary_currency === 'USD' || !job.salary_currency ? '$' : job.salary_currency + ' ';
    const fmt = (n) => (n >= 1000 && (job.salary_period === 'year' || !job.salary_period) ? sym + Math.round(n / 1000) + 'k' : sym + n.toLocaleString('en-US', { maximumFractionDigits: 0 }));
    const unit = { year: '/yr', hour: '/hr', month: '/mo' }[job.salary_period] || '';
    return (a && b && a !== b ? `${fmt(a)}–${fmt(b)}` : fmt(b || a)) + unit + (['heuristic', 'ai_estimated', 'bls_estimated'].includes(job.salary_source) ? ' est.' : '');
  }
  function matchOf(job) { const value = Number(job.ai_fit_score); return job.ai_fit_score != null && Number.isFinite(value) ? value : null; }

  /** @description Parse an ISO or SQLite UTC timestamp into epoch ms, or null. */
  function parseUtcMs(raw) {
    if (typeof raw !== 'string' || !raw.trim()) return null;
    const text = raw.trim(), iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(text) ? text.replace(' ', 'T') + 'Z' : text;
    const ms = Date.parse(iso); return Number.isFinite(ms) ? ms : null;
  }
  /** @description Local calendar day key YYYY-MM-DD in the browser's own time zone. */
  function localDayKey(ms) { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
  /** @description Human-readable posting age ("posted 12 days ago") from server field or posted_date/first_seen_at. */
  function postedAgeLabel(job) {
    if (typeof job.posted_age_label === 'string' && job.posted_age_label.trim()) return job.posted_age_label.trim();
    const raw = job.posted_date || job.posted_at || job.first_seen_at;
    if (typeof raw !== 'string' || !raw.trim()) return '';
    const day = /^\d{4}-\d{2}-\d{2}/.test(raw.trim()) ? raw.trim().slice(0, 10) : '', postedMs = day ? Date.parse(day + 'T00:00:00Z') : parseUtcMs(raw);
    if (!Number.isFinite(postedMs)) return '';
    const todayUtc = Date.parse(new Date().toISOString().slice(0, 10) + 'T00:00:00Z'), postedUtc = Date.parse(new Date(postedMs).toISOString().slice(0, 10) + 'T00:00:00Z');
    const days = Math.max(0, Math.round((todayUtc - postedUtc) / 86400000));
    return days === 0 ? 'posted today' : days === 1 ? 'posted 1 day ago' : `posted ${days} days ago`;
  }
  /** @description Résumé generation date (local time zone) in both compact short-date and full tooltip forms. */
  function preparedInfo(job) {
    const board = job.board || {};
    const direct = parseUtcMs(job.resume_generated_at) ?? parseUtcMs(job.prepared_at);
    const hasDocs = Boolean(direct != null || job.has_resume || job.has_cover || job.generated_at);
    const ms = direct != null ? direct : hasDocs ? Math.max(...[parseUtcMs(job.generated_at), board.phase === 'ready' ? parseUtcMs(board.completedAt) : null].filter((v) => v != null)) : NaN;
    if (!Number.isFinite(ms)) return { ms: null, shortLabel: job.has_resume ? 'Prepared' : '—', fullTitle: job.has_resume ? 'Résumé prepared' : 'Not prepared', coverNote: '', earlierDay: false };
    const earlierDay = !DONE.has(job.status) && Boolean(job.has_cover) && localDayKey(ms) < localDayKey(Date.now());
    const coverNote = earlierDay ? 'Cover letter dated ' + fullDate(Date.now()) : '';
    const fullTitle = 'Résumé generated ' + fullDate(ms) + (coverNote ? ' · ' + coverNote : '');
    return { ms, shortLabel: shortDate(ms), fullTitle, coverNote, earlierDay };
  }
  function isJobGenerating(job) {
    if (DONE.has(job.status)) return false;
    const activeGen = root.CareerJobActions?.activeGeneration?.(job.id, job), queueItem = S.queue && S.queue.latest(job.id);
    return Boolean(activeGen?.active || job.regeneratingState === 'generating' || job.regeneratingState === 'queued' || resumeOf(job).kind === 'running' || (queueItem && queueItem.kind === 'prepare' && ['queued', 'running'].includes(queueItem.state)));
  }
  /** @description 3-state row status (`issue` !, `warning` ⚠, `complete` ✓) with sort rank (0=issue, 1=warning, 2=complete). */
  function rowStatusOf(job) {
    if (DONE.has(job.status) || job.markedSubmittedInView === true) return { kind: 'complete', rank: 2, submitted: true, tip: 'Complete — moved to Applications (click to review documents, view-only)' };
    const resume = resumeShown(job), qInfo = S.questionsByJob.get(job.id);
    if (job.failedApply === true || (qInfo && qInfo.count > 0) || resume.kind === 'failed' || unread(job)) {
      if (isCaptchaJob(job)) return { kind: 'issue', rank: 0, submitted: false, captcha: true, tip: CAPTCHA_RESTART_TIP };
      const qNote = qInfo && qInfo.count > 0 ? `${qInfo.count} ${qInfo.count === 1 ? 'question' : 'questions'} to answer` : '';
      const why = job.failedApply ? ('Failed attempt: ' + (job.failedReason || 'Previous attempt was not submitted.') + (qNote ? ' · ' + qNote : ''))
        : qNote ? (`Needs ${qNote}: “${qInfo.first}”`) : resume.kind === 'failed' ? ('Issue: ' + (resume.reason || 'Document generation failed.')) : 'Issue: Job description needed.';
      return { kind: 'issue', rank: 0, submitted: false, tip: why + ' Click to open.' };
    }
    const info = preparedInfo(job), inProg = isJobGenerating(job);
    if (inProg || !job.has_resume || info.earlierDay) {
      const why = inProg ? 'Warning: Generating documents…' : !job.has_resume ? 'Warning: Résumé not prepared yet' : 'Warning: ' + info.fullTitle;
      return { kind: 'warning', rank: 1, submitted: false, tip: why + ' — click to open.' };
    }
    return { kind: 'complete', rank: 2, submitted: false, tip: 'Ready — click ✓ to mark Complete, gray out, and move to Applications (view-only)' };
  }
  /** @description Compact short-date markup for a job's Prepared column (or live queue status while generating). */
  function preparedCell(job) {
    const activeGen = root.CareerJobActions?.activeGeneration?.(job.id, job);
    if (activeGen?.active || job.regeneratingState === 'generating' || job.regeneratingState === 'queued') {
      const queued = activeGen?.state === 'queued' || job.regeneratingState === 'queued';
      const dur = activeGen?.startedAt && root.CareerJobActions?.formatDuration ? root.CareerJobActions.formatDuration(activeGen.startedAt) : '';
      return `<span class="jt-word">${queued ? 'Queued' : 'In progress'}${dur ? ' · ' + esc(dur) : '…'}</span>`;
    }
    const item = S.queue && S.queue.latest(job.id);
    if (item && item.kind === 'prepare' && (['queued', 'running', 'failed'].includes(item.state) || (item.state === 'done' && !job.has_resume))) return resumeCell(job);
    const resume = resumeOf(job);
    if (resume.kind === 'running' || resume.kind === 'failed') return resumeCell(job);
    const info = preparedInfo(job);
    return `<span class="jt-prepared-time" data-prepared="${info.ms == null && !job.has_resume ? 'none' : 'yes'}"${info.earlierDay ? ' data-cover-updated="true"' : ''} title="${esc(info.fullTitle)}">${esc(info.shortLabel)}</span>`;
  }

  /** @description Whether a job passes the table's own filters (distance/local/remote, min match, posted age, attempt status, résumé, stage). */
  function passes(job) {
    const { within, resume, stage, attempt, minMatch, days } = S.filter, place = placeOf(job);
    if (within === 'local' && place.remote) return false;
    if (within === 'remote' && !place.remote) return false;
    if (within && within !== 'remote' && within !== 'local' && !(place.miles != null && !place.remote && place.miles <= Number(within))) return false;
    if (minMatch && !((matchOf(job) ?? -1) >= Number(minMatch))) return false;
    if (days) { const pt = postedTime(job); if (pt == null || Date.now() - pt > Number(days) * 86400000) return false; }
    if (attempt === 'ready' && job.failedApply === true) return false;
    if (attempt === 'failed' && !(job.failedApply === true || rowStatusOf(job).kind === 'issue')) return false;
    if (attempt === 'warning' && rowStatusOf(job).kind !== 'warning') return false;
    if (resume === 'prepared' && !job.has_resume) return false;
    if (resume === 'none' && job.has_resume) return false;
    if (stage && stageOf(job) !== stage && !(stage === 'Applications' && DONE.has(job.status))) return false;
    return true;
  }
  /** @description One column's value for sorting; an empty value sorts last whichever way the column goes. */
  function sortValue(job, key) {
    if (key === 'status') { const r = job.preSubmitRank ?? rowStatusOf(job).rank, t = preparedInfo(job).ms || 0; return r * 1e13 - t; }
    if (key === 'company') return String(job.company || '').toLowerCase();
    if (key === 'title') return String(job.title || '').toLowerCase();
    if (key === 'location') { const place = placeOf(job); return place.miles != null ? place.miles : place.remote ? 1e7 : null; }
    if (key === 'match') return matchOf(job);
    if (key === 'stage') return STAGE_ORDER.indexOf(stageOf(job));
    if (key === 'saved') return savedTime(job);
    if (key === 'posted') return postedTime(job);
    if (key === 'prepared') return preparedInfo(job).ms;
    if (key === 'submitted') return submittedTime(job);
    return ['done', 'running', 'failed', 'none'].indexOf(resumeOf(job).kind);
  }
  /** @description The rows the filters show, in the chosen order. @returns {object[]} */
  function visible() {
    if (S.layout !== 'table') return S.deps && S.deps.rows ? S.deps.rows() : [];
    const { key, dir } = S.sort;
    return S.rows.filter(passes).sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      if (a.pinned && b.pinned) { const pa = String(b.pinnedAt || '').localeCompare(String(a.pinnedAt || '')); if (pa !== 0) return pa; }
      const x = sortValue(a, key), y = sortValue(b, key);
      if (x == null || y == null) return x == null && y == null ? a.id - b.id : x == null ? 1 : -1;
      return (x < y ? -1 : x > y ? 1 : 0) * dir || a.id - b.id;
    });
  }


  /** @description A same-origin address a person may follow (the home-location link the job route names), else Settings. */
  function sameOrigin(href) {
    try { const url = new URL(String(href || ''), root.location.href); if (url.origin === root.location.origin) return url.pathname + url.search; } catch (_) { /* not an address */ }
    return API + '/settings';
  }
  /** @description The line the job route gives when the person has no home location, with the way to set it; none while the page shows its own home line. */
  function homeLine() {
    const home = S.home;
    const page = root.document.getElementById('jobsHomeLine');
    if (!home || home.known !== false || (page && !page.hidden)) return '';
    return `<p class="jt-home" id="jtHome">${esc(home.line || 'Add your home location to see how far each job is.')} <a href="${esc(sameOrigin(home.settingsUrl))}" data-career-tool="${esc(home.settingsTool || 'career-settings')}">${esc(home.linkLabel || 'Set your home location')}</a></p>`;
  }
  const SORT_LABELS = { status: 'Status (! / ⚠ / ✓)', posted: 'Date posted', match: 'Best match', location: 'Distance', saved: 'Date saved', prepared: 'Date prepared', submitted: 'Date submitted', company: 'Company', title: 'Title' };
  /** @description The table's own filters: sort, distance from home (or Remote), and item count. */
  function filtersMarkup() {
    const pick = (value, current) => (String(value) === String(current) ? ' selected' : '');
    const homeless = S.home && S.home.known === false;
    const within = MILES.map((m) => `<option value="${m}"${pick(m, S.filter.within)}${homeless ? ' disabled' : ''}>Within ${m} miles</option>`).join('');
    const isQueue = S.deps && S.deps.stage === 'queue', isMatches = isMatchesStage();
    const sortOpts = activeColumns().map(([k, lbl]) => `<option value="${k}"${pick(k, S.sort.key)}>${esc(SORT_LABELS[k] || lbl)}</option>`).join('');
    const sortFilter = !phone.matches ? `<label class="jt-filter"><span>Sort:</span><select id="jtSortBar" aria-label="Sort jobs">${sortOpts}</select></label>` : '';
    const matchFilter = isMatches ? `<label class="jt-filter"><span>Match:</span><select id="jtMinMatch" aria-label="Minimum match"><option value="">Any</option><option value="80"${pick('80', S.filter.minMatch)}>80+</option><option value="70"${pick('70', S.filter.minMatch)}>70+</option><option value="60"${pick('60', S.filter.minMatch)}>60+</option><option value="50"${pick('50', S.filter.minMatch)}>50+</option></select></label>` : '';
    const daysFilter = isMatches ? `<label class="jt-filter"><span>Posted:</span><select id="jtDays" aria-label="Posted within"><option value="">Any time</option><option value="3"${pick('3', S.filter.days)}>Last 3 days</option><option value="7"${pick('7', S.filter.days)}>Last 7 days</option><option value="14"${pick('14', S.filter.days)}>Last 14 days</option><option value="30"${pick('30', S.filter.days)}>Last 30 days</option></select></label>` : '';
    const attemptFilter = isQueue ? `<label class="jt-filter"><span>Status:</span><select id="jtAttempt" aria-label="Preparation status"><option value="">All prepared</option><option value="failed"${pick('failed', S.filter.attempt)}>! Issue / Failed</option><option value="warning"${pick('warning', S.filter.attempt)}>⚠ Warning</option><option value="ready"${pick('ready', S.filter.attempt)}>✓ Hide failed</option></select></label>` : '';
    const showResFilter = !['saved', 'queue', 'matches'].includes(S.deps && S.deps.stage) && S.rows.some((j) => j.has_resume) && S.rows.some((j) => !j.has_resume);
    const resumeFilter = showResFilter ? `<label class="jt-filter"><span>Résumé:</span><select id="jtResume" aria-label="Résumé status"><option value="">Any résumé</option><option value="prepared"${pick('prepared', S.filter.resume)}>Résumé prepared</option><option value="none"${pick('none', S.filter.resume)}>Not prepared</option></select></label>` : '';
    return `<div class="jt-filters">${sortFilter}<label class="jt-filter"><span>Distance:</span><select id="jtWithin" aria-label="Distance"><option value="">Any distance</option><option value="local"${pick('local', S.filter.within)}>Local (on-site / hybrid)</option>${within}<option value="remote"${pick('remote', S.filter.within)}>Remote</option></select></label>`
      + `${daysFilter}${matchFilter}${attemptFilter}${resumeFilter}<span class="jt-count" id="jtCount" role="status"></span></div>${homeLine()}`;
  }
  const ARCHIVE_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>';
  const OPEN_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3h7v7"/><path d="M10 14 21 3"/><path d="M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"/></svg>';
  const PROGRESS_SVG = '<svg class="jt-spin" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke-opacity=".25"/><path d="M12 3a9 9 0 0 1 9 9"/></svg>';
  const SAVE_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>';
  const SAVED_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>';
  const WARN_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>';
  const CHECK_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';
  const AUTO_SUBMIT_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg>';
  function statusIconButton(job, archGray) {
    const st = rowStatusOf(job), who = `${job.title} at ${job.company}`;
    if (st.submitted) {
      return `<button type="button" class="jt-status-btn jt-status-complete" data-status-kind="complete" data-status-submitted="true" data-table-review="${job.id}" title="${esc(st.tip)}" aria-label="${esc('Complete — review submitted documents: ' + who)}">${CHECK_SVG}</button>`;
    }
    if (st.kind === 'issue') {
      const hasQ = (S.questionsByJob.get(job.id)?.count || 0) > 0;
      const actAttr = hasQ || job.failedApply ? `data-table-questions="${job.id}"` : `data-table-open="${job.id}"`;
      const capAttrs = st.captcha ? ` data-captcha-blocked="true" data-captcha-tip="${esc(CAPTCHA_RESTART_TIP)}"` : '';
      return `<button type="button" class="jt-status-btn jt-status-issue" data-status-kind="issue"${job.failedApply ? ' data-failed-attempt="true"' : ''}${capAttrs} ${actAttr} data-done="false"${archGray ? ' disabled' : ''} title="${esc(st.tip)}" aria-label="${esc(st.tip + ' (' + who + ')')}"><span aria-hidden="true">${st.captcha ? '⚠' : '!'}</span></button>`;
    }
    if (st.kind === 'warning') {
      return `<button type="button" class="jt-status-btn jt-status-warning" data-status-kind="warning" data-table-open="${job.id}" data-done="false"${archGray ? ' disabled' : ''} title="${esc(st.tip)}" aria-label="${esc(st.tip + ' (' + who + ')')}">${WARN_SVG}</button>`;
    }
    return `<button type="button" class="jt-status-btn jt-status-ready" data-status-kind="complete" data-status-ready="true" data-table-complete="${job.id}"${archGray ? ' disabled' : ''} title="${esc(st.tip)}" aria-label="${esc('Mark complete and move to Applications: ' + who)}">${CHECK_SVG}</button>`;
  }
  function pinButton(job) {
    const on = job.pinned === true, gray = job.markedSubmittedInView === true || job.markedArchivedInView === true || job.dismissedInView === true;
    return `<button type="button" class="jt-pin-btn" data-table-pin="${job.id}" aria-pressed="${on}"${gray ? ' disabled' : ''} title="${on ? 'Pinned to top — click to unpin' : 'Pin to top of list'}" aria-label="${on ? 'Unpin from top' : 'Pin to top'}: ${esc(job.title)} at ${esc(job.company)}"><span aria-hidden="true">📌</span></button>`;
  }
  function progressOrOpenButton(job, archGray) {
    if (archGray) return '';
    const isDone = DONE.has(job.status) || job.markedSubmittedInView === true;
    if (isJobGenerating(job)) {
      const activeGen = root.CareerJobActions?.activeGeneration?.(job.id, job), queueItem = S.queue && S.queue.latest(job.id);
      const queued = activeGen?.state === 'queued' || job.regeneratingState === 'queued' || queueItem?.state === 'queued';
      const dur = activeGen?.startedAt && root.CareerJobActions?.formatDuration ? root.CareerJobActions.formatDuration(activeGen.startedAt) : '';
      const tip = `${queued ? 'Queued in background' : 'Generating résumé & cover letter'}${dur ? ' (' + dur + ')' : ''} — click to view live status & duration`;
      return `<button type="button" class="ck-btn jt-sub-btn jt-progress-btn" data-table-open="${job.id}" data-in-progress="true" data-done="false" title="${esc(tip)}" aria-label="${esc(tip + ': ' + job.title + ' at ' + job.company)}">${PROGRESS_SVG}</button>`;
    }
    const st = S.deps && S.deps.stage;
    if (!isDone && !READY.has(job.status) && !job.has_resume && st !== 'saved' && st !== 'matches') return '';
    const cap = !isDone && isCaptchaJob(job);
    const tip = cap ? CAPTCHA_RESTART_TIP : (isDone ? 'Review submitted documents (view-only)' : job.has_resume ? 'Open application' : 'Prepare application & generate résumé');
    const capAttrs = cap ? ` data-captcha-blocked="true" data-captcha-tip="${esc(CAPTCHA_RESTART_TIP)}"` : '';
    return `<button type="button" class="ck-btn jt-sub-btn jt-open-icon" data-table-open="${job.id}" data-done="${isDone}"${isDone ? ' data-review-docs="true"' : ''}${capAttrs} title="${esc(tip)}" aria-label="Open the application for ${esc(job.title)} at ${esc(job.company)}${cap ? ' — ' + esc(CAPTCHA_RESTART_TIP) : ''}">${OPEN_SVG}</button>`;
  }
  function autoSubmitButton(job, gray) {
    if (gray || DONE.has(job.status) || job.status === 'dismissed' || !job.has_resume) return '';
    const cap = isCaptchaJob(job), tip = cap ? CAPTCHA_RESTART_TIP : 'Auto-submit this application on Chrome (1 at a time)';
    const capAttrs = cap ? ` data-captcha-blocked="true" data-captcha-tip="${esc(CAPTCHA_RESTART_TIP)}"` : '';
    return `<button type="button" class="ck-btn jt-sub-btn jt-autosubmit-btn" data-table-autosubmit="${job.id}"${capAttrs} title="${esc(tip)}" aria-label="${esc('Auto-submit on Chrome: ' + job.title + ' at ' + job.company + (cap ? ' — ' + CAPTCHA_RESTART_TIP : ''))}">${AUTO_SUBMIT_SVG}</button>`;
  }
  /** @description Compact single-line icon row controls (no wrapped words). */
  function openButton(job) {
    if (isMatchesStage()) {
      const dism = job.dismissedInView === true, saved = job.favorite === true;
      const saveBtn = `<button type="button" class="ck-btn jt-sub-btn jt-save-btn" data-table-save="${job.id}" data-saved="${saved}"${saved || dism ? ' disabled' : ''} title="${saved ? 'Saved to My jobs' : 'Save to My jobs'}" aria-label="${saved ? 'Saved' : 'Save'}: ${esc(job.title)} at ${esc(job.company)}">${saved ? SAVED_SVG : SAVE_SVG}</button>`;
      const dismBtn = `<button type="button" class="ck-btn jt-sub-btn jt-arch-btn" data-table-dismiss="${job.id}"${dism ? ' disabled' : ''} title="Not interested — hide from New matches" aria-label="Not interested: ${esc(job.title)} at ${esc(job.company)}"><span aria-hidden="true">✕</span></button>`;
      return `<div class="jt-row-acts">${pinButton(job)}${saveBtn}${progressOrOpenButton(job, dism)}${dismBtn}</div>`;
    }
    const subGray = job.markedSubmittedInView === true, archGray = job.markedArchivedInView === true, gray = subGray || archGray;
    const canMark = !archGray && !DONE.has(job.status) && job.status !== 'dismissed';
    const regenBusy = Boolean(root.CareerJobActions?.activeGeneration?.(job.id, job)?.active || job.regeneratingState === 'generating' || job.regeneratingState === 'queued' || resumeOf(job).kind === 'running');
    const canRegen = !gray && !DONE.has(job.status) && job.status !== 'dismissed' && (Boolean(job.has_resume) || (S.deps && S.deps.stage === 'queue'));
    const regenBtn = canRegen ? `<button type="button" class="ck-btn jt-sub-btn jt-regen-btn" data-table-regen="${job.id}"${regenBusy ? ' disabled aria-busy="true"' : ''} title="${regenBusy ? 'Regenerating documents…' : 'Regenerate résumé & cover letter (keeps personal project choice)'}" aria-label="Regenerate documents: ${esc(job.title)} at ${esc(job.company)}"><span aria-hidden="true">↻</span></button>` : '';
    const submitted = subGray ? `<button type="button" class="ck-btn jt-sub-btn jt-sub-done" data-table-submitted="${job.id}" disabled aria-disabled="true" title="Submitted — archived to Applications" aria-label="Submitted: ${esc(job.title)} at ${esc(job.company)}"><span aria-hidden="true">✓</span></button>`
      : canMark ? `<button type="button" class="ck-btn jt-sub-btn" data-table-submitted="${job.id}" title="Mark as submitted and move to Applications" aria-label="Mark as submitted: ${esc(job.title)} at ${esc(job.company)}"><span aria-hidden="true">✓</span></button>` : '';
    const archiveBtn = `<button type="button" class="ck-btn jt-sub-btn jt-arch-btn" data-table-archive="${job.id}"${gray ? ' disabled aria-disabled="true"' : ''} title="${archGray ? 'Archived — files removed' : 'Remove & archive — delete résumé files and move to History'}" aria-label="${archGray ? 'Archived' : 'Remove and archive'}: ${esc(job.title)} at ${esc(job.company)}">${ARCHIVE_SVG}</button>`;
    const qCount = !gray && !DONE.has(job.status) ? (S.questionsByJob.get(job.id)?.count || 0) : 0;
    const askBtn = qCount > 0 ? `<button type="button" class="ck-btn jt-sub-btn jt-ask-btn" data-table-questions="${job.id}" title="${esc('Answer ' + qCount + (qCount === 1 ? ' question' : ' questions') + ' for this job & submit again')}" aria-label="${esc('Answer ' + qCount + (qCount === 1 ? ' question' : ' questions') + ': ' + job.title + ' at ' + job.company)}">?${qCount}</button>` : '';
    return `<div class="jt-row-acts">${pinButton(job)}${askBtn}${autoSubmitButton(job, gray)}${regenBtn}${submitted}${archiveBtn}${progressOrOpenButton(job, archGray)}</div>`;
  }
  /** @description The words in a job's Résumé cell, with the reason under a failure. */
  function resumeCell(job) {
    const resume = resumeShown(job);
    return `<span class="jt-word">${esc(resume.word)}</span>${resume.reason ? `<span class="jt-reason">${esc(resume.reason)}</span>` : ''}`;
  }
  const checkLabel = (job) => `Select ${esc(job.title)} at ${esc(job.company)}`;
  /** @description One table row. @param {object} job @param {boolean} withPrep @returns {string} */
  function rowMarkup(job, withPrep) {
    const subGray = job.markedSubmittedInView === true, archGray = job.markedArchivedInView === true || job.dismissedInView === true, gray = subGray || archGray;
    const on = !gray && S.selected.has(job.id), place = placeOf(job), match = matchOf(job), resume = resumeShown(job), age = postedAgeLabel(job), payTxt = isMatchesStage() ? shortPay(job) : '';
    const sentN = Math.floor(Number(job.companySentCount)), sentChip = sentN >= 1 ? ` <span class="company-sent-badge" title="${sentN} sent">✓ ${sentN}</span>` : '';
    const move = archGray ? 'Archived' : subGray ? shortDate(Date.now()) : stageNote(job);
    const statusTd = isMatchesStage() ? '' : `<td class="jt-col-status" data-status-cell>${statusIconButton(job, archGray)}</td>`;
    const svAt = savedTime(job), psAt = postedTime(job), sbAt = submittedTime(job);
    const dateTd = isMatchesStage()
      ? `<td class="jt-col-posted"${psAt != null ? ` title="${esc('Posted ' + fullDate(psAt))}"` : ''}>${esc(postedWords(job))}</td>`
      : `<td class="jt-col-saved"${svAt != null ? ` title="${esc('Saved ' + fullDate(svAt))}"` : ''}>${esc(savedWords(job))}</td>`;
    const prepTd = withPrep ? `<td class="jt-col-prepared" data-prepared-cell data-resume="${esc(resume.kind)}" data-resume-cell>${move ? `<span class="jt-word" title="${subGray ? 'Submitted · moved to Applications (view-only)' : esc(move)}">${esc(move)}</span>` : preparedCell(job)}</td>` : '';
    const subTd = isApplicationsStage() ? `<td class="jt-col-submitted"${sbAt != null ? ` title="${esc('Submitted ' + fullDate(sbAt))}"` : ''}>${esc(submittedWords(job))}</td>` : '';
    return `<tr data-id="${job.id}" data-selected="${on}"${subGray ? ' data-submitted="true"' : ''}${archGray ? ' data-archived="true"' : ''}><td class="jt-check"><label class="jt-pick"><input type="checkbox" data-select="${job.id}" aria-label="${checkLabel(job)}"${on ? ' checked' : ''}${gray ? ' disabled' : ''}></label></td>`
      + `${statusTd}<td class="jt-col-company">${esc(job.company)}${sentChip}</td><td class="jt-col-title"><button type="button" class="jt-title" data-posting="${job.id}">${esc(job.title)}</button>${payTxt ? `<span class="jt-pay">${esc(payTxt)}</span>` : ''}${age ? `<span class="jt-age" data-job-age>${esc(age)}</span>` : ''}</td>`
      + `<td class="jt-col-location"${place.remote ? ' data-remote' : ''}>${esc(place.word)}</td><td class="jt-col-match">${match == null ? (unread(job) ? 'Details needed' : '—') : esc(match)}</td>`
      + `${dateTd}${prepTd}${subTd}<td class="jt-col-open">${openButton(job)}</td></tr>`;
  }
  /** @description The header cell of one sortable column. */
  function headCell([key, label]) {
    const on = S.sort.key === key, order = on ? (S.sort.dir > 0 ? 'ascending' : 'descending') : 'none';
    return `<th scope="col" class="jt-col-${key}" aria-sort="${order}"><button type="button" class="jt-sort" data-sort="${key}">${esc(label)}<span class="jt-arrow" aria-hidden="true">${on ? (S.sort.dir > 0 ? '▲' : '▼') : ''}</span></button></th>`;
  }
  /** @description The desktop table. @param {object[]} rows The rows the filters show. @returns {string} */
  function tableMarkup(rows) {
    const cols = activeColumns(rows), withPrep = showPreparedColumn(rows);
    return `<div class="jt-scroll"><table class="jt-table"><caption class="jt-sr">${esc(S.deps.title || 'Jobs')}, ${rows.length} shown</caption><thead><tr><th scope="col" class="jt-check"><label class="jt-pick"><input type="checkbox" id="jtAll" aria-label="Select all ${rows.length} jobs these filters show"></label></th>`
      + `${cols.map(headCell).join('')}<th scope="col" class="jt-col-open"><span class="jt-sr">Actions</span></th></tr></thead><tbody>${rows.map((job) => rowMarkup(job, withPrep)).join('')}</tbody></table></div>`;
  }
  /** @description One card of the phone list: the same facts and the same checkbox. */
  function cardMarkup(job, withPrep) {
    const subGray = job.markedSubmittedInView === true, archGray = job.markedArchivedInView === true, gray = subGray || archGray;
    const on = !gray && S.selected.has(job.id), place = placeOf(job), match = matchOf(job), resume = resumeShown(job), age = postedAgeLabel(job);
    const move = archGray ? 'Archived' : subGray ? 'Submitted · Applications' : stageNote(job);
    const facts = [place.word, age, match != null ? 'Match ' + match : unread(job) ? 'Details needed' : '', 'Saved ' + savedWords(job)].filter(Boolean).map(esc).join(' · ');
    const statusChip = isMatchesStage() ? '' : statusIconButton(job, archGray);
    const prepLine = withPrep ? `<p class="jt-prepared-line" data-prepared-cell data-resume="${esc(resume.kind)}" data-resume-cell>${statusChip}<span>Prepared ${move ? `<span class="jt-word">${esc(move)}</span>` : preparedCell(job)}</span></p>` : '';
    return `<li class="jt-card" data-id="${job.id}" data-selected="${on}"${subGray ? ' data-submitted="true"' : ''}${archGray ? ' data-archived="true"' : ''}><label class="jt-pick"><input type="checkbox" data-select="${job.id}" aria-label="${checkLabel(job)}"${on ? ' checked' : ''}${gray ? ' disabled' : ''}></label>`
      + `<div class="jt-card-body"><p class="jt-co">${esc(job.company)}</p><button type="button" class="jt-title" data-posting="${job.id}">${esc(job.title)}</button><p class="jt-meta">${facts}</p>`
      + `${prepLine}</div>${openButton(job)}</li>`;
  }
  /** @description The phone list: Select all, a sort, and the cards. */
  function cardsMarkup(rows) {
    const cols = activeColumns(rows), withPrep = showPreparedColumn(rows);
    const options = cols.map(([key, label]) => `<option value="${key}"${S.sort.key === key ? ' selected' : ''}>${esc(label === 'Location' ? 'Distance' : label)}</option>`).join('');
    return `<div class="jt-phone-tools"><label class="jt-allrow"><input type="checkbox" id="jtAll" aria-label="Select all ${rows.length} jobs these filters show"><span>Select all ${rows.length}</span></label>`
      + `<label class="jt-sortrow"><span>Sort</span><select id="jtSort">${options}</select></label></div><ul class="jt-list" aria-label="Jobs">${rows.map((job) => cardMarkup(job, withPrep)).join('')}</ul>`;
  }
  /** @description What the table says when it has nothing to show. */
  function emptyMarkup() {
    if (S.rows.length) return '<div class="ck-empty"><h2>No jobs match these filters</h2><p>Change or clear them to see this stage.</p><button type="button" class="ck-btn" data-table-clear>Clear filters</button></div>';
    return '<div class="ck-empty"><div class="ck-empty-icon" aria-hidden="true">🗂️</div><h2>Nothing here yet</h2><p>Jobs you save appear here.</p></div>';
  }
  /** @description Draw the whole table (or the phone list) from the loaded rows. @returns {void} */
  function renderTable() {
    const host = $('jobsTable');
    if (!host || S.layout !== 'table') return;
    if (S.error) { host.innerHTML = `<div class="ck-alert" role="alert"><h2>Could not load these jobs</h2><p>${esc(S.error)}</p><button type="button" class="ck-btn" data-table-retry>Retry</button></div>`; return; }
    if (S.loading && !S.rows.length) { host.innerHTML = '<p class="hint" role="status">Loading jobs…</p>'; return; }
    const rows = visible();
    host.innerHTML = filtersMarkup() + (rows.length ? (phone.matches ? cardsMarkup(rows) : tableMarkup(rows)) : emptyMarkup());
    syncChecks();
    scheduleGenPoll();
  }
  function scheduleGenPoll() {
    clearTimeout(S.genPollTimer);
    if (S.layout !== 'table' || !S.rows.some((j) => Boolean(root.CareerJobActions?.activeGeneration?.(j.id, j)?.active))) return;
    S.genPollTimer = setTimeout(() => {
      if (S.layout === 'table' && !S.loading && !S.selected.size) void load();
      else scheduleGenPoll();
    }, 5000);
  }
  /** @description Bring every Prepared / live-status cell up to date with the queue, adding the column when a queue starts on Saved. */
  function refreshCells() {
    const host = $('jobsTable');
    if (!host || S.layout !== 'table') return;
    if (showPreparedColumn() && !host.querySelector('[data-resume-cell]')) { renderTable(); return; }
    for (const job of S.rows) {
      const row = host.querySelector(`[data-id="${job.id}"]`);
      if (!row) continue;
      const cell = row.querySelector('[data-resume-cell]'), resume = resumeShown(job), move = stageNote(job);
      const said = move ? 'move|' + move : resume.kind + '|' + resume.word + '|' + resume.reason;
      if (cell && cell.dataset.said !== said) {
        cell.dataset.said = said;
        cell.dataset.resume = resume.kind;
        cell.innerHTML = move ? `<span class="jt-word">${esc(move)}</span>` : preparedCell(job);
        const stCell = row.querySelector('[data-status-cell]');
        if (stCell) stCell.innerHTML = statusIconButton(job, job.markedArchivedInView === true);
      }
    }
  }

  /** @description The chosen rows the filters still show, in the order the person sees them; a hidden row is never acted on. @returns {object[]} */
  function selectedRows() { return visible().filter((job) => S.selected.has(job.id)); }
  /** @description Drop from the selection what the filters no longer show, so "select all" always means what is on screen. */
  function prune() { const shown = new Set(visible().map((job) => job.id)); for (const id of [...S.selected]) if (!shown.has(id)) S.selected.delete(id); }
  /** @description Bring every checkbox, the select-all box, the count and the bar in line with the selection. @returns {void} */
  function syncChecks() {
    const host = S.layout === 'table' ? $('jobsTable') : $('list');
    if (!host) return;
    const rows = visible(), chosen = rows.filter((job) => S.selected.has(job.id)).length;
    for (const box of host.querySelectorAll('[data-select]')) {
      const on = S.selected.has(Number(box.dataset.select));
      box.checked = on;
      const row = box.closest('[data-id]');
      if (row) row.dataset.selected = String(on);
    }
    const all = $('jtAll');
    if (all) { all.checked = rows.length > 0 && chosen === rows.length; all.indeterminate = chosen > 0 && chosen < rows.length; }
    const count = $('jtCount');
    if (count) count.textContent = (rows.length === S.rows.length ? rows.length + (rows.length === 1 ? ' job' : ' jobs') : rows.length + ' of ' + S.rows.length + ' jobs') + (chosen ? ' · ' + chosen + ' selected' : '');
    renderBar();
  }
  /**
   * @description Choose or unchoose one row; with Shift, every row between it and the last one pressed, as Gmail does.
   * @param {number} id The job. @param {boolean} on Chosen or not. @param {boolean} range Whether Shift was held.
   * @returns {void}
   */
  function choose(id, on, range) {
    const order = visible().map((job) => job.id), from = order.indexOf(S.anchor), to = order.indexOf(id);
    if (range && from >= 0 && to >= 0) for (const each of order.slice(Math.min(from, to), Math.max(from, to) + 1)) { if (on) S.selected.add(each); else S.selected.delete(each); }
    else if (on) S.selected.add(id); else S.selected.delete(id);
    S.anchor = id;
    if (S.selected.size && S.deps.say) S.deps.say('');
    syncChecks();
  }
  /** @description Choose every row the filters show, or none of them. @param {boolean} on @returns {void} */
  function chooseAll(on) {
    for (const job of visible()) {
      if (job.markedSubmittedInView || job.markedArchivedInView) { S.selected.delete(job.id); continue; }
      if (on) S.selected.add(job.id); else S.selected.delete(job.id);
    }
    if (S.selected.size && S.deps.say) S.deps.say('');
    syncChecks();
  }

  /** @description The bar under a selection: how many are chosen, Clear, and the stage's bulk actions. @returns {void} */
  function renderBar() {
    const bar = $('bulkBar');
    if (!bar) return;
    const chosen = S.deps && (S.layout === 'table' || picks()) ? selectedRows() : [];
    bar.hidden = !chosen.length;
    root.document.documentElement.toggleAttribute('data-bulk-bar', !bar.hidden);
    if (bar.hidden) { bar.innerHTML = ''; return; }
    const plan = STAGE_ACTIONS[S.deps.stage], list = S.layout !== 'table';
    const needPrep = chosen.filter((job) => !leftOut('prepare', job)).length;
    const again = chosen.filter((job) => !leftOut('regenerate', job)).length;
    const canMark = chosen.filter((job) => !leftOut('markApplied', job)).length;
    const canSubmit = chosen.filter((job) => job.has_resume && job.has_cover && !DONE.has(job.status)).length;
    const askJobs = chosen.filter((job) => !DONE.has(job.status) && ((S.questionsByJob.get(job.id)?.count || 0) > 0 || job.failedApply === true));
    const askCount = chosen.reduce((n, job) => n + (S.questionsByJob.get(job.id)?.count || 0), 0);
    const names = [
      ...(askJobs.length > 0 && Boolean(root.CareerAnswersReview?.openForJobs) ? ['answerQuestions'] : []),
      ...plan.buttons.filter((name) => {
        if (name === 'prepare') return !list && (needPrep > 0 || (S.deps.stage === 'saved' && again === 0));
        if (name === 'regenerate') return again > 0 && Boolean(root.CareerRegenerate);
        if (name === 'fill') return S.fill === true && (list || canSubmit > 0 || S.deps.stage === 'queue');
        if (name === 'send') return !list && (S.computer === true || S.deps.stage === 'queue') && (canSubmit > 0 || S.deps.stage === 'queue');
        if (name === 'markApplied') return !list && canMark > 0;
        return !list;
      }),
    ];
    const askLabel = askJobs.length === 1 && askCount > 0 ? `Answer ${askCount} ${askCount === 1 ? 'question' : 'questions'}`
      : askCount > 0 ? `Answer questions (${askJobs.length})` : `Review error & submit (${askJobs.length})`;
    const label = (name) => (name === 'answerQuestions' ? askLabel : name === 'regenerate' ? `${LABELS.regenerate} (${again})` : name === 'markApplied' && canMark > 1 ? `Mark ${canMark} as submitted` : LABELS[name]);
    const buttons = names.map((name, index) => `<button type="button" class="${index === 0 ? 'ck-primary' : 'ck-btn'}" data-bulk="${name}">${esc(label(name))}</button>`).join('');
    const anyUnpinned = chosen.some((job) => !job.pinned), anyPinned = chosen.some((job) => job.pinned === true);
    const pinBulk = list ? '' : ((anyUnpinned ? `<button type="button" class="ck-btn" data-bulk="pin">${esc(LABELS.pin)}</button>` : '')
      + (anyPinned ? `<button type="button" class="ck-btn" data-bulk="unpin">${esc(LABELS.unpin)}</button>` : ''));
    const moves = plan.moves.length && !list ? `<select class="jt-move" data-bulk-move aria-label="Move the selected jobs to"><option value="">Move to…</option>${plan.moves.map((name) => `<option value="${name}">${esc(MOVES[name].label)}</option>`).join('')}</select>` : '';
    bar.innerHTML = `<button type="button" class="ck-icon" data-bulk="clear" aria-label="Clear the selection">✕</button><span class="jt-selected" role="status">${chosen.length} selected</span><div class="jt-actions">${buttons}${pinBulk}${moves}</div>`;
  }

  /** @description Whether the queue already holds this work for the job. */
  function pending(id, kind) { const item = S.queue && S.queue.latest(id); return Boolean(item && item.kind === kind && ['queued', 'running'].includes(item.state)); }
  /**
   * @description Why one chosen job is left out of an action, in a few words; '' when the action applies to it.
   * @param {string} name The action. @param {object} job The job.
   * @returns {string}
   */
  function leftOut(name, job) {
    const applied = DONE.has(job.status);
    if (name === 'save') return job.favorite === true ? 'already saved' : job.dismissedInView ? 'dismissed' : '';
    if (name === 'prepare') return applied ? 'already applied' : job.has_resume ? 'already prepared' : unread(job) ? 'needs the job description pasted' : resumeOf(job).kind === 'running' || pending(job.id, 'prepare') ? 'already being prepared' : '';
    if (name === 'remove') return applied ? 'applied jobs stay in Applications' : job.status === 'dismissed' ? 'already removed' : '';
    if (name === 'putback') return job.status === 'dismissed' ? '' : 'not removed';
    if (name === 'fill') return applied ? 'already applied' : '';
    if (name === 'regenerate') return applied ? 'already applied' : job.status === 'dismissed' ? 'removed' : !job.has_resume ? 'no documents yet' : '';
    if (name === 'send') return applied ? 'already applied' : !(job.has_resume && job.has_cover) ? 'no résumé and cover letter yet' : pending(job.id, 'send') ? 'already being sent' : '';
    if (name === 'markApplied') return applied ? 'already applied' : job.status === 'dismissed' ? 'removed' : '';
    if (name === 'archive') return job.markedArchivedInView ? 'already archived' : '';
    if (name === 'queue') return applied ? 'already applied' : READY.has(job.status) ? 'already in Prepared' : '';
    if (MOVES[name]) return !applied ? 'not applied yet' : job.status === MOVES[name].body.status ? 'already there' : '';
    return 'not available here';
  }
  /** @description "3 left out: 2 already prepared, 1 already applied." for the jobs an action did not take (most first). */
  function leftWords(left) {
    if (!left.length) return '';
    const counts = new Map();
    for (const { why } of left) counts.set(why, (counts.get(why) || 0) + 1);
    const ordered = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    return ` ${left.length} left out: ${ordered.map(([why, n]) => n + ' ' + why).join(', ')}.`;
  }
  /** @description One queue entry for a job: its own preparation, or the status write its own row or page sends. */
  function entry(name, job) {
    const base = { id: job.id, title: job.title, company: job.company };
    if (name === 'prepare') return { ...base, kind: 'prepare', label: 'Prepare' };
    if (name === 'remove') return { ...base, kind: 'status', body: { status: 'dismissed', favorite: false }, label: 'Remove', done: 'Removed' };
    if (name === 'putback') return { ...base, kind: 'status', body: { favorite: true }, label: 'Put back in Saved', done: 'Put back in Saved' };
    return { ...base, kind: 'status', body: MOVES[name].body, label: 'Move to ' + MOVES[name].label, done: MOVES[name].done };
  }
  /** @description What the page says once work is queued. */
  function startedWords(name, added) {
    if (name === 'prepare') return `${added} ${added === 1 ? 'application' : 'applications'} queued. Career prepares them one or two at a time while My jobs is open.`;
    const what = name === 'remove' ? 'Removing' : name === 'putback' ? 'Putting back' : 'Moving';
    return `${what} ${added} ${added === 1 ? 'job' : 'jobs'}.`;
  }
  /**
   * @description Run one bulk action on the chosen rows the filters show. Jobs it does not apply to are left out and named.
   * Send asks first (confirmSend); everything else is queued at once.
   * @param {string} name prepare, remove, putback, send, or a move (queue, interview, offer, rejected).
   * @returns {void}
   */
  async function toggleTablePin(ids, next) {
    const nowIso = next ? new Date().toISOString() : null, set = new Set(ids);
    const prev = new Map(S.rows.filter((j) => set.has(j.id)).map((j) => [j.id, { pinned: j.pinned === true, pinnedAt: j.pinnedAt || null }]));
    const rollback = (error) => { S.rows = S.rows.map((j) => (prev.has(j.id) ? { ...j, ...prev.get(j.id) } : j)); renderTable(); if (S.deps.say) S.deps.say('Could not update pin: ' + error.message); };
    S.rows = S.rows.map((j) => (set.has(j.id) ? { ...j, pinned: next, pinnedAt: next ? (j.pinnedAt || nowIso) : null } : j));
    renderTable();
    try {
      if (ids.length > 1 && root.CareerJobActions?.batchStatus) await root.CareerJobActions.batchStatus(ids.map((id) => ({ id, pinned: next })), { fast: true, onError: rollback });
      else await Promise.all(ids.map((id) => root.CareerJobActions.pin(id, next, { fast: true, onError: rollback })));
      if (S.layout !== 'table' && S.deps.reload) S.deps.reload();
      if (S.deps.say) S.deps.say(`${next ? 'Pinned to top' : 'Unpinned'} ${ids.length === 1 ? '1 job' : ids.length + ' jobs'}.`);
    } catch (error) { rollback(error); }
  }
  let countTimer = null;
  function scheduleNavCountRefresh() { clearTimeout(countTimer); countTimer = setTimeout(() => { root.CareerNavigation?.refreshCounts?.(); root.CareerFrame?.refresh?.(); }, 250); }
  async function markJobsSubmitted(jobs) {
    const active = jobs.filter((j) => !j.markedSubmittedInView);
    if (!active.length) return;
    const ids = active.map((j) => j.id), set = new Set(ids), nowIso = new Date().toISOString();
    const prevMap = new Map(S.rows.filter((j) => set.has(j.id)).map((j) => [j.id, { ...j }]));
    const rollback = (error) => { S.rows = S.rows.map((j) => (prevMap.has(j.id) ? prevMap.get(j.id) : j)); renderTable(); if (S.deps.say) S.deps.say('Could not mark as submitted: ' + error.message); };
    S.rows = S.rows.map((j) => (set.has(j.id) ? { ...j, preSubmitRank: rowStatusOf(j).rank, status: 'applied', application_source: 'manual-mark', applied_at: nowIso, markedSubmittedInView: true } : j));
    for (const id of ids) S.selected.delete(id);
    renderTable();
    try {
      if (ids.length > 1 && root.CareerJobActions?.batchStatus) await root.CareerJobActions.batchStatus(ids.map((id) => ({ id, status: 'applied' })), { fast: true, onError: rollback });
      else if (root.CareerJobActions?.markApplied) for (const id of ids) await root.CareerJobActions.markApplied(id, { fast: true, onError: rollback });
      else for (const id of ids) { const r = await root.fetch(`${API}/jobs/${id}/status`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'applied' }) }); if (!r.ok) throw Error('HTTP ' + r.status); }
      const msg = active.length === 1 ? `Marked as submitted: ${active[0].title || 'Application'} at ${active[0].company || 'employer'} · archived and moved to Applications.` : `Marked ${active.length} applications as submitted · archived and moved to Applications.`;
      if (S.deps.say) S.deps.say(msg);
      scheduleNavCountRefresh();
    } catch (error) { rollback(error); }
  }
  async function archiveJobsInTable(jobs) {
    const active = jobs.filter((j) => !j.markedArchivedInView);
    if (!active.length) return;
    const ids = active.map((j) => j.id), set = new Set(ids);
    const prevMap = new Map(S.rows.filter((j) => set.has(j.id)).map((j) => [j.id, { ...j }]));
    const rollback = (error) => { S.rows = S.rows.map((j) => (prevMap.has(j.id) ? prevMap.get(j.id) : j)); renderTable(); if (S.deps.say) S.deps.say('Could not archive job: ' + error.message); };
    S.rows = S.rows.map((j) => (set.has(j.id) ? { ...j, markedArchivedInView: true, has_resume: 0, has_cover: 0 } : j));
    for (const id of ids) S.selected.delete(id);
    renderTable();
    try {
      const fn = root.CareerJobActions?.archive ? (() => root.CareerJobActions.archive(ids, '', { fast: true, onError: rollback })) : (() => root.fetch(`${API}/history/archive`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ postingIds: ids }) }).then((r) => { if (!r.ok) throw Error('HTTP ' + r.status); }));
      await fn();
      const msg = active.length === 1 ? `Archived ${active[0].title || 'Application'} at ${active[0].company || 'employer'} · résumé files deleted and record kept in History.` : `Archived ${active.length} jobs · résumé files deleted and records kept in History.`;
      if (S.deps.say) S.deps.say(msg);
      scheduleNavCountRefresh();
    } catch (error) { rollback(error); }
  }
  async function batchRemoveOrPutBackInTable(name, take, left) {
    const ids = take.map((j) => j.id), set = new Set(ids), prevRows = S.rows.slice();
    const isRemove = name === 'remove';
    const rollback = (error) => { S.rows = prevRows; renderTable(); if (S.deps.say) S.deps.say(`Could not ${isRemove ? 'remove' : 'restore'} jobs: ${error.message}`); };
    S.rows = S.rows.filter((j) => !set.has(j.id));
    for (const id of ids) S.selected.delete(id);
    renderTable();
    const updates = ids.map((id) => (isRemove ? { id, status: 'dismissed', favorite: false } : { id, status: 'new', favorite: true }));
    try {
      if (root.CareerJobActions?.batchStatus) await root.CareerJobActions.batchStatus(updates, { fast: true, onError: rollback });
      else { const r = await root.fetch(`${API}/jobs/status-batch`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ updates }) }); if (!r.ok) throw Error('HTTP ' + r.status); }
      if (S.layout !== 'table' && S.deps.reload) S.deps.reload();
    const msg = isRemove ? (ids.length === 1 ? `Removed ${take[0].title || '1 job'}.` : `Removed ${ids.length} jobs.`)
        : (ids.length === 1 ? `Put ${take[0].title || '1 job'} back in Saved.` : `Put ${ids.length} jobs back in Saved.`);
      if (S.deps.say) S.deps.say(msg + leftWords(left));
      scheduleNavCountRefresh();
    } catch (error) { rollback(error); }
  }
  function regenJobInTable(job) {
    if (!job || job.regeneratingState) return;
    const id = job.id, setRegen = (val) => { S.rows = S.rows.map((j) => (j.id === id ? { ...j, regeneratingState: val } : j)); renderTable(); };
    setRegen('generating');
    if (S.deps.say) S.deps.say(`Regenerating résumé & cover letter for ${job.title || 'application'} at ${job.company || 'employer'}…`);
    const fn = root.CareerJobActions?.regenerateOne ? (() => root.CareerJobActions.regenerateOne(id))
      : (() => root.fetch(`${API}/jobs/${id}/generate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ documents: true, useSavedTailoring: true }) }).then((r) => r.json().then((d) => { if (!r.ok) throw Error(d.error || 'HTTP ' + r.status); return d; })));
    fn().then((out) => {
      if (out?.status === 'queued') { setRegen('queued'); if (S.deps.say) S.deps.say(`Queued ${job.title || 'application'} at ${job.company || 'employer'} to regenerate next.`); return; }
      if (out?.requestId && root.CareerJobActions?.poll) {
        root.CareerJobActions.poll(id, out.requestId, (updated) => {
          const nowIso = new Date().toISOString();
          S.rows = S.rows.map((j) => (j.id === id ? { ...j, ...(updated || {}), has_resume: 1, has_cover: 1, resume_generated_at: updated?.resume_generated_at || nowIso, prepared_at: updated?.prepared_at || nowIso, regeneratingState: '' } : j));
          renderTable();
          if (S.deps.say) S.deps.say(updated ? `Regenerated résumé & cover letter for ${job.title || 'application'} at ${job.company || 'employer'}.` : `Check ${job.title || 'application'} — generation timed out.`);
        });
      } else setRegen('');
    }).catch((error) => { setRegen(''); if (S.deps.say) S.deps.say('Could not regenerate documents: ' + error.message); });
  }
  function act(name) {
    const chosen = selectedRows(), take = [], left = [];
    if (name === 'pin' || name === 'unpin') {
      const want = name === 'pin', ids = chosen.filter((j) => Boolean(j.pinned) !== want).map((j) => j.id);
      S.selected.clear(); syncChecks();
      if (ids.length) void toggleTablePin(ids, want);
      return;
    }
    if (name === 'answerQuestions') {
      const targets = chosen.filter((job) => !DONE.has(job.status) && ((S.questionsByJob.get(job.id)?.count || 0) > 0 || job.failedApply === true));
      if (targets.length && root.CareerAnswersReview?.openForJobs) {
        void root.CareerAnswersReview.openForJobs(targets, { say: S.deps.say, onSubmitted: async () => { S.selected.clear(); await loadJobQuestions(true); if (S.layout === 'table') await load(); else if (S.deps.reload) S.deps.reload(); } });
      }
      return;
    }
    if (name === 'fill') { void fillChosen(chosen); return; }
    if (name === 'regenerate') { void regenerateChosen(chosen); return; }
    for (const job of chosen) { const why = leftOut(name, job); if (why) left.push({ job, why }); else take.push(job); }
    if (!take.length) { S.deps.say(`None of the ${chosen.length} selected can do that.` + leftWords(left)); return; }
    if (name === 'markApplied') { void markJobsSubmitted(take); return; }
    if (name === 'save') { void saveMatchesInTable(take); return; }
    if (name === 'archive') { void archiveJobsInTable(take); return; }
    if (name === 'remove' || name === 'putback') { void batchRemoveOrPutBackInTable(name, take, left); return; }
    if (name === 'send') { void confirmSend(take, left); return; }
    if (name === 'prepare') { void confirmPrepare(take, left); return; }
    const result = S.queue.add(take.map((job) => entry(name, job)));
    S.selected.clear();
    syncChecks(); renderProgress(); refreshCells();
    S.deps.say(startedWords(name, result.added) + leftWords(left) + (result.already ? ` ${result.already} already queued.` : ''));
    void S.queue.tick();
  }

  /** @description The person's Other experience (no facts): entries, revision and the choice they prepared their last application with. */
  /**
   * @description Fill in several on my Chrome: the batch's own sheet reads each job's exact packet, asks once and queues
   * each approval; jobs still needing documents can be prepared from it with this table's Prepare applications.
   * @param {object[]} chosen The selected rows. @returns {Promise<void>}
   */
  async function fillChosen(chosen) {
    const prepare = (jobs) => {
      const take = [], left = [];
      for (const job of jobs) { const why = leftOut('prepare', job); if (why) left.push({ job, why }); else take.push(job); }
      if (take.length) void confirmPrepare(take, left); else S.deps.say('None of them can be prepared now.' + leftWords(left));
    };
    try {
      const queue = await root.CareerApplyBatch.confirm(chosen, { say: S.deps.say, availability: S.fill ? S.availability : null, prepare });
      if (queue) { S.selected.clear(); syncChecks(); }
    } catch (error) { S.deps.say(error.message); }
  }
  /**
   * @description Generate again for the chosen jobs that have documents: tools/career-regenerate.js asks once and queues them.
   * @param {object[]} chosen The selected rows. @returns {Promise<void>}
   */
  async function regenerateChosen(chosen) {
    const take = [], left = [];
    for (const job of chosen) { const why = leftOut('regenerate', job); if (why) left.push({ job, why }); else take.push(job); }
    try {
      const queue = await root.CareerRegenerate.confirm(take.map((job) => ({ id: job.id, company: job.company, title: job.title })), { say: S.deps.say, left: leftWords(left) });
      if (queue) { S.selected.clear(); syncChecks(); }
    } catch (error) { S.deps.say(error.message); }
  }
  /** @description Whether the List draws a checkbox on each row: a bulk action of the List is offered on this stage. @returns {boolean} */
  function picks() { return Boolean(S.deps && (S.fill === true || Boolean(root.CareerRegenerate)) && LIST_PICKS.has(S.deps.stage) && S.layout !== 'table'); }
  /** @description Whether a job is selected, for the List's own row checkbox. @param {number} id @returns {boolean} */
  function isSelected(id) { return S.selected.has(id); }
  async function readExperience() {
    const response = await root.fetch(API + '/experience-bank?summary=1', { cache: 'no-store' }), data = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(data.error || 'HTTP ' + response.status);
    return { entries: (data.entries || []).filter((one) => one && !one.archived), last: (data.last && data.last.experienceIds) || null };
  }
  /** @description "Each includes Agentic Federal." for the line after queueing; '' for a person with no other experience. */
  function choiceWords(ids, entries) {
    if (!entries.length) return '';
    const names = entries.filter((one) => ids.includes(one.id)).map((one) => one.title);
    return names.length ? ` Each includes ${names.join(', ')}.` : ' None includes your other experience.';
  }
  /**
   * @description Bulk Prepare asks first: one step with the person's Other experience, "Include in every selected application",
   * the count and what is left out. Only Prepare queues anything, and each preparation carries exactly the ticked entries.
   * @param {object[]} take The jobs to prepare. @param {Array<{job:object, why:string}>} left The others and why.
   * @returns {Promise<void>}
   */
  async function confirmPrepare(take, left) {
    let bank;
    try { bank = await readExperience(); }
    catch (error) { S.deps.say(`Your other experience could not be read (${String(error.message || error).replace(/\.$/, '')}), so nothing was queued. Try again.`); return; }
    const ids = await prepareDialog({ take, left, bank });
    if (!ids) { S.deps.say('Nothing was queued.'); return; }
    const result = S.queue.add(take.map((job) => ({ ...entry('prepare', job), experienceIds: ids })));
    S.selected.clear();
    syncChecks(); renderProgress(); refreshCells();
    S.deps.say(startedWords('prepare', result.added) + choiceWords(ids, bank.entries) + leftWords(left) + (result.already ? ` ${result.already} already queued.` : ''));
    void S.queue.tick();
  }
  /** @description One Other experience box in the bulk step, labelled as on the application page (title, then organization). */
  function choiceBox(group, one, ticked) {
    const label = make('label', null, group, 'jt-choice'), box = make('input', null, label), words = make('span', one.title, label);
    box.type = 'checkbox'; box.name = 'jtExperience'; box.value = one.id; box.checked = ticked;
    if (one.organization && one.organization !== one.title) make('small', one.organization, words);
  }
  /**
   * @description The one step before bulk Prepare queues anything. Resolves with the ticked entry ids when the person presses
   * Prepare, or null when they cancel (Cancel, Escape, Back).
   * @param {{take:object[], left:Array<{job:object, why:string}>, bank:{entries:object[], last:string[]|null}}} plan
   * @returns {Promise<string[]|null>}
   */
  function prepareDialog(plan) {
    return new Promise((resolve) => {
      const n = plan.take.length, count = `${n} ${n === 1 ? 'application' : 'applications'}`, last = new Set(plan.bank.last || []);
      const dialog = make('dialog', null, root.document.body, 'ck-sheet jt-prepare');
      dialog.setAttribute('data-ds-sheet', ''); dialog.setAttribute('data-no-glass', ''); dialog.setAttribute('aria-labelledby', 'jtPrepareTitle');
      const head = make('header', null, dialog), body = make('div', null, dialog, 'ck-sheet-body'), foot = make('footer', null, dialog);
      make('h2', `Prepare ${count}`, head).id = 'jtPrepareTitle';
      make('p', 'Career writes the résumé and cover letter for each one from your main résumé, one or two at a time while My jobs is open.', body);
      const group = make('fieldset', null, body, 'jt-experience'); make('legend', 'Other experience · optional', group);
      if (plan.bank.entries.length) {
        make('p', 'Include in every selected application', group, 'jt-include');
        for (const one of plan.bank.entries) choiceBox(group, one, last.has(one.id));
        if (plan.bank.entries.some((one) => last.has(one.id))) make('p', 'Ticked as in the last application you prepared.', group, 'hint');
      } else make('p', 'You have no other experience saved yet, so each application uses your main résumé alone.', group, 'hint');
      if (plan.left.length) make('p', leftWords(plan.left).trim(), body, 'hint');
      let done = false;
      const finish = (value) => { if (done) return; done = true; if (dialog.open) dialog.close(); dialog.remove(); resolve(value); };
      const cancel = make('button', 'Cancel', foot, 'ck-tertiary'), go = make('button', `Prepare ${count}`, foot, 'ck-primary');
      cancel.type = 'button'; go.type = 'button'; cancel.onclick = () => finish(null);
      go.onclick = () => finish([...dialog.querySelectorAll('input[name="jtExperience"]:checked')].map((box) => box.value));
      dialog.addEventListener('cancel', (event) => { event.preventDefault(); finish(null); }); dialog.showModal();
    });
  }
  function make(tag, text, parent, className) { const el = root.document.createElement(tag); if (text != null) el.textContent = text; if (className) el.className = className; if (parent) parent.append(el); return el; }
  function sendDialog(plan) {
    return new Promise((resolve) => {
      const dialog = make('dialog', null, root.document.body, 'ck-sheet jt-send'), n = plan.ready.length;
      dialog.setAttribute('data-ds-sheet', ''); dialog.setAttribute('data-no-glass', ''); dialog.setAttribute('aria-labelledby', 'jtSendTitle');
      const head = make('header', null, dialog), body = make('div', null, dialog, 'ck-sheet-body'), foot = make('footer', null, dialog);
      make('h2', !plan.computer ? 'No computer is connected' : n ? `Send ${n} ${n === 1 ? 'application' : 'applications'} from your computer?` : 'None of these can be sent now', head).id = 'jtSendTitle';
      let done = false;
      const finish = (value) => { if (done) return; done = true; if (dialog.open) dialog.close(); dialog.remove(); resolve(value); };
      if (!plan.computer) make('p', 'Career sends applications from your own connected computer, and none is connected now, so nothing was sent. Open each application to apply on the employer’s form.', body);
      else sendBody(body, plan);
      const cancel = make('button', n && plan.computer ? 'Cancel' : 'Close', foot, 'ck-tertiary');
      cancel.type = 'button'; cancel.onclick = () => finish(false);
      if (n && plan.computer) sendButton(foot, body, n, () => finish(true));
      dialog.addEventListener('cancel', (event) => { event.preventDefault(); finish(false); }); dialog.showModal();
    });
  }
  function sendBody(body, plan) {
    if (plan.ready.length) {
      const via = plan.deviceName ? plan.deviceName : 'your connected computer';
      make('p', `Career sends each one, with the résumé and cover letter you prepared, to the employer’s own form from ${via}. It stops at anything it does not recognise and asks you.`, body);
      const list = make('ul', null, body, 'jt-send-list');
      for (const { job, packet } of plan.ready) { const line = make('li', null, list); make('b', packet.company || job.company, line); line.append(' · ' + (packet.title || job.title)); }
    }
    const out = [...plan.notReady.map(({ job, error }) => `${job.company} (${error})`), ...plan.left.map(({ job, why }) => `${job.company} (${why})`)];
    if (out.length) make('p', `Not sent: ${out.join('; ')}.`, body, 'hint');
    if (!plan.ready.length) return;
    const approve = make('label', null, body, 'jt-approve'), box = make('input', null, approve);
    box.type = 'checkbox'; box.id = 'jtApprove';
    approve.append(` I checked these ${plan.ready.length} ${plan.ready.length === 1 ? 'application' : 'applications'} and approve sending ${plan.ready.length === 1 ? 'it' : 'them'}.`);
  }
  function sendButton(foot, body, n, approved) {
    const send = make('button', `Send ${n} ${n === 1 ? 'application' : 'applications'}`, foot, 'ck-primary'), box = body.querySelector('#jtApprove');
    const said = make('p', '', body, 'jt-refused'); said.setAttribute('role', 'status');
    send.type = 'button'; send.disabled = true;
    box.addEventListener('change', () => { send.disabled = !box.checked; said.textContent = ''; });
    send.onclick = () => { if (!box.checked) { said.textContent = 'Tick the approval first. Nothing was sent.'; return; } approved(); };
  }
  async function confirmSend(take, left) {
    const computer = await root.CareerSubmit.workers().catch(() => ({ available: false }));
    let read = [];
    if (computer.available) {
      S.deps.say(`Reading the exact documents for ${take.length} ${take.length === 1 ? 'application' : 'applications'}…`);
      read = await Promise.all(take.map(async (job) => {
        try { const packet = await root.CareerSubmit.request('/submission-review/' + encodeURIComponent(job.id)); return packet && packet.packetDigest ? { job, packet } : { job, error: 'its documents could not be read' }; }
        catch (error) { return { job, error: String(error.message || 'not ready').replace(/\.$/, '') }; }
      }));
      S.deps.say('');
    }
    const ready = read.filter((one) => one.packet), notReady = read.filter((one) => !one.packet);
    if (!await sendDialog({ computer: computer.available === true, deviceName: computer.selectedDeviceName || '', ready, notReady, left })) { S.deps.say('Nothing was sent.'); return; }
    const result = S.queue.add(ready.map(({ job, packet }) => ({ id: job.id, title: job.title, company: packet.company || job.company, kind: 'send', digest: packet.packetDigest, label: 'Send', done: 'Approved' })));
    S.selected.clear(); syncChecks(); renderProgress(); refreshCells();
    S.deps.say(`Sending ${result.added} ${result.added === 1 ? 'application' : 'applications'} from your computer, one after another.`);
    void S.queue.tick();
  }

  /** @description "3 prepared · 1 preparing · 7 queued · 1 failed" for one kind of work. */
  function countWords(sum, doneWord, runningWord) {
    const parts = [[sum.done, doneWord], [sum.running, runningWord], [sum.queued, 'queued'], [sum.failed, 'failed'], [sum.skipped, 'skipped'], [sum.cancelled, 'cancelled']];
    return parts.filter(([n]) => n > 0).map(([n, word]) => n + ' ' + word).join(' · ');
  }
  /** @description The overall line: the preparations, named bulk updates, a pause or a wait, and what the person can do. */
  function progressMarkup(items, sum) {
    const p = sum.prepare, other = items.filter((item) => item.kind !== 'prepare'), lines = [];
    if (p.total) lines.push(`<p class="jt-progress-line"><b>Prepare applications</b> <span>${esc(countWords(p, 'prepared', 'preparing'))}</span></p><progress max="${Math.max(1, p.total - p.cancelled)}" value="${p.done + p.failed + p.skipped}" aria-label="Applications prepared"></progress>`);
    const activeOther = other.filter((item) => item.kind === 'send' || item.state !== 'done');
    if (activeOther.length) {
      const o = { done: 0, running: 0, queued: 0, failed: 0, skipped: 0, cancelled: 0 };
      for (const item of other) o[item.state] += 1;
      const labels = [...new Set(other.map((item) => item.label || (item.kind === 'send' ? 'Send' : 'Update')))].slice(0, 2).join(', ');
      const names = [...new Set(activeOther.map((item) => item.company || item.title).filter(Boolean))].slice(0, 3).join(', ');
      lines.push(`<p class="jt-progress-line"><b>${esc(labels || 'Status updates')}</b> <span>${esc(countWords(o, 'done', 'in progress'))}${names ? ' · ' + esc(names) : ''}</span></p>`);
    }
    if (sum.paused) lines.push(`<p class="jt-paused" role="alert">Paused: ${esc(sum.paused.reason)}</p>`);
    else if (sum.waiting && sum.queued) lines.push('<p class="hint">Waiting for active run…</p>');
    const failed = items.filter((item) => item.state === 'failed'), retry = failed.some((item) => item.kind === 'prepare');
    const hasTerminal = items.some((item) => ['done', 'failed', 'skipped', 'cancelled'].includes(item.state));
    const buttons = [sum.queued ? `<button type="button" class="ck-btn" data-progress="cancel">Cancel ${sum.queued} queued</button>` : '',
      sum.paused ? '<button type="button" class="ck-btn" data-progress="resume">Resume</button>' : '',
      retry ? '<button type="button" class="ck-btn" data-progress="retry">Prepare the failed ones again</button>' : '',
      hasTerminal ? '<button type="button" class="ck-tertiary" data-progress="clear">Clear finished</button>' : '',
      !p.running && activeOther.length && !hasTerminal ? '<button type="button" class="ck-tertiary" data-progress="dismiss">Dismiss</button>' : ''].join('');
    const why = failed.length ? `<details class="jt-failures"><summary>${failed.length} did not finish</summary><ul>${failed.map((item) => `<li><b>${esc(item.company)}</b> · ${esc(item.title)}: ${esc(item.reason)}</li>`).join('')}</ul></details>` : '';
    return lines.join('') + (buttons ? `<div class="jt-progress-actions">${buttons}</div>` : '') + why;
  }
  /** @description Draw the overall progress, or hide it when only completed instant status writes remain. @returns {void} */
  function renderProgress() {
    const box = $('bulkProgress'); if (!box || !S.queue) return;
    const items = S.queue.items(), visibleItems = items.some((item) => item.kind === 'prepare' || item.kind === 'send' || item.state !== 'done');
    box.hidden = !visibleItems; box.innerHTML = visibleItems ? progressMarkup(items, S.queue.summary()) : '';
  }
  /** @description A press in the progress panel: cancel what is queued, resume, prepare the failed ones again, or clear. */
  function progressAction(name) {
    if (name === 'cancel') { const n = S.queue.cancelQueued(); S.deps.say(`${n} ${n === 1 ? 'job was' : 'jobs were'} cancelled before ${n === 1 ? 'it' : 'they'} started.`); }
    else if (name === 'resume') { S.queue.resume(); S.deps.say('Preparing again.'); }
    else if (name === 'retry') { const n = S.queue.retryFailed(); S.deps.say(`${n} queued again.`); }
    else if (name === 'clear') S.queue.clearFinished();
    else if (name === 'dismiss' && S.queue.clearAll) S.queue.clearAll();
    renderProgress(); refreshCells();
    void S.queue.tick();
  }

  async function saveMatchesInTable(jobs) {
    const active = jobs.filter((j) => !j.favorite && !j.dismissedInView);
    if (!active.length) return;
    const ids = new Set(active.map((j) => j.id));
    const rollback = (err) => { S.rows = S.rows.map((j) => (ids.has(j.id) ? { ...j, favorite: false } : j)); renderTable(); if (S.deps.say) S.deps.say('Could not save job: ' + err.message); };
    S.rows = S.rows.map((j) => (ids.has(j.id) ? { ...j, favorite: true } : j));
    for (const id of ids) S.selected.delete(id);
    renderTable();
    try {
      if (active.length > 1 && root.CareerJobActions?.batchStatus) await root.CareerJobActions.batchStatus(active.map((j) => ({ id: j.id, favorite: true })), { fast: true, onError: rollback });
      else await Promise.all(active.map((j) => root.CareerJobActions.save(j.id, { fast: true, onError: rollback })));
      if (S.deps.say) S.deps.say(active.length === 1 ? `Saved ${active[0].title || 'job'} to My jobs.` : `Saved ${active.length} matches to My jobs.`);
      scheduleNavCountRefresh();
    } catch (err) { rollback(err); }
  }
  async function dismissMatchInTable(job) {
    if (!job || job.dismissedInView) return;
    const id = job.id;
    const rollback = (err) => { S.rows = S.rows.map((j) => (j.id === id ? { ...j, dismissedInView: false } : j)); renderTable(); if (S.deps.say) S.deps.say('Could not dismiss match: ' + err.message); };
    S.rows = S.rows.map((j) => (j.id === id ? { ...j, dismissedInView: true, favorite: false } : j));
    S.selected.delete(id);
    renderTable();
    try {
      if (root.CareerJobActions?.dismissFast) await root.CareerJobActions.dismissFast(id, { onError: rollback });
      else { const r = await root.fetch(`${API}/jobs/${id}/status`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'dismissed', favorite: false }) }); if (!r.ok) throw Error('HTTP ' + r.status); }
      if (S.deps.say) S.deps.say(`Removed ${job.title || 'match'} from New matches.`);
      scheduleNavCountRefresh();
    } catch (err) { rollback(err); }
  }
  function tablePendingOverlay() {
    const ov = root.CareerPendingWrites?.pendingOverlay?.(S.deps?.owner || ''), exclude = new Set(), patches = ov?.patches || new Map(), st = S.deps?.stage;
    if (!ov) return { exclude, patches };
    const add = (iter) => { for (const id of (iter || [])) exclude.add(id); };
    if (st === 'matches') { add(ov.deletedIds); add(ov.savedIds); add(ov.appliedIds); }
    else if (st === 'saved') { add(ov.deletedIds); add(ov.appliedIds); add(ov.unsavedIds); }
    else if (st === 'queue') { add(ov.deletedIds); add(ov.appliedIds); }
    else if (st === 'dismissed') { add(ov.archivedIds); add(ov.savedIds); for (const [id, p] of patches) if (p.status === 'new') exclude.add(id); }
    else add(ov.archivedIds || ov.deletedIds);
    return { exclude, patches };
  }
  async function fetchAll(epoch) {
    const params = new URLSearchParams(S.deps.filters());
    for (const key of ['page', 'per', 'sort', 'view', 'earlier', 'within']) params.delete(key);
    if (isMatchesStage()) { params.set('matches', '1'); params.set('sort', S.sort.key === 'match' ? 'ai' : 'posted'); } else params.set('status', S.deps.feed);
    if (S.deps.current) params.set('current', '1');
    params.set('per', String(PER));
    const pre = tablePendingOverlay(); if (pre.exclude.size) params.set('exclude', [...pre.exclude].slice(0, 2000).join(','));
    const cap = isMatchesStage() ? 600 : MOST, rows = new Map();
    for (let page = 1; rows.size < cap; page += 1) {
      params.set('page', String(page));
      const response = await root.fetch(API + '/jobs?' + params, { cache: 'no-store' }), data = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(data.error || 'HTTP ' + response.status);
      if (epoch !== S.epoch) return null;
      if (data.home && typeof data.home === 'object') S.home = data.home;
      const live = tablePendingOverlay(), incoming = data.jobs || [];
      for (const job of incoming) if (!live.exclude.has(job.id) && !rows.has(job.id)) { const p = live.patches.get(job.id); rows.set(job.id, p && typeof p.pinned === 'boolean' ? { ...job, pinned: p.pinned } : job); }
      if (data.exhausted === true || incoming.length < PER) break;
    }
    return [...rows.values()];
  }
  async function loadJobQuestions(fresh) {
    if (!root.CareerAnswersReview?.read) return;
    try {
      const rev = await root.CareerAnswersReview.read({ fresh: Boolean(fresh) }), map = new Map();
      for (const q of [...(rev?.written || []), ...(rev?.plain || [])]) for (const j of (q.jobs || [])) {
        const pid = Number(j.postingId); if (!Number.isSafeInteger(pid) || pid < 1) continue;
        const cur = map.get(pid) || { count: 0, first: j.asked || q.text || '' }; cur.count += 1; map.set(pid, cur);
      }
      S.questionsByJob = map;
    } catch (_) { /* optional badge enrichment */ }
  }
  /** @description Load the stage into the table; a newer load wins. @returns {Promise<void>} */
  async function load() {
    if (S.layout !== 'table') return;
    const epoch = ++S.epoch; S.loading = true; S.error = '';
    if (!S.rows.length) renderTable();
    try { const [rows] = await Promise.all([fetchAll(epoch), loadJobQuestions(false)]); if (rows !== null && epoch === S.epoch) { S.rows = rows; prune(); } }
    catch (error) { if (epoch === S.epoch) S.error = String(error.message || error); }
    finally { if (epoch === S.epoch) { S.loading = false; renderTable(); } }
  }
  const FIRST_DIR = { status: 1, company: 1, title: 1, location: 1, match: -1, stage: 1, saved: -1, posted: -1, prepared: -1, submitted: -1, resume: 1 };
  function sortBy(key, turn, focusId) {
    if (!FIRST_DIR[key]) return;
    const prevKey = S.sort.key;
    S.sort = turn && S.sort.key === key ? { key, dir: -S.sort.dir } : { key, dir: FIRST_DIR[key] };
    const pageSort = $('sort'), mapped = { status: 'generated', match: 'ai', posted: 'posted', saved: 'recent', company: 'company', prepared: 'generated', submitted: 'applied', location: 'distance' }[key];
    if (pageSort && mapped && [...pageSort.options].some((o) => o.value === mapped)) pageSort.value = mapped;
    renderTable();
    if (isMatchesStage() && prevKey !== S.sort.key && (S.sort.key === 'posted' || prevKey === 'posted') && S.rows.length >= 600) void load();
    const again = $('jobsTable') && $('jobsTable').querySelector(turn ? `[data-sort="${key}"]` : '#' + (focusId || 'jtSort')); if (again) again.focus();
  }
  function setLayout(layout, first) {
    const table = layout === 'table' && tableAllowed(); S.layout = table ? 'table' : 'list';
    if (!first) keep(viewKey(), S.layout);
    root.document.documentElement.dataset.jobsLayout = S.layout;
    for (const button of root.document.querySelectorAll('[data-jobs-view]')) button.setAttribute('aria-selected', String(button.dataset.jobsView === S.layout));
    const host = $('jobsTable'); if (host) { host.hidden = !table; if (!table) host.innerHTML = ''; }
    S.selected.clear(); renderBar(); if (first) return;
    if (table) void load(); else S.deps.reload();
  }
  function onClick(event) {
    const at = (selector) => event.target.closest && event.target.closest(selector);
    const view = at('[data-jobs-view]'), bulk = at('[data-bulk]'), sort = at('[data-sort]'), qBtn = at('[data-table-questions]'), autoBtn = at('[data-table-autosubmit]'), open = at('[data-table-open]'), reviewBtn = at('[data-table-review]'), completeBtn = at('[data-table-complete]'), pinBtn = at('[data-table-pin]'), saveBtn = at('[data-table-save]'), dismBtn = at('[data-table-dismiss]'), regenBtn = at('[data-table-regen]'), subBtn = at('[data-table-submitted]'), archBtn = at('[data-table-archive]'), progress = at('[data-progress]');
    if (view) { if (view.dataset.jobsView !== S.layout) setLayout(view.dataset.jobsView); return; }
    if (qBtn) {
      const id = Number(qBtn.dataset.tableQuestions), row = S.rows.find((j) => j.id === id) || { id };
      if (root.CareerAnswersReview?.openForJobs) void root.CareerAnswersReview.openForJobs([row], { say: S.deps.say, onSubmitted: async () => { await loadJobQuestions(true); void load(); } });
      return;
    }
    if (autoBtn) {
      const row = S.rows.find((j) => j.id === Number(autoBtn.dataset.tableAutosubmit)); if (!row) return;
      if (root.CareerApplyBatch?.confirm) void fillChosen([row.has_cover == null ? { ...row, has_cover: row.has_resume } : row]);
      else void Promise.resolve(root.CareerJobActions.openApplication(row.id, false, 'review', { fill: true })).catch((err) => S.deps.say(err.message));
      return;
    }
    if (pinBtn) { const id = Number(pinBtn.dataset.tablePin), row = S.rows.find((j) => j.id === id); if (row) void toggleTablePin([id], row.pinned !== true); return; }
    if (saveBtn) { const id = Number(saveBtn.dataset.tableSave), row = S.rows.find((j) => j.id === id); if (row) void saveMatchesInTable([row]); return; }
    if (dismBtn) { const id = Number(dismBtn.dataset.tableDismiss), row = S.rows.find((j) => j.id === id); if (row) void dismissMatchInTable(row); return; }
    if (regenBtn) { const id = Number(regenBtn.dataset.tableRegen), row = S.rows.find((j) => j.id === id); if (row) void regenJobInTable(row); return; }
    if (subBtn || completeBtn) { const id = Number((subBtn || completeBtn).dataset.tableSubmitted || (subBtn || completeBtn).dataset.tableComplete), row = S.rows.find((j) => j.id === id); if (row) void markJobsSubmitted([row]); return; }
    if (reviewBtn) { void Promise.resolve(root.CareerJobActions.openApplication(Number(reviewBtn.dataset.tableReview), true, undefined, { documents: true })).catch((error) => S.deps.say(error.message)); return; }
    if (archBtn) { const id = Number(archBtn.dataset.tableArchive), row = S.rows.find((j) => j.id === id); if (row) void archiveJobsInTable([row]); return; }
    if (bulk) { if (bulk.dataset.bulk === 'clear') { S.selected.clear(); syncChecks(); } else act(bulk.dataset.bulk); return; }
    if (sort) { sortBy(sort.dataset.sort, true); return; }
    if (open) { const done = open.dataset.done === 'true'; void Promise.resolve(root.CareerJobActions.openApplication(Number(open.dataset.tableOpen), done, undefined, done ? { documents: true } : undefined)).catch((error) => S.deps.say(error.message)); return; }
    if (progress) { progressAction(progress.dataset.progress); return; }
    if (at('[data-table-clear]')) { S.filter = { within: '', resume: '', stage: '', attempt: '', minMatch: '', days: '' }; prune(); renderTable(); return; }
    if (at('[data-table-retry]')) { void load(); return; }
    const card = at('.jt-card');
    if (card && !at('button, a, input, label, select')) { const id = Number(card.dataset.id); choose(id, !S.selected.has(id), false); }
  }
  /** @description Changes the table owns: a row's checkbox, select all, the filters, the phone sort and Move to. */
  function onChange(event) {
    const target = event.target, filter = { jtWithin: 'within', jtResume: 'resume', jtStage: 'stage', jtAttempt: 'attempt', jtMinMatch: 'minMatch', jtDays: 'days' }[target.id];
    if (target.matches('[data-select]')) { choose(Number(target.dataset.select), target.checked, S.shift === true); S.shift = false; return; }
    if (target.id === 'jtAll') { chooseAll(target.checked); return; }
    if (target.matches('[data-bulk-move]')) { const name = target.value; target.value = ''; if (name) act(name); return; }
    if (filter) { S.filter[filter] = target.value; prune(); renderTable(); const again = $(target.id); if (again) again.focus(); return; }
    if (target.id === 'jtSort' || target.id === 'jtSortBar') { sortBy(target.value, false, target.id); return; }
    if (target.id === 'sort' && S.layout === 'table') {
      const key = { ai: 'match', posted: isMatchesStage() ? 'posted' : 'saved', recent: isMatchesStage() ? 'posted' : 'saved', company: 'company', generated: 'prepared', applied: 'saved', distance: 'location', salary: 'match' }[target.value];
      if (key) sortBy(key, false, 'jtSortBar');
    }
  }
  function queueChanged() {
    renderProgress(); sayWhenDone();
    if (S.layout === 'table') refreshCells(); else if (S.deps.redraw) S.deps.redraw();
    let ended = false;
    for (const item of S.queue.items()) if (['done', 'failed', 'skipped'].includes(item.state) && !S.ended.has(item.key)) { S.ended.add(item.key); ended = true; }
    if (!ended) return;
    clearTimeout(S.reloadTimer); S.reloadTimer = setTimeout(() => { if (S.deps.refresh) S.deps.refresh(); }, 1200);
  }
  function sayWhenDone() {
    const p = S.queue.summary().prepare, busy = p.queued + p.running > 0;
    if (S.busy && !busy && p.done + p.failed > 0) S.deps.say(`Prepare applications: ${p.done} prepared${p.failed ? `, ${p.failed} did not finish (the reasons are above)` : ''}.`);
    S.busy = busy;
  }
  async function readComputer() {
    const before = S.fill;
    try { S.availability = await root.CareerSubmit.workers(); S.computer = S.availability.available === true; S.fill = Boolean(root.CareerApplyBatch && root.CareerApplyBatch.device(S.availability).ready); }
    catch (_) { S.computer = false; S.fill = false; }
    renderBar();
    if (S.fill !== before && S.layout !== 'table' && S.deps.redraw) S.deps.redraw();
  }
  function localStore() { try { return root.localStorage; } catch (_) { return null; } }
  let wired = false;
  /**
   * @description Join My jobs: start the person's queue, offer the Table on the stages that have one, and show the view the
   * person last chose. The page passes what the table needs from it.
   * @param {{stage:string, feed:string, current:boolean, title:string, owner:string, filters:()=>object, say:(text:string)=>void,
   *   reload:()=>void, refresh:()=>void, redraw:()=>void}} deps
   * @returns {void}
   */
  function attach(deps) {
    S.deps = deps;
    S.sort = deps.stage === 'matches' ? { key: 'posted', dir: -1 } : deps.stage === 'queue' ? { key: 'status', dir: 1 } : { key: 'match', dir: -1 };
    // The queue's own writes are batch work: it waits on its own while Career is busy, and starts no preparation while a
    // change the person made is waiting to save (tools/career-pending-writes.js), so that change goes first.
    S.queue = root.CareerBulkQueue.create({ owner: deps.owner || '', storage: localStore(), fetch: (url, init) => root.fetch(url, { ...(init || {}), careerBatch: true }),
      actions: { ...root.CareerJobActions, ...(root.CareerJobActions.batch || {}) }, send: (id, digest) => root.CareerSubmit.approveAndStart(id, digest), onChange: queueChanged,
      pendingWrites: () => (root.CareerPendingWrites ? root.CareerPendingWrites.waiting(deps.owner || '') : 0) });
    for (const item of S.queue.items()) if (['done', 'failed', 'skipped', 'cancelled'].includes(item.state)) S.ended.add(item.key);
    const begun = S.queue.summary().prepare;
    S.busy = begun.queued + begun.running > 0;
    S.queue.start(1500);
    const switcher = $('jobsViewSwitch');
    if (switcher) switcher.hidden = !tableAllowed();
    if (!wired) {
      wired = true;
      root.document.addEventListener('click', (event) => { if (event.target.matches && event.target.matches('[data-select]')) S.shift = event.shiftKey; }, true);
      root.document.addEventListener('click', onClick);
      root.document.addEventListener('change', onChange);
      if (phone.addEventListener) phone.addEventListener('change', () => { const sw = $('jobsViewSwitch'); if (sw) sw.hidden = !tableAllowed(); if (!tableAllowed() && S.layout === 'table') setLayout('list'); else renderTable(); });
    }
    setLayout(recall(viewKey()) === 'table' ? 'table' : 'list', true);
    if (deps.stage === 'queue' || LIST_PICKS.has(deps.stage)) { void readComputer(); void loadJobQuestions(false).then(() => renderBar()); }
    renderProgress();
  }
  /**
   * @description The words a List row shows for a job while the queue holds work for it, or ''.
   * @param {number} id The job. @returns {string}
   */
  function words(id) {
    const item = S.queue && S.queue.latest(id);
    if (!item || !['queued', 'running', 'failed'].includes(item.state)) return '';
    const said = root.CareerBulkQueue.words(item);
    if (item.kind === 'prepare') return item.state === 'queued' ? 'Queued to prepare' : item.state === 'running' ? 'Preparing…' : 'Preparation failed: ' + said.reason;
    return item.state === 'queued' ? 'Queued: ' + (item.label || said.word) : said.word + (said.reason ? ': ' + said.reason : '');
  }

  root.CareerJobsTable = { attach, load, words, picks, isSelected, readComputer, active: () => S.layout === 'table', queue: () => S.queue };
})(window);
