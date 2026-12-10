/* CHANGE LOG
 * 37 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.0: auto-expand read-only `#submittedDocuments` preview on view-only Applications pages when opened with `?documents=1`.
 * 36 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.0: update stage back-link and undo text to `Prepared`, rename `I applied` -> `Mark as submitted` and `Send it for me from my computer` -> `Submit with Orbit`, and align Chrome assist copy with `Submit with Chrome`.
 * 25 | maintainer@emeraldcoastsystemsgroup.com | 1.80.34 (CATALOG-CAREER-POSTING-TEXT-DOWNLOAD-003: inside the cockpit 3 · Send, Job posting, Text (.txt) left no file and no words): the posting text is handed to Career (POST /api/career-hunter/downloads, through CareerResumeDownloads.handBytes) and the browser saves it from Career's own link; the page says it asked the browser to save the named file, or why it could not.
 * 24 | maintainer@emeraldcoastsystemsgroup.com | 1.68.9: Step 3 · Send and the exact-packet approval screen name the chosen Job Apply connected device ("Applies from: <Device> · Change device" and "<Device> (ready)"), and explain in plain words when the person's chosen device is offline.
 * 23 | maintainer@emeraldcoastsystemsgroup.com | 1.68.5 (Roger, 2026-11-16: "my cover letter ... lies about my level of expertise on c# ... the cover letter is not acceptable"): step 2 · Review documents says what the engine's claims check did (job.application.claims, lib/career-letter-claims.js). A cover letter it marked needs your review shows the notice that names the problems (role="alert"), Edit documents, and I checked the cover letter in place of Continue to send, so it is never sent before the person looks; the line beside the title reads "Cover letter needs your review". A letter the check fixed lists what Career took out or toned down in one muted line.
 * 22 | maintainer@emeraldcoastsystemsgroup.com | 1.68.1 (Roger, 2026-11-16: "when i get to the application screen it fully generated my resume without asking me about adding in my optional addendum"): step 1 · Tailor ticks the job's own Other experience choice, else the one the person prepared their last application with (GET /experience-bank last), and says so under the heading ("Ticked as in the last application you prepared."). Generate résumé & cover letter reads the boxes as they are ticked at that moment and sends exactly those, with experienceChosen, so the job keeps the choice and it becomes the person's last choice; a draft the page saves carries experienceChosen too. A job whose documents were made without a choice (1.68.0's bulk Prepare, saved-job preparation, an older packet) opens on step 1 · Tailor with the boxes and a notice, and Review generated documents still opens the documents as they are. Guard: tests/career-prepare-other-experience-browser.test.mjs.
 * 21 | maintainer@emeraldcoastsystemsgroup.com | 1.67.3 (Roger, 2026-11-16: "it would leave out my active role ... i cant submit any resimes untill this is taken care of"): a prepared résumé that leaves out a role the main résumé requires (job.application.missingRoles, lib/career-application-draft.js) opens on step 1 · Tailor with the notice that names the role ("This résumé leaves out your current role: … Press Generate résumé & cover letter to make a résumé that includes it, before you submit.") in place of the changed-draft notice, and the line beside the title reads "Résumé leaves out your work history · generate it again". Review and Send stay closed until it is generated again, through the needsGeneration gate the page already had. Guard: tests/career-resume-current-role-route.test.mjs.
 * 20 | maintainer@emeraldcoastsystemsgroup.com | 1.67.0: Render an accessible confirmed-sent count badge next to the company name in the application header whenever companySentCount >= 1.
 * 19 | maintainer@emeraldcoastsystemsgroup.com | 1.66.1 (Lane VER15 on the test server, 2026-11-15: at 0 characters Generate résumé & cover letter was off but drawn like the on button, and a job whose saved details could not be verified kept the old words): the off Generate (or Retry generation) carries aria-disabled="true" beside disabled, so a screen reader says it is unavailable, and the page draws it with its disabled look (career-application.html); the count line under the box still says why. A job whose last preparation stopped with job_context_unavailable and that has no description is one Career cannot read, like job_details_unavailable, and the job read's details_needed counts too (lib/career-pasted-details.js notice, the same rule); when the last preparation stopped for either reason the notice says the paste words, "… paste it in Prepare application, step 1 · Tailor, and generate your résumé and cover letter there."; a stop for any other reason keeps its own words. Guards: tests/career-paste-disabled-phone.test.mjs, tests/career-paste-details-unmarked.test.mjs.
 * 18 | maintainer@emeraldcoastsystemsgroup.com | 1.66.0 (Roger, 2026-11-15: "make the user get the position details and paste them before generating the resume"): step 1 · Tailor of a job with no description shows the box "Paste the job description from the posting" with Open the posting beside it, at the top of the step. When Career knows it cannot read the job (the nightly pass marked it, or its last preparation found no details) Generate résumé & cover letter stays off until 200 characters are pasted, and the line under the box says why and counts them. The text goes with Generate (jobDescription) and is kept as the person's own copy of this job; a job whose description the person pasted offers "Replace the description you pasted". The pasted text stays in the box across the page's redraws and is never put in the saved draft. Guard: tests/career-paste-details-phone.test.mjs.
 * 17 | maintainer@emeraldcoastsystemsgroup.com | 1.65.0 (Roger, production 2026-11-14: "Preparation needs attention: The PDF renderer is unavailable. Please check Settings.. Your saved notes, selections and previous documents are retained."): the failed-preparation notice ends its message with exactly one full stop. The frame added its own after a message that already ended with one; sentence() now closes the message once, whatever it ends with. The Job Board's two lines print the message as it is and are unchanged. Guard: tests/career-preparation-notice.test.mjs.
 * 16 | maintainer@emeraldcoastsystemsgroup.com | Explain four approved presses and show every reported or unanswered press with its picture on the job.
 * 15 | maintainer@emeraldcoastsystemsgroup.com | Show the retained unknown-outcome picture and accept explicit owner statements before any fresh approval.
 * 14 | maintainer@emeraldcoastsystemsgroup.com | Show non-question stop reasons and allow explicit review or applying by hand.
 * 13 | maintainer@emeraldcoastsystemsgroup.com | Show exact-packet review and honest preparation readiness with an employer link and explicit interrupted-work recovery.
 * 11 | maintainer@emeraldcoastsystemsgroup.com | Name the starting document main résumé in Tailor and empty states while preserving stored master identity, draft invalidation and submission behavior.
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Present one continuous application with durable drafts, a current document gate, exact approval and recoverable native execution.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Judge's report 2026-11-11, change 5: an application that was turned down reads Closed, the name its Job Board stage has (was Not selected).
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Judge's report 2026-11-11, changes 4, 12, 13 and 14: one name for each page. The lines that name a page say Other experience (was Additional experience) and Settings (was Career Settings). Words only. Guard: tests/career-page-names.test.mjs.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Judge's report 2026-11-11, changes 8 and 9. Applying by hand is the main route and the connected computer is the option. Step 3 is Send (was Submit): Open the employer's form (the page's one filled button; the posting's own address in a new tab), Download résumé and cover letter (both files from one press, with a link to each in case the browser held one back) and I applied, which records the application as the person's own word through the route the To approve stage's Mark applied manually called when the job has one of Career's application records, and through the job's own status route otherwise. After them, Send it for me from my computer is a button only while a computer is connected; without one the page says so and offers no button that would fail, and How to set up your computer explains the steps. That button opens the exact-packet approval the page always had, which now leads back to the other ways to send. A step that had needed a computer (Connect submission browser as the only way on) is gone. The page says each move in one line ("Applied to Acme, November 10."), reads the line a press on another page left for it, keeps its address on the side of the bar the job is now on, and asks the bar to re-count. An applied job says how Career knows in the words of career-status-line.js; one the person marked reads "You marked this as applied yourself. Career has no confirmation that it was sent." Guard: tests/career-apply-by-hand.test.mjs.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Judge's report 2026-11-11, change 9: when the page puts its address on the other side of the bar (a job opened with no ?view=, or one that has just been applied to), it asks the bar to mark that side. Guard: tests/career-applications-section.test.mjs.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Review of 1.55.0, item 2: the employer's address is a link only when it parses as http: or https: (CareerJobActions.employerUrl). Open the employer's form, Employer posting and Check employer application history each made a link of whatever text the job carried, so a job read with a javascript: or data: address put a script behind the page's one filled button. With any other address the page reads as it already did for a job with none. Guard: tests/career-apply-by-hand.test.mjs.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | Review of 1.55.0, item 4: I applied reads the job again before it writes. A page left open while the job moved on (applied in another tab, or an interview Career read from a reply) still showed the button, and the press set the job back to Applied. When the job is already applied or further on the press writes nothing, says where it is in one line ("This job is already in Interviewing.") and shows its application. The routes are unchanged. Guard: tests/career-apply-by-hand.test.mjs.
 * 8 | maintainer@emeraldcoastsystemsgroup.com | Review of 1.55.0, item 5: an applied job's page leads with Applied when the person marked it themselves or nothing records how it was sent, and with Sent only when their computer sent it or Career holds the confirmation page (career-status-line.js). Guard: tests/career-apply-by-hand.test.mjs.
 * 9 | maintainer@emeraldcoastsystemsgroup.com | Review of 1.55.0, item 7: after I applied, a computer attempt that did not go through (or needs answers) is closed through the submission queue's existing cancel route, so the activity page stops listing it as "did not go through" beside a job the person has applied to. If the cancel is refused the job is still applied and the attempt stays listed. Guard: tests/career-apply-by-hand.test.mjs.
 * 10 | maintainer@emeraldcoastsystemsgroup.com | Record interview times, offers and closed outcomes by hand on Application status, retaining input after a refused save and labeling manual updates honestly.
 * 12 | maintainer@emeraldcoastsystemsgroup.com | Retain unsaved tailoring on exact native writer-busy rejection, show its unsaved state and offer manual retry instead of a destructive conflict reload.
 * 25 | maintainer@emeraldcoastsystemsgroup.com | Offer saved packet and cover formats beside the document viewer, preserving retained submitted PDF evidence and cancellation on source changes.
 * 26 | maintainer@emeraldcoastsystemsgroup.com | 1.68.15: show the pre-return career-resume-reviewer quality status or review alert on step 2 · Review documents.
 * 27 | maintainer@emeraldcoastsystemsgroup.com | 1.68.19: make Tailor and Review documents clickable in the step bar when documents exist and no required roles are missing, wire Review current documents to draft.acceptCurrent so outdated drafts never trap edited packets into forced regeneration, and offer Edit documents beside Generate when required work-history roles are missing.
 * 28 | maintainer@emeraldcoastsystemsgroup.com | 1.69.3 (Roger, 2026-11-20: Workday refuses the downloaded PDF; he needs Word, RTF and PDF, each named for the job it was made for): Send offers the résumé and the cover letter in Word (.docx), RTF and PDF and a text copy of the job posting, every file named <Company> - <Job title> - Job <id> - <document>.<ext>. The kernel drops a package's download name, so the page names each file; before this a download took its name from the address ("resume"). Download résumé and cover letter now takes every one; Download PDF on the review step is named the same way.
 * 31 | maintainer@emeraldcoastsystemsgroup.com | 1.72.0 (Roger, 2026-11-21: "a version of the resume that fills their stuff accurately ... for the input fields it needs to be clearly labeled"): the résumé row on Step 3 · Send also offers For upload forms (.docx), the job's parse résumé (GET /resume?kind=parse&format=docx), named <Company> - <Job title> - Job <id> - Resume (for upload).docx, with one line saying it is for a site that reads the résumé to fill in its form (Workday's Autofill with Resume). Download résumé and cover letter takes it too.
 * 30 | maintainer@emeraldcoastsystemsgroup.com | 1.70.0: opening the job page reads the run's question cards once, so an answer kept after the page last followed the run still reaches Saved answers.
 * 32 | maintainer@emeraldcoastsystemsgroup.com | Lane APPLY-BATCH: the job page shows the fill-in queue panel above the application (tools/career-apply-batch.js, compact: the counts, the one line, the buttons, and the jobs in a list he opens), mounted once the job has loaded, so Next job, Skip this job, Pause the queue, Go on and Stop the queue work here too.
 * 33 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.38 (the owner, 2026-12-04, on a prepared job in Getting ready: "there is no path to submit them"; "i connected everything properly so there is a process problem"): his saved Job Apply computer named an entry his account no longer had, so Step 3 · Send drew no Fill it in on my Chrome and said No computer is connected while two were connected. The card is now drawn whenever Career can say where it stands (tools/career-apply-ready.js): a saved choice that is gone, not connected or not able says so with a Use button for each connected computer that can fill in a form (assist-use saves his pick with the kernel's PUT and, when nothing holds it, opens the approval of the exact packet; a refusal changes nothing and says why), Check again when none can (assist-again), and Or have Career send it says the choice is gone, or not available whatever reason the kernel gives (selected_apply_device_gone and reasons Career does not know included), and says No computer is connected only when none is. While Applications paused is on the card says so with Turn the pause off (assist-unpause, Career's own POST /saved-answers) and its button cannot be pressed; lifting it starts nothing. A row of My jobs opens this page with fill=1: once Send has read the computer and the pause, the approval opens when nothing holds it; the address drops fill, so a reload does not open it again. Career never picks a computer, and nothing starts before Approve and start.
 * 29 | maintainer@emeraldcoastsystemsgroup.com | 1.70.0 (Fill it in on my Chrome, design APPLY-ORBIT 5.1): when the person's Job Apply computer reports browser-apply, Step 3 · Send leads with Fill it in on my Chrome (the page's one filled button; Open the employer's form, the downloads, I applied and Send it for me from my computer stay as they were). It opens Approve Career filling in this form (tools/career-apply-assist.js), then Approve and start approves, binds and starts the exact packet (POST /apply-runs, /bind, /start). The job page then follows the run, one line each, with the kernel's question cards answered in place and what the person kept handed to Career (POST /apply-runs/:id/kept); Stop, Go on, I applied after Not seen yet, and the receipt of what Career did (tools/career-apply-receipt.js) once the run ends. A run the person stopped puts the ways to send back with one line saying so.
 * 34 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.39 (the owner on production, 2026-12-04: Approve and start said "Career is writing them again now; approve it once they are new" on every press and nothing was written again): an Approve and start refused with documents_rewriting opens the waiting block and moves the person's Generate again queue from this page (POST /regenerate/advance every 3 seconds; GET /regenerate while the engine writes or other changes wait), then reads the approval again and says "The documents are new. Press Approve and start."; a rewrite that wrote nothing new says so with what to press. "Your approval is kept" follows only an error that came after an approval was recorded; a refusal Career answered under 400 adds nothing, and any other says Career recorded no approval.
 * 35 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.40 (the owner, 2026-12-04: "it opens like 10 jobs in 10 tabs. some of them are no longer there. if they are no longer there then we should archive the job or classify it as closed"): an Approve and start refused with posting_closed (Career read the employer's posting before approving and its site answered that the job is gone, lib/career-posting-check.js) closes the approval, reads the job again and says the refusal, which names the job; the Send step's Fill it in on my Chrome card then says the posting is no longer open and offers nothing to press (closedPosting, for a job in Removed with that note; a job the person put back is offered as before and is read again). When the approval answered that Career could not read the posting, the run opens as before and one line under it says so (postingNote, for that run, while the page is open).
 * 36 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.40 (the owner's design, 2026-12-04): Step 3 · Send says Career applies from <computer name> on the Fill it in on my Chrome card, with Change computer. Change computer reads the kernel's list again and opens the person's connected computers under the line; Use saves the pick with the kernel's own PUT (CareerApplyReady.choose), says Career applies from <name> now, and opens no approval; Keep closes the list. A first pick, when none was chosen, still goes on to the approval as before.
 * 37 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.0: use the platform-labeled computer name in the apply-device toast and Send/approval labels, and show the job's posted age (job.posted_age_label with fallback from job.posted_date or job.first_seen_at) in the application header.
 * 38 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.2: when Go on (assist-go-on) is refused with posting_closed, refresh the stopped run and Removed posting state so the Send card shows the closed notice with no reopen or tab launch.
 * 39 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.2: handle profile_incomplete (`missing`) in Fill it in on my Chrome by showing #assistContactForm, saving validated name/email onto career_db.json via CareerApplyReady.saveContact (POST /apply-contact), waiting cleanly through document regeneration (#assistRewrite -> #assistNew), and allowing Change name or email on Approval.
 * 40 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.3: display "Résumé generated <Mon D, YYYY>" and "Cover letter dated <Mon D, YYYY>" across the application header, Step 2 · Review documents, and Step 3 · Send while preserving the original résumé generation timestamp.
 * 41 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.5: add 1-click RTF, Word (.docx), PDF, and For upload forms (.rtf) downloads on Step 2 · Review, Step 3 · Send, and directly below active/paused/failed automation runs (#finishByHandFiles) so the candidate can immediately download RTF/Word/PDF and finish any application by hand.
 * 43 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.0: show live process status, queue position, started time, and ticking elapsed duration inside `Preparing your application`, and open directly into that status screen whenever `job.generation_status` or `CareerJobActions.activeGeneration` is active.
 * 42 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.0: persist pasted job descriptions across reloads in browser storage, atomically save draft + pasted description via POST /jobs/:id/generate with asyncQueue + careerWaiting handoff so busy runs never hang on Draft · not submitted, and open the Continue browsing jobs background popup.
 * 44 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.3: expose standalone `Project addendum` (`kind=addendum`) preview tab and 1-click PDF/Word/RTF download links on Step 2 · Review and Step 3 · Send whenever `job.has_resume && job.has_addendum` is true.
 * 45 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.4: strip interior periods (`.`) in `safeName` (`Sr.` -> `Sr`, `Inc.` -> `Inc`) so client-side `download="..."` filenames never trip strict ATS multi-dot upload validators such as Oracle Taleo.
 */
