/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | 1.71.0 (lane APPLY-G, Roger 2026-11-21: "are you fixing all posts or just workday"): which form an assisted application fills, through Career's real routes on a made-up person's real store. Red on store main e0a9e4c9: every host but Workday, Greenhouse, Lever and Ashby was refused as site_unsupported. Proved: an employer site Career has no rules for is the generic site (lib/apply-profiles/generic.json), approved at its own address, with the approval screen saying Career stops before any button that sends the application; a company careers page that embeds Greenhouse, Lever, Ashby or SmartRecruiters is approved at that engine's own form address, from the company's engine and token and the posting's engine id (or the page's gh_jid or ashby_jid), with the page it came from named, and never at a guessed address when the id is not the engine's; each of SAP SuccessFactors, IBM Kenexa BrassRing, Amazon, Eightfold, SmartRecruiters, iCIMS, Oracle Recruiting Cloud and Oracle Taleo is recognised by its own host and gets its own rules (an iCIMS posting at its in_iframe address, an amazon.jobs posting at its application on account.amazon.jobs); every profile keeps the closed shape, names no submit word as a press, signs nothing for him and maps a State field only to the state.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | 1.77.5 (BAE Systems' BrassRing Acknowledgment page, 2026-11-27): BrassRing's rules name its signature line (Full Legal Name, Date, on a page of questions), the one line a profile past Workday, Greenhouse, Lever and Ashby names; a made-up person's BrassRing packet carries it beside attest.selfIdSignature, and the approval's Attestations words say that switch covers it, off and on.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | 1.79.2 (the owner's apply-all run, 2026-11-27: Samsara, Alloy and Anduril stopped as "the run's tab went to another site", Form Energy's form was "Page not found"): a Greenhouse form, embedded on a company page or on Greenhouse's own host (a board's job page on boards.greenhouse.io or job-boards, or an old embed address), is approved at https://job-boards.greenhouse.io/embed/job_app?for=<board>&token=<id> on that one origin, the address that answers the form and never redirects; an Ashby form opens at its application with embed=js, which answers on a board whose jobs.ashbyhq.com pages are turned off. Red before: the embedded form and the boards.greenhouse.io posting were approved on boards.greenhouse.io, whose 301 leaves for job-boards, and the Ashby form opened with no embed=js.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | 1.79.3 (Roger's Chainguard Greenhouse run, 2026-11-27): a profile may name its job site's own sending domains beside its rules (`mail`, plain host names, ten at most); Greenhouse's is greenhouse-mail.io, the domain its security-code message came from. A Greenhouse packet's approved senders are greenhouse.io and greenhouse-mail.io, and the rules the kernel reads hold no mail list. Red before: the profile named none, so the only sender was greenhouse.io.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.7: no profile, and no rules the kernel reads, names a decline wording (the kernel chose a site's decline option for every self-identification question the person had not answered, from: decline in the owner's receipts); a profile that names `decline` again does not match the closed shape. Red on 1.80.5.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.1: allow optional autofillDocument and skills in the closed profile shape check and verify Workday's autofillDocument: rtf, Work Experience Location, Languages group, and skills rule.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.0: verify Workday's sending domain (myworkday.com) rides with the approved senders alongside myworkdayjobs.com and stays excluded from the closed rules object sent to the kernel.
 * 8 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.2: verify Oracle Taleo packet approves `taleo.net` from its host origin and keeps `mail` out of the closed kernel rules.
 * 9 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.9 (Roger's Leonardo DRS run, 2026-12-11): a SuccessFactors career site on the employer's own address is approved at its posting in SuccessFactors' rules with task.follow 'successfactors' in the kernel's input, so the run may follow the posting's Apply to SuccessFactors' own site; a code SuccessFactors emails may come from its own domains; a posting on SuccessFactors' own host and a generic site carry no follow. Red before: the posting was the generic site and the input named no engine.
 * 10 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.10: a Jibe careers site is approved at its posting in iCIMS's rules with follow 'icims'; Greenhouse's, Ashby's and the generic site's Preferred First Name and Preferred Last Name are his first and last name (Samsara's run, 2026-12-11, handed Preferred First Name back after the planner pointed it at his full name). Red before: Jibe was the generic site, and no profile named those labels.
 * 11 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.13: an Eightfold job page on the employer's own address (/careers/job/<pid>) is approved at /careers/apply?pid=<pid> on that host in Eightfold's rules (red before: the generic site at the posting, whose match widget's file box read as the form).
 * 12 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.14: Lever's consent check box labelled "Submit Application" is its terms box (Aledade's form raised it as a card).
 * 13 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.14: SuccessFactors' new-account labels (Retype Email Address, Country/Region of Residence, the terms' I Agree) take his facts and the terms switch; a Greenhouse job is approved like a person when he chose Fast in front, an Ashby job keeps Fast (red before: Greenhouse went Fast and its lists showed no choices).
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { applyHarness } from './helpers/career-apply-fixture.mjs';

const { siteRules } = createRequire(import.meta.url)('../lib/career-apply-sites.js');
let h;
before(async () => { h = await applyHarness(); });
after(async () => { await h?.stop(); });
const PROFILES = new URL('../lib/apply-profiles/', import.meta.url);
const rules = (id) => JSON.parse(fs.readFileSync(new URL(`${id}.json`, PROFILES), 'utf8'));
const frozen = (person, id) => JSON.parse(fs.readFileSync(path.join(person.dir, `apply-${id}-1.json`), 'utf8'));
/** @description Review and approve one made-up person's job, returning the review and the frozen input. */
async function approve(name, options) {
  const person = h.person(name, options), review = await h.call('GET', '/apply-review/7', null, person.sub);
  assert.equal(review.code, 200, `${name}: ${JSON.stringify(review.body)}`);
  const approved = await h.call('POST', '/apply-runs', { postingId: 7, packetDigest: review.body.packetDigest, approved: true }, person.sub);
  assert.equal(approved.code, 200, JSON.stringify(approved.body));
  return { review: review.body, input: frozen(person, approved.body.run.id) };
}
const UUID_A = '0b6f2a6e-5d8a-4c55-9a1e-2f0e1c3d4b5a', UUID_B = '7c1d9e2f-3a4b-4c5d-8e6f-901a2b3c4d5e';

test('an employer site Career has no rules for is the generic site, approved at its own address, never refused', async () => {
  const { review, input } = await approve('dana-generic', { url: 'https://jobs.example.com/apply/7' });
  assert.deepEqual(review.site, { id: 'generic', name: 'This employer’s own site' });
  assert.equal(review.host, 'jobs.example.com');
  assert.equal(review.stop, 'Career stops before any button that sends the application. You press it.');
  assert.deepEqual(review.mode, ['Career has no rules for this site, so it types your record only into fields whose words say exactly what they are, asks you everything else, and moves pages only with Next or Continue.']);
  assert.deepEqual([input.origin, input.task.url], ['https://jobs.example.com', 'https://jobs.example.com/apply/7']);
  assert.deepEqual(input.task.rules, rules('generic'));
  assert.deepEqual(input.task.rules.steps, {}, 'no page kinds are guessed for a site Career does not know');
  assert.ok(['Next', 'Continue', 'Save and Continue'].every((word) => input.task.rules.press.continue.includes(word)), 'multi-page forms move with Next or Continue');
});

test('a company page that embeds an engine is approved at that engine’s own form, named as embedded', async () => {
  const greenhouse = await approve('dana-embed-gh', { url: 'https://careers.example-freight.com/jobs/listing/office-manager?gh_jid=4567',
    company: { atsType: 'greenhouse', atsToken: 'examplefreight' }, atsJobId: '4567' });
  // Greenhouse answers boards.greenhouse.io with a 301 to job-boards.greenhouse.io, another origin: the run would leave.
  assert.equal(greenhouse.review.url, 'https://job-boards.greenhouse.io/embed/job_app?for=examplefreight&token=4567');
  assert.deepEqual(greenhouse.review.site, { id: 'greenhouse', name: 'Greenhouse', embeddedOn: 'careers.example-freight.com' });
  assert.deepEqual(greenhouse.review.mode, ['careers.example-freight.com shows the Greenhouse form; Career opens that form at job-boards.greenhouse.io.']);
  assert.equal(greenhouse.review.stop, 'Career stops at the employer’s Review page. You press Submit.');
  assert.deepEqual([greenhouse.input.origin, greenhouse.input.task.rules.id], ['https://job-boards.greenhouse.io', 'greenhouse']);
  const ashby = await approve('dana-embed-ashby', { url: `https://www.example-freight.com/careers?ashby_jid=${UUID_A}`,
    company: { atsType: 'ashby', atsToken: 'example-freight' }, atsJobId: 'not-an-ashby-id' });
  assert.equal(ashby.review.url, `https://jobs.ashbyhq.com/example-freight/${UUID_A}/application?embed=js`, 'the page’s ashby_jid when the record’s id is not Ashby’s');
  // On Ashby's own host the posting's address is its Overview tab: the run opens the application tab, as a company's
  // careers page frames it (embed=js), the one address a board whose jobs.ashbyhq.com pages are off still answers.
  const own = await approve('dana-own-ashby', { url: `https://jobs.ashbyhq.com/example-freight/${UUID_A}?utm_source=career`, company: {} });
  assert.deepEqual([own.review.url, own.review.site.id], [`https://jobs.ashbyhq.com/example-freight/${UUID_A}/application?utm_source=career&embed=js`, 'ashby']);
  const there = await approve('dana-own-ashby-form', { url: `https://jobs.ashbyhq.com/example-freight/${UUID_A}/application`, company: {} });
  assert.equal(there.review.url, `https://jobs.ashbyhq.com/example-freight/${UUID_A}/application?embed=js`, 'an application address opens framed as its careers page frames it');
  assert.equal(there.input.origin, 'https://jobs.ashbyhq.com');
  // An Eightfold posting opens at its form: the posting page holds file fields, so Apply Now is refused there.
  const eightfold = await approve('dana-own-eightfold', { url: 'https://example-freight.eightfold.ai/careers?pid=996477813610&domain=example-freight.com', company: {} });
  assert.deepEqual([eightfold.review.url, eightfold.review.site.id], ['https://example-freight.eightfold.ai/careers/apply?pid=996477813610&domain=example-freight.com', 'eightfold']);
  const lever = await approve('dana-embed-lever', { url: 'https://example-freight.com/jobs/office-manager',
    company: { atsType: 'lever', atsToken: 'examplefreight' }, atsJobId: UUID_B });
  assert.deepEqual([lever.review.url, lever.input.task.rules.id], [`https://jobs.lever.co/examplefreight/${UUID_B}/apply`, 'lever']);
  // Lever has no cover-letter upload: the letter's words answer its ADDITIONAL INFORMATION box; other sites get none.
  const letter = lever.input.task.answers.find((answer) => answer.text === 'ADDITIONAL INFORMATION');
  assert.equal(letter?.value, 'Dear team,\n\nI run offices well.\n\nSincerely,\nDana Q Example', JSON.stringify(lever.input.task.answers));
  assert.match(letter.id, /^question:[a-f0-9]{64}$/);
  assert.equal(greenhouse.input.task.answers.some((answer) => answer.text === 'ADDITIONAL INFORMATION'), false);
  const smart = await approve('dana-embed-sr', { url: 'https://example-freight.com/careers/7',
    company: { atsType: 'smartrecruiters', atsToken: 'ExampleFreight' }, atsJobId: '744000012345678' });
  assert.equal(smart.review.url, 'https://jobs.smartrecruiters.com/ExampleFreight/744000012345678');
});

test('a posting on Greenhouse’s own host opens at Greenhouse’s own form on one origin, never at an address that redirects', async () => {
  // Anduril's posting on boards.greenhouse.io (the owner's run, 2026-11-27) answered a 301 to job-boards.greenhouse.io and the
  // run stopped as gone to another site; a board's job page on job-boards answers a 302 to the company's careers page when
  // the company set one. The embed address answers the form itself.
  const form = 'https://job-boards.greenhouse.io/embed/job_app?for=examplefreight&token=4567';
  for (const [name, url] of [
    ['dana-gh-boards', 'https://boards.greenhouse.io/examplefreight/jobs/4567?gh_jid=4567'],
    ['dana-gh-job-boards', 'https://job-boards.greenhouse.io/examplefreight/jobs/4567'],
    ['dana-gh-old-embed', 'https://boards.greenhouse.io/embed/job_app?for=examplefreight&token=4567&gh_jid=4567']]) {
    const { review, input } = await approve(name, { url, company: {} });
    assert.deepEqual([review.site, review.url, review.mode], [{ id: 'greenhouse', name: 'Greenhouse' }, form, []], name);
    assert.deepEqual([input.origin, input.task.url, input.task.rules.id], ['https://job-boards.greenhouse.io', form, 'greenhouse'], name);
  }
  // An address that names no board's numbered posting is Greenhouse's still, opened as it is.
  for (const url of ['https://job-boards.greenhouse.io/examplefreight', 'https://boards.greenhouse.io/examplefreight/jobs/not-a-number']) {
    const { review } = await approve(`dana-gh-as-is-${url.length}`, { url, company: {} });
    assert.deepEqual([review.site.id, review.url], ['greenhouse', url], url);
  }
});

test('an embed Career cannot place exactly is the generic site at the company page, never a guessed engine address', async () => {
  for (const [name, options] of [
    ['dana-embed-no-token', { url: 'https://example-freight.com/jobs?gh_jid=4567', company: { atsType: 'greenhouse' }, atsJobId: '4567' }],
    ['dana-embed-bad-id', { url: 'https://example-freight.com/jobs/office-manager', company: { atsType: 'lever', atsToken: 'examplefreight' }, atsJobId: '4567' }],
    ['dana-embed-unknown', { url: 'https://example-freight.com/jobs/7', company: { atsType: 'workable', atsToken: 'examplefreight' }, atsJobId: 'AB12CD' }]]) {
    const { review } = await approve(name, options);
    assert.deepEqual([review.site.id, review.url], ['generic', options.url], name);
  }
});

test('each named engine is recognised by its own host and filled in its own rules', async () => {
  const engines = [
    ['successfactors', 'https://career8.successfactors.com/career?career_ns=job_listing&company=ExampleCo&career_job_req_id=1234', null],
    ['brassring', 'https://sjobs.brassring.com/TGnewUI/Search/home/HomeWithPreLoad?partnerid=1&siteid=2&PageType=JobDetails&jobid=345', null],
    ['amazon', 'https://www.amazon.jobs/en/jobs/2712345/operations-manager', 'https://account.amazon.jobs/jobs/2712345/apply'],
    ['eightfold', 'https://examplefreight.eightfold.ai/careers/job/5600123', null],
    ['smartrecruiters', 'https://jobs.smartrecruiters.com/ExampleFreight/744000012345678-office-manager', null],
    ['icims', 'https://careers-examplefreight.icims.com/jobs/1234/office-manager/job', 'https://careers-examplefreight.icims.com/jobs/1234/office-manager/job?in_iframe=1'],
    ['oracle', 'https://eexample.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1/job/1234', null],
    ['taleo', 'https://examplefreight.taleo.net/careersection/2/jobdetail.ftl?job=1234', null]];
  for (const [id, url, opens] of engines) {
    const { review, input } = await approve(`dana-engine-${id}`, { url });
    assert.equal(review.site.id, id, url);
    assert.equal(review.url, opens || url, `${id} opens at its own form`);
    assert.equal(input.origin, new URL(opens || url).origin);
    const { mail: _engineMail, ...expectedRules } = rules(id);
    assert.deepEqual(input.task.rules, expectedRules, `${id} rules`);
  }
});

test('a BrassRing packet names its Acknowledgment page’s signature line, and the approval says the signature switch covers it, off and on', async () => {
  // BAE Systems' BrassRing application, 2026-11-27: an Acknowledgment page signed in two required boxes, Full Legal Name
  // and Date. The kernel signs the line the rules name, on the page kind they name, only with attest.selfIdSignature.
  const url = 'https://sjobs.brassring.com/TGnewUI/Search/home/HomeWithPreLoad?partnerid=1&siteid=2&PageType=JobDetails&jobid=346';
  const line = { page: 'questions', name: ['Full Legal Name'], date: ['Date'] };
  const off = await approve('dana-brassring-sign', { url });
  assert.equal(off.review.site.id, 'brassring');
  assert.deepEqual([off.input.task.rules.signature, off.input.task.attest], [line, { terms: false, selfIdSignature: false }], 'the approved input names the line, switch off');
  assert.equal(off.review.attestLines[1], 'You sign the self-identification form, and an application’s signature line that asks for your name and the date (such as an acknowledgment), yourself. Career hands them back to you there.');
  const erin = h.person('erin-brassring-sign', { url }), saved = (await h.call('GET', '/saved-answers', null, erin.sub)).body;
  assert.equal((await h.call('POST', '/saved-answers', { revision: saved.revision, attest: { selfIdSignature: true } }, erin.sub)).code, 200);
  const on = (await h.call('GET', '/apply-review/7', null, erin.sub)).body;
  assert.equal(on.attestLines[1], 'Career signs the self-identification form, and an application’s signature line that asks for your name and the date (such as an acknowledgment), with your name and today’s date, in your name.');
  assert.equal(on.attestLines[0], off.review.attestLines[0], 'the terms switch says what it said');
  const approved = await h.call('POST', '/apply-runs', { postingId: 7, packetDigest: on.packetDigest, approved: true }, erin.sub);
  assert.equal(approved.code, 200, JSON.stringify(approved.body));
  const input = frozen(erin, approved.body.run.id);
  assert.deepEqual([input.task.rules.signature, input.task.attest], [line, { terms: false, selfIdSignature: true }], 'the approved input carries the line and the switch together');
});

test('an installation may name a host for any named engine; an engine Career does not name is refused loudly', async () => {
  const previous = process.env.CAREER_APPLY_SITE_HOSTS;
  try {
    process.env.CAREER_APPLY_SITE_HOSTS = JSON.stringify({ taleo: ['careers.example-freight.com'] });
    const { review } = await approve('dana-own-taleo', { url: 'https://careers.example-freight.com/job/7' });
    assert.equal(review.site.id, 'taleo');
    process.env.CAREER_APPLY_SITE_HOSTS = JSON.stringify({ amazon: ['careers.example-freight.com'] });
    const named = await approve('dana-own-amazon', { url: 'https://careers.example-freight.com/jobs/2712345/operations-manager' });
    assert.deepEqual([named.review.site.id, named.review.url], ['amazon', 'https://careers.example-freight.com/jobs/2712345/operations-manager'], 'a named host is never moved to Amazon’s own');
    process.env.CAREER_APPLY_SITE_HOSTS = JSON.stringify({ jobvite: ['careers.example-freight.com'] });
    const refused = h.person('dana-own-jobvite', { url: 'https://careers.example-freight.com/job/7' });
    assert.equal((await h.call('GET', '/apply-review/7', null, refused.sub)).code, 503);
  } finally { if (previous === undefined) delete process.env.CAREER_APPLY_SITE_HOSTS; else process.env.CAREER_APPLY_SITE_HOSTS = previous; }
});

test('every profile keeps the closed shape, never presses a submit word, signs no line its site does not show and maps State only to the state', () => {
  const submit = /submit|send application|complete application|finish/i;
  // BrassRing's Acknowledgment page (BAE Systems, 2026-11-27) is the one signature line a profile here names.
  const lines = { brassring: { page: 'questions', name: ['Full Legal Name'], date: ['Date'] } };
  for (const file of fs.readdirSync(PROFILES).filter((name) => name.endsWith('.json'))) {
    const { mail, autofillDocument, skills, ...profile } = rules(file.replace(/\.json$/, ''));
    // No decline wordings (1.80.7): the kernel chose one for every self-identification question the person had not answered.
    assert.deepEqual(Object.keys(profile).sort(), ['document', 'equivalents', 'fields', 'groups', 'id', 'press', 'signature', 'steps', 'upload', 'version']);
    assert.ok(autofillDocument === undefined || ['rtf', 'docx', 'pdf'].includes(autofillDocument), `${file}: autofillDocument must be rtf, docx, or pdf`);
    assert.ok(skills === undefined || (skills.page && skills.heading && Array.isArray(skills.label) && skills.label.length > 0 && Number.isSafeInteger(skills.max)), `${file}: skills rule shape`);
    assert.ok(!JSON.stringify(siteRules(profile.id)).match(/prefer not to|wish to (answer|self-identify)|decline to self-identify|not to disclose/i), `${file}: the rules the kernel reads name no decline wording`);
    assert.ok(mail === undefined || (Array.isArray(mail) && mail.length <= 10 && mail.every((host) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host))), `${file}: its sending domains are plain host names`);
    for (const [kind, words] of Object.entries(profile.press)) assert.ok(words.every((w) => !submit.test(w)), `${file} ${kind}`);
    assert.ok(profile.fields.every((rule) => rule.match.label.length + rule.match.auto.length > 0), file);
    const states = profile.fields.filter((rule) => rule.match.label.some((label) => /^state$/i.test(label.trim())));
    assert.ok(states.every((rule) => rule.slot === 'address.state'), `${file}: a field labelled State takes only the state`);
    if (['workday', 'greenhouse', 'lever', 'ashby'].includes(profile.id)) continue;
    assert.deepEqual([profile.steps, profile.groups], [{}, []], `${file}: no page kinds or entry groups guessed`);
    assert.deepEqual(profile.signature, lines[profile.id] || { page: 'questions', name: [], date: [] }, `${file}: no signature line is signed but the one its site shows`);
    assert.ok(!profile.fields.some((rule) => rule.match.label.some((label) => /^(name|full name|signature|date)$/i.test(label.trim()))), `${file}: no bare Name, Full Name, Signature or Date, which can be a signature line`);
    assert.deepEqual(profile.equivalents.Florida, ['Florida', 'FL'], `${file}: a state list of abbreviations takes his state`);
  }
});

