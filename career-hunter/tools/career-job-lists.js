/* CHANGE LOG:
 * 46 | maintainer@emeraldcoastsystemsgroup.com | 1.82.5: pass `exclude=` from `CareerPendingWrites.pendingOverlay()` on `GET /jobs` and filter incoming rows/picks so 50+ rapid dismissals/saves during a background résumé run immediately paginate items 51..100+ with zero 50-item hold, and release row button `busy` states immediately upon `careerWaiting`.
 * 45 | maintainer@emeraldcoastsystemsgroup.com | 1.82.4: surface `⚠ Blocked by CAPTCHA` badge and instant hover/focus CAPTCHA warning tooltip (`CAPTCHA_RESTART_TIP`, `data-captcha-blocked="true"`, `data-captcha-tip`) on Prepared rows and `Submit with Chrome` / `Open application` buttons when `failedCaptcha` is set.
 * 44 | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: lead failed attempts with a `! Failed attempt` badge and failure reason on Prepared List rows (`failedApply` / `failedReason`) and sort non-submitted failed attempts first under the default Prepared order.
 * 43 | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: render compact 📌 icon-only pin buttons in List view, suppress redundant `Not prepared` lines on New matches, and render an animated In-Progress button on Saved/Prepared rows whose documents are generating or queued in background.
 * 42 | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: update stage labels (`Prepared`, `Failed`), rename row assist button to `Submit with Chrome`, add 1-click `Mark as submitted` (`data-mark-applied`) and `↻ Regenerate` (`data-regen-row`), and move idle status/metrics/older-document/device summaries off My jobs onto Home (`activeOnly: true` on batch panels, `line: false` on `#applyReady`).
 * 41 | maintainer@emeraldcoastsystemsgroup.com | 1.81.5: add persistent Pin to top ([data-pin] / [data-sheet-pin]) across My jobs stages and the posting sheet, sorting pinned jobs first across stages and redraws until unpinned.
 * 40 | maintainer@emeraldcoastsystemsgroup.com | 1.81.3: display "Résumé generated <Mon D, YYYY>" alongside "Cover letter dated <Mon D, YYYY>" on unapplied earlier-day packets and remove the "Older date — Generate again" badge.
 * 39 | maintainer@emeraldcoastsystemsgroup.com | Show "posted N days ago" age on every job row and posting sheet, plus the Prepared date line ("Prepared Dec 4, 3:20 PM" / "Not prepared") and earlier-day "Older date — Generate again" marker across all My jobs views at desktop and phone widths.
 * 38 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.40 (the owner's design, 2026-12-04): Getting ready says which computer Career applies from, with Change computer (the panel #applyReady, tools/career-apply-ready.js line): mountReady asks the panel for the line on Getting ready. Saved keeps the panel as it was, shown only when he must pick a computer or the chosen one cannot fill in a form.
 * 37 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.40 (the owner, 2026-12-04: "if they are no longer there then we should archive the job or classify it as closed"): Removed says of a job Career moved there itself, after the employer's site answered that its posting is gone (the note postingCheck on its board state, lib/career-posting-check.js), Removed by Career: the employer's posting is no longer open. A job the person removed says Removed as before. The list’s own line under its heading says both kinds of removal (it said only "Jobs you removed").
 * 36 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.38 (the owner, 2026-12-04: "intelligent career->my jobs->getting ready-> the documents are in prepared status and there is no path to submit them"): a row of Saved or Getting ready whose résumé and cover letter are written, with an employer address, leads with Fill it in on my Chrome (the row's filled button; Open application stays beside it) while one of the person's computers can fill in a form or he has yet to pick which. It opens the job's Send step with fill=1 (CareerJobActions.openApplication), where the approval of the exact packet opens when nothing holds it; the press itself approves and starts nothing. Above the jobs, #applyReady (tools/career-apply-ready.js) says a saved Job Apply computer that is gone, or that he must pick one of several, with a Use button for each connected computer that can fill in a form, and why none can with Check again; it is hidden when Career knows where it applies from. Applications paused is said by the fill-in queue panel, now with Turn the pause off (career-apply-batch.js 8).
 * 35 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.16 (the quality plan of 2026-11-30, item 7): How your applications went (tools/career-apply-quality.js), the quality panel, is mounted above the jobs on Saved and Didn’t go through (mountQuality). Guard: tests/career-apply-quality-browser.test.mjs.
 * 34 | maintainer@emeraldcoastsystemsgroup.com | Career 1.79.0: the stage row's Didn’t go through also carries how many questions wait on Answers to review (tools/career-answers-review.js count, key answersToReview), beside its own count.
 * 33 | maintainer@emeraldcoastsystemsgroup.com | 1.77.6 (the owner, 2026-11-27: "for any aplication that doesnt submit correctly have a new tab that listas the failed aplications and what went wrong"): ?view=didnt-go-through opens Didn’t go through, the stage of My jobs after Getting ready. Its list is tools/career-didnt-go-through.js's (GET /didnt-go-through, each job that did not go through with what went wrong and what to do next), so the job feed, the search row, the filters, the pager and the Table are not this stage's; the fill-in queue panel stays above it, and when a job in that queue changes state the list is read again. The stage row's count of it is that list's count, read on the stages of My jobs. Guard: tests/career-didnt-go-through-browser.test.mjs.
 * 32 | maintainer@emeraldcoastsystemsgroup.com | Lane CAREER-CONCURRENT (Roger, 2026-11-25: "when im batch running resumes and trying to look for jobs i cant post them .. hit save... ect.."): Save, Unsave and Remove on My jobs wait while a résumé is written and save by themselves (tools/career-pending-writes.js, loaded by the page frame). Keeping a job's description when its sheet opens is the sheet's own work with its own fallback when Career is busy (it reads the description for the view), so it is sent as batch work and does not wait. Guard: tests/career-concurrent-writes-browser.test.mjs, tests/career-job-details-sheet-browser.test.mjs.
 * 31 | maintainer@emeraldcoastsystemsgroup.com | Lane CAREER-REGEN (Roger, 2026-11-21: 200 applications by Monday, and his open jobs need new documents): Generate again (tools/career-regenerate.js) is mounted above the jobs on Saved, Getting ready and New matches, the stages whose jobs have documents; a List row of a job in its queue says its place (Generate again: In line, Starting, Writing now). Guard: tests/career-regenerate-browser.test.mjs.
 * 30 | maintainer@emeraldcoastsystemsgroup.com | Lane APPLY-BATCH, store gate: the fill-in queue panel is not mounted on New matches (its swipe deck and status line are the match deck's own; tests/career-match-deck-page.test.mjs). Saved, Getting ready and the other stages show it.
 * 29 | maintainer@emeraldcoastsystemsgroup.com | Lane APPLY-BATCH (Roger, 2026-11-21: "i really need to be able to post 200 resumes by monday"): while Fill in several on my Chrome is offered (his Job Apply computer reports browser-apply), each List row of Saved and Getting ready has a Select checkbox, the selection the Table's module keeps (CareerJobsTable.picks, isSelected), so he selects in the List too; the page hands the List's rows to that module (deps.rows). The fill-in queue panel (tools/career-apply-batch.js) is mounted above the jobs and says each queued job's state; a List row of a queued job reads its state. Guard: tests/career-apply-batch-browser.test.mjs.
 * 28 | maintainer@emeraldcoastsystemsgroup.com | 1.69.0 (career-hunter backlog, "The Discover swipe deck as the Job Board's phone layout"): the phone deck of New matches is tools/career-match-deck.js now, and this page hands it its jobs, its status line, its posting sheet and its reads (CareerMatchDeck.attach). The card, the swipe, the four buttons and Undo left this file; see that file's entry for what changed in them. Here: a read that fails with no card to show is drawn by the deck with Try again instead of a bare line; the deck's refill reads the first page again (deckMore) and leaves out the jobs the visit has already saved or passed; `reading` says whether a read is still unanswered, so an answered empty list is never drawn as loading; `viewEpoch` counts the times the list was replaced (not added to), so a refusal that arrives late does not put a job into a list it no longer belongs to. At desktop width and in List the stage is as it was. Guard: tests/career-match-deck-page.test.mjs.
 * 27 | maintainer@emeraldcoastsystemsgroup.com | 1.68.18: Filter Applied (?view=status) strictly to status='applied' (FEED.status='applied') so Interviewing, Offer, and Closed applications leave Applied and appear only in their current workflow stage.
 * 26 | maintainer@emeraldcoastsystemsgroup.com | 1.68.6 (Roger, 2026-11-16: "there are a bunch of jobs from torch technology that i want to apply for but in the my jobs initial screen the popup says that there is no information about the job"): the posting sheet never says "No description was provided." A job with a description shows it (and, when Career read it from the posting or the person pasted it, says so). A job with none is read from the employer's posting while the sheet says "Reading the job description from <employer>…" (POST /jobs/:id/details keeps it as the person's copy; when Career cannot keep it right now, GET /jobs/:id?details=read shows it for this view), and its fit is drawn again with it. One Career cannot read says so plainly: why (the posting is gone, the site refused or did not answer, the posting has no description, or Career cannot read that site), Open the posting, and Paste it in Prepare application, which opens step 1 · Tailor and its paste box; a site that did not answer also offers Try again. Links in the sheet are web addresses only (CareerJobActions.employerUrl). Guard: tests/career-job-details-sheet-browser.test.mjs.
 * 25 | maintainer@emeraldcoastsystemsgroup.com | 1.68.0 (Roger, 2026-11-16, 194 saved jobs: "select multiple rows on a table and push all the applications to prepare application"): the page hands its stage, its filters, its status line and its redraws to the Table view (career-jobs-table.js) once the person is known, and while the Table is shown it loads and draws nothing of its own (load() and render() step aside). A List row of a job the bulk queue holds work for says so in its status line ("Queued to prepare", "Preparing…", "Preparation failed: …", "Queued: Remove"). New matches has no Table. Guard: tests/career-jobs-table-browser.test.mjs.
 * 24 | maintainer@emeraldcoastsystemsgroup.com | 1.67.4 (Roger, 2026-11-16: "the job location doesnt transfer to the my jobs page and i cant look at jobs near me"): a job's facts say where it is through CareerJobPlace (tools/career-job-place.js): the posting's place or Location unknown, Fully remote / Hybrid / On-site when the posting says so, and the miles from home. Within (Any distance, 10, 25, 50 or 100 miles, Remote only) is a remembered filter and Distance from home a sort, both answered by GET /jobs over every page; with no home they are off and one line under the search row says how to set it.
 * 23 | maintainer@emeraldcoastsystemsgroup.com | 1.67.0: Render an accessible confirmed-sent count badge next to the company name on My jobs rows, phone match cards, sending rows and the posting detail sheet whenever companySentCount >= 1.
 * 22 | maintainer@emeraldcoastsystemsgroup.com | 1.66.0 (Roger, 2026-11-15: "i want jobs flowing in.. even if we can only see their title .. at least run it up with a warning"): a job the nightly pass could not read is listed (New matches, My jobs, the phone card and the posting sheet) with "Details needed" where its fit would be, and the warning "Career could not read this job's details. Open the posting and paste its description in Prepare application to get your fit and a tailored résumé." with Open the posting. It offers no Check my fit, which could not work without a description. Guard: tests/career-paste-details-phone.test.mjs.
 * 21 | maintainer@emeraldcoastsystemsgroup.com | A job the settled nightly pass left as a close call says "Close call, not settled yet" beside Check my fit, instead of "Not scored yet"; a job the pass did not reach still says "Not scored yet", never a low score.
 * 20 | maintainer@emeraldcoastsystemsgroup.com | Remove saved rows immediately through durable dismissal, retaining exact refusal recovery.
 * 18 | maintainer@emeraldcoastsystemsgroup.com | Show ready, review and stopped-preparation reasons in Getting ready without claiming submission.
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Render stable per-stage lists, remembered account-scoped filters and scroll, and direct application handoffs without nested document panels.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | UX audit 2026-11-06: this page is the live Job Board (board-native), so the pipeline lives here: the stage control (career-stages.js) over New matches (?view=matches), Saved, To approve (?view=approve opens the approvals view), Preparing (?view=queue), Applied (?view=status) and Interviewing (?view=interviewing, status=interview); an empty stage is one empty state whose primary is Find jobs (no "0 shown" or "No results · End of this view"); Clear filters; pay and fit filters only while finding jobs. Guard: tests/career-job-lists-stages.test.mjs.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | UX Design Standard sweep: phone Filters sheet (#boardFilterSheet) with history Back dismissal, posting modal sheet Back dismissal, and merged New matches phone swipe deck (Pass, Save, Undo, More + Cards/List switch).
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Guard save and unstar handlers against duplicate action with a savingJobs Set; set aria-busy during saves and clear it on completion or failure.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | The phone swipe deck works from anywhere on the card (Roger, 2026-11-10: "super wonky on my phone"). Measured with real touch input: the card trailed the finger (220px of finger, 129px of card) because its settle transition stayed on during the drag; a swipe that began on the job title did nothing, because drags starting on a button were ignored; a swipe that began on the reason text did nothing, because that text was a scroll box and the browser took the gesture. The card now follows the finger exactly, decides sideways or scroll in the first 8px, flies off on a drag past 80px or a quick flick and shows Save or Pass while it is held, and a tap still opens the job.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Judge's report 2026-11-11, changes 3 and 5, and the inbox replies a job already carries. (a) The page reads GET /resume/state. With no résumé, New matches says "Add your résumé to get matches" with that one button and lists nothing (it listed the person's saved jobs as if they were matches), and a job with no fit shows the link "Add your résumé to see your fit" where it said "AI assessment pending", which nothing could ever complete. While a first résumé is being read the stage says so. With a résumé, or when the read gives no answer, the page behaves as before. (b) A job's newest reply from the inbox (emailUpdates, from GET /jobs) is one line on its row, for example "Interview reply · Nov 8", and pressing it opens that job's application. (c) One word for each thing: Save, Saved and Unsave replace the star and "Save to Job Board"; the saved list is "your saved jobs", not a shortlist; the stage reads Getting ready. Guards: tests/career-job-lists-truth.test.mjs.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | Judge's report 2026-11-11, changes 4, 12, 13 and 14: one name for each page. The saved list's heading is My jobs (was Job Board). Words only. Guard: tests/career-page-names.test.mjs.
 * 8 | maintainer@emeraldcoastsystemsgroup.com | Judge's report 2026-11-11, changes 6 and 9. (a) One route to an application: To approve is no longer a stage. The jobs Career picked (CareerStages.picks) lead the first page of Saved, each marked "Career picked this for you" with the same Prepare application button a saved job has and Remove (the route Deny called); ?view=approve opens Saved instead of the retired approvals page, and says so when Career has nothing waiting. (b) Applications is its own bar section, so the page answers ?view=offer, ?view=closed and ?view=dismissed (each used to open Saved) and draws the row of its own section. (c) Each job a person has applied to carries one line, Sent, with its day and how Career knows (career-status-line.js); what Career is sending from the person's computer leads Applied as Waiting, Sending, Needs your answer or Did not go through, and one quiet link opens the activity page only while there is such a record or the records could not be read. (d) A move is said in one line (Saved, Unsaved, Removed, Getting ready) and the stage row and the bar re-count. Guards: tests/career-apply-one-route.test.mjs, tests/career-applications-section.test.mjs.
 * 9 | maintainer@emeraldcoastsystemsgroup.com | One filled button for the next thing to do: View application on a job already applied to is outlined, because nothing is left to do there; Prepare application and Continue application stay filled.
 * 10 | maintainer@emeraldcoastsystemsgroup.com | Review of 1.55.0, item 1: Career's picks lead the first page of Saved whatever the filters are. They were dropped whenever a filter was set, and the page puts a signed-in person's last filters back on a plain visit, so a search left from an earlier day hid the picks Home had just counted. A pick is not a filtered result; later pages still show none. When the filters match no saved job the page says so under the picks ("No saved jobs match these filters.", with Clear filters), and Clear filters in the list is handled where the list's other buttons are. Guard: tests/career-apply-one-route.test.mjs.
 * 11 | maintainer@emeraldcoastsystemsgroup.com | Recommended for you (New matches), reported from a phone 2026-11-11. (a) A match the person has not saved said "Saved" under its facts beside a filled Save button, because "Saved" was the row's fallback line; in New matches the fallback is no line, and a saved match's button reads Saved, is pressed no more and is not filled. (b) New matches is ordered by date posted, newest first (it was Best AI fit). A sort the person chose is still remembered for the visit; a remembered sort they never chose is not put back, so the old default does not outlive the change. Guard: tests/career-matches-save-and-order.test.mjs.
 * 12 | maintainer@emeraldcoastsystemsgroup.com | Interviewing shows the saved manual interview date and local time alongside its application.
 * 13 | maintainer@emeraldcoastsystemsgroup.com | Show truthful unscored fit states and explicitly check one saved job through its scoring-only receipt, with honest progress, failure and retry in rows and posting sheets.
 * 14 | maintainer@emeraldcoastsystemsgroup.com | Put phone match controls in Filters and dock actions with unobscured status; retain failed fit evidence and reconcile delayed posting reads with newer completed checks.
 * 15 | maintainer@emeraldcoastsystemsgroup.com | Request the explicit actionable match feed so saved and application records stay in their own views.
 * 16 | maintainer@emeraldcoastsystemsgroup.com | Bound the first résumé-status wait at two seconds, preserve unknown status, and reconcile late no-résumé/indexing truth before a stale feed can paint.
 * 17 | maintainer@emeraldcoastsystemsgroup.com | Restore only the optimistically removed phone card and its history entry after an exact native busy refusal, preserving explicit retry and acknowledged saves.
 * 19 | maintainer@emeraldcoastsystemsgroup.com | Name Open application, explain preparation immediately and retain per-job busy, acknowledged and unknown states across redraws; reconcile unknown writes read-only before any separate manual retry.
 * 18 | maintainer@emeraldcoastsystemsgroup.com | Remove a Career pick through its existing owner board dismissal, clearing Saved while retaining application and native ticket history. */