(()=>{'use strict';const API='/api/career-hunter',params=new URLSearchParams(location.search),id=Number(params.get('application')),root=document.getElementById('application'),message=document.getElementById('message');
 const DONE=new Set(['applied','interview','offer','rejected']),RUNNING=new Set(['queued','claimed','reviewing','submitting']);
 /* The stage a job that has been applied to is in, by the name its Applications tab has. */
 const STAGE_NAME={applied:'Applied',interview:'Interviewing',offer:'Offer',rejected:'Closed'};
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 /* Employer forms such as Workday take Word, RTF or PDF. Every file is named for the job it was made for, so a download says where it went; the kernel drops a package's download name, so the page names each file itself. */
 const FORMATS=[['docx','Word (.docx)'],['rtf','RTF'],['pdf','PDF']];
 const safeName=value=>String(value??'').replace(/\./g,'').replace(/[\u0000-\u001f\\/:*?"<>|]+/g,' ').replace(/\s+/g,' ').trim().slice(0,80);
 function explicitReqTag(item){
  const raw=String(item?.ats_job_id??item?.req??'').trim(),urlStr=String(item?.url??'').trim();
  const wd=s=>{const m=String(s||'').match(/_([A-Za-z]{0,6}[-_]?\d[A-Za-z0-9.-]{0,28})(?:[/?#]|$)/);return m?m[1]:'';};
  const fmt=c=>/^(?:req|jr|wd|job|r[-_]?\d)/i.test(c)?c:'Req-'+c;
  const w1=wd(raw);if(w1)return fmt(w1);
  if(raw&&!/[\/\s]/.test(raw)&&raw.length<=40){
   if(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw))return 'Req-'+raw.slice(0,8);
   if(/\d/.test(raw))return fmt(raw);
  }
  const w2=wd(urlStr);return w2?fmt(w2):'';
 }
 /** @description The name of one downloaded file: company, requisition number (or Career's job number), job title and the document. @param {string} part resume, cover, parse (the résumé for upload forms) or posting. @param {string} ext The extension. @returns {string} The file name. */
 function fileName(part,ext){const label=part==='cover'?'Cover Letter':part==='addendum'?'Project Addendum':part==='posting'?'Job Posting':part==='parse'?'Resume (for upload)':'Resume',req=explicitReqTag(job);return (req?[safeName(job?.company)||'Employer',safeName(req),safeName(job?.title)||'Job',label]:[safeName(job?.company)||'Employer',safeName(job?.title)||'Job','Job '+id,label]).join(' - ')+'.'+ext;}
 const fileAddress=(part,format)=>API+'/resume?id='+id+'&kind='+part+'&format='+format;
 /** @description The job posting as plain text: title, employer, place, address and the description Career holds. @returns {string} The text. */
 function postingText(){const html=String(job?.description||'').replace(/<(br|\/p|\/li|\/h\d|\/div|\/tr)\b[^>]*>/gi,'\n'),body=(new DOMParser().parseFromString(html,'text/html').body?.textContent||'').replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim();return [job?.title,job?.company,job?.location,job?.url?'Posting: '+job.url:'','Career job '+id+' · saved '+new Date().toLocaleString(),'',body||'(Career holds no description for this posting.)'].filter((line,index)=>line||index===5).join('\r\n')+'\r\n';}
 /** @description The posting as a text file the browser saves from Career's own link (a file built in the page is dropped inside Open Swarm's frame); the page says what it asked for, never that it was saved. @returns {Promise<void>} */
 async function downloadPosting(){const downloads=window.CareerResumeDownloads;if(!downloads?.handBytes)throw Error('The download helper did not load. Reload the page and try again.');
  const handed=await downloads.handBytes(new TextEncoder().encode(postingText()),fileName('posting','txt'),'txt');downloads.saveFrom(handed);
  say('Your browser was asked to save '+handed.name+'. Career cannot see your downloads; if no file arrives, try again.');}
 /** The résumé for upload forms (the parse résumé, Resume_Parse.docx), and where to use it. */
 const UPLOAD_HINT='For upload forms (.docx) is your résumé laid out for a site that reads it to fill in its form, such as Workday’s Autofill with Resume (which accepts Word .docx and PDF, not .rtf): one column, every value on its own labelled line.';
 /** @description One named download link. @param {string} part @param {string} format @param {string} name The button's words. @returns {string} Markup. */
 const fileLink=(part,format,name)=>`<a class="btn" data-file="${part}:${format}" href="${esc(fileAddress(part,format))}" download="${esc(fileName(part,format))}">${name}</a>`;
 /** @description Each document in each format, the résumé for upload forms (.docx and .rtf), and the posting, as named links. @returns {string} Markup. */
 function downloadBlock(){const parts=[job.has_resume&&['resume','Résumé'],job.has_cover&&['cover','Cover letter'],(job.has_resume&&job.has_addendum)&&['addendum','Project addendum']].filter(Boolean);if(!parts.length)return '';const dates=packetDateSummary(job);return `<div class="send-files" id="sendFiles">${parts.map(([part,label])=>`<p style="display:flex;flex-wrap:wrap;align-items:center;gap:6px"><strong>${label}</strong> ${[...FORMATS.map(([format,name])=>fileLink(part,format,name)),...(part==='resume'?[fileLink('parse','docx','For upload forms (.docx)'),fileLink('parse','rtf','For upload forms (.rtf)')]:[])].join(' ')}</p>${part==='resume'?`<p class="hint">${UPLOAD_HINT}</p>`:''}`).join('')}<p><strong>Job posting</strong> ${btn('Text (.txt)','posting')}</p><p class="hint">Each file is named for this job: ${esc(fileName('resume','docx'))}</p>${dates?`<p class="hint" id="sendPacketDates">${esc(dates)}</p>`:''}</div>`;}
 /** @description Always-visible 1-click RTF, Word (.docx), and PDF download strip shown during or after an automation run so the person can finish by hand anytime. @returns {string} Markup. */
 function finishByHandFiles(){
  const parts=[job?.has_resume&&['resume','Résumé'],job?.has_cover&&['cover','Cover letter'],(job?.has_resume&&job?.has_addendum)&&['addendum','Project addendum']].filter(Boolean);
  if(!parts.length)return '';
  const form=employer()?`<a class="btn" href="${esc(employer())}" target="_blank" rel="noopener">Open the employer’s form ↗</a>`:'';
  return `<section class="notice send-files" id="finishByHandFiles" aria-label="Download files to finish by hand" style="margin-top:16px"><p><b>Finish by hand anytime — grab your files</b></p>${parts.map(([part,label])=>`<p style="display:flex;flex-wrap:wrap;align-items:center;gap:6px"><strong>${label}</strong> ${[...(part==='resume'?[fileLink('parse','docx','For upload forms (.docx)')]:[]),fileLink(part,'docx','Word (.docx)'),fileLink(part,'pdf','PDF'),fileLink(part,'rtf','RTF')].join(' ')}</p>`).join('')}${form?`<p style="display:flex;flex-wrap:wrap;gap:8px;margin-top:8px">${form}</p>`:''}</section>`;
 }
 function parseIsoMs(raw){if(typeof raw!=='string'||!raw.trim())return null;const s=raw.trim(),iso=/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(s)?s.replace(' ','T')+'Z':s,ms=Date.parse(iso);return Number.isFinite(ms)?ms:null;}
 const shortDay=ms=>new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',year:'numeric'}).format(new Date(ms));
 function resumeGeneratedWords(item){if(!item?.has_resume)return '';const b=item?.board||{},ms=parseIsoMs(item?.resume_generated_at)??parseIsoMs(item?.prepared_at)??parseIsoMs(item?.generated_at)??(b.phase==='ready'?parseIsoMs(b.completedAt):null);return ms!=null?'Résumé generated '+shortDay(ms):'';}
 function coverSubmissionWords(item){return !done()&&item?.has_cover?'Cover letter dated '+shortDay(Date.now()):'';}
 function packetDateSummary(item){return [resumeGeneratedWords(item),coverSubmissionWords(item)].filter(Boolean).join(' · ');}
 function companySentBadge(item){const n=Math.floor(Number(item?.companySentCount));if(!(n>=1))return '';const co=String(item?.company||'this company').trim()||'this company',label=n===1?`1 confirmed application sent to ${co}`:`${n} confirmed applications sent to ${co}`;return ` <span class="company-sent-badge" role="img" aria-label="${esc(label)}" title="${esc(label)}">✓ ${n} sent</span>`;}
 /** @description How long ago this job was posted: the server's posted_age_label when sent, else computed from posted_date or first_seen_at. @param {object} item @returns {string} */
 function postedAge(item){
  const ready=String(item?.posted_age_label||'').trim();if(ready)return ready;
  const raw=String(item?.posted_date||item?.first_seen_at||'').trim();if(!raw)return '';
  const iso=/^\d{4}-\d{2}-\d{2}$/.test(raw)?raw+'T00:00:00Z':raw.replace(' ','T')+(/[zZ]|[+-]\d{2}:?\d{2}$/.test(raw)?'':'Z');
  const at=Date.parse(iso);if(!Number.isFinite(at))return '';
  const days=Math.max(0,Math.floor((Date.now()-at)/86400000));
  return days===0?'posted today':days===1?'posted 1 day ago':`posted ${days} days ago`;
 }
 /** @description Formatted label for the chosen apply computer when platform is known, else selectedDeviceName. @param {object|null} av @returns {string} */
 function computerLabel(av){
  const list=Array.isArray(av?.workers)?av.workers:[],match=av?.selectedDeviceId?list.find(w=>String(w.id||w.clientId)===String(av.selectedDeviceId)):null;
  if(match&&window.CareerApplyReady?.labelOf)return window.CareerApplyReady.labelOf(match);
  return String(av?.selectedDeviceName||'').trim();
 }
 let interviewEditing=false,wantDocs=params.get('documents')==='1';
 let job,bank={entries:[]},resumeState={},draft,revision=0,dirty=false,edits=0,pasted='',queuedBehindRun=false,genStartedMs=null,genClockTimer=null,pendingWaitTimer=null,step=params.get('step'),kind='resume',suggested=false,saveTimer,saveChain=Promise.resolve(),pollTimer,genStop,leaving=false,reviewPacket=null,availability=null,preparing=false,acting=false,reviewingHeld=false,previewEpoch=0,approving=false,canConnect=false,assistRun=null,assistCards=[],assistPacket=null,assisting=false,assistOther=false,assistTimer,assistShown='',rewrite=null,rewriteTimer,renewed=false,postingNote=null,changing=false,batchPanel=null,hold=null,ask=null,wantFill=params.get('fill')==='1';
 function resolveGenStartMs(item){
  const active=CareerJobActions.activeGeneration?.(id,item),iso=item?.generation_status?.startedAt||item?.board?.generationDraft?.requestedAt||active?.startedAt||'';
  const ms=Date.parse(String(iso));
  return Number.isFinite(ms)?ms:null;
 }
 function generationPhaseInfo(){
  const srv=job?.generation_status,isQueued=queuedBehindRun||srv?.state==='queued';
  const startMs=genStartedMs||resolveGenStartMs(job)||Date.now(),sec=Math.max(0,Math.floor((Date.now()-startMs)/1000));
  const elapsed=CareerJobActions.formatDuration?CareerJobActions.formatDuration(startMs):`${Math.floor(sec/60)}m ${String(sec%60).padStart(2,'0')}s`;
  const startedClock=new Date(startMs).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
  const pos=srv?.position&&srv?.total&&srv.total>1?`Position ${srv.position} of ${srv.total} in queue`:'';
  const stageIdx=isQueued?0:sec<25?1:sec<135?2:3;
  const badge=isQueued?(pos?`Queued in background · ${pos}`:'Queued in background'):stageIdx===1?'Reading job description & matching résumé':stageIdx===2?'Tailoring experience & writing résumé + cover letter':'Checking claims & rendering PDF, Word (.docx), and RTF';
  return {isQueued,startMs,elapsed,startedClock,pos,stageIdx,badge};
 }
 function stopClock(){if(genClockTimer&&typeof clearInterval==='function')clearInterval(genClockTimer);genClockTimer=null;}
 function syncGenerationClock(){
  stopClock();
  if(!document.getElementById('generationStatusCard'))return;
  const tick=()=>{
   const card=document.getElementById('generationStatusCard');if(!card){stopClock();return;}
   const info=generationPhaseInfo();
   const b=document.getElementById('generationBadgeText'),e=document.getElementById('generationElapsed');
   if(b)b.textContent=info.badge;
   if(e)e.textContent=info.elapsed;
   card.querySelectorAll('[data-gen-step]').forEach(li=>{
    const idx=Number(li.dataset.genStep),st=info.isQueued?(idx===0?'active':'pending'):(idx<info.stageIdx?'done':idx===info.stageIdx?'active':'pending');
    li.dataset.state=st;const dot=li.querySelector('.gen-dot');if(dot)dot.textContent=st==='done'?'✓':String(idx+1);
   });
  };
  if(typeof setInterval==='function')genClockTimer=setInterval(tick,1000);
 }
 const PASTE_KEY='career-pasted-desc:v1:'+id;
 function savePastedDraft(val){try{if(val)sessionStorage.setItem(PASTE_KEY,val);else sessionStorage.removeItem(PASTE_KEY);}catch{}try{if(val)localStorage.setItem(PASTE_KEY,JSON.stringify({text:val,at:Date.now()}));else localStorage.removeItem(PASTE_KEY);}catch{}}
 function loadPastedDraft(){try{const s=sessionStorage.getItem(PASTE_KEY);if(s)return s;}catch{}try{const raw=JSON.parse(localStorage.getItem(PASTE_KEY)||'null');if(raw&&typeof raw.text==='string'&&Date.now()-Number(raw.at||0)<24*3600000)return raw.text;}catch{}return '';}
 function activateRegenSchedule(){void fetch('/api/v1/agent/schedules',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(d=>{const s=(d?.schedules||[]).find(x=>x.app==='career-hunter'&&x.name==='career-regenerate');if(s?.id&&s.status!=='active')return fetch('/api/v1/agent/schedules/'+encodeURIComponent(s.id)+'/activate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({class:'person',configuration:{timeoutMs:60000}})});}).catch(()=>{});}
 function hideAsyncPopup(){const b=document.getElementById('asyncGenerateBackdrop');if(b)b.hidden=true;}
 function showAsyncPopup(isQueued){
  const b=document.getElementById('asyncGenerateBackdrop'),t=document.getElementById('asyncGenerateTitle'),p=document.getElementById('asyncGenerateText');
  if(!b)return;
  if(t)t.textContent=isQueued?'Résumé queued in the background':'Generating your résumé in the background';
  if(p)p.textContent='Your tailored résumé and cover letter were submitted as a background job and will be ready in Prepared in about 5 minutes. You can continue browsing jobs while Career writes them.';
  b.hidden=false;
 }
 function continueBrowsingTarget(){
  const from=params.get('from');
  if(from==='search')return ['career-search',API+'/search-ui'];
  if(from==='matches')return ['career-board',API+'/board-native?view=matches'];
  try{
   if(document.referrer){
    const ref=new URL(document.referrer,location.origin);
    if(ref.origin===location.origin){
     if(ref.pathname.startsWith(API+'/search-ui'))return ['career-search',ref.pathname+ref.search];
     if(ref.pathname.startsWith(API+'/board-native')&&!ref.searchParams.has('application'))return ['career-board',ref.pathname+ref.search];
    }
   }
  }catch{}
  return ['career-board',API+'/board-native?view=saved'];
 }
 document.getElementById('asyncGenerateStay')?.addEventListener('click',()=>hideAsyncPopup());
 document.getElementById('asyncGenerateBrowse')?.addEventListener('click',()=>{hideAsyncPopup();leaving=true;const [tool,href]=continueBrowsingTarget();CareerJobActions.navigate(tool,href);});
 document.getElementById('asyncGenerateBackdrop')?.addEventListener('click',e=>{if(e.target?.id==='asyncGenerateBackdrop')hideAsyncPopup();});
 window.addEventListener('keydown',e=>{if(e.key==='Escape')hideAsyncPopup();});
 const btn=(text,action,primary=false,extra='')=>`<button type="button" class="btn${primary?' primary':''}" data-action="${action}" ${extra}>${text}</button>`;
 function say(text,error=false){message.textContent=text;message.className=error?'error':'';}
 async function request(path,body){let response;try{response=await fetch(API+path,{method:body===undefined?'GET':'POST',headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),cache:'no-store'});}catch{throw Error('Connection interrupted. Your current input is retained. Check this application before trying again.');}const data=await response.json().catch(()=>({}));if(!response.ok){const busy=response.status===409&&data.error==='career_run_in_progress';const error=Error(busy?'Career is working on your account. Your changes are still here. Try saving again when it finishes.':data.error||'Request failed (HTTP '+response.status+').');error.status=response.status;error.code=busy?data.error:data.code;error.missing=data.missing;error.careerRunInProgress=busy;throw error;}return data;}
 function adopt(value){job=value;const gs=resolveGenStartMs(value);if(gs)genStartedMs=gs;if(hasText(job?.description)&&pastedMine())savePastedDraft('');else if(!hasText(job?.description)&&!pasted)pasted=loadPastedDraft();const stored=job.application?.draft||{revision:0,guidance:'',experienceIds:job.board?.experienceIds||[],experienceRevision:bank.revision};revision=stored.revision||0;const own=chose(stored),ids=own?[...(stored.experienceIds||[])]:lastChoice();suggested=!own&&ids.length>0;draft={guidance:stored.guidance||'',experienceIds:ids,experienceRevision:bank.revision};dirty=false;}
 /** @description The Other experience entries the person can choose from (archived ones are not offered). @returns {object[]} */
 function offered(){return (bank.entries||[]).filter(entry=>!entry.archived);}
 /** @description Whether a job's tailoring holds an Other experience choice the person made (lib/career-experience-choice.js chosen()). @param {object} saved The job's draft. @returns {boolean} */
 function chose(saved){return !!saved&&(saved.experienceChosen===true||(saved.experienceIds||[]).length>0);}
 /** @description The choice the person prepared their last application with, kept to entries still offered; [] when they never chose. @returns {string[]} */
 function lastChoice(){return (bank.last?.experienceIds||[]).filter(id=>offered().some(entry=>entry.id===id));}
 /** @description Whether this job's documents were made without the person choosing its Other experience while there is some to choose: the page then opens on step 1 · Tailor. @returns {boolean} */
 function choiceMissing(){return !!job?.has_resume&&!done()&&!job.application?.busy&&!chose(job.application?.draft)&&offered().length>0;}
 /** @description A notice's words ending once: one full stop, whether or not the words brought their own (a question or exclamation mark is left as the end). @param {string} words - The message to place before another sentence. @returns {string} The words as one finished sentence. */
 function sentence(words){const text=String(words??'').trim().replace(/\.+$/,'');return /[!?]$/.test(text)?text:text+'.';}
 function intent(){return job?.application?.intent;}
 /* A job's description, pasted by the person from the posting when Career cannot read it (lib/career-pasted-details.js holds the same bounds). */
 const PASTE_MIN=200,PASTE_MAX=20000;
 /* The engine's reasons a preparation stopped with no description it could use (lib/career-pasted-details.js DETAIL_FAILURES). */
 const DETAIL_FAILURES=new Set(['job_details_unavailable','job_context_unavailable']);
 const hasText=value=>/\S/.test(String(value??''));
 function pastedLength(){return Array.from(pasted.trim()).length;}
 function pastedMine(){return job?.description_context?.basis==='person-pasted';}
 /** @description Whether Career knows it cannot read this job, so Generate waits for a pasted description. @returns {boolean} */
 function pasteRequired(){return !hasText(job?.description)&&(hasText(job?.details_needed)||job?.fit_assessment?.kind==='needs-details'||DETAIL_FAILURES.has(job?.board?.error));}
 /** @description Whether the last preparation stopped because Career had no description of this job it could use. @returns {boolean} */
 function stoppedForDetails(){return DETAIL_FAILURES.has(job?.board?.error)&&!hasText(job?.description);}
 /** @description Whether the prepared résumé leaves out a role the main résumé requires (lib/career-resume-roles.js), so it must be generated again before review or sending. @returns {boolean} */
 function rolesLeftOut(){return !!job?.application?.missingRoles?.length&&!job.application.busy&&!!job.application.rolesNotice;}
 function pasteReady(){const n=pastedLength();return n>=PASTE_MIN&&n<=PASTE_MAX;}
 function pasteBlocked(){return pasteRequired()&&!pasteReady();}
 function pasteCount(){const n=pastedLength();return n>PASTE_MAX?`${n.toLocaleString()} characters: too long. Paste only the job description (20,000 at most).`:n>=PASTE_MIN?`${n.toLocaleString()} characters pasted. Career uses this as the job description.`:pasteRequired()?`${n} of at least 200 characters. Generate résumé & cover letter is off until the job description is pasted.`:`${n} of at least 200 characters.`;}
 /** @description The paste box of step 1 for a job with no description, or one whose description the person pasted. @returns {string} Markup. */
 function pasteBox(){
  if(hasText(job.description)&&!pastedMine())return '';
  const link=employer()?`<a class="btn" id="pasteEmployer" href="${esc(employer())}" target="_blank" rel="noopener">Open the posting ↗</a>`:'';
  const why=pastedMine()?'Career uses the description you pasted for this job. Paste a new one here to replace it.':pasteRequired()?'Career could not read this job’s details. Open the posting, copy the whole job description and paste it here. Career needs it to check your fit and write your résumé and cover letter.':'Career has no description for this job yet. It tries to read the posting when you generate; if it cannot, paste the job description here.';
  const box=`<p class="paste-why" id="pasteWhy">${esc(why)}</p><div class="paste-row"><label for="pastedDescription">Paste the job description from the posting</label>${link}</div><textarea id="pastedDescription" rows="8" maxlength="${PASTE_MAX}" aria-describedby="pasteWhy pasteCount" placeholder="Copy the job description from the employer’s posting and paste it here">${esc(pasted)}</textarea><p class="hint" id="pasteCount" role="status">${esc(pasteCount())}</p>`;
  return pastedMine()?`<details class="paste-box" id="pasteBox"${pasted?' open':''}><summary>Replace the description you pasted</summary>${box}</details>`:`<section class="paste-box notice" id="pasteBox" aria-labelledby="pasteTitle"><h3 id="pasteTitle">${pasteRequired()?'Job details needed':'No job description yet'}</h3>${box}</section>`;
 }
 /** @description Keep Generate and the count in step with the pasted text without redrawing the step. @returns {void} */
 function updatePaste(){const count=document.getElementById('pasteCount');if(count)count.textContent=pasteCount();const generate=root.querySelector('[data-action="generate"]');if(generate){const off=pasteBlocked();generate.disabled=off;if(off)generate.setAttribute('aria-disabled','true');else generate.removeAttribute('aria-disabled');}}
 function done(){return DONE.has(job?.status)||intent()?.status==='submitted';}
 /** @description The employer's address when a person may follow it (http or https, parsed), else ''. A job with any other address reads as a job with none. @returns {string} */
 function employer(){return CareerJobActions.employerUrl(job?.url);}
 function notes(){return `<details class="fit-details"><summary>Job description &amp; fit assessment</summary><p class="hint">${job.ai_fit_score!=null?'AI fit '+esc(job.ai_fit_score)+(job.fit_assessment?.assessedAt?' · assessed '+esc(new Date(job.fit_assessment.assessedAt).toLocaleString()):' · assessment date unknown'):'No saved AI assessment yet.'} · not a hiring probability</p><p>${esc(job.ai_fit_rationale||'Generate this application to reassess your recorded experience against the job.')}</p>${job.matched?.length?'<h3>Relevant evidence</h3><ul>'+job.matched.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>':''}${job.gaps?.length?'<h3>Requirements to check</h3><ul>'+job.gaps.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>':''}<h3>${pastedMine()?'Job description you pasted':'Employer description'}</h3><div class="posting-text">${esc(job.description||'No employer description is available.')}</div>${employer()?`<p><a class="btn" href="${esc(employer())}" target="_blank" rel="noopener">Employer posting ↗</a></p>`:''}</details>`;}
 function updateAddress(){const query=new URLSearchParams(location.search),was=query.get('view');query.set('view',done()?'status':'queue');query.set('application',String(id));if(step)query.set('step',step);query.delete('fill');history.replaceState(null,'',location.pathname+'?'+query);if(was!==query.get('view'))void window.CareerFrame?.refresh?.();}
 let formatDownloads = null;
 function stepBar(){
  const canDocs=!!job.has_resume&&!job.application?.busy&&!rolesLeftOut(),canSend=canDocs&&!job.application?.needsGeneration&&!job.application?.claims?.needsReview;
  const item=(key,text)=>{if(key===step)return `<li aria-current="step">${text}</li>`;const action=key==='tailor'&&!job.application?.busy?'tailor':key==='documents'&&canDocs?'step-documents':key==='review'&&canSend?'send':'';return action?`<li><button type="button" class="step-link" data-action="${action}">${text}</button></li>`:`<li>${text}</li>`;};
  return `<ol class="steps" aria-label="Prepare this application">${[['tailor','1 · Tailor'],['documents','2 · Review documents'],['review','3 · Send']].map(([key,text])=>item(key,text)).join('')}</ol>`;
 }
 function render(){if(!job)return;clearTimeout(pollTimer);clearTimeout(assistTimer);root.setAttribute('aria-busy','false');const saved=intent(),submitted=done(),progress=!!saved&&['queued','claimed','reviewing','submitting','needs_you','unknown','failed'].includes(saved.status)&&!reviewingHeld;
  const movingNow=(assistOn()&&window.CareerApplyAssist?.POLLING.has(assistRun?.status))||(progress&&RUNNING.has(saved?.status));
  const selected=submitted?'career-application-status':'career-submissions';document.querySelectorAll('.journey-nav [data-career-tool]').forEach(link=>{if(link.dataset.careerTool===selected)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');});document.title=(submitted?'Application status · ':'Prepare · ')+job.title;
  if(!['tailor','documents','review'].includes(step))step=job.application?.needsGeneration||choiceMissing()?'tailor':(assistOn()||progress)?'review':'documents';if(job.application?.needsGeneration&&step!=='tailor'&&!movingNow)step='tailor';if(movingNow)step='review';
  const back=submitted?'Applications':'Prepared',label=preparing||job.application?.busy?'Generating documents':submitted?'Application recorded':saved&&CareerStatusLine.forSubmission(saved)&&saved.status!=='submitted'?CareerStatusLine.forSubmission(saved).word:job.application?.workflow?.ready?'Ready to submit':job.application?.workflow?.state==='review'?'Review application':rolesLeftOut()?'Résumé leaves out your work history · generate it again':job.application?.documentsOutdated?'Draft changed · regenerate documents':job.application?.needsGeneration?'Draft · not submitted':job.application?.claims?.needsReview?'Cover letter needs your review':'Documents ready to review';
  const age=postedAge(job),resGen=resumeGeneratedWords(job),covDate=coverSubmissionWords(job);
  const heading=`<div class="back">${btn('← '+back,'back')}</div><header class="heading"><div><h1>${esc(job.title)}</h1><p class="muted" id="company">${esc(job.company)}${companySentBadge(job)}${job.location?' · '+esc(job.location):''}${age?` · <span id="postedAge">${esc(age)}</span>`:''}${resGen?` · <span id="resumeGeneratedAt">${esc(resGen)}</span>`:''}${covDate?` · <span id="coverSubmissionDate">${esc(covDate)}</span>`:''}</p></div><span class="status" id="applicationState">${esc(label)}</span></header>`;
  let content;if(submitted)content=tracking();else if(preparing||job.application?.busy)content=generation();else if(step==='tailor')content=stepBar()+tailor();else if(step==='documents')content=stepBar()+documents();else if(assistOn())content=stepBar()+assistView();else if(progress)content=execution(saved);else content=stepBar()+(assisting?assistReview():approving?submissionReview():sendStep());
  formatDownloads?.dispose(); formatDownloads=null;
  root.innerHTML=heading+workflowNotice()+content;updateAddress();mountDownloads();assistAfter();syncGenerationClock();if(root.querySelector('[data-preview]'))void preview();if(submitted)void mailState();else if(progress&&RUNNING.has(saved.status))pollTimer=setTimeout(sync,2500);else if(!preparing&&job.application?.busy)watchGeneration();
 }
 function mountDownloads(){
  const host=root.querySelector('[data-career-downloads]');
  if(host&&window.CareerResumeDownloads)formatDownloads=window.CareerResumeDownloads.mount(host,{
   key:()=>id+':'+kind+':'+previewEpoch+':'+job.generated_at,part:()=>kind,
   source:()=>({type:'packet',id,part:kind,submitted:done()&&kind!=='addendum'})});
 }
 function workflowNotice(){
  const flow=job.application?.workflow;if(!flow||done())return '';
  const link=employer()?`<a class="btn" id="workflowEmployer" href="${esc(employer())}" target="_blank" rel="noopener">Open employer page ↗</a>`:'';
  return `<section class="notice" id="workflowNotice" role="status"><p>${esc(flow.reason)}</p><p>Career does not send this application to the employer automatically. Apply on the employer’s page, or separately approve the exact packet for a connected computer to send.</p>${link}</section>`;
 }
 function tailorSecondary(){
  if(!job.has_resume)return '';
  if(rolesLeftOut())return btn('Edit documents','edit');
  if(!job.application?.needsGeneration)return btn('Review generated documents','previous');
  return btn(job.application?.documentsOutdated&&job.has_cover?'Review current documents':'Use previous document version','previous');
 }
 function tailor(){const available=bank.entries.filter(entry=>!entry.archived);return `<h2>What should this application emphasize?</h2><p class="muted">Start with your main résumé. Select relevant additional work for this job.</p>${job.application?.failed?`<div class="notice error">Preparation needs attention: ${esc(sentence(stoppedForDetails()?CareerJobActions.DETAILS_NEEDED:CareerJobActions.message(job.board?.error)))} Your saved notes, selections and previous documents are retained.</div>`:''}${rolesLeftOut()?`<div class="notice error" id="rolesLeftOut" role="alert">${esc(job.application.rolesNotice)} Press Generate résumé &amp; cover letter to make a résumé that includes it, before you submit.</div>`:job.application?.documentsOutdated?'<div class="notice">Your tailoring, experience or main résumé changed. Generate a current packet before submitting, or review your current saved documents.</div>':choiceMissing()?'<div class="notice" id="experienceAsk">These documents were made before you chose this application’s other experience. Tick what it should include and press Generate résumé &amp; cover letter, or review them as they are.</div>':''}${pasteBox()}<div class="split"><section><label>Tailoring notes<textarea id="guidance" rows="4" maxlength="2000" placeholder="What do you want this employer to understand?">${esc(draft.guidance)}</textarea></label><h3 style="margin-top:24px">Other experience · optional</h3>${suggested&&available.length?'<p class="hint" id="experienceSuggested">Ticked as in the last application you prepared. Untick anything this job should not show.</p>':''}${available.length?available.map(entry=>`<label class="choice"><input type="checkbox" name="experience" value="${esc(entry.id)}" ${draft.experienceIds.includes(entry.id)?'checked':''}><span>${esc(entry.title)}${entry.organization&&entry.organization!==entry.title?`<small>${esc(entry.organization)}</small>`:''}</span></label>`).join(''):'<p class="hint">You have no other experience saved yet.</p>'}<p><a href="/api/career-hunter/experience-library" data-career-tool="career-experience-library">Manage other experience</a></p></section><aside><h3>Résumé source</h3><p class="hint">Your saved main résumé is always the starting point. Other experience applies only to this application.</p><a href="/api/career-hunter/resume-studio?id=master" data-career-tool="career-resume-studio">Open main résumé</a>${notes()}</aside></div><footer class="footer"><span class="hint" id="draftState">${revision?'Draft saved to your account':'Draft will be saved to this job'}</span><div class="actions">${tailorSecondary()}${btn(job.application?.failed?'Retry generation':'Generate résumé & cover letter','generate',true,pasteBlocked()?'disabled aria-disabled="true" aria-describedby="pasteCount"':'')}</div></footer>`;}
 function viewer(){const hasAdd=Boolean(job.has_resume&&job.has_addendum),kinds=job.has_resume?['resume',...(job.has_cover?['cover']:[]),...(hasAdd?['addendum']:[])]:job.has_cover?['cover']:[];if(!kinds.includes(kind))kind=kinds[0]||'resume';const isSub=done()&&kind!=='addendum',kLabel=v=>v==='resume'?'Résumé':v==='addendum'?'Project addendum':'Cover letter';const quick=!isSub?`<a class="btn" id="downloadRtf" href="${esc(fileAddress(kind,'rtf'))}" download="${esc(fileName(kind,'rtf'))}">Download RTF ↓</a><a class="btn" id="downloadDocx" href="${esc(fileAddress(kind,'docx'))}" download="${esc(fileName(kind,'docx'))}">Download Word ↓</a>`:'';return `<div class="document-toolbar" style="flex-wrap:wrap;gap:8px"><div class="actions preview-tabs" role="tablist" aria-label="Application documents">${kinds.map(value=>`<button type="button" class="btn" role="tab" data-kind="${value}" aria-selected="${kind===value}">${kLabel(value)}</button>`).join('')}</div><div class="actions" style="display:flex;flex-wrap:wrap;gap:6px">${quick}<a class="btn" id="downloadPdf" href="${API}/resume?id=${id}&kind=${kind}${isSub?'&submitted=1':'&format=pdf'}" download="${esc(fileName(kind,'pdf'))}" target="_blank" rel="noopener" data-artifact-ui="context" data-artifact-source="${API}/resume?id=${id}&kind=${kind}${isSub?'&submitted=1':'&format=pdf'}" data-artifact-type="application/pdf">Download PDF ↓</a></div></div>${isSub?'<p class="hint">Other formats are unavailable for this retained submission; the PDF above is the exact retained file.</p>':'<p class="hint">1-click RTF, Word (.docx) and PDF above, or choose another template style below.</p><div data-career-downloads></div>'}<div class="preview" data-preview role="tabpanel" aria-label="${kLabel(kind)} preview"><div class="preview-message">Loading preview…</div></div>`;}
 /** @description What the claims check did to these documents: the needs-your-review notice, or the line that lists what Career took out or toned down. @returns {string} Markup. */
 function claimsNotice(){const claims=job.application?.claims;if(claims?.needsReview)return `<div class="notice error" id="claimsReview" role="alert">${esc(claims.notice)} Edit documents to change the wording, or press I checked the cover letter once it says only what is true.</div>`;return claims?.fixed?`<p class="hint" id="claimsFixed">${esc(claims.fixed)}</p>`:'';}
 /** @description Pre-return career-resume-reviewer quality notice or passed summary. @returns {string} Markup. */
 function resumeReviewNotice(){const rr=job.application?.resumeReview;if(rr?.needsReview)return `<div class="notice error" id="resumeReviewNotice" role="alert">${esc(rr.notice)}</div>`;return rr?.summary?`<p class="hint" id="resumeReviewPassed">${esc(rr.summary)}</p>`:'';}
 function documents(){const review=job.application?.claims?.needsReview,dates=packetDateSummary(job);return `<div class="heading"><div><h2>Review the documents for this job</h2><p class="packet-state">${job.application?.legacy?'Existing packet · review before submitting':'Generated for this application'}${dates?' · '+esc(dates):(job.generated_at?' · '+esc(new Date(job.generated_at).toLocaleString()):'')}</p></div>${btn('Edit documents','edit')}</div>${claimsNotice()}${resumeReviewNotice()}${viewer()}<footer class="footer">${btn('← Change tailoring','tailor')}${review?btn('I checked the cover letter','claims-checked',true):job.application?.workflow?.state==='review'?btn('Review complete · ready to submit','ready',true):btn('Continue to send','send',true)}</footer>${notes()}`;}
 function generation(){
  const info=generationPhaseInfo();
  const steps=['Job description & tailoring saved to queue','Reading posting & matching against your main résumé','Drafting tailored résumé & cover letter','Checking factual claims & rendering PDF, Word (.docx), and RTF'].map((label,idx)=>{
   const st=info.isQueued?(idx===0?'active':'pending'):(idx<info.stageIdx?'done':idx===info.stageIdx?'active':'pending');
   return `<li class="gen-step" data-gen-step="${idx}" data-state="${st}"><span class="gen-dot" aria-hidden="true">${st==='done'?'✓':idx+1}</span><span>${esc(label)}</span></li>`;
  }).join('');
  const spinner='<svg class="gen-spin" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke-opacity=".25"/><path d="M12 3a9 9 0 0 1 9 9"/></svg>';
  const card=`<section class="gen-status-card" id="generationStatusCard" role="status" aria-live="polite"><div class="gen-status-head"><span class="gen-status-badge">${spinner}<span id="generationBadgeText">${esc(info.badge)}</span></span><div class="gen-metrics"><span>Elapsed: <b id="generationElapsed">${esc(info.elapsed)}</b></span><span>Started <b id="generationStartedAt">${esc(info.startedClock)}</b></span><span>Typical run: ~3–5 min</span></div></div><ol class="gen-steps">${steps}</ol></section>`;
  return `<h2>Preparing your application</h2>${card}<p>${info.isQueued?'Queued behind your current Career run — Career will generate this résumé and cover letter automatically in the background (ready in Prepared in about 5 minutes).':'Comparing the full job description with your recorded experience, then generating the résumé and cover letter.'}</p><p class="hint">Your saved draft stays with this job. You can leave and return anytime — it will appear in Prepared when finished.</p><div class="actions">${btn('Continue browsing jobs','continue-browsing',true)}${btn('Refresh preparation status','refresh',false,preparing&&!queuedBehindRun?'disabled':'')}${job.application?.workflow?btn('Retry interrupted preparation','generate'):''}</div>`;
 }
 /* Step 3, Send. Applying on the employer's own form is the main route: open it, take the documents, say when it is done. Career sending it from the person's computer is the option after it, and is a button only while a computer is connected. */
 function sendStep(){
  if(job.application?.claims?.needsReview)return documents();
  const files=[job.has_resume&&'résumé',job.has_cover&&'cover letter'].filter(Boolean).join(' and '),address=employer();
  const lead=address?'Apply on the employer’s own form with the documents you checked, then tell Career.':'Career has no address for this employer’s form. Find this job on the employer’s site, apply with the documents you checked, then tell Career.';
  const assist=address&&window.CareerApplyAssist?CareerApplyAssist.offer(availability,hold,closedPosting(),changing,ask):'',stopped=assistRun?.status==='stopped'?`<p class="notice" id="assistStopped">${esc(assistRun.reason||'You stopped Career filling in this form. Nothing was submitted.')}</p>`:'';
  const form=address?`<a class="btn${/class="btn primary"/.test(assist)?'':' primary'}" id="employerForm" href="${esc(address)}" target="_blank" rel="noopener">Open the employer’s form</a>`:'';
  return `<h2>Send your application</h2>${stopped}${assist}<p class="send-lead">${lead}</p><div class="send-ways">${form}${files?btn('Download '+files,'download',!address):''}${btn('Mark as submitted','applied')}</div>${downloadBlock()}<p class="hint" id="downloadLinks" hidden></p>${computerBlock()}<footer class="footer"><div class="actions">${btn('← Review documents','documents')}${btn('← Change tailoring','tailor')}${btn('Regenerate résumé & cover letter','generate')}</div>${btn('Remove & archive','archive')}</footer>`;
 }
 /** @description The option under the three buttons: a button while a computer is connected, otherwise what is needed, and always how to set one up. @returns {string} Markup. */
 function computerBlock(){
  const how=`<details class="computer-how"><summary>How to set up your computer</summary><ol><li>Press Connect a computer. Career makes a private settings file for that computer and downloads it.</li><li>Career’s browser helper is installed on that computer with that file. If someone set Career up for you, ask them to do this step.</li><li>Leave that computer on. When it is ready, this page offers Submit with Orbit.</li></ol><p>Career fills in the employer’s form in a browser window of its own on that computer, and only for an application you approve.</p>${canConnect?btn('Connect a computer','connect'):'<p class="hint">A guest visit cannot connect a computer.</p>'}</details>`;
  const chosen=computerLabel(availability)||'Connected computer';
  const found=window.CareerApplyReady?.standing(availability),gone=!!found&&found.why===CareerApplyReady.GONE,pick=found?.state==='choose'?' Choose one under Submit with Chrome, above.':'';
  const picked=availability?.selectionConfigured||gone,linked=(availability?.workers||[]).some(worker=>worker.kind==='orbit'&&worker.connected===true);
  /* A saved choice that cannot be used is said as that, whatever reason the kernel gives; No computer is connected is said only when none is. */
  const needed=availability?.unread?'Career could not check for a connected computer just now.'
   :gone?esc(CareerApplyReady.GONE)+pick
   :picked?(availability.selectedDeviceName?`Your chosen device (${esc(availability.selectedDeviceName)}) is not connected right now, so Career cannot send this for you yet.`:'The computer you chose for applying is not available right now, so Career cannot send this for you yet.'+pick)
   :linked?'You have not chosen a computer for Career to send from, so Career cannot send this for you yet.'+pick
   :'No computer is connected, so Career cannot send this for you yet.';
  const body=!availability?'<p class="hint" role="status">Checking for a connected computer…</p>'
   :availability.available?`<p class="hint" id="chosenApplyDevice">Applies from: <b>${esc(chosen)}</b> · <a href="/cockpit/?app=job-apply" target="_top">Change device</a></p><div class="actions">${btn('Submit with Orbit','computer')}</div>`
   :`<p id="computerNeeded">${needed} You can apply yourself with the buttons above.</p>`;
  return `<section class="send-computer" id="sendComputer" aria-labelledby="sendComputerTitle"><h3 id="sendComputerTitle">Or have Career send it</h3>${body}${how}</section>`;
 }
 function submissionReview(){if(!reviewPacket)return '<p role="status">Loading the exact documents and application details…</p>';const packet=reviewPacket,chosenName=computerLabel(availability),computerWord=availability?.available?(chosenName?esc(chosenName)+' (ready)':'Ready'):'Not connected';return `<h2>Approve this application</h2><p class="muted">The employer receives these exact documents and the application details below.</p><dl class="facts"><dt>Employer</dt><dd>${esc(packet.company)}</dd><dt>Position</dt><dd>${esc(packet.title)}</dd><dt>Destination</dt><dd><a href="${esc(packet.url)}" target="_blank" rel="noopener">${esc(new URL(packet.url).hostname)}</a></dd><dt>Documents</dt><dd>${packet.documents.map(doc=>`${doc.kind==='cover'?'Cover letter':'Résumé'} · version ${esc(doc.sha256.slice(0,10))}`).join('<br>')}</dd>${Object.entries(packet.profile||{}).map(([key,value])=>`<dt>${esc(packet.questionLabels?.[key]||key.replace(/([a-z])([A-Z])/g,'$1 $2'))}</dt><dd>${esc(value)}</dd>`).join('')}<dt>Your computer</dt><dd>${computerWord}</dd></dl>${availability?.available?`<div class="notice">This form can have more than one step; Career will press up to ${esc(packet.maxPresses)} buttons on ${esc(new URL(packet.url).hostname)}.<p>It presses one at a time, never the same step twice, and stops at the first page it does not recognise or that leads to another site. It keeps a picture after every press. Approval applies once to this exact packet.</p></div>`:'<div class="notice">Your computer is not answering, so Career cannot send this now. Check that it is on, or apply yourself. Your work is saved.</div>'}<footer class="footer">${btn('← Other ways to send','send')}${availability?.available?btn('Approve & submit','submit',true):btn('Check again','recheck')}</footer>`;}
 function execution(item){const history=CareerStatusLine.pressHistory(item)+`<ol class="activity"><li>Exact documents and applicant details approved</li>${item.nativeTicketId?'<li>Submission ticket retained</li>':''}${item.nativeWorkId?'<li>Browser execution recorded</li>':''}<li>${esc(({queued:'Waiting to start',claimed:'Browser connected',reviewing:'Reviewing employer form',submitting:'Final submission in progress',needs_you:'Employer questions need your answers',failed:'Browser work stopped',unknown:'Final outcome needs checking'})[item.status]||item.status)}</li></ol>`;
  if(item.status==='needs_you'&&item.answersSaved)return `<h2>Your employer answers are saved</h2>${history}<p>Review the application with these answers before authorizing another attempt.</p>${btn('Review saved answers','review-answers',true)}`;
  if(item.status==='needs_you'&&!item.questions?.length)return `<h2>Submission needs attention</h2><div class="notice error">${esc(item.reason||'The browser stopped before submission. Review the application before trying again.')}</div>${history}<p>Fix the issue and review again, apply yourself and record Mark as submitted, or leave this application for later.</p><div class="actions">${btn('Review application again','retry-review',true)}${btn('Apply yourself instead','send')}</div>${finishByHandFiles()}`;
  if(item.status==='needs_you')return `<h2>The employer needs your answers</h2>${history}<p class="muted">This application is not submitted yet. Review your answers before authorizing the next attempt.</p>${(item.questions||[]).map(question=>`<label style="margin:18px 0">${esc(question.text)}${question.options?.length?`<select name="answer" data-question="${esc(question.id)}"><option value="">Choose an answer</option>${question.options.map(value=>`<option value="${esc(value)}">${esc(value)}</option>`).join('')}</select>`:`<textarea name="answer" data-question="${esc(question.id)}" rows="2" maxlength="2000"></textarea>`}</label>`).join('')}<footer class="footer"><span class="hint">Answers apply only to this job.</span>${btn('Save answers & review application','answers',true)}</footer>${finishByHandFiles()}`;
  if(item.status==='unknown')return unknownOutcome(item,history)+finishByHandFiles();
  if(item.status==='failed')return `<h2>Submission needs attention</h2><div class="notice error">${esc(item.reason||'The browser stopped before a confirmed submission.')}</div>${history}<p class="hint">Check the retained activity and employer outcome before authorizing another attempt.</p><div class="actions">${btn('Check latest outcome','sync')}${btn('Review application again','retry-review',true)}${btn('Apply yourself instead','send')}</div>${finishByHandFiles()}`;
  const expired=Date.parse(item.authorizationExpiresAt)<=Date.now();return `<h2>${expired?'This approval needs a fresh review':'Submitting your application'}</h2>${history}${expired?'<div class="notice">Approval expired before completion. Retire unstarted approval before reviewing it again; uncertain browser work stays held.</div>':'<p class="hint">The browser uses the approved packet. You do not need to approve it twice.</p>'}<div class="actions">${item.status==='queued'?btn(expired?'Review expired approval':'Resume approved submission',expired?'renew':'resume',true):''}${btn('Refresh submission status','sync')}</div>`;
 }
 function unknownOutcome(item,history){
  const picture=item.outcomeFile?`<figure><img style="max-width:100%" src="${API}/submission-queue/${encodeURIComponent(item.id)}/outcome-picture" alt="Last browser picture from this attempt"><figcaption>Last browser picture, kept for your review. This alone does not prove the employer received it.</figcaption></figure>`:'<p>No browser picture was retained for this attempt.</p>';
  return `<h2>Check the submission outcome</h2><div class="notice error">${esc(item.reason||'Career could not confirm the outcome. Another submission is held.')}</div>${picture}${history}<p>Check the employer’s application history or receipt email. Then record what happened. Only “It was not sent” allows a new attempt, after a fresh review and approval. You can also leave this undecided.</p><div class="actions">${employer()?`<a class="btn" href="${esc(employer())}" target="_blank" rel="noopener">Check employer application history ↗</a>`:''}${btn('Check for retained confirmation','sync')}${btn('It was sent','resolve-sent')}${btn('It was not sent','resolve-not-sent')}<a class="btn" data-career-tool="career-submission-activity" href="${API}/submissions">Retained submission activity</a></div>`;
 }
 async function resolveOutcome(outcome){
  if(acting)return;acting=true;root.querySelectorAll('button').forEach(button=>button.disabled=true);
  try{
   await refresh();if(intent()?.status!=='unknown')throw Error('This outcome changed. Review the current application.');
   await request('/submission-queue/'+intent().id+'/resolve',{outcome});
   await refresh();reviewingHeld=false;approving=false;step='documents';render();void window.CareerFrame?.refresh?.();
   say(outcome==='sent'?'Recorded as your word that it was sent.':'Recorded that it was not sent. Review and approve again before another attempt.');
  }finally{acting=false;root.querySelectorAll('button').forEach(button=>button.disabled=false);}
 }
 /* An applied job's page. The word is Sent when the person's computer sent it (its record says submitted) or the job's own line says so, and Applied for a job the person marked themselves. */
 function tracking(){const saved=intent(),line=CareerStatusLine.forJob(job),computer=saved?.status==='submitted',proof=computer?'Career kept the employer’s confirmation.':line.detail,word=computer?CareerStatusLine.WORDS.sent:line.word,recorded=CareerStatusLine.when(job.applied_at);return `<h2>Application status</h2><div class="provenance" id="sentLine"><b>${esc(word)}${line.day?' · '+esc(line.day):''}</b><p>${esc(proof)}</p><p>${recorded?'Recorded '+esc(recorded.toLocaleString()):''}${job.status==='interview'?' · Interview':job.status==='offer'?' · Offer':job.status==='rejected'?' · Closed':''}</p>${manualTrackingLine()}</div>${(job.emailUpdates||[]).map(update=>`<p>Email: ${esc(update.kind)} · ${esc(update.date||'')} · <a href="https://mail.google.com/mail/u/?authuser=${encodeURIComponent(update.mailbox||'')}&amp;view=pt&amp;search=all&amp;th=${encodeURIComponent(update.threadId)}" target="_blank" rel="noopener">${esc(update.subject)}</a></p>`).join('')}<div class="notice" id="mailState" role="status">Checking application email monitoring…</div>${assistRun?.status==='submitted'?`<p id="assistSubmitted">Submitted by you; the employer’s confirmation was seen.</p><figure><img style="max-width:100%" src="${API}/apply-runs/${encodeURIComponent(assistRun.id)}/confirmation" alt="The employer’s confirmation"></figure>`:''}${assistRun?'<div id="applyReceiptHost"></div>':''}${saved?CareerStatusLine.pressHistory(saved):''}${trackingControls()}<div class="actions"><a class="btn primary" href="${API}/interview?postingId=${id}">Prepare for interview</a>${btn('View submitted documents','submitted-documents')}</div>${job.application_source==='manual-mark'&&!saved?`<details style="margin-top:22px"><summary>Marked as submitted by mistake?</summary><p class="hint">This puts the job back in Prepared. Career keeps a note that you corrected it.</p>${btn('Return to preparation','undo')}</details>`:''}<div id="submittedDocuments"${wantDocs?'':' hidden'} style="margin-top:24px"><h2>Submitted documents</h2><p class="readonly-note">Read-only record of the submitted version.</p>${viewer()}</div>`;}
 function manualTrackingLine(){
  const saved=job.board?.manualTracking;if(!saved)return '';
  const words={interview:'an interview',offer:'an offer',rejected:'this application as closed'},at=job.interview_at||saved.interviewAt;
  return `<p>You recorded ${esc(words[saved.status]||'this update')} yourself.${saved.status==='interview'&&at?' Interview: '+esc(new Date(at).toLocaleString()):''}</p>`;
 }
 function trackingControls(){
  if(interviewEditing)return `<section class="notice"><h3>Record an interview</h3><label for="interviewAt">Interview date and time</label><input id="interviewAt" type="datetime-local" required><p class="hint">Your time zone: ${esc(Intl.DateTimeFormat().resolvedOptions().timeZone)}. Career saves the exact time for your other devices.</p><div class="actions">${btn('Save interview','save-interview')}${btn('Cancel','cancel-interview')}</div></section>`;
  return `<section><h3>Update this application</h3><p class="hint">Record what happened, even when it was arranged outside your inbox.</p><div class="actions">${btn('I have an interview','record-interview')}${btn('I got an offer','record-offer')}${btn('It closed','record-closed')}</div></section>`;
 }
 async function recordOutcome(status){
  if(acting)return;
  const field=document.getElementById('interviewAt'),local=field?.value;
  let interviewAt;
  if(status==='interview'){
   if(!local||!field.reportValidity()||!Number.isFinite(Date.parse(local)))return;
   const at=new Date(local),parts=[at.getFullYear(),String(at.getMonth()+1).padStart(2,'0'),String(at.getDate()).padStart(2,'0')];
   if(parts.join('-')+'T'+String(at.getHours()).padStart(2,'0')+':'+String(at.getMinutes()).padStart(2,'0')!==local){say('Choose a valid interview date and time in your time zone.',true);return;}
   interviewAt=at.toISOString();
  }
  acting=true;const buttons=[...root.querySelectorAll('button:not(:disabled)')];buttons.forEach(button=>button.disabled=true);
  try{
   await refresh();if(!done())throw Error('This application changed. Check its current stage before recording an outcome.');
   await request('/jobs/'+id+'/status',{status,...(interviewAt?{interview_at:interviewAt}:{})});
   await refresh();interviewEditing=false;render();void window.CareerFrame?.refresh?.();
   say(status==='interview'?'Interview recorded for '+new Date(interviewAt).toLocaleString()+'.':status==='offer'?'Offer recorded.':'Application closed.');
  }finally{acting=false;buttons.forEach(button=>button.disabled=false);}
 }
 function updateSaveState(){const heading=document.getElementById('applicationState');if(heading&&(dirty||job.application?.documentsOutdated))heading.textContent='Draft changed · generate a current version';const state=document.getElementById('draftState');if(state)state.textContent=dirty?'Saving draft…':'Draft saved to your account';}
 function queueSave(){clearTimeout(saveTimer);const operation=async()=>{if(!dirty||!draft)return;const stamp=edits,snapshot={...draft,experienceIds:[...draft.experienceIds],revision,experienceChosen:true};const data=await request('/jobs/'+id+'/status',{draft:snapshot});revision=data.application.draft.revision;job.application=data.application;if(stamp===edits)dirty=false;updateSaveState();};saveChain=saveChain.catch(()=>{}).then(operation);return saveChain;}
 async function flush(){clearTimeout(saveTimer);await queueSave();if(dirty)await queueSave();}
 async function refresh(replaceDraft=true){const data=await request('/jobs/'+id);if(replaceDraft&&!dirty)adopt(data.job);else job={...data.job,application:data.job.application};return job;}
 async function generate(){
  if(pasteBlocked()){say(pasteCount(),true);return;}
  const boxes=[...root.querySelectorAll('[name=experience]')];
  if(boxes.length){draft.experienceIds=boxes.filter(box=>box.checked).map(box=>box.value);draft.experienceRevision=bank.revision;}
  const description=pasteReady()?pasted.trim():'';
  if(description)savePastedDraft(description);
  clearTimeout(saveTimer);dirty=false;
  if(assistRun&&!window.CareerApplyAssist?.POLLING.has(assistRun.status))assistOther=true;
  preparing=true;queuedBehindRun=false;if(!genStartedMs)genStartedMs=Date.now();render();
  let announcedWaiting=false;
  const onWaiting=()=>{
   if(announcedWaiting)return;
   announcedWaiting=true;queuedBehindRun=true;
   activateRegenSchedule();render();showAsyncPopup(true);
   say('Queued in background. Your résumé will be ready in Prepared in about 5 minutes.');
  };
  const omitRev=Boolean(window.CareerPendingWrites?.waiting?.()>0);
  try{
   const payload={guidance:draft.guidance,experienceIds:draft.experienceIds,experienceRevision:draft.experienceRevision,...(omitRev?{}:{draftRevision:revision}),experienceChosen:true,asyncQueue:true,...(description?{jobDescription:description}:{})};
   const result=await CareerJobActions.prepare(id,true,payload,{careerWaiting:onWaiting});
   queuedBehindRun=result?.status==='queued'||result?.queued===true;
   if(description){pasted='';savePastedDraft('');}
   if(queuedBehindRun){
    activateRegenSchedule();render();
    if(!announcedWaiting)showAsyncPopup(true);
    watchQueuedRegen();
    return;
   }
   if(!announcedWaiting)showAsyncPopup(false);
   genStop?.();
   genStop=CareerJobActions.poll(id,result.requestId,updated=>{
    preparing=false;queuedBehindRun=false;genStartedMs=null;CareerJobActions.clearGenerating?.(id);hideAsyncPopup();
    if(!updated){say('Preparation is still pending. Refresh this application to check its retained status.',true);void refresh().then(render).catch(error=>say(error.message,true));return;}
    adopt(updated);step=job.application?.needsGeneration?'tailor':'documents';render();
   });
  }catch(error){
   preparing=false;queuedBehindRun=false;hideAsyncPopup();
   await refresh().catch(()=>{});render();say(error.message,true);
  }
 }
 function watchQueuedRegen(){
  clearTimeout(pendingWaitTimer);
  const tick=async()=>{
   try{
    if(!window.CareerPendingWrites?.waiting?.())await CareerSubmit.request('/regenerate/advance',{},{batch:true}).catch(()=>{});
    await refresh();
    if(job.application?.busy){queuedBehindRun=false;preparing=false;render();watchGeneration();return;}
    if(job.has_resume&&!job.application?.needsGeneration){preparing=false;queuedBehindRun=false;genStartedMs=null;CareerJobActions.clearGenerating?.(id);hideAsyncPopup();step='documents';render();return;}
    if(!CareerJobActions.hasPendingGenerate?.(id)){
     const rq=await request('/regenerate').catch(()=>null);
     const entry=(rq?.queue?.entries||[]).find(e=>Number(e.postingId)===id);
     if(entry&&['failed','skipped'].includes(entry.state)){preparing=false;queuedBehindRun=false;genStartedMs=null;CareerJobActions.clearGenerating?.(id);hideAsyncPopup();render();say(entry.reason||'Background generation stopped.',true);return;}
     if(!entry&&!job.application?.busy&&job.has_resume){preparing=false;queuedBehindRun=false;genStartedMs=null;CareerJobActions.clearGenerating?.(id);hideAsyncPopup();step='documents';render();return;}
    }
   }catch{}
   pendingWaitTimer=setTimeout(tick,3500);
  };
  pendingWaitTimer=setTimeout(tick,3000);
 }
 function watchGeneration(){if(genStop)return;const requestId=job.board?.generationDraft?.requestId||job.board?.requestId;if(!requestId)return;genStop=CareerJobActions.poll(id,requestId,updated=>{genStop=null;preparing=false;queuedBehindRun=false;hideAsyncPopup();if(updated){adopt(updated);step=job.application?.needsGeneration?'tailor':'documents';render();}else say('Preparation is still pending. Refresh status before starting another request.',true);});}
 async function review(){await flush();reviewingHeld=['needs_you','failed'].includes(intent()?.status);await refresh();if(job.application?.needsGeneration){step='tailor';render();throw Error('Generate documents for the current draft before submitting.');}reviewPacket=null;approving=true;step='review';render();const values=await Promise.all([request('/submission-review/'+id),readComputer()]);[reviewPacket,availability]=values;render();}
 /** @description Whether a computer is connected for this person; a failed read is reported as unread, never as an error on the page. @returns {Promise<object>} */
 const readComputer=()=>CareerSubmit.workers().catch(()=>({available:false,unread:true}));
 /** @description Applications paused as Career's routes say it now; null when it could not be read (the routes still refuse a start while it is on). @returns {Promise<{on:boolean,since:string|null}|null>} */
 const readHold=()=>window.CareerApplyReady?CareerApplyReady.hold().catch(()=>null):Promise.resolve(null);
 /** @description Open step 3 on the ways to send by hand; the computer option under them is filled in when its read answers. @returns {Promise<void>} */
 async function send(){
  await flush();reviewingHeld=['needs_you','failed'].includes(intent()?.status);await refresh();
  if(job.application?.needsGeneration){step='tailor';render();throw Error('Generate documents for the current draft before sending.');}
  if(job.application?.claims?.needsReview){step='documents';render();say('Check the cover letter before sending it.',true);return;}
  endRewrite();renewed=false;approving=false;assisting=false;ask=null;step='review';render();
  [availability,canConnect,hold]=await Promise.all([readComputer(),CareerSubmit.canConnect().catch(()=>false),readHold()]);
  if(step==='review'&&!approving&&!assisting&&window.CareerApplyAssist?.offer(availability,hold,closedPosting())){render();return;}
  const block=document.getElementById('sendComputer');if(block&&step==='review'&&!approving)block.outerHTML=computerBlock();
 }
 /**
  * @description The person says they applied on the employer's form. A job that came from Career's picks has an application record
  * and a ticket, and the route behind the old Mark applied manually closes both; any other job is recorded on the job itself.
  * Either way the application is marked as the person's own word, and the page says the move in one line.
  * @returns {Promise<void>}
  */
 async function applied(){
  if(acting)return;acting=true;root.style.opacity='0.52';root.querySelectorAll('.send-ways button').forEach(button=>{button.disabled=true;if(button.dataset.action==='applied')button.textContent='✓ Submitted…';});
  try{
   /* The page may have stood open while the job moved on (another tab, a reply Career read). Marking it applied now would move it back, so the job is read again first and nothing is written when it is already there. */
   const current=(await request('/jobs/'+id)).job;
   if(DONE.has(current?.status)){adopt(current);root.style.opacity='';render();say('This job is already in '+STAGE_NAME[current.status]+'.');return;}
   await flush();let record=null;
   try{record=((await request('/applications')).applications||[]).find(a=>Number(a.posting_id)===id&&!['applied','denied'].includes(a.status))||null;}catch{/* without the list, the job's own route still records it */}
   if(record)await request('/applications/'+id+'/applied',{});else await request('/jobs/'+id+'/status',{status:'applied'});
   /* A computer attempt that stopped is closed through the queue's own cancel route, so the activity page stops listing it as waiting on the person. An attempt whose outcome is not known is never reached from here; that route refuses it. */
   const stopped=current?.application?.intent||intent();
   if(stopped&&['needs_you','failed'].includes(stopped.status)){try{await CareerSubmit.request('/submission-queue/'+encodeURIComponent(stopped.id)+'/cancel',{});}catch(error){console.warn('career: the stopped attempt stays listed', error&&error.message);}}
   await refresh();root.style.opacity='';render();say(CareerStatusLine.move('applied',job,new Date()));
  }catch(error){root.style.opacity='';root.querySelectorAll('.send-ways button').forEach(button=>{button.disabled=false;if(button.dataset.action==='applied')button.textContent='Mark as submitted';});throw error;}
  finally{acting=false;}
 }
 /** @description One press takes both documents. Each is its own file, so one download follows the other, and a link to each stays on the page in case the browser held one back. @returns {void} */
 /** @description One press takes every file: each document in Word, RTF and PDF, the résumé for upload forms, and the posting, one after another, each named for the job. Its own button stays on the page for any file the browser held back. @returns {void} */
 function download(){
  const parts=[job.has_resume&&'resume',job.has_cover&&'cover',(job.has_resume&&job.has_addendum)&&'addendum'].filter(Boolean),files=parts.flatMap(part=>FORMATS.map(([format])=>[fileAddress(part,format),fileName(part,format)]));
  if(job.has_resume)files.splice(FORMATS.length,0,[fileAddress('parse','docx'),fileName('parse','docx')]);
  files.forEach(([href,name],index)=>setTimeout(()=>{const link=document.createElement('a');link.href=href;link.download=name;link.hidden=true;document.body.append(link);link.click();link.remove();},index*700));
  setTimeout(()=>downloadPosting().catch(error=>say(error.message,true)),files.length*700);
  const links=document.getElementById('downloadLinks');if(!links)return;
  links.hidden=false;links.textContent='Downloading '+(files.length+1)+' files, each named for this job. If one did not arrive, press its button above.';
 }
 async function sync(){if(!job)return;try{const saved=intent();if(saved?.nativeTicketId)await CareerSubmit.request('/submission-queue/'+saved.id+'/sync',{});await refresh();if(done()){await monitorAfterSubmission();CareerJobActions.announce(CareerStatusLine.move('applied',job,new Date()));CareerJobActions.openApplication(id,true);return;}render();}catch(error){say(error.message,true);if(intent()&&RUNNING.has(intent().status))pollTimer=setTimeout(sync,5000);}}
 async function monitorAfterSubmission(){try{await CareerJobActions.monitor(true);}catch(error){try{sessionStorage.setItem('career-mail-check:'+id,error.message);}catch{}}}
 async function mailState(){try{const state=await CareerJobActions.monitor(false);const node=document.getElementById('mailState');if(node)node.textContent=state.active?(state.mail.error?'Email monitoring active; '+state.mail.error:'Email monitoring active. '+(state.mail.lastCheckedAt?'Last check '+new Date(state.mail.lastCheckedAt).toLocaleString():'')):'Email monitoring needs attention. '+(state.mail.error||'Open Settings to review your connection.');}catch(error){const node=document.getElementById('mailState');if(node)node.textContent='Email monitoring needs attention: '+error.message;}}
 async function submit(){if(acting||!reviewPacket)return;acting=true;reviewingHeld=false;root.querySelectorAll('button').forEach(button=>button.disabled=true);try{const approval=await CareerSubmit.request('/submission-queue',{postingId:id,packetDigest:reviewPacket.packetDigest,approved:true});await CareerSubmit.request('/submission-queue/'+approval.item.id+'/bind',{});await CareerSubmit.request('/submission-queue/'+approval.item.id+'/start',{});await refresh();render();void sync();}catch(error){await refresh().catch(()=>{});render();say(error.message+' Use this application’s retained status before trying again.',true);}finally{acting=false;}}
 async function preview(){formatDownloads?.refresh();const box=root.querySelector('[data-preview]');if(!box)return;const isSub=done()&&kind!=='addendum',kLabel=kind==='cover'?'Cover letter':kind==='addendum'?'Project addendum':'Résumé',mine=++previewEpoch,url=API+'/resume?id='+id+'&kind='+kind+(isSub?'&submitted=1':''),dlUrl=url+(isSub?'':'&format=pdf');const link=document.getElementById('downloadPdf');if(link){link.href=dlUrl;link.download=fileName(kind,'pdf');link.dataset.artifactSource=dlUrl;}const rtfLink=document.getElementById('downloadRtf');if(rtfLink){rtfLink.href=fileAddress(kind,'rtf');rtfLink.download=fileName(kind,'rtf');}const docxLink=document.getElementById('downloadDocx');if(docxLink){docxLink.href=fileAddress(kind,'docx');docxLink.download=fileName(kind,'docx');}root.querySelectorAll('[data-kind]').forEach(tab=>tab.setAttribute('aria-selected',String(tab.dataset.kind===kind)));box.setAttribute('aria-label',kLabel+' preview');box.innerHTML='<div class="preview-message">Loading preview…</div>';
  try{const response=await fetch(url+'&as=html',{cache:'no-store'});if(!response.ok)throw Error('Unavailable');const html=await response.text();if(mine!==previewEpoch||!box.isConnected)return;const doc=new DOMParser().parseFromString(html,'text/html');doc.querySelectorAll('script,iframe,form,object,embed,base,meta[http-equiv="refresh" i]').forEach(node=>node.remove());doc.querySelectorAll('*').forEach(node=>{for(const attr of [...node.attributes])if(/^on/i.test(attr.name))node.removeAttribute(attr.name);});const frame=document.createElement('iframe');frame.title=kLabel+' preview';frame.setAttribute('sandbox','');frame.setAttribute('referrerpolicy','no-referrer');frame.srcdoc='<!doctype html>'+doc.documentElement.outerHTML;box.replaceChildren(frame);
  }catch{if(mine===previewEpoch&&box.isConnected)box.innerHTML='<div class="preview-message"><p>Preview unavailable for this version. Use Download PDF above to open the exact document.</p></div>';}}
 async function edit(){await flush();leaving=true;CareerJobActions.navigate('career-resume-studio',API+'/resume-studio?id='+id+'&application=1');}
 root.addEventListener('input',event=>{if(event.target.id==='pastedDescription'){pasted=event.target.value;savePastedDraft(pasted);updatePaste();return;}if(event.target.id!=='guidance')return;draft.guidance=event.target.value;dirty=true;edits++;updateSaveState();clearTimeout(saveTimer);saveTimer=setTimeout(()=>queueSave().catch(saveError),600);});root.addEventListener('change',event=>{if(event.target.name!=='experience')return;draft.experienceIds=[...root.querySelectorAll('[name=experience]:checked')].map(el=>el.value);draft.experienceRevision=bank.revision;dirty=true;edits++;updateSaveState();clearTimeout(saveTimer);saveTimer=setTimeout(()=>queueSave().catch(saveError),300);});
 function saveError(error){
  const busy=error.status===409&&error.careerRunInProgress===true,conflict=error.status===409&&!busy;
  say(error.message,true);
  if(busy){const state=document.getElementById('draftState');if(state)state.textContent='Draft not saved · your changes are still here';}
  const retry=document.createElement('button');retry.className='btn';retry.textContent=conflict?'Reload saved draft':'Retry saving draft';
  retry.onclick=()=>{
   if(conflict){dirty=false;void boot();return;}
   retry.disabled=true;void queueSave().then(()=>{if(!dirty)say('Draft saved to your account.');}).catch(saveError);
  };
  message.append(' ',retry);
 }
 root.addEventListener('submit',event=>{if(!event.target.matches('[data-assist-contact]'))return;event.preventDefault();say('');void assistAct('assist-contact-save',event.target).catch(error=>say(error.message,true));});
 root.addEventListener('click',event=>{const tab=event.target.closest('[data-kind]');if(tab){kind=tab.dataset.kind;void preview();return;}const target=event.target.closest('[data-action]'),action=target?.dataset.action;if(!action)return;void act(action,target).catch(error=>say(error.message,true));});
 async function archiveThisJob(){
  if(acting)return;acting=true;root.style.opacity='0.48';root.querySelectorAll('button').forEach(b=>b.disabled=true);
  try{
   await request('/history/archive',{postingIds:[id]});
   leaving=true;window.CareerFrame?.refresh?.();
   CareerJobActions.announce(`Archived ${job?.title||'this job'} at ${job?.company||'employer'} · résumé files removed and record kept in History.`);
   CareerJobActions.navigate('career-board',API+'/board-native?view=saved');
  }catch(error){root.style.opacity='';root.querySelectorAll('button').forEach(b=>b.disabled=false);throw error;}
  finally{acting=false;}
 }
 async function act(action,target){say('');if(action.startsWith('assist'))await assistAct(action,target);else if(action==='archive')await archiveThisJob();else if(action==='record-interview'){interviewEditing=true;render();document.getElementById('interviewAt')?.focus();}
  else if(action==='cancel-interview'){interviewEditing=false;render();}
  else if(action==='save-interview')await recordOutcome('interview');
  else if(action==='resolve-sent')await resolveOutcome('sent');
  else if(action==='resolve-not-sent')await resolveOutcome('not_sent');
  else if(action==='record-offer')await recordOutcome('offer');
  else if(action==='record-closed')await recordOutcome('rejected');
  else if(action==='continue-browsing'){hideAsyncPopup();leaving=true;const [tool,href]=continueBrowsingTarget();CareerJobActions.navigate(tool,href);}
  else if(action==='back'){await flush();leaving=true;CareerJobActions.navigate(done()?'career-application-status':'career-submissions',API+'/board-native?view='+(done()?'status':'queue'));}
  else if(action==='ready'){await flush();await request('/jobs/'+id+'/status',{applicationReview:{proof:job.application?.workflow?.proof}});await refresh();render();}
  else if(action==='claims-checked'){await flush();await request('/jobs/'+id+'/status',{applicationReview:{claims:job.application?.claims?.digest}});await refresh();render();say('Thanks. Career marked this cover letter as checked by you.');}
  else if(action==='generate')await generate();else if(action==='tailor'){endRewrite();step='tailor';render();}else if(action==='documents'){endRewrite();step='documents';render();}else if(action==='send')await send();else if(action==='computer'||action==='review')await review();else if(action==='applied')await applied();else if(action==='download')download();else if(action==='posting')await downloadPosting();else if(action==='recheck'){availability=await readComputer();render();}else if(action==='submit')await submit();else if(action==='edit')await edit();else if(action==='refresh'){if(!job){await boot();return;}await refresh();preparing=false;genStop?.();genStop=null;render();}else if(action==='sync')await sync();else if(action==='resume'){await CareerSubmit.resumeApproved(intent().id);await refresh();render();void sync();}
  else if(action==='connect'){await CareerSubmit.connectWorker();availability=await readComputer();const block=document.getElementById('sendComputer');if(block)block.outerHTML=computerBlock();else render();}
  else if(action==='answers'){const values=[...root.querySelectorAll('[data-question]')],answers={};for(const field of values){if(!field.value.trim()){field.focus();throw Error('Answer each employer question before continuing.');}answers[field.dataset.question]=field.value.trim();}await CareerSubmit.request('/submission-queue/'+intent().id+'/answers',{answers});await review();}
  else if(action==='review-answers')await review();
  else if(action==='retry-review'){await sync();if(['failed','needs_you'].includes(intent()?.status))await review();}
  else if(action==='renew'){await retireApproval();await refresh();await review();}
  else if(action==='submitted-documents'){const el=document.getElementById('submittedDocuments');el.hidden=!el.hidden;if(!el.hidden)void preview();}
  else if(action==='undo'){await request('/jobs/'+id+'/status',{correction:'undo-manual-submission',reason:'Marked submitted by mistake; still preparing.'});CareerJobActions.announce(CareerStatusLine.move('preparing',job));CareerJobActions.openApplication(id);}
  else if(action==='previous'||action==='step-documents')await openDocuments();}
 async function openDocuments(){
  await flush();
  if(!job.application.needsGeneration){step='documents';render();return;}
  if(rolesLeftOut()){step='tailor';render();throw Error(job.application.rolesNotice+' Generate résumé & cover letter or edit documents first.');}
  if(job.application.documentsOutdated&&job.has_resume&&job.has_cover){
   const data=await request('/jobs/'+id+'/status',{draft:{acceptCurrent:true,revision}});
   adopt({...job,application:data.application});step='documents';render();say('Reviewing your current saved documents.');return;
  }
  const data=await request('/jobs/'+id+'/status',{draft:{restore:true,revision}});
  adopt({...job,application:data.application});step='documents';render();say('Previous version selected. Review its exact documents before submitting.');
 }
 async function retireApproval(){const saved=intent();if(!saved||saved.status!=='queued')throw Error('Check this submission’s outcome before changing its approval.');try{await CareerSubmit.request('/submission-queue/'+saved.id+'/cancel',{});}catch(error){if(error.code!=='native_cancel_required')throw error;const confirmation=await fetch('/confirmations',{method:'POST'});const token=await confirmation.json();if(!confirmation.ok||!token.confirmation)throw Error('Could not confirm retirement of the old approval.');const cancelled=await fetch('/tickets/'+saved.nativeTicketId+'/cancel',{method:'POST',headers:{'x-oshal-confirm':token.confirmation}});if(!cancelled.ok)throw Error('The previous native ticket could not be retired. Check its outcome before another submission.');await CareerSubmit.request('/submission-queue/'+saved.id+'/cancel',{});}}
 window.addEventListener('beforeunload',event=>{if(dirty&&!leaving){event.preventDefault();event.returnValue='';}});window.addEventListener('pagehide',()=>{clearTimeout(pollTimer);clearTimeout(pendingWaitTimer);stopClock();genStop?.();});
 /** @description Whether the Send step shows an assisted application's run (not one stopped, nor one the person left for the other ways). @returns {boolean} */
 function assistOn(){return !!assistRun&&!assistOther&&!done()&&!!window.CareerApplyAssist?.SHOWN.has(assistRun.status);}
 /** @description The run's state, and under it what the approval said when Career could not read the employer's posting. @returns {string} Markup. */
 function assistView(){
  assistShown=CareerApplyAssist.state(assistRun,assistCards);
  const moving=!!window.CareerApplyAssist?.POLLING.has(assistRun?.status);
  const foot=moving?'':`<footer class="footer"><div class="actions">${btn('← Review documents','step-documents')}${btn('← Change tailoring','tailor')}${btn('Regenerate résumé & cover letter','generate')}</div>${btn('Remove & archive','archive')}</footer>`;
  return assistShown+CareerApplyAssist.unread(postingNote,assistRun)+finishByHandFiles()+foot;
 }
 /** @description The note of Career's own read on a job it moved to Removed because the employer's site answered that its posting is gone; null for any other job, and once the person put the job back. @returns {{state:string,at?:string}|null} */
 function closedPosting(){const note=job?.board?.postingCheck;return job?.status==='dismissed'&&note?.state==='closed'?note:null;}
 function assistReview(){return rewrite?CareerApplyAssist.rewriting(rewrite):assistPacket?CareerApplyAssist.review(assistPacket,availability,renewed):'<p role="status">Loading the exact documents and what Career may type…</p>';}
 /** @description Leave the wait for rewritten documents (another step was opened, or the wait ended). @returns {void} */
 function endRewrite(){rewrite=null;clearTimeout(rewriteTimer);}
 /**
  * @description The documents check refused the approval and Career put the job in Generate again: wait here, move the
  * queue on as My jobs' panel does (the person's background job moves it too), and say where it stands.
  * @param {string} words The server's sentence. @param {string} since When the job went in line. @returns {void}
  */
 function beginRewrite(words,since){rewrite={words,since,note:'',failed:''};renewed=false;render();void watchRewrite();}
 /** @description One look at Generate again while this job's documents are written again. @returns {Promise<void>} */
 async function watchRewrite(){
  clearTimeout(rewriteTimer);if(!rewrite)return;let queue=null,busy=false;
  // The queue's move is batch work (it keeps its own waiting): while Career writes a job the kernel refuses it, and it is read instead.
  try{queue=(window.CareerPendingWrites?.waiting()>0?await request('/regenerate'):await CareerSubmit.request('/regenerate/advance',{},{batch:true})).queue;}
  catch(error){busy=error.code==='career_run_in_progress';if(!busy)console.warn('career: Generate again unread',error.message);
   else try{queue=(await request('/regenerate')).queue;}catch(inner){console.warn('career: Generate again unread',inner.message);}}
  if(!rewrite)return;
  const entry=(queue?.entries||[]).find(item=>item.postingId===id);
  if(queue!==null&&!busy&&(!entry||entry.state==='done')){await rewriteEnded();return;}
  if(entry&&['failed','skipped'].includes(entry.state)){rewrite={...rewrite,failed:`Career could not write the documents for ${job.title} again: ${entry.reason||'Generate again stopped.'} Go back to step 1 · Tailor and press Generate résumé & cover letter.`};render();return;}
  const note=CareerApplyAssist.rewriteNote(queue,entry,busy,rewrite.since);
  if(note!==rewrite.note){rewrite={...rewrite,note};const line=document.getElementById('assistRewriteNote');if(line)line.textContent=note;else render();}
  rewriteTimer=setTimeout(watchRewrite,3000);
 }
 /**
  * @description Generate again holds the job no more: when its documents were made after the check refused them, the
  * approval is drawn again from the new packet with The documents are new. Press Approve and start.; else the page says
  * they were not written. Nothing is approved here: the person's next press does that. @returns {Promise<void>}
  */
 async function rewriteEnded(){
  const since=Date.parse(rewrite.since);endRewrite();await refresh();
  const made=Math.max(Date.parse(job.generated_at||'')||0,job.board?.phase==='ready'?Date.parse(job.board.completedAt||'')||0:0);
  if(!(made>since)){assisting=false;assistPacket=null;render();say(`Career did not write the documents for ${job.title} again. Go back to step 1 · Tailor and press Generate résumé & cover letter.`,true);return;}
  try{[assistPacket,availability]=await Promise.all([request('/apply-review/'+id),readComputer()]);renewed=true;step='review';assisting=true;render();document.getElementById('assistNew')?.focus();}
  catch(error){assisting=false;assistPacket=null;render();say(error.message,true);}
 }
 /** @description After a render: the receipt of an ended run, and the next read of a moving one. @returns {void} */
 function assistAfter(){
  const host=document.getElementById('applyReceiptHost');
  if(host&&assistRun&&!CareerApplyAssist.POLLING.has(assistRun.status))void CareerApplyReceipt.mount(assistRun.id,host);
  if(assistOn()&&CareerApplyAssist.POLLING.has(assistRun.status))assistTimer=setTimeout(watchAssist,3000);
 }
 /** @description The run's waiting question cards, and what the person kept on them handed to Career once each. @returns {Promise<void>} */
 async function readCards(){
  try{const read=await CareerApplyAssist.cards(assistRun.id),handled=new Set((assistRun.keptCards||[]).map(item=>item.card)),fresh=read.kept.filter(item=>!handled.has(item.id));
   assistCards=read.cards;if(fresh.length)assistRun=await CareerApplyAssist.keep(assistRun.id,fresh);}
  catch(error){console.warn('career: question cards unread',error.message);assistCards=[];}
 }
 /** @description Read the run again; the page is drawn again only when what it shows changed, so a half-typed answer stays. @returns {Promise<void>} */
 async function watchAssist(){
  if(!assistRun)return;clearTimeout(assistTimer);
  try{assistRun=await CareerApplyAssist.sync(assistRun.id);await readCards();if(assistRun.status==='submitted')await refresh();}catch(error){say(error.message,true);}
  if(assistOn()&&CareerApplyAssist.state(assistRun,assistCards)===assistShown){if(CareerApplyAssist.POLLING.has(assistRun.status))assistTimer=setTimeout(watchAssist,3000);return;}
  render();
 }
 function focusAsk(key){(document.getElementById('assist-'+(key||ask?.missing?.[0]))||document.querySelector('#assistContactForm input'))?.focus();}
 /** @description Open Approval review or show inline contact ask if the record lacks name or email. @returns {Promise<void>} */
 async function openAssist(){
  await flush();endRewrite();renewed=false;approving=false;assisting=true;assistPacket=null;ask=null;step='review';render();
  try{[assistPacket,availability]=await Promise.all([request('/apply-review/'+id),readComputer()]);}
  catch(error){
   assisting=false;
   if(error.code==='profile_incomplete'&&window.CareerApplyReady){ask={missing:Array.isArray(error.missing)&&error.missing.length?error.missing:['name','email'],values:{...hold?.contact}};render();focusAsk();return;}
   render();throw error;
  }
  render();
 }
 /** @description Save validated contact fields onto career_db.json via POST /apply-contact and follow document regeneration when queued. @returns {Promise<void>} */
 async function saveAssistContact(){
  if(acting||!ask)return;
  const values={},labels={name:'your full name',email:'your email'};
  for(const key of ask.missing)values[key]=(document.getElementById('assist-'+key)?.value||'').trim();
  const empty=ask.missing.find(key=>!values[key]);
  if(empty){ask={...ask,values:{...ask.values,...values},error:`Write ${labels[empty]}.`};render();focusAsk(empty);return;}
  acting=true;root.querySelectorAll('#sendAssist button').forEach(button=>button.disabled=true);
  let res;
  try{res=await CareerApplyReady.saveContact(values,id);hold=res.hold||hold;}
  catch(error){ask={...ask,values:{...ask.values,...values},error:error.message};render();focusAsk();return;}
  finally{acting=false;}
  ask=null;
  if(res.queued===true){renewed=false;assisting=true;assistPacket=null;step='review';beginRewrite(res.because||'Career is writing the documents again with your contact information.',res.since);return;}
  if(assistReady()){await openAssist();return;}
  render();say(res.changed?'Saved to your record.':'No change to your record.');
 }
 /** @description The assisted application's presses: open the approval, approve and start, Stop, Go on, a card's two answers, the other ways. @returns {Promise<void>} */
 async function assistAct(action,target){
  if(action==='assist'){await openAssist();}
  else if(action==='assist-approve'){if(acting||!assistPacket)return;acting=true;root.querySelectorAll('button').forEach(button=>button.disabled=true);
   try{assistRun=await CareerApplyAssist.approve(id,assistPacket.packetDigest);postingNote=assistRun.postingNote?{run:assistRun.id,said:assistRun.postingNote}:null;assisting=false;assistOther=false;assistCards=[];render();}
   catch(error){
    // The employer's site answered that the posting is gone: Career moved the job to Removed (the answer kept that) and opened nothing. The Send step says so.
    if(error.code==='posting_closed'){assisting=false;assistPacket=null;renewed=false;await refresh().catch(()=>{job={...job,status:'dismissed',board:{...job.board,postingCheck:{state:'closed',at:new Date().toISOString()}}};});render();throw Error(error.message);}
    // The documents did not match and Career put the job in Generate again (the answer kept that): wait for them here.
    if(error.code==='documents_rewriting'&&error.body?.documents?.queued===true){beginRewrite(error.message,error.body.documents.since);return;}
    // The approval is kept only when it was recorded before the error (binding or starting it failed).
    renewed=false;render();throw Error(error.message+(error.approved?' Your approval is kept; check this application before trying again.':error.kept?'':' Career recorded no approval; check this application before trying again.'));}
   finally{acting=false;}}
  else if(action==='assist-stop'){assistRun=await CareerApplyAssist.stop(assistRun);render();say('Stopped. Nothing was submitted.');}
  else if(action==='assist-go-on'){
   try{assistRun=await CareerApplyAssist.goOn(assistRun.id);render();}
   catch(error){
    if(error.code==='posting_closed'){
     try{assistRun=await CareerApplyAssist.latest(id);}catch{}
     await refresh().catch(()=>{job={...job,status:'dismissed',board:{...job.board,postingCheck:{state:'closed',at:new Date().toISOString()}}};});
     render();
    }
    throw error;
   }
  }
  else if(action==='assist-other'){assistOther=true;await send();}
  else if(action==='assist-change'){availability=await readComputer();changing=true;render();document.getElementById('assistFromList')?.querySelector('button')?.focus();}
  else if(action==='assist-keep'){changing=false;render();}
  else if(action==='assist-use'){if(acting)return;acting=true;const name=target.dataset.name,changed=changing;changing=false;root.querySelectorAll('#sendAssist button').forEach(button=>button.disabled=true);
   try{availability=await CareerApplyReady.choose(target.dataset.device);hold=await readHold();}catch(error){render();throw error;}finally{acting=false;}
   // A first pick goes on to the approval, as before; a change of computer only changes the computer.
   if(!changed&&assistReady()){await assistAct('assist');return;}
   const chosen=CareerApplyAssist.device(availability);
   render();say(chosen.ready?`Career applies from ${chosen.name||name} now.`:'Your Job Apply computer was saved.');}
  else if(action==='assist-again'){[availability,hold]=await Promise.all([readComputer(),readHold()]);render();}
  else if(action==='assist-unpause'){if(acting)return;acting=true;target.disabled=true;
   try{hold=await CareerApplyReady.lift();}finally{acting=false;render();}
   if(hold?.on!==true)say(CareerApplyReady.LIFTED);void batchPanel?.refresh();}
  else if(action==='assist-contact'){assisting=false;assistPacket=null;endRewrite();step='review';ask={missing:['name','email'],values:{...hold?.contact},change:true};render();focusAsk();}
  else if(action==='assist-contact-cancel'){const reopen=!!ask?.change;ask=null;if(reopen&&assistReady())await openAssist();else render();}
  else if(action==='assist-contact-save'){await saveAssistContact();}
  else if(action==='assist-answer'){say(await CareerApplyAssist.answer(target.closest('.assist-card')));await watchAssist();}
  else if(action==='assist-on-page'){say(await CareerApplyAssist.onPage(target.dataset.card));await watchAssist();}
 }
 /** @description His fill-in queue above the application, with its state and buttons (tools/career-apply-batch.js). @returns {void} */
 function mountBatch(){const host=document.getElementById('applyBatch');if(host&&window.CareerApplyBatch&&window.CareerSubmit)batchPanel=CareerApplyBatch.mount(host,{say,compact:true,activeOnly:true,onPause:paused=>{hold=paused;if(step==='review'&&!approving&&!assisting&&!assistOn()&&document.getElementById('sendAssist'))render();}});}
 /** @description Whether Fill it in on my Chrome can be pressed now: the Send step is showing its ways, the job has an employer address, the person's Job Apply computer can fill in a form, and Applications paused is off. @returns {boolean} */
 function assistReady(){return step==='review'&&!approving&&!assisting&&!assistOn()&&!closedPosting()&&!!employer()&&!!window.CareerApplyAssist?.device(availability).ready&&hold?.on!==true;}
 async function boot(){if(!Number.isSafeInteger(id)||id<1){root.innerHTML='<h1>Select an application</h1><a href="'+API+'/board-native?view=queue" data-career-tool="career-submissions">Open preparation list</a>';return;}say('');try{const values=await Promise.all([request('/jobs/'+id),request('/experience-bank'),request('/resume/state').catch(()=>({hasResume:true})),window.CareerApplyAssist?CareerApplyAssist.latest(id).catch(error=>{console.warn('career: assisted applications unread',error.message);return null;}):null]);bank=values[1];resumeState=values[2];assistRun=values[3];if(assistRun)await readCards();adopt(values[0].job);if(!resumeState.hasResume&&!done()){root.innerHTML=`<h1>${esc(job.title)}</h1><p>Save your main résumé before preparing this application. The selected job stays in My jobs.</p><a class="btn primary" href="${API}/resume-studio?id=master" data-career-tool="career-resume-studio">Add main résumé</a>`;root.setAttribute('aria-busy','false');return;}if(!done()&&!job.application?.busy){const activeGen=CareerJobActions.activeGeneration?.(id,job);if(activeGen?.active||CareerJobActions.hasPendingGenerate?.(id)){preparing=true;queuedBehindRun=activeGen?.state==='queued'||Boolean(CareerJobActions.hasPendingGenerate?.(id));if(!genStartedMs)genStartedMs=resolveGenStartMs(job)||Date.now();watchQueuedRegen();}}render();mountBatch();const line=CareerJobActions.announced();if(line)say(line);if(step==='review'&&!done()&&!intent()&&!assistOn())await send();if(wantFill){wantFill=false;if(availability&&assistReady())await assistAct('assist');}}catch(error){root.innerHTML='<h1>Could not open this application</h1><p class="error">'+esc(error.message)+'</p>'+btn('Retry','refresh');root.setAttribute('aria-busy','false');}}
 void boot();
})();