test('every site’s rules name only slots the kernel takes', () => {
  // The kernel's slot_key_ok (apply_input.rs): 1 to 64 letters, digits, dot, underscore or hyphen, a letter first, and
  // never a role or a school directly. A rule outside it makes the kernel refuse every packet for that site.
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'lib', 'apply-profiles');
  for (const file of fs.readdirSync(dir).filter((name) => name.endsWith('.json'))) {
    const rules = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    for (const rule of rules.fields || []) {
      assert.match(rule.slot, /^[A-Za-z][A-Za-z0-9._-]{0,63}$/, `${file}: ${rule.slot}`);
      assert.doesNotMatch(rule.slot, /^(role|education)\./, `${file}: ${rule.slot} names a role or school directly`);
    }
  }
});

test('Greenhouse’s sending domain rides with the approved senders, and the rules the kernel reads hold no mail list', async () => {
  assert.deepEqual(rules('greenhouse').mail, ['greenhouse-mail.io'], 'the domain its security-code message comes from (no-reply@us.greenhouse-mail.io)');
  const { review, input } = await approve('dana-greenhouse-mail', { url: 'https://job-boards.greenhouse.io/chainguard/jobs/4723566006' });
  assert.equal(review.site.id, 'greenhouse');
  assert.deepEqual(input.task.assist.mailCodes, { route: '/api/career-hunter/apply-code', senders: ['greenhouse.io', 'greenhouse-mail.io'] });
  assert.equal('mail' in input.task.rules, false, 'the kernel’s rules are closed: the sending domains travel only as senders');
  const { mail: _mail, ...own } = rules('greenhouse');
  assert.deepEqual(input.task.rules, own);
  assert.deepEqual(rules('workday').mail, ['myworkday.com']);
  const wd = await approve('dana-workday-mail', { url: 'https://allstate.wd5.myworkdayjobs.com/en-US/allstate_careers/job/Remote/SWE_R37166' });
  assert.deepEqual(wd.input.task.assist.mailCodes, { route: '/api/career-hunter/apply-code', senders: ['myworkdayjobs.com', 'myworkday.com'] });
  assert.equal('mail' in wd.input.task.rules, false);
  const tl = await approve('dana-taleo-mail', { url: 'https://ehg.taleo.net/careersection/10000/jobapply.ftl?job=2388914' });
  assert.deepEqual(tl.input.task.assist.mailCodes, { route: '/api/career-hunter/apply-code', senders: ['taleo.net'] });
  assert.equal('mail' in tl.input.task.rules, false);
});