(()=>{'use strict';const $=id=>document.getElementById(id),query=new URLSearchParams(location.search),view=query.get('view'),recommended=view==='matches',stage={matches:'matches',queue:'queue',status:'status',interviewing:'interview',offer:'offer',closed:'closed',dismissed:'dismissed','didnt-go-through':'didnt'}[view]||'saved';
 /* ?view=approve is the address the To approve stage had. It opens Saved, where the jobs Career picked lead the list. */
 const fromApprove=view==='approve';
 const DONE=new Set(['applied','interview','offer','rejected']),labels={saved:'My jobs',queue:'Prepared',status:'Applied',matches:'New matches',interview:'Interviewing'};
 /* The stages the row gained when Applications became its own bar section (judge's report 2026-11-11, change 9): the title, what the page says it holds and what an empty one says. APPLICATIONS are the stages of jobs a person has applied to; FEED and VIEW are the status the feed is asked for and the ?view= each stage answers. */
 const ADDED={offer:['Offer','Applications that reached an offer.','No offers yet','An application that reaches an offer appears here.'],closed:['Closed','Applications that ended without an offer.','Nothing closed','An application that is turned down appears here.'],dismissed:['Removed','Jobs you removed, and jobs Career removed because the employer’s posting is no longer open. Prepare one to bring it back.','Nothing removed','A job you remove from your lists is kept here.']};
 for(const key of Object.keys(ADDED))labels[key]=ADDED[key][0];
 const APPLICATIONS=new Set(['status','interview','offer','closed']),FEED={status:'applied',closed:'rejected'},VIEW={matches:'matches',queue:'queue',status:'status',interview:'interviewing',offer:'offer',closed:'closed',dismissed:'dismissed',didnt:'didnt-go-through'},ROW={saved:'saved',queue:'preparing',status:'applied',matches:'matches',interview:'interviewing',offer:'offer',closed:'closed',dismissed:'dismissed',didnt:'didnt-go-through'};
 /* 1.77.6: Didn't go through lists what Career tried to apply to and did not submit (tools/career-didnt-go-through.js); the job feed, its search, filters, pager and Table are not this stage's. */
 const DIDNT=stage==='didnt';labels.didnt='Failed';
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const CAPTCHA_RESTART_TIP='Blocked by CAPTCHA — stay available at your browser to solve the CAPTCHA within the 5-minute window so Career can pick back up and continue automatically.';
 const CAPTCHA_RE=/\bcaptcha\b|verify you are human|check that you are a person|solve the (?:site['’]s )?(?:captcha )?check|site['’]s check/i;
 const isCaptchaJob=job=>job?.failedCaptcha===true||(job?.failedApply===true&&CAPTCHA_RE.test(String(job?.failedReason||'')));
 /** @description Inject theme-token styles for the Résumé generated line and cover-letter date note once. */
 function ensurePreparedStyles(){
  if($('jlPreparedStyle'))return;
  const s=document.createElement('style');s.id='jlPreparedStyle';
  s.textContent='.prepared-line{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;margin:4px 0 0;font-size:13px;line-height:18px;color:var(--ds-ink-2,var(--muted));overflow-wrap:anywhere}'
   +'.prepared-line .prepared-time[data-prepared="yes"]{color:var(--ds-ink,var(--text));font-weight:600}'
   +'.prepared-cover-note{color:var(--ds-ink-2,var(--muted));font-size:12px;line-height:16px;overflow-wrap:anywhere}'
   +'.prepared-failed-lead{display:inline-flex;align-items:center;gap:5px;padding:1px 8px;border-radius:999px;font-size:12px;font-weight:700;color:var(--ds-bad,var(--status-error,#dc2626));background:color-mix(in srgb,var(--ds-bad,var(--status-error,#dc2626)) 14%,transparent);border:1px solid color-mix(in srgb,var(--ds-bad,var(--status-error,#dc2626)) 38%,transparent)}'
   +'.prepared-failed-lead[data-captcha-blocked="true"],.details-needed-label[data-captcha-blocked="true"]{color:var(--ds-warn-ink,var(--status-warning,#d97706));background:color-mix(in srgb,var(--ds-warn-ink,var(--status-warning,#d97706)) 16%,transparent);border:1px solid color-mix(in srgb,var(--ds-warn-ink,var(--status-warning,#d97706)) 45%,transparent)}'
   +'.job-row .row-actions .btn[data-captcha-blocked="true"]{border-color:var(--ds-warn-ink,var(--status-warning,#d97706));box-shadow:0 0 0 1px color-mix(in srgb,var(--ds-warn-ink,var(--status-warning,#d97706)) 40%,transparent)}'
   +'[data-captcha-tip]{position:relative}'
   +'[data-captcha-tip]:hover::after,[data-captcha-tip]:focus-visible::after{content:attr(data-captcha-tip);position:absolute;right:0;bottom:calc(100% + 8px);z-index:40;width:max-content;max-width:min(320px,80vw);padding:8px 11px;border-radius:10px;border:1px solid var(--ds-warn-ink,var(--status-warning,#d97706));background:var(--ds-surface,var(--panel,#0f172a));color:var(--ds-ink,var(--text,#f8fafc));font-size:12.5px;font-weight:600;line-height:17px;white-space:normal;text-align:left;box-shadow:0 10px 24px rgba(0,0,0,.32);pointer-events:none}'
   +'.prepared-line [data-captcha-tip]:hover::after,.meta [data-captcha-tip]:hover::after{left:0;right:auto}'
   +'.job-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}'
   +'.pin-toggle{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;width:30px;height:30px;min-height:30px;padding:0;border-radius:8px;border:1px solid var(--ds-line-control,rgba(128,128,128,.32));background:transparent;color:var(--ds-ink-2,var(--muted));font-size:13px;font-weight:600;line-height:1;white-space:nowrap;overflow-wrap:normal;cursor:pointer}'
   +'.pin-toggle[aria-pressed="true"]{background:color-mix(in srgb,var(--ds-accent,#2563eb) 16%,transparent);border-color:var(--ds-accent,#2563eb);color:var(--ds-accent,#2563eb)}'
   +'.job-row[data-pinned="true"]{border-color:color-mix(in srgb,var(--ds-accent,#2563eb) 42%,var(--ds-line-control,rgba(128,128,128,.32)))}'
   +'@keyframes jlSpin{to{transform:rotate(360deg)}}.jl-spin{animation:jlSpin 1s linear infinite;display:inline-block}'
   +'@media(max-width:640px){.pin-toggle{width:44px;height:44px;min-height:44px}}';
  (document.head||document.documentElement).append(s);
 }
 function pinButtonMarkup(job,attr='data-pin'){
  const pinned=job?.pinned===true,title=String(job?.title||'this job').trim()||'this job';
  return `<button type="button" class="pin-toggle" ${attr}="${job.id}" aria-pressed="${pinned}" aria-label="${esc((pinned?'Unpin ':'Pin to top: ')+title)}" title="${pinned?'Pinned to top — click to unpin':'Pin to top of lists'}"><span aria-hidden="true">📌</span></button>`;
 }
 function sortPinnedRows(items){
  if(!Array.isArray(items)||items.length<2)return items;
  const leadFailed=stage==='queue'&&$('sort')?.value==='generated'&&items.some(job=>job?.failedApply===true);
  if(!leadFailed&&!items.some(job=>job?.pinned===true))return items;
  const pinned=[],failed=[],rest=[];
  for(const job of items)(job?.pinned===true?pinned:leadFailed&&job?.failedApply===true?failed:rest).push(job);
  pinned.sort((a,b)=>String(b?.pinnedAt||'').localeCompare(String(a?.pinnedAt||'')));
  return [...pinned,...failed,...rest];
 }
 /** @description Parse an ISO or SQLite UTC timestamp into epoch ms, or null. */
 function parseUtcMs(raw){
  if(typeof raw!=='string')return null;const text=raw.trim();if(!text)return null;
  const iso=/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(text)?text.replace(' ','T')+'Z':text;
  const ms=Date.parse(iso);return Number.isFinite(ms)?ms:null;
 }
 /** @description Local calendar day key YYYY-MM-DD in the browser time zone. */
 function localDayKey(ms){const d=new Date(ms);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
 /** @description Human-readable posting age ("posted 12 days ago") from server field or posted_date/first_seen_at. */
 function postedAgeLabel(job){
  if(typeof job?.posted_age_label==='string'&&job.posted_age_label.trim())return job.posted_age_label.trim();
  const raw=job?.posted_date||job?.posted_at||job?.first_seen_at;
  if(typeof raw!=='string'||!raw.trim())return '';
  const day=/^\d{4}-\d{2}-\d{2}/.test(raw.trim())?raw.trim().slice(0,10):'';
  const postedMs=day?Date.parse(day+'T00:00:00Z'):parseUtcMs(raw);
  if(!Number.isFinite(postedMs))return '';
  const todayUtc=Date.parse(new Date().toISOString().slice(0,10)+'T00:00:00Z');
  const postedUtc=Date.parse(new Date(postedMs).toISOString().slice(0,10)+'T00:00:00Z');
  const days=Math.max(0,Math.round((todayUtc-postedUtc)/86400000));
  return days===0?'posted today':days===1?'posted 1 day ago':`posted ${days} days ago`;
 }
 /** @description Render the Résumé generated date line in the browser local time zone with cover-letter date note when generated on an earlier day. */
 function preparedLineMarkup(job){
  const cap=isCaptchaJob(job);
  const failLead=cap?`<span class="prepared-failed-lead" data-failed-attempt="true" data-captcha-blocked="true" title="${esc(CAPTCHA_RESTART_TIP)}" data-captcha-tip="${esc(CAPTCHA_RESTART_TIP)}">⚠ Blocked by CAPTCHA${job.failedReason?' · '+esc(String(job.failedReason).slice(0,90)):''}</span>`
   :job?.failedApply===true?`<span class="prepared-failed-lead" data-failed-attempt="true" title="${esc(job.failedReason||'Previous submit attempt did not finish')}">! Failed attempt${job.failedReason?' · '+esc(String(job.failedReason).slice(0,90)):''}</span>`:'';
  const direct=parseUtcMs(job?.resume_generated_at)??parseUtcMs(job?.prepared_at),board=job?.board||{};
  const hasDocs=Boolean(direct!=null||job?.has_resume||job?.has_cover||job?.generated_at);
  const ms=direct!=null?direct:hasDocs?Math.max(...[parseUtcMs(job?.generated_at),board.phase==='ready'?parseUtcMs(board.completedAt):null].filter(v=>v!=null)):NaN;
  if(!Number.isFinite(ms))return `<p class="prepared-line" data-prepared-cell>${failLead}<span class="prepared-time" data-prepared="none">Not prepared</span></p>`;
  const fmt=value=>new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',year:'numeric'}).format(new Date(value));
  const earlierDay=!DONE.has(job?.status)&&Boolean(job?.has_cover)&&localDayKey(ms)<localDayKey(Date.now());
  const coverNote=earlierDay?`<span class="prepared-cover-note" data-cover-updated="true">· Cover letter dated ${esc(fmt(Date.now()))}</span>`:'';
  return `<p class="prepared-line" data-prepared-cell>${failLead}<span class="prepared-time" data-prepared="yes">Résumé generated ${esc(fmt(ms))}</span>${coverNote}</p>`;
 }
 function companySentBadge(job){const n=Math.floor(Number(job?.companySentCount));if(!(n>=1))return '';const co=String(job?.company||'this company').trim()||'this company',label=n===1?`1 confirmed application sent to ${co}`:`${n} confirmed applications sent to ${co}`;return ` <span class="company-sent-badge" role="img" aria-label="${esc(label)}" title="${esc(label)}">✓ ${n} sent</span>`;}
 const fields=['q','sort','per','min_score','pay_period','min_pay','max_pay','days','remote','within'];let page=1,firstPage=1,rows=[],exhausted=false,epoch=0,controller=null,memoryKey=null,earlier=query.get('earlier')==='1',busy=false,returnY=0,firstLoad=true,savingJobs=new Set();
 const phoneMedia=typeof window.matchMedia==='function'?window.matchMedia('(max-width: 640px)'):{matches:false,addEventListener:()=>{}};
 let matchLayout='deck',reading=false,loadError=null,viewEpoch=0,currentOwner='';const removing=new Set();const preparationStates=new Map();const fitChecks=new Map(),fitResults=new Map();let fitRevision=0;
 function stagePending(who=currentOwner){
  const ov=window.CareerPendingWrites?.pendingOverlay?.(who),exclude=new Set(),patches=ov?.patches||new Map();
  if(ov){
   if(stage==='matches'){for(const id of ov.deletedIds)exclude.add(id);for(const id of ov.savedIds)exclude.add(id);for(const id of ov.appliedIds)exclude.add(id);}
   else if(stage==='saved'){for(const id of ov.deletedIds)exclude.add(id);for(const id of ov.appliedIds)exclude.add(id);for(const id of (ov.unsavedIds||[]))exclude.add(id);}
   else if(stage==='queue'){for(const id of ov.deletedIds)exclude.add(id);for(const id of ov.appliedIds)exclude.add(id);}
   else if(stage==='dismissed'){for(const id of (ov.archivedIds||[]))exclude.add(id);for(const id of ov.savedIds)exclude.add(id);for(const [id,p] of patches)if(p.status==='new')exclude.add(id);}
   else{for(const id of (ov.archivedIds||ov.deletedIds))exclude.add(id);}
  }
  if(stage==='matches'&&window.CareerMatchDeck?.actedIds){for(const id of CareerMatchDeck.actedIds())exclude.add(id);}
  return {exclude,patches};
 }
 /* What GET /resume/state says: unknown until it answers, and unknown again if it does not, in which case the page behaves as it did. */
 let resume={known:false,has:false,reading:false};
 const noResume=()=>resume.known&&!resume.has&&!resume.reading,readingResume=()=>resume.known&&!resume.has&&resume.reading;
 const resumeAnswer=fetch('/api/career-hunter/resume/state',{cache:'no-store',signal:AbortSignal.timeout(8000)}).then(r=>r.ok?r.json():null).then(state=>{if(state&&typeof state.hasResume==='boolean')resume={known:true,has:state.hasResume,reading:state.indexing===true};}).catch(()=>{});
 const resumeReady=new Promise(resolve=>{const timer=setTimeout(resolve,2000);void resumeAnswer.then(()=>{clearTimeout(timer);resolve();});});
 const REPLY={acknowledged:'Application received',interview:'Interview reply',offer:'Offer',rejected:'Not selected'};
 $('pageTitle').textContent=labels[stage];document.title=labels[stage];$('pageDescription').textContent=stage==='saved'?'Your saved jobs. Open a job to compare its fit, or prepare an application.':stage==='queue'?'Open an application to tailor it, generate documents and review how to send it.':stage==='status'?'Applications currently in Applied status, and anything being sent now.':stage==='interview'?'Applications with a recorded interview.':'Jobs that match your résumé. Save the ones you want to go after.';
 if(ADDED[stage])$('pageDescription').textContent=ADDED[stage][1];
 if(DIDNT){$('pageDescription').textContent='Applications Career tried that were not submitted, newest first, with what went wrong and what to do next.';$('keywordSearch').hidden=true;$('filters').hidden=true;$('pager').hidden=true;}
 $('searchModes').hidden=!recommended;if($('matchesLayoutSwitch'))$('matchesLayoutSwitch').hidden=!recommended;
 document.querySelector(`[data-career-tool="${recommended?'career-search':stage==='saved'?'career-board':stage==='queue'?'career-submissions':'career-application-status'}"]`)?.setAttribute('aria-current','page');
 $('sort').value=stage==='queue'?'generated':APPLICATIONS.has(stage)?'applied':stage==='dismissed'?'recent':recommended?'posted':'ai';
 /* Whether the person picked the sort themselves this visit; only such a sort is remembered and put back. */
 let sortChosen=false;$('sort').addEventListener('change',()=>{sortChosen=true;});
 /** @description Draw the stage row with fresh counts; called again after a job moves. @returns {void} */
 function drawStages(known){if(!window.CareerStages)return;const mine=Number.isSafeInteger(known)?Promise.resolve(known):!APPLICATIONS.has(stage)&&window.CareerDidntGoThrough?CareerDidntGoThrough.count():Promise.resolve(null),asked=!APPLICATIONS.has(stage)&&window.CareerAnswersReview?CareerAnswersReview.count():Promise.resolve(null);void Promise.all([CareerStages.counts(),mine,asked]).then(([counts,n,a])=>{if(Number.isSafeInteger(n))counts.didntGoThrough=n;if(Number.isSafeInteger(a))counts.answersToReview=a;CareerStages.render($('careerStages'),ROW[stage],counts);});}
 drawStages();
 document.querySelectorAll('[data-stage-filter="match"]').forEach(el=>{el.hidden=!['saved','matches'].includes(stage);});
 /* Near me (1.67.4): the stages of My jobs take Within and Distance from home; the stages of Applications do not. */
 const NEAR=new Set(['matches','saved','queue','dismissed']);let home=null;
 document.querySelectorAll('[data-stage-filter="near"],#sort option[value="distance"]').forEach(el=>{el.hidden=!NEAR.has(stage);});
 /** @description Say, once under the search row, that Career does not know the person's home, and turn off what needs it. @param {object} [next] GET /jobs `home`. @returns {void} */
 function showHome(next){if(next)home=next;const unknown=NEAR.has(stage)&&home&&home.known===false,line=$('jobsHomeLine');if(line){line.hidden=!unknown;line.innerHTML=unknown&&window.CareerJobPlace?CareerJobPlace.homeLine(home):'';}for(const option of document.querySelectorAll('#within option[data-miles],#sort option[value="distance"]'))option.disabled=Boolean(home&&home.known===false);}

 function wireSheetBack(dialog,key){
  let pushed=false;
  const origShow=()=>dialog.showModal();
  dialog.addEventListener('close',()=>{if(pushed){pushed=false;if(history.state?.dsSheet===key){try{history.back();}catch{}}}});
  window.addEventListener('popstate',()=>{if(dialog.open){pushed=false;dialog.close();}});
  return ()=>{origShow();try{history.pushState({dsSheet:key},'');pushed=true;}catch{}};
 }

 (function wireFilterSheet(){
  const sheet=$('boardFilterSheet'),body=$('boardFilterSheetBody'),box=$('boardFilterFields'),openBtn=$('openBoardFilters');
  if(!sheet||!body||!box||!openBtn||typeof sheet.showModal!=='function')return;
  const home=box.parentNode,next=box.nextSibling,openSheet=wireSheetBack(sheet,'boardFilters');
  const modes=$('searchModes'),search=$('keywordSearch'),phoneHome=$('boardPhoneControls');
  const homes=[modes,search,openBtn].map(node=>({node,parent:node.parentNode,next:node.nextSibling}));
  const placeControls=()=>{
   const compact=recommended&&phoneMedia.matches;phoneHome.hidden=!compact||noResume()||readingResume();
   if(compact){phoneHome.append(openBtn);body.prepend(modes,search);}
   else for(const slot of homes)slot.parent.insertBefore(slot.node,slot.next?.parentNode===slot.parent?slot.next:null);
  };
  placeControls();phoneMedia.addEventListener?.('change',placeControls);
  openBtn.addEventListener('click',()=>{body.append(box);openSheet();});
  sheet.addEventListener('close',()=>{home.insertBefore(box,next&&next.parentNode===home?next:null);});
  sheet.addEventListener('click',e=>{if(e.target===sheet)sheet.close();});
  $('boardSheetDone')?.addEventListener('click',()=>sheet.close());
  $('boardSheetClear')?.addEventListener('click',()=>{$('clearFilters')?.click();});
 })();

 $('matchesLayoutSwitch')?.addEventListener('click',e=>{
  const tab=e.target.closest('button[data-layout]');if(!tab)return;
  matchLayout=tab.dataset.layout||'deck';
  $('matchesLayoutSwitch').querySelectorAll('button[role="tab"]').forEach(b=>b.setAttribute('aria-selected',String(b===tab)));
  render();
 });
 phoneMedia.addEventListener?.('change',()=>render());

 $('clearFilters')?.addEventListener('click',()=>{for(const key of fields){if(key==='sort'||key==='per')continue;$(key).value=key==='pay_period'?'year':'';}page=1;firstPage=1;remember();load();});
 function filters(){const out=Object.fromEntries(fields.map(key=>[key,$(key).value]).filter(([,v])=>v!==''));if(out.within==='local'){delete out.within;out.remote='0';}return out;}
 function remember(){if(!memoryKey)return;try{sessionStorage.setItem(memoryKey,JSON.stringify({filters:filters(),page:firstPage,scrollY:window.scrollY,earlier,sortChosen}));}catch{}}
 function address(){const params=new URLSearchParams(filters());if(VIEW[stage])params.set('view',VIEW[stage]);if(earlier)params.set('earlier','1');params.set('page',String(firstPage));history.replaceState(null,'',location.pathname+'?'+params);}
 function pay(job){const a=job.salary_min,b=job.salary_max;if(!a&&!b)return 'Pay estimate unavailable';const symbol=job.salary_currency==='USD'?'$':(job.salary_currency||'')+' ',amount=n=>symbol+Number(n).toLocaleString('en-US',{maximumFractionDigits:2}),unit={year:' / year',hour:' / hour',month:' / month',course:' / course'}[job.salary_period]||' · period unknown';return (a&&b&&a!==b?amount(a)+'–'+amount(b):amount(b||a))+unit+(['heuristic','ai_estimated','bls_estimated'].includes(job.salary_source)?' · estimate':'');}
 /** @description Where a job is, as the facts of its row (tools/career-job-place.js). @param {object} job @returns {string} Markup. */
 function placeMeta(job){return window.CareerJobPlace?CareerJobPlace.meta(job):`<span>${esc(job.location||'Location unavailable')}</span>${job.remote?'<span>Fully remote</span>':''}`;}
 function state(job){return job.preparation?job.preparation.reason:DONE.has(job.status)?'Application recorded':job.board?.applicationDraft?'Application draft saved':job.board?.phase==='generating'?'Generating documents':job.has_resume?'Documents available':job.status==='promoted'?'Ready for preparation':recommended?'':'Saved';}
 /* Career's picks (CareerStages.picks) lead Saved, and what Career is sending from the person's computer (the open records of GET /submission-queue) leads Applied. Neither read holds the list back: each is drawn when it answers. */
 let picked=[],picksRead=stage!=='saved',sending=[],sendingKnown=true,landed=false,countWords=['',''],batchQueue=null;
 const OPEN_SUBMISSION=new Set(['queued','claimed','reviewing','submitting','needs_you','unknown','failed']);
 const find=id=>rows.find(job=>job.id===id)||picked.find(job=>job.id===id);
 const filtered=()=>Object.keys(filters()).some(key=>!['sort','per','pay_period'].includes(key));
 /** @description Say something in the page's status line. @param {string} text @returns {void} */
 function say(text){$('actionState').textContent=text;}
 /** @description After a job changes stage: say so in one line, and bring the stage row's and the bar's counts up to date. @param {string} text @returns {void} */
 function moved(text){say(text);void CareerNavigation.refreshCounts();drawStages();window.CareerFrame?.refresh?.();}
 /** @description One status line: the word, its day when it has one, and how Career knows. @param {{kind:string,word:string,detail:string,day?:string}} line @returns {string} Markup. */
 function lineMarkup(line){return `<p class="app-line" data-line="${esc(line.kind)}"><b>${esc(line.word)}</b>${line.day?' · '+esc(line.day):''} · ${esc(line.detail)}</p>`;}
 /** @description Say how many jobs the list shows, with Career's picks and what is being sent counted in. @returns {void} */
 function showCount(){const n=$('list').querySelectorAll('.job-row').length;$('requestState').textContent=n?countWords[0]+n+' shown'+countWords[1]:'';}
 /** @description What the list shows: on the first page of Saved, Career's picks lead whatever the filters are (a pick is not a filtered result) and are not repeated below; later pages are the saved jobs only. @returns {Array<object>} Jobs. */
 /** @description A queued job's place in the fill-in queue, for its List row, or ''. @param {number} id @returns {string} */
 function batchWords(id){const entry=batchQueue?.entries.find(item=>item.postingId===id&&(item.active||item.state==='waiting'));return entry?'Fill-in queue: '+(window.CareerApplyBatch.WORD[entry.state]||entry.state)+(entry.active&&entry.reason?' · '+entry.reason:''):'';}
 /** @description Show his fill-in queue above the jobs; a change redraws the List's rows so each says its place. @returns {void} */
 function mountBatch(){const host=$('applyBatch');if(!host||recommended||!window.CareerApplyBatch||!window.CareerSubmit)return;CareerApplyBatch.mount(host,{say,activeOnly:true,onChange:queue=>{const before=JSON.stringify(batchQueue?.entries||[]),seen=batchSeen;batchSeen=true;batchQueue=queue;if(DIDNT){if(seen&&placesOf(queue)!==placesOf({entries:JSON.parse(before)}))void didnt?.refresh();return;}if(JSON.stringify(queue?.entries||[])!==before&&!busy&&rows.length&&!window.CareerJobsTable?.active())render();}});}
 /** @description Each queued job's state, the part of the queue Didn't go through lists from. @param {object|null} queue @returns {string} */
 function placesOf(queue){return JSON.stringify((queue?.entries||[]).map(entry=>[entry.postingId,entry.state,entry.active]));}
 let didnt=null,batchSeen=false;
 /** @description Didn't go through: its own list (tools/career-didnt-go-through.js) in the page's list, its count on the stage row. @returns {void} */
 function mountDidnt(){if(!window.CareerDidntGoThrough){$('requestState').textContent='This list could not be loaded. Reload the page.';return;}didnt=CareerDidntGoThrough.mount($('list'),{status:$('requestState'),say,onCount:n=>drawStages(n)});}
 let regenQueue=null;
 const regenStates=queue=>JSON.stringify((queue?.entries||[]).map(entry=>[entry.postingId,entry.state]));
 function regenWords(id){const entry=regenQueue?.entries.find(item=>item.postingId===id&&['queued','claimed','running'].includes(item.state));return entry?'Generate again: '+(window.CareerRegenerate.WORD[entry.state]||entry.state):'';}
 /** @description Show active Generate again progress above the jobs while a regeneration batch is running or paused; idle older-documents maintenance lives on Home. @returns {void} */
 function mountRegenerate(){const host=$('regenerate');if(!host||!['saved','queue','matches'].includes(stage)||!window.CareerRegenerate)return;CareerRegenerate.mount(host,{say,activeOnly:true,onChange:queue=>{const before=regenStates(regenQueue);regenQueue=queue;if(regenStates(queue)!==before&&!busy&&rows.length&&!window.CareerJobsTable?.active())render();}});}
 function listed(){if(stage!=='saved'||firstPage>1||!picked.length)return sortPinnedRows(rows);const ids=new Set(picked.map(job=>job.id));return sortPinnedRows([...picked,...rows.filter(job=>!ids.has(job.id))]);}
 /** @description Under Career's picks, when the filters match none of the person's saved jobs: say so, with the way out. Without it the picks would look like the search's results. @returns {Array<[string,string]>} The one keyed note, or none. */
 function filterNote(){return stage==='saved'&&firstPage<=1&&picked.length&&!rows.length&&filtered()?[['filter-note','<p class="hint filter-note" data-job-id="filter-note">No saved jobs match these filters. <button type="button" class="ck-tertiary" data-clear-filters>Clear filters</button></p>']]:[];}
 /**
  * @description A job Career is sending, or tried to send, from the person's computer: its status line and the way to its application.
  * @param {object} entry - A record from GET /submission-queue, with its job when that could be read.
  * @returns {string} Markup.
  */
 function sendingRow(entry){
  const job=entry.job||{},id=Number(entry.postingId),line=CareerStatusLine.forSubmission(entry),co=job.company||entry.company||'';
  return `<article class="job-row" data-job-id="sending-${id}" data-sending><div class="summary"><button class="job-title" data-posting="${id}">${esc(job.title||entry.title||'Application')}</button><p class="job-company muted">${esc(co)}${companySentBadge({company:co,companySentCount:job.companySentCount??entry.companySentCount})}</p>${line?lineMarkup(line):''}</div><div class="row-actions"><button class="btn primary" data-application="${id}">Open application</button></div></article>`;
 }
 /** @description Offer the activity page only while something is being sent or did not go through, or when that could not be read. @returns {void} */
 function showActivityLink(){const link=$('activityLink');if(link)link.hidden=sendingKnown&&!sending.length;}
 /**
  * @description Read what Career is sending from the person's computer, each record with its job. A job already
  * applied to is in the list below with its own line, so its record is left out.
  * @returns {Promise<void>}
  */
 async function readSending(){
  let items=null;
  try{items=window.CareerSubmit?await CareerSubmit.synchronize():null;}catch{/* an unread queue is reported as unread below */}
  if(!Array.isArray(items)){sendingKnown=false;showActivityLink();return;}
  const open=items.filter(item=>OPEN_SUBMISSION.has(item.status)&&Number(item.postingId)>0).slice(0,10);
  const read=await Promise.all(open.map(async item=>{
   try{const response=await fetch('/api/career-hunter/jobs/'+encodeURIComponent(item.postingId),{cache:'no-store'});if(!response.ok)return item;const {job}=await response.json();return job&&DONE.has(job.status)?null:{...item,job};}
   catch{return item;}
  }));
  sending=read.filter(Boolean);showActivityLink();if(!firstLoad&&!busy){render();showCount();}
 }
 /** @description A person who followed a To approve link is told when Career has nothing waiting for them. @returns {void} */
 function landOnPicks(){if(!fromApprove||landed||firstLoad||!picksRead)return;landed=true;if(!picked.length)say('Career has no picks waiting for you. Your saved jobs are here.');}
 /**
  * @description The newest reply from the inbox that Career matched to this job, as one line a person understands.
  * @param {object} job - A job from GET /jobs; `emailUpdates` holds its replies, each {subject,date,kind,threadId}.
  * @returns {string} For example "Interview reply · Nov 8", or '' when the job has no reply of a known kind.
  */
 function replyLine(job){
  const interviewAt=job.interview_at||job.board?.manualTracking?.interviewAt;
  if(job.status==='interview'&&interviewAt&&Number.isFinite(Date.parse(interviewAt)))return 'Interview · '+new Date(interviewAt).toLocaleString();
  const newest=(Array.isArray(job.emailUpdates)?job.emailUpdates:[]).filter(update=>update&&Object.hasOwn(REPLY,update.kind)).reduce((last,update)=>!last||String(update.date||'')>=String(last.date||'')?update:last,null);
  if(!newest)return '';
  // The server writes the message's time as an ISO instant; anything else is not shown as a date (the browser would guess one).
  const at=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(String(newest.date))?new Date(newest.date):null,day=at&&!Number.isNaN(at.getTime())?at.toLocaleDateString(undefined,{month:'short',day:'numeric'}):'';
  return REPLY[newest.kind]+(day?' · '+day:'');
 }
 /** @description The warning on a job Career could not read: what is missing and the posting to get it from. @param {object} job @returns {string} Markup. */
 function detailsNote(job){const link=CareerJobActions.employerUrl(job.url);return `<p class="details-needed" role="note">Career could not read this job’s details. Open the posting and paste its description in Prepare application to get your fit and a tailored résumé.${link?` <a href="${esc(link)}" target="_blank" rel="noopener">Open the posting ↗</a>`:''}</p>`;}
 /** @description The actual fit, or an explicit next step without claiming that an ended check is pending. @param {object} job @returns {string} Markup. */
 function fitMarkup(job){
  if(CareerJobActions.detailsNeeded(job))return '<span class="details-needed-label">Details needed</span>'+detailsNote(job);
  const check=fitChecks.get(job.id),label=job.ai_fit_score!=null?`<span>AI fit ${esc(job.ai_fit_score)}${job.fit_assessment?.assessedAt?' · '+esc(new Date(job.fit_assessment.assessedAt).toLocaleDateString()):''}</span>`:job.fit_assessment?.kind==='undecided'?'<span>Close call, not settled yet</span>':'<span>Not scored yet</span>';
  if(job.ai_fit_score!=null&&!check?.error&&!check?.busy)return label;
  if(noResume())return label+'<a class="fit-link" href="/api/career-hunter/resume-studio" data-career-tool="career-resume-studio">Add your résumé to see your fit</a>';
  if(readingResume())return label+'<span>Reading your résumé…</span>';
  if(!job.favorite)return label+'<span>Save this job to check your fit.</span>';
  return label+`<button class="btn" type="button" data-check-fit="${job.id}"${check?.busy?' disabled aria-busy="true"':''}>${check?.busy?'Checking my fit…':'Check my fit'}</button>${check?.error?'<span role="status">'+esc(check.error)+'</span>':''}`;
 }
 /** @description Fit controls and evidence inside the selected posting. @param {object} job @returns {string} Markup. */
 function postingFitMarkup(job){
  return `<div class="meta" data-fit-state>${fitMarkup(job)}</div><p>${esc(job.ai_fit_rationale||'Check this job against your résumé to see its fit and requirements to work on.')}</p><ul>${(job.matched||[]).map(x=>`<li>${esc(x)}</li>`).join('')}</ul>${job.gaps?.length?'<h3>Requirements to check</h3><ul>'+job.gaps.map(x=>`<li>${esc(x)}</li>`).join('')+'</ul>':''}`;
 }
 /** @description Refresh only existing rows and matching open posting sheets after a selected-job check changes. @param {number} id @param {object|null} job @returns {void} */
 function renderFitChange(id,job){
  if(job){rows=rows.map(current=>current.id===id?{...current,...job}:current);picked=picked.map(current=>current.id===id?{...current,...job}:current);}
  render();
  for(const area of document.querySelectorAll('[data-posting-fit="'+id+'"]')){
   if(job)area.innerHTML=postingFitMarkup(job);
   else area.querySelector('[data-fit-state]').innerHTML=fitMarkup({id,favorite:true});
  }
 }
 /** @description Complete a fit check without inventing a score, retaining a retry and a visible error when it did not finish. @param {number} id @param {object|null} job @param {string} [reason] @returns {void} */
 function finishFit(id,job,reason){
  const error=reason||(job?.board?.phase==='failed'||job?.board?.error||job?.ai_fit_score==null?'Its fit could not be checked. '+(job?.board?.error?CareerJobActions.message(job.board.error):'Please try again.'):'');
  if(job)fitResults.set(id,{revision:++fitRevision,job});
  if(error)fitChecks.set(id,{busy:false,error});else fitChecks.delete(id);
  renderFitChange(id,job);say(error||'Fit checked: '+(job?.title||'this job')+'.');
 }
 /** @description Explicitly score one saved job, without generating documents, then wait for its matching receipt. @param {number} id @returns {Promise<void>} */
 async function checkFit(id){
  if(!Number.isSafeInteger(id)||id<=0||fitChecks.get(id)?.busy)return;
  const pending={busy:true};fitChecks.set(id,pending);renderFitChange(id,null);say('Checking this job against your résumé…');
  try{
   const result=await CareerJobActions.prepare(id,false);
   if(fitChecks.get(id)!==pending)return;
   if(!result.requestId)throw Error('The fit check did not return a receipt. Please try again.');
   pending.stop=CareerJobActions.poll(id,result.requestId,job=>{if(fitChecks.get(id)===pending)finishFit(id,job);});
  }catch(error){if(fitChecks.get(id)===pending)finishFit(id,null,error.message);}
 }
 /** The panel that says which computer Career applies from (tools/career-apply-ready.js), once mounted. */
 let readyPanel=null;
 /**
  * @description Whether a row leads with Fill it in on my Chrome: a job of Saved or Getting ready that is not applied to,
  * whose résumé and cover letter are written and whose posting has an employer address, while one of the person's
  * computers can fill in a form (or he has yet to pick which). The button opens the job's Send step; it starts nothing.
  * @param {object} job The row's job. @param {object} [pending] Its preparation state on this page. @returns {boolean}
  */
 function canFill(job,pending){
  if(!['saved','queue'].includes(stage)||earlier||DONE.has(job.status)||!isPrepared(job)||!job.has_resume||!job.has_cover)return false;
  if(job.preparation||job.board?.phase==='generating'||job.active===0||pending?.busy||pending?.unknown||!CareerJobActions.employerUrl(job.url))return false;
  return ['ready','choose'].includes(readyPanel?.standing().state);
 }
 /** @description Mount that panel above the jobs; a change in where it stands draws the rows and the bar's Fill in several again. @returns {void} */
 function mountReady(){
  const host=$('applyReady');if(!host||!['saved','queue'].includes(stage)||!window.CareerApplyReady||!window.CareerSubmit)return;
  let last='unread';
  readyPanel=CareerApplyReady.mount(host,{say,line:false,onChange:found=>{if(found.state===last)return;const first=last==='unread';last=found.state;if(!busy&&rows.length&&!window.CareerJobsTable?.active())render();if(!first)void window.CareerJobsTable?.readComputer?.();}});
 }
 /** What Removed says of a job Career moved there itself, because the employer's site answered that its posting is gone (lib/career-posting-check.js). */
 const CLOSED_BY_CAREER='Removed by Career: the employer’s posting is no longer open.';
 function row(job){const pending=preparationStates.get(job.id);if(pending?.job&&!DONE.has(job.status))job={...job,...pending.job};const done=DONE.has(job.status),prepared=isPrepared(job),activeGen=!recommended&&!done?CareerJobActions.activeGeneration?.(job.id,job):null,action=pending?.unknown?'Check preparation':done?'View application':prepared?'Open application':'Prepare application',reply=replyLine(job),fill=!activeGen?.active&&canFill(job,pending);
  /* An applied job says in one line that it was sent and how Career knows; a pick is marked as Career's and is not called saved; a removed job is not called saved either. */
  const genDur=activeGen?.startedAt&&CareerJobActions.formatDuration?CareerJobActions.formatDuration(activeGen.startedAt):'';
  const genLine=activeGen?.active?(activeGen.state==='queued'?'Queued in background':'Generating résumé & cover letter')+(genDur?' · '+genDur:''):'';
  const bulk=window.CareerJobsTable?.words(job.id)||batchWords(job.id)||regenWords(job.id)||genLine,said=bulk||(stage==='dismissed'?(job.board?.postingCheck?.state==='closed'?CLOSED_BY_CAREER:'Removed'):state(job)),status=job.picked&&!bulk?'':done&&!bulk&&window.CareerStatusLine?lineMarkup(CareerStatusLine.forJob(job)):said?`<p class="status"${bulk?' data-bulk-line':''}>${esc(said)}</p>`:'';
  const second=!job.markedSubmitted&&!job.markedArchived&&(job.picked||(stage==='saved'&&!done))?`<button class="btn quiet" data-remove-pick="${job.id}">Remove</button>`:!job.markedSubmitted&&!job.markedArchived&&stage==='saved'?`<button class="btn quiet" data-unstar="${job.id}">Unsave</button>`:'';
  const regenRow=!recommended&&!done&&!job.markedSubmitted&&!job.markedArchived&&stage==='queue'&&job.has_resume?`<button class="btn" type="button" data-regen-row="${job.id}"${job.regeneratingState||activeGen?.active?' disabled aria-busy="true"':''}>${job.regeneratingState==='queued'?'Queued':'↻ Regenerate'}</button>`:'';
  const archRow=job.markedArchived?`<button class="btn" type="button" disabled aria-disabled="true">Archived</button>`:(!recommended&&stage!=='dismissed'?`<button class="btn quiet" type="button" data-archive-row="${job.id}" title="Delete résumé files and archive to History">Remove &amp; archive</button>`:'');
  const markSub=job.markedSubmitted?`<button class="btn" type="button" disabled aria-disabled="true">✓ Submitted</button>`:(!recommended&&!done&&!job.markedArchived&&stage!=='dismissed'&&prepared?`<button class="btn" type="button" data-mark-applied="${job.id}">Mark as submitted</button>`:'');
  const pick=window.CareerJobsTable?.picks()?`<label class="row-pick"><input type="checkbox" data-select="${job.id}" aria-label="Select ${esc(job.title)} at ${esc(job.company)}"${!job.markedSubmitted&&!job.markedArchived&&CareerJobsTable.isSelected(job.id)?' checked':''}${job.markedSubmitted||job.markedArchived?' disabled':''}></label>`:'';
  const age=postedAgeLabel(job),spinSvg='<svg class="jl-spin" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke-opacity=".25"/><path d="M12 3a9 9 0 0 1 9 9"/></svg>';
  const cap=!done&&!job.markedSubmitted&&!job.markedArchived&&isCaptchaJob(job);
  const capAttrs=cap?` data-captcha-blocked="true" title="${esc(CAPTCHA_RESTART_TIP)}" data-captcha-tip="${esc(CAPTCHA_RESTART_TIP)}"`:'';
  const openBtn=activeGen?.active
   ?`<button class="btn primary" type="button" data-application="${job.id}" data-in-progress="true" title="View live preparation status &amp; elapsed duration">${spinSvg} In progress${genDur?' · '+esc(genDur):''}</button>`
   :`<button class="btn${done||fill?'':' primary'}" data-open="${job.id}" data-done="${done}"${capAttrs}${pending?.busy?' disabled aria-busy="true"':''}>${action}</button>`;
  const prepInterviewBtn=!recommended&&['interview','offer'].includes(job.status)?`<a class="btn primary" href="/api/career-hunter/interview?postingId=${job.id}">Train &amp; prepare</a>`:'';
  const prepLine=recommended?'':preparedLineMarkup(job);
  const failMeta=cap?`<span class="details-needed-label" data-captcha-blocked="true" title="${esc(CAPTCHA_RESTART_TIP)}" data-captcha-tip="${esc(CAPTCHA_RESTART_TIP)}">⚠ Blocked by CAPTCHA</span>`:job.failedApply===true?'<span class="details-needed-label">Failed attempt</span>':'';
  return `<article class="job-row${pick?' has-pick':''}" data-job-id="${job.id}"${job.picked?' data-picked':''}${cap?' data-captcha-blocked="true"':''}${job.pinned===true?' data-pinned="true"':''}${job.markedSubmitted||job.markedArchived?' data-submitted="true"':''}>${pick}<div class="summary">${job.picked?'<p class="pick-mark">Career picked this for you</p>':''}<div class="job-head"><button class="job-title" data-posting="${job.id}">${esc(job.title)}</button>${pinButtonMarkup(job)}</div><p class="job-company muted">${esc(job.company)}${companySentBadge(job)}</p><div class="meta"><span>${esc(pay(job))}</span>${placeMeta(job)}${fitMarkup(job)}${age?`<span class="job-age" data-job-age>${esc(age)}</span>`:''}${failMeta}${job.active===0?'<span>Posting no longer active</span>':''}</div>${prepLine}${reply?`<button type="button" class="reply-line" data-reply="${job.id}">${esc(reply)}</button>`:''}${status}</div><div class="row-actions">${recommended?`<button class="btn${job.favorite?'':' primary'}" data-save="${job.id}" ${job.favorite?'disabled':''}>${job.favorite?'Saved':'Save'}</button><button class="btn" data-job-feedback="${job.id}">Not interested</button>`:`${prepInterviewBtn}${fill?`<button class="btn primary" data-fill="${job.id}"${capAttrs}>Submit with Chrome</button>`:''}${openBtn}${regenRow}${markSub}${second}${archRow}`}</div></article>`;
 }

 /** @description New matches with no résumé (or while a first one is read): what will appear, and the one step. @returns {void} */
 function renderWithoutResume(){
  const reading=readingResume();
  CareerMatchDeck.draw(false);$('boardPhoneControls').hidden=true;
  for(const id of ['keywordSearch','filters','searchModes'])if($(id))$(id).hidden=true;
  $('careerExclusions')?.remove();$('pager').innerHTML='';$('requestState').textContent='';
  $('list').innerHTML=reading
   ?'<div class="ck-empty"><div class="ck-empty-icon" aria-hidden="true">📄</div><h2>Reading your résumé</h2><p>Your matches appear here when Career has finished reading it.</p></div>'
   :'<div class="ck-empty"><div class="ck-empty-icon" aria-hidden="true">📄</div><h2>Add your résumé to get matches</h2><p>Career compares each job with your résumé. Add it and the jobs that fit you appear here.</p><a class="ck-primary" href="/api/career-hunter/resume-studio" data-career-tool="career-resume-studio">Add your résumé</a></div>';
 }
 /** @description Whether New matches is shown as cards: on a phone, with Cards chosen. @returns {boolean} */
 function deckLayout(){return recommended&&phoneMedia.matches&&matchLayout==='deck';}
 /** @description The deck's refill: read the first page again and add what is new. The jobs just saved or passed have left it, so the next ones follow. @returns {Promise<void>} */
 function deckMore(){page=1;return load(true,false);}
 function render(){
  ensurePreparedStyles();
  if(DIDNT||window.CareerJobsTable?.active())return;
  rows=rows.filter(job=>!removing.has(job.id));picked=picked.filter(job=>!removing.has(job.id));
  /* The deck shows one job; how many are left is the stage row's count, so the line that counts rows is cleared once a read has answered. */
  if(CareerMatchDeck.draw(deckLayout())){if(!busy)$('requestState').textContent='';return;}
  const old=new Map([...$('list').querySelectorAll('[data-job-id]')].map(el=>[el.dataset.jobId,el]));
  const lead=stage==='status'&&firstPage<=1&&!filtered()?sending.map(entry=>['sending-'+Number(entry.postingId),sendingRow(entry)]):[];
  const nodes=[...lead,...listed().map(job=>[String(job.id),row(job)]),...filterNote()].map(([key,markup])=>{const prior=old.get(key);if(prior?.dataset.markup===markup)return prior;const template=document.createElement('template');template.innerHTML=markup;const next=template.content.firstElementChild;next.dataset.markup=markup;return next;});
  if(!nodes.length){const EMPTY=ADDED[stage]?.slice(2)||{saved:['No saved jobs yet','Save jobs from Search to compare and prepare them.'],matches:['No matches yet','Matches against your résumé appear here.'],queue:['Nothing to prepare yet','Move a saved job here when ready to apply.'],status:['No applications yet','Submitted applications are tracked here.'],interview:['No interviews yet','Recorded interviews appear here.']}[stage]||['Nothing here yet',''];
  $('list').innerHTML=filtered()?'<div class="ck-empty"><h2>No jobs match these filters</h2><p>Clear filters to see this stage.</p><button type="button" class="ck-btn" data-clear-filters>Clear filters</button></div>':`<div class="ck-empty"><div class="ck-empty-icon" aria-hidden="true">🗂️</div><h2>${EMPTY[0]}</h2><p>${EMPTY[1]}</p><a class="ck-primary" href="/api/career-hunter/search-ui" data-career-tool="career-search">Find jobs</a></div>`;}else{const keep=new Set(nodes);for(const child of [...$('list').children])if(!keep.has(child))child.remove();let cursor=$('list').firstElementChild;for(const node of nodes){if(node===cursor)cursor=cursor.nextElementSibling;else $('list').insertBefore(node,cursor);}}
  if(!rows.length&&firstPage<=1){$('pager').innerHTML='';return;}
  $('pager').innerHTML=`<span class="hint">${rows.length?`Showing ${((firstPage-1)*Number($('per').value))+1}–${((firstPage-1)*Number($('per').value))+rows.length}`:'No results'}${exhausted?' · End of this view':''}</span><div class="actions">${firstPage>1?'<button class="btn" data-page="previous">← Previous</button>':''}${!exhausted?'<button class="btn" data-page="more">Load more</button><button class="btn" data-page="next">Next →</button>':''}</div>`;
 }
 async function load(append=false,top=false){
  if(DIDNT){await didnt?.refresh();return;}
  if(recommended){await resumeReady;if(noResume()||readingResume()){rows=[];renderWithoutResume();return;}}
  if(window.CareerJobsTable?.active()){address();remember();return CareerJobsTable.load();}
  controller?.abort();controller=new AbortController();const current=++epoch;if(!append)viewEpoch+=1;busy=true;reading=true;loadError=null;$('list').setAttribute('aria-busy','true');$('requestState').textContent=rows.length?'Updating results…':'Loading jobs…';if(!rows.length&&deckLayout())CareerMatchDeck.draw(true);
  const params=new URLSearchParams(filters());if(stage==='matches')params.set('matches','1');else params.set('status',FEED[stage]||stage);if(stage==='queue'&&!earlier)params.set('current','1');params.set('page',String(page));
  const pre=stagePending();if(pre.exclude.size)params.set('exclude',[...pre.exclude].slice(0,2000).join(','));
  try{const response=await fetch('/api/career-hunter/jobs?'+params,{signal:controller.signal,cache:'no-store'}),data=await response.json();if(current!==epoch)return;if(!response.ok){if(data.home)showHome(data.home);throw Object.assign(Error(data.message||data.error||'HTTP '+response.status),{code:data.error,status:response.status});}showHome(data.home);reading=false;
   firstPage=append?firstPage:page;const rawIncoming=data.jobs||[],live=stagePending();
   const incoming=rawIncoming.filter(job=>!live.exclude.has(job.id)).map(job=>{const p=live.patches.get(job.id);return p&&typeof p.pinned==='boolean'?{...job,pinned:p.pinned}:job;});
   rows=CareerFeedback.unique([...new Map((append?[...rows,...incoming]:incoming).map(job=>[job.id,job])).values()]);exhausted=data.exhausted===true||rawIncoming.length<Number($('per').value);
   if(recommended){rows=CareerMatchDeck.without(CareerFeedback.visible(rows,data.exclusions||[]));CareerFeedback.configure(rows,data.exclusions,(rules)=>{rows=CareerFeedback.visible(rows,rules);render();void load();});}
   countWords=[earlier?'Earlier preparation · ':'',data.pooled&&data.poolSize?' · ranked within '+data.poolSize.toLocaleString()+' matches':''];render();showCount();address();if(top)window.scrollTo({top:0,behavior:'instant'});else if(firstLoad&&returnY)window.scrollTo({top:returnY,behavior:'instant'});firstLoad=false;remember();landOnPicks();
  }catch(error){if(current!==epoch||error.name==='AbortError')return;reading=false;if(error.code==='home_location_required'){rows=[];render();$('requestState').textContent=error.message;return;}loadError=error;if(!rows.length&&deckLayout()&&CareerMatchDeck.draw(true)){$('requestState').textContent='';return;}$('requestState').replaceChildren(document.createTextNode('Could not update jobs: '+error.message+'. '));const retry=document.createElement('button');retry.className='btn';retry.textContent='Retry';retry.onclick=()=>load(append,top);$('requestState').append(retry);}
  finally{if(current===epoch){busy=false;$('list').setAttribute('aria-busy','false');}}
 }
 /** @description Whether the saved job already has a tailoring workspace. */
 function isPrepared(job){return ['promoted','generated','deferred'].includes(job?.status)||Boolean(job?.board?.applicationDraft);}
 /** @description Keep an acknowledged preparation on this row even if the parent refuses to open it. */
 function preparedJob(id,job){
  const latest={...job,id};const pending=preparationStates.get(id);if(pending)pending.job=latest;rows=rows.map(current=>current.id===id?{...current,...latest}:current);
  picked=picked.map(current=>current.id===id?{...current,...latest}:current);return latest;
 }
 /** @description Check one uncertain preparation without retrying the write. */
 async function reconcilePreparation(id,pending){
  try{
   const job=await CareerJobActions.preparation(id);preparedJob(id,job);pending.unknown=false;
   if(isPrepared(job)||DONE.has(job.status))return job;
   say('Preparation was not recorded. Press Prepare application to try again.');return null;
  }catch{say('Could not check preparation. Press Check preparation to read its saved state again.');return null;}
 }
 /** @description One explicit Prepare or Open; never automatically repeat a mutation or bypass the shell. */
 async function openJob(id){
  if(preparationStates.get(id)?.busy)return;
  const pending=preparationStates.get(id)||{};pending.busy=true;preparationStates.set(id,pending);remember();render();
  const current=find(id);let job=DONE.has(current?.status)?current:pending.job||current;
  try{
   if(pending.unknown){say('Checking saved preparation…');job=await reconcilePreparation(id,pending);if(!job)return;}
   if(!DONE.has(job?.status)&&!isPrepared(job)){
    say('Opening preparation… Choose tailoring and generate your résumé and cover letter in the application workspace.');
    try{await CareerJobActions.promote(id);}
    catch(error){
     pending.unknown=!error.status||error.status>=500;
     say(pending.unknown?'Could not confirm preparation. Press Check preparation before trying again.':error.message);return;
    }
    job=preparedJob(id,{...job,status:'promoted',favorite:true});CareerJobActions.announce(CareerStatusLine.move('preparing',job));
   }
   say('Opening application…');
   try{await CareerJobActions.openApplication(id,DONE.has(job?.status),undefined,{wait:true});}
   catch(error){say(error.message);}
  }finally{pending.busy=false;render();}
 }
 /* 1.68.6: the sheet's description. A job with none is read from the employer's posting once and kept as the person's copy (POST /jobs/:id/details); while Career cannot keep it (it is preparing the person's applications) GET ?details=read shows it for this view. One that cannot be read says why, with the posting and the paste path. */
 const hasWords=value=>/\S/.test(String(value??''));
 const READ_WHY={'no-reader':'It cannot read job descriptions from this employer’s job site.',closed:'The posting is no longer on the employer’s site.',refused:'The employer’s site refused the request.',empty:'The posting has no description.',unavailable:'The employer’s site did not answer.'};
 /** @description The Employer description part of the posting sheet: the text, reading, or why there is none with the posting and the paste path. @param {object} job - The job as GET /jobs/:id reads it. @param {{reading?:boolean,reason?:string}} [state] - What the read is doing. @returns {string} Markup. */
 function postingDescription(job,state={}){
  const link=CareerJobActions.employerUrl(job.url),company=String(job.company??'').trim()||'the employer';
  if(hasWords(job.description)){
   const basis=job.description_context?.basis,source=basis==='person-pasted'?'The description you pasted for this job.':basis==='employer-detail'?'Read from the employer’s posting.':'';
   return `<div class="posting-text">${esc(job.description)}</div>${source?`<p class="posting-source">${source}</p>`:''}${link?`<p><a class="btn" href="${esc(link)}" target="_blank" rel="noopener">Employer posting ↗</a></p>`:''}`;
  }
  if(state.reading)return `<p class="posting-reading" role="status">Reading the job description from ${esc(company)}…</p>`;
  const never=state.reason==='no-reader',why=READ_WHY[state.reason]||READ_WHY.unavailable;
  const head=never?'<b>Career has no description for this job.</b> '+why:`<b>Career could not read this job’s description from ${esc(company)}.</b> ${why}`;
  const how=(link?'Open the posting, copy the job description and paste it':'Copy the job description from the employer’s posting and paste it')+' in Prepare application, step 1 · Tailor. Career uses it to check your fit and write your résumé and cover letter.';
  const paste=DONE.has(job.status)?'':`<button class="btn primary" type="button" data-paste-description="${job.id}">Paste it in Prepare application</button>`;
  /* A site that did not answer (busy, rate-limited or down) may answer a moment later. */
  const again=state.reason==='unavailable'||!state.reason?`<button class="btn" type="button" data-read-again="${job.id}">Try again</button>`:'';
  return `<div class="posting-missing" role="note" data-read="${never?'never':'failed'}"><p>${head}</p><p>${how}</p><p class="posting-missing-actions">${link?`<a class="btn" href="${esc(link)}" target="_blank" rel="noopener">Open the posting ↗</a>`:''}${paste}${again}</p></div>`;
 }
 /** @description Read a job's missing description into its open sheet, keep it when Career can, and redraw the sheet's fit with it; otherwise say why. @param {number} id @param {object} job @param {HTMLDialogElement} dialog @returns {Promise<void>} */
 async function readPostingDescription(id,job,dialog){
  const area=()=>dialog.querySelector(`[data-posting-description="${id}"]`);let read;
  try{
   // Keeping the description is the sheet's own work with its own fallback when Career is busy (read it for this view), so it does not wait to save.
   const kept=await fetch('/api/career-hunter/jobs/'+id+'/details',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(45000),careerBatch:true});
   if(kept.ok)read=await kept.json();
   else{
    /* Not kept (Career is preparing applications, or this account may only read): read it for this view only. */
    const view=await fetch('/api/career-hunter/jobs/'+id+'?details=read',{cache:'no-store',signal:AbortSignal.timeout(45000)}),answer=view.ok?await view.json():{};
    read=hasWords(answer.job?.description)?{ok:true,description:answer.job.description,description_context:answer.job.description_context}:{ok:false,reason:answer.details_read?.reason||'unavailable'};
   }
  }catch{read={ok:false,reason:'unavailable'};}
  if(!dialog.isConnected||!area())return;
  if(read?.ok&&hasWords(read.description)){
   const shown={...job,description:read.description,description_context:read.description_context};
   area().innerHTML=postingDescription(shown);
   const fit=dialog.querySelector(`[data-posting-fit="${id}"]`);if(fit)fit.innerHTML=postingFitMarkup(shown);
  }else area().innerHTML=postingDescription(job,{reason:read?.reason});
 }
 const sheetJobs=new Map();
 async function posting(id){const startedFit=fitRevision,dialog=document.createElement('dialog');dialog.className='ck-sheet edit-dialog';dialog.setAttribute('data-ds-sheet','');dialog.setAttribute('data-no-glass','');dialog.innerHTML='<header><b>Job posting and fit</b><button class="btn" type="button" data-close>Close posting</button></header><section class="ck-sheet-body" style="padding:20px" role="status">Loading posting…</section>';document.body.append(dialog);const openPosting=wireSheetBack(dialog,'boardPosting');dialog.querySelector('[data-close]').onclick=()=>dialog.close();dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close();});dialog.addEventListener('close',()=>{sheetJobs.delete(id);dialog.remove();});openPosting();
  try{const response=await fetch('/api/career-hunter/jobs/'+id,{cache:'no-store'});if(!response.ok)throw Error('Could not load this posting.');const {job:readJob}=await response.json(),finished=fitResults.get(id),job=finished&&finished.revision>startedFit?{...readJob,...finished.job}:readJob;sheetJobs.set(id,job);const missing=!hasWords(job.description),age=postedAgeLabel(job);dialog.querySelector('section').innerHTML=`<div class="job-head"><h1>${esc(job.title)}</h1>${pinButtonMarkup(job,'data-sheet-pin')}</div><p class="muted">${esc(job.company)}${companySentBadge(job)} · ${esc(job.location)}${age?' · '+esc(age):''}</p><p>${esc(pay(job))}</p><h2>Fit assessment</h2><div data-posting-fit="${id}">${postingFitMarkup(job)}</div><h2>Employer description</h2><div data-posting-description="${id}">${postingDescription(job,{reading:missing})}</div>`;if(missing)void readPostingDescription(id,job,dialog);}catch(error){dialog.querySelector('section').textContent=error.message;}
 }
 /** @description Paste it in Prepare application: the same press as the job's Prepare application, from its sheet, so step 1 · Tailor opens with its paste box. The sheet closes first and its Back entry is gone before the page moves. @param {number} id @param {HTMLDialogElement|null} dialog @returns {void} */
 function pasteFromSheet(id,dialog){
  const job=sheetJobs.get(id);
  if(job&&!find(id)){const pending=preparationStates.get(id)||{};pending.job=pending.job||job;preparationStates.set(id,pending);}
  const go=()=>void openJob(id);
  if(history.state?.dsSheet==='boardPosting'){let gone=false;const once=()=>{if(gone)return;gone=true;window.removeEventListener('popstate',once);go();};window.addEventListener('popstate',once);setTimeout(once,600);dialog?.close();}
  else{dialog?.close();go();}
 }
 const pinningJobs=new Set();
 async function togglePin(button,id){
  if(!Number.isSafeInteger(id)||id<=0||pinningJobs.has(id))return;
  const current=find(id)||sheetJobs.get(id)||{id},prevPinned=current.pinned===true,prevAt=current.pinnedAt||null,next=!prevPinned,nextAt=next?new Date().toISOString():null;
  const applyPin=(pinned,pinnedAt)=>{
   rows=rows.map(j=>j.id===id?{...j,pinned,pinnedAt}:j);
   picked=picked.map(j=>j.id===id?{...j,pinned,pinnedAt}:j);
   if(sheetJobs.has(id))sheetJobs.set(id,{...sheetJobs.get(id),pinned,pinnedAt});
   for(const sheetBtn of document.querySelectorAll(`[data-sheet-pin="${id}"]`))sheetBtn.outerHTML=pinButtonMarkup({...(sheetJobs.get(id)||current),id,pinned,pinnedAt},'data-sheet-pin');
   render();
  };
  pinningJobs.add(id);button.disabled=true;applyPin(next,nextAt);
  try{
   await CareerJobActions.pin(id,next,{fast:true,onError:err=>{applyPin(prevPinned,prevAt);say('Could not update pin: '+err.message);}});
   say(next?`Pinned ${current.title||'this job'} to top.`:`Unpinned ${current.title||'this job'}.`);
  }catch(error){
   applyPin(prevPinned,prevAt);
   say('Could not update pin: '+error.message);
  }finally{pinningJobs.delete(id);if(button.isConnected)button.disabled=false;}
 }
 document.addEventListener('click',async event=>{const el=event.target.closest('button');if(!el)return;
  if(el.hasAttribute('data-clear-filters')){$('clearFilters')?.click();return;}
  if(el.dataset.pin||el.dataset.sheetPin){void togglePin(el,Number(el.dataset.pin||el.dataset.sheetPin));return;}
  if(el.dataset.deckAct){void CareerMatchDeck.act(el.dataset.deckAct);return;}
  if(el.dataset.reply){remember();CareerJobActions.openApplication(Number(el.dataset.reply),DONE.has(rows.find(j=>j.id===Number(el.dataset.reply))?.status));return;}
  if(el.dataset.application){remember();CareerJobActions.openApplication(Number(el.dataset.application),false);return;}
  if(el.dataset.fill){remember();CareerJobActions.openApplication(Number(el.dataset.fill),false,'review',{fill:true});return;}
  if(el.dataset.markApplied){void markRowSubmitted(el,Number(el.dataset.markApplied));return;}
  if(el.dataset.archiveRow){void archiveListRow(Number(el.dataset.archiveRow));return;}
  if(el.dataset.regenRow){void regenListRow(Number(el.dataset.regenRow));return;}
  if(el.dataset.removePick){void removePick(el,Number(el.dataset.removePick));return;}
  if(el.dataset.checkFit){void checkFit(Number(el.dataset.checkFit));return;}
  if(el.dataset.pasteDescription){pasteFromSheet(Number(el.dataset.pasteDescription),el.closest('dialog'));return;}
  if(el.dataset.readAgain){const id=Number(el.dataset.readAgain),dialog=el.closest('dialog'),job=sheetJobs.get(id),area=dialog?.querySelector(`[data-posting-description="${id}"]`);if(job&&area){area.innerHTML=postingDescription(job,{reading:true});void readPostingDescription(id,job,dialog);}return;}
  const id=Number(el.dataset.open||el.dataset.save||el.dataset.unstar||el.dataset.posting);
  if(el.dataset.posting){void posting(id);return;}
  if(el.dataset.page){if(busy)return;remember();if(el.dataset.page==='previous')page=Math.max(1,firstPage-1);else page+=1;void load(el.dataset.page==='more',el.dataset.page!=='more');return;}
  if(el.dataset.open){void openJob(id);return;}
  if(!el.dataset.save&&!el.dataset.unstar)return;if(el.dataset.save&&savingJobs.has(id))return;if(el.dataset.save)savingJobs.add(id);el.disabled=true;el.setAttribute('aria-busy','true');$('actionState').textContent='';
  try{remember();
   if(el.dataset.save){
    const job=find(id);
    const result=await CareerJobActions.save(id,{fast:true,onError:err=>{$('actionState').textContent=err.message;rows=rows.map(j=>j.id===id?{...j,favorite:false}:j);render();}});
    savingJobs.delete(id);el.removeAttribute('aria-busy');rows=rows.map(j=>j.id===id?{...j,favorite:true}:j);render();moved(CareerStatusLine.move('saved',job)+(result.error?' Its fit could not be checked: '+result.error:''));
   }else{
    const job=find(id),prevRows=rows.slice();
    await CareerJobActions.favorite(id,false,{fast:true,onError:err=>{$('actionState').textContent=err.message;rows=prevRows;render();}});
    savingJobs.delete(id);el.removeAttribute('aria-busy');rows=rows.filter(j=>j.id!==id);render();moved(CareerStatusLine.move('unsaved',job)+' Its drafts and application records are kept.');
   }
  }catch(error){savingJobs.delete(id);$('actionState').textContent=error.message;el.disabled=false;el.removeAttribute('aria-busy');}
 });
 /**
  * @description Move one of Career's picks to Removed through the owner board writer; its application and native ticket history remain intact.
  * @param {HTMLButtonElement} button - The pressed button.
  * @param {number} id - The job.
  * @returns {Promise<void>}
  */
 async function markRowSubmitted(button,id){
  if(removing.has(id))return;
  const prevRows=rows.map(j=>({...j})),prevPicked=picked.map(j=>({...j})),job=find(id)||{id},actionEpoch=epoch,nowIso=new Date().toISOString();
  const patch=j=>j.id===id?{...j,status:'applied',application_source:'manual-mark',applied_at:nowIso,markedSubmitted:true}:j;
  const rollback=error=>{
   removing.delete(id);
   if(epoch===actionEpoch){rows=prevRows;picked=prevPicked;render();}
   else void load();
   say('Could not mark as submitted: '+error.message+'. Try again.');
  };
  removing.add(id);rows=rows.map(patch);picked=picked.map(patch);render();say('Marking '+(job.title||'application')+' as submitted…');
  try{
   await CareerJobActions.markApplied(id,{fast:true,onError:rollback});
   removing.delete(id);
   void CareerNavigation.refreshCounts();drawStages();window.CareerFrame?.refresh?.();
   moved(CareerStatusLine.move('applied',job,new Date()));
  }catch(error){rollback(error);}
 }
 async function archiveListRow(id){
  const job=find(id)||{id},prevRows=rows.map(j=>({...j})),prevPicked=picked.map(j=>({...j})),actionEpoch=epoch;
  const patch=j=>j.id===id?{...j,markedArchived:true,has_resume:0,has_cover:0}:j;
  const rollback=error=>{
   if(epoch===actionEpoch){rows=prevRows;picked=prevPicked;render();}
   else void load();
   say('Could not archive job: '+error.message);
  };
  rows=rows.map(patch);picked=picked.map(patch);render();say('Archiving '+(job.title||'job')+'…');
  try{
   await CareerJobActions.archive([id],'',{fast:true,onError:rollback});
   void CareerNavigation.refreshCounts();drawStages();window.CareerFrame?.refresh?.();
   say(`Archived ${job.title||'job'} at ${job.company||'employer'} · résumé files deleted and record kept in History.`);
  }catch(error){rollback(error);}
 }
 async function regenListRow(id){
  const job=find(id);if(!job||job.regeneratingState)return;
  const setFlag=val=>{rows=rows.map(j=>j.id===id?{...j,regeneratingState:val}:j);picked=picked.map(j=>j.id===id?{...j,regeneratingState:val}:j);render();};
  setFlag('generating');say(`Regenerating résumé & cover letter for ${job.title||'application'}…`);
  try{
   const out=await CareerJobActions.regenerateOne(id);
   if(out?.status==='queued'){setFlag('queued');say(`Queued ${job.title||'application'} to regenerate next.`);return;}
   if(out?.requestId&&CareerJobActions.poll){
    CareerJobActions.poll(id,out.requestId,updated=>{
     const nowIso=new Date().toISOString();
     rows=rows.map(j=>j.id===id?{...j,...(updated||{}),has_resume:1,has_cover:1,resume_generated_at:updated?.resume_generated_at||nowIso,prepared_at:updated?.prepared_at||nowIso,regeneratingState:''}:j);
     render();say(updated?`Regenerated résumé & cover letter for ${job.title||'application'}.`:'Generation timed out — open the job to check.');
    });
   }else setFlag('');
  }catch(error){setFlag('');say('Could not regenerate documents: '+error.message);}
 }
 async function removePick(button,id){
  if(removing.has(id))return;
  const job=find(id)||{id,title:'this job'},rowIndex=rows.findIndex(j=>j.id===id),pickIndex=picked.findIndex(j=>j.id===id),actionEpoch=epoch;
  const rollback=error=>{
   removing.delete(id);
   if(epoch===actionEpoch){if(rowIndex>=0&&!rows.some(j=>j.id===id))rows.splice(Math.min(rowIndex,rows.length),0,job);if(pickIndex>=0&&!picked.some(j=>j.id===id))picked.splice(Math.min(pickIndex,picked.length),0,job);render();}
   else void load();
   say('Could not remove this job: '+error.message+'. Try again.');
  };
  removing.add(id);rows=rows.filter(j=>j.id!==id);picked=picked.filter(j=>j.id!==id);render();say('Removing '+job.title+'…');
  try{
   if(window.CareerJobActions?.dismissFast)await CareerJobActions.dismissFast(id,{onError:rollback});
   else{
    const response=await fetch('/api/career-hunter/jobs/'+id+'/status',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({status:'dismissed',favorite:false})}),result=await response.json().catch(()=>({}));
    if(!response.ok||result.ok===false)throw Error(result.error||'HTTP '+response.status);
   }
   removing.delete(id);
   moved(CareerStatusLine.move('removed',job));
  }catch(error){rollback(error);}
 }
 CareerMatchDeck.attach({rows:()=>rows,setRows:next=>{rows=next;},render,say,moved,posting:id=>void posting(id),more:deckMore,retry:()=>void load(),exhausted:()=>exhausted,reading:()=>reading,failed:()=>loadError,view:()=>viewEpoch,filtered,pay,place:placeMeta,badge:companySentBadge,note:detailsNote});
 void resumeAnswer.then(()=>{
  if(recommended&&(noResume()||readingResume())){
   controller?.abort();epoch+=1;busy=false;reading=false;rows=[];renderWithoutResume();$('list').setAttribute('aria-busy','false');
  }else if(rows.length&&!busy)render();
 });
 if(stage==='saved'&&window.CareerStages?.picks)void CareerStages.picks().then(jobs=>{const ex=stagePending().exclude;picked=(jobs||[]).filter(j=>!ex.has(j.id));picksRead=true;if(!firstLoad&&!busy){render();showCount();}landOnPicks();});
 if(APPLICATIONS.has(stage))void readSending();
 /** @description Hand the Table view and the bulk queue this page's stage, filters, status line and redraws. @param {string} owner 'tenant:principal', or '' when the person is not known. @returns {void} */
 function attachTable(owner){if(!window.CareerJobsTable)return;CareerJobsTable.attach({rows:()=>listed(),stage,feed:FEED[stage]||stage,current:stage==='queue'&&!earlier,title:labels[stage],owner,filters,say,reload:()=>{void load();},redraw:()=>{if(!busy&&rows.length)render();},refresh:()=>{void CareerNavigation.refreshCounts();drawStages();window.CareerFrame?.refresh?.();void load();}});}
 function refilter(){page=1;void load();}let typing;$('q').oninput=()=>{clearTimeout(typing);typing=setTimeout(refilter,250);};$('keywordSearch').onsubmit=event=>{event.preventDefault();clearTimeout(typing);refilter();};fields.filter(key=>key!=='q').forEach(key=>$(key).onchange=refilter);
 $('showEarlier').onclick=()=>{earlier=true;page=1;refilter();};window.addEventListener('pagehide',()=>{remember();for(const check of fitChecks.values())check.stop?.();fitChecks.clear();render();});
 void CareerNavigation.refreshCounts().then(data=>{if(stage==='queue'&&data?.earlierPreparation){$('earlier').hidden=false;$('earlierCount').textContent='('+data.earlierPreparation+')';}});
 (async()=>{let owner='';try{const response=await fetch('/api/auth/user',{signal:AbortSignal.timeout(2000)}),identity=await response.json();if(response.ok&&identity.authenticated&&identity.tenant&&identity.principal_id){owner=identity.tenant+':'+identity.principal_id;currentOwner=owner;memoryKey='career-journey:'+identity.tenant+':'+identity.principal_id+':'+stage;const stored=JSON.parse(sessionStorage.getItem(memoryKey)||'null');const explicit=fromApprove||fields.some(key=>query.has(key))||query.has('page');if(stored&&!explicit){for(const key of fields)if(stored.filters?.[key]!=null&&(key!=='sort'||stored.sortChosen===true))$(key).value=stored.filters[key];sortChosen=stored.sortChosen===true;page=stored.page||1;returnY=stored.scrollY||0;earlier=stored.earlier===true;}}}catch{/* URL and current session still work without persistent preferences. */}
  for(const key of fields)if(query.has(key))$(key).value=query.get(key);if(query.has('page'))page=Math.max(1,Number(query.get('page'))||1);if(![25,50,100,200].includes(Number($('per').value)))$('per').value='50';firstPage=page;if(DIDNT){mountBatch();mountDidnt();return;}attachTable(owner);mountBatch();mountReady();mountRegenerate();void load();})();
})();