test('a SuccessFactors career site on the employer’s own address is filled in SuccessFactors’ rules and may follow its Apply there', async () => {
  const url = 'https://careers.example-defense.com/job/Fort-Walton-Beach-Program-Manager-FL-32548/1449073000/';
  const { review, input } = await approve('dana-sf-own-address', { url, company: { atsType: 'successfactors', atsToken: 'careers.example-defense.com' } });
  assert.deepEqual(review.site, { id: 'successfactors', name: 'SAP SuccessFactors', embeddedOn: 'careers.example-defense.com' });
  assert.deepEqual([input.origin, input.task.url], ['https://careers.example-defense.com', url], 'the run opens the posting itself');
  assert.equal(input.task.follow, 'successfactors', 'the kernel may let the run follow Apply to SuccessFactors’ own site');
  const { mail, ...expectedRules } = rules('successfactors');
  assert.deepEqual(input.task.rules, expectedRules, 'SuccessFactors’ rules, without its mail list');
  assert.deepEqual(mail, ['successfactors.com', 'successfactors.eu', 'sapsf.com'], 'a code SuccessFactors emails may come from its own domains');
  const own = await approve('dana-sf-own-host', { url: 'https://career8.successfactors.com/career?career_ns=job_listing&company=ExampleCo&career_job_req_id=1234' });
  assert.equal(own.input.task.follow, undefined, 'already on SuccessFactors’ own site: nothing to follow');
  const generic = await approve('dana-sf-generic', { url: 'https://jobs.example.com/apply/8' });
  assert.equal(generic.input.task.follow, undefined, 'a generic site never follows');
});

test('a Jibe careers site is filled in iCIMS’s rules from its posting and may follow its Apply to iCIMS; a preferred first name is his first name', async () => {
  const url = 'https://careers.example-govtech.com/jobs/12359';
  const { review, input } = await approve('dana-jibe-icims', { url, company: { atsType: 'jibe', atsToken: 'careers.example-govtech.com' } });
  assert.deepEqual(review.site, { id: 'icims', name: 'iCIMS', embeddedOn: 'careers.example-govtech.com' });
  assert.deepEqual([input.origin, input.task.url, input.task.follow], ['https://careers.example-govtech.com', url, 'icims']);
  for (const id of ['greenhouse', 'ashby', 'generic']) {
    const fields = rules(id).fields;
    const slotOf = (label) => fields.find((field) => field.match.label.includes(label))?.slot;
    assert.equal(slotOf('Preferred First Name'), 'name.first', `${id}: Preferred First Name`);
    assert.equal(slotOf('Preferred Last Name'), 'name.last', `${id}: Preferred Last Name`);
  }
});

test('an Eightfold job page on the employer’s own address opens Eightfold’s own form on that host', async () => {
  const url = 'https://searchcareers.example-defense.com/careers/job/1443154568454';
  const { review, input } = await approve('dana-eightfold-own-address', { url, company: { atsType: 'web', atsToken: 'https://searchcareers.example-defense.com/careers' } });
  assert.deepEqual(review.site, { id: 'eightfold', name: 'Eightfold', embeddedOn: 'searchcareers.example-defense.com' });
  assert.deepEqual([input.origin, input.task.url], ['https://searchcareers.example-defense.com', 'https://searchcareers.example-defense.com/careers/apply?pid=1443154568454']);
  assert.equal(input.task.follow, undefined, 'the form is on the same host: nothing to follow');
});

test('Lever’s consent box labelled only “Submit Application” is its terms box, ticked under the terms switch alone', () => {
  const terms = rules('lever').fields.find((field) => field.slot === 'attest.terms');
  assert.ok(terms.match.label.includes('Submit Application'));
});

test('SuccessFactors’ new-account page takes his email twice, his country and the terms by the rules', () => {
  const fields = rules('successfactors').fields;
  const slotOf = (label) => fields.find((field) => field.match.label.includes(label))?.slot;
  assert.equal(slotOf('Retype Email Address'), 'email');
  assert.equal(slotOf('Country/Region of Residence'), 'address.country');
  assert.equal(slotOf('To the terms and conditions above, "I Agree"'), 'attest.terms');
});

test('a Greenhouse job is approved like a person when the person chose Fast with the window in front; other sites keep Fast', async () => {
  const read = (sub) => h.call('GET', '/saved-answers', null, sub).then((r) => r.body);
  const fastOf = async (name, url) => {
    const person = h.person(name, { url });
    const saved = await h.call('POST', '/saved-answers', { revision: (await read(person.sub)).revision, flags: { input: 'fast', window: 'foreground' } }, person.sub);
    assert.equal(saved.code, 200, JSON.stringify(saved.body));
    const review = await h.call('GET', '/apply-review/7', null, person.sub);
    const approved = await h.call('POST', '/apply-runs', { postingId: 7, packetDigest: review.body.packetDigest, approved: true }, person.sub);
    assert.equal(approved.code, 200, JSON.stringify(approved.body));
    return frozen(person, approved.body.run.id).task.flags.input;
  };
  assert.equal(await fastOf('dana-gh-person-like', 'https://job-boards.greenhouse.io/examplefreight/jobs/4567'), 'person-like');
  assert.equal(await fastOf('dana-ashby-fast', 'https://jobs.ashbyhq.com/examplefreight/0b6f2a6e-5d8a-4c55-9a1e-2f0e1c3d4b5a'), 'fast');
});

test('a code Oracle Recruiting emails may come from Oracle’s own mail domains and their subdomains', () => {
  assert.deepEqual(rules('oracle').mail, ['oraclecloud.com', 'oracle.com']);
});

