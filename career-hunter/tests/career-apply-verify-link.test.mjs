/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 4 | maintainer@emeraldcoastsystemsgroup.com | 1.82.3: test post-send MFA `sentAfterMs` timestamp guard (2s clock-skew tolerance, stale MFA rejection), `excludeMessageIds` filtering, `messageId` + `atMs` response fields, and Oracle Taleo punctuation symbol access codes (`34r?Jq5d6x`, `=$#6UF98e0`, `fPSKe1Fv+Y`, `$ck9yqo8uE`) with zero secret logging.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | 1.82.2: test Gmail Spam inclusion (`includeSpamTrash=true` + `-in:trash`), corporate-wrapper -> Taleo redirected `targetUrl` resolution + `resolvedFormUrl` persistence, temporary username/code extraction, and generated access-code extraction without logging secrets.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | 1.82.1: test pre-login vendor magic sign-in / open-application links (`kind: 'open_application'`, `openInBrowser: true`, zero server-side GET token consumption, footer Unsubscribe/Privacy exclusion) across Eightfold/SmartRecruiters/custom career origins alongside Workday account verification.
 * 1 | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: verify POST /apply-verify-link and lib/career-apply-verify-link.js extract Workday "Verify your account" links strictly isolated by approved sender domain (myworkday.com / myworkdayjobs.com) and exact employer tenant origin, attempt bounded *.myworkdayjobs.com GET pre-activation, refuse cross-tenant links and unauthenticated/mailCodes-off requests, and log zero URLs or tokens.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { applyHarness } from './helpers/career-apply-fixture.mjs';

const require = createRequire(import.meta.url);
const verifyLink = require('../lib/career-apply-verify-link');
const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me/';

let h;
before(async () => { h = await applyHarness(); });
after(async () => { await h?.stop(); });

const b64 = (text) => Buffer.from(text).toString('base64url');
function htmlMessage(id, at, from, subject, html) {
  return {
    id,
    threadId: 't' + id,
    internalDate: String(at),
    payload: {
      mimeType: 'multipart/alternative',
      headers: [{ name: 'From', value: from }, { name: 'Subject', value: subject }],
      parts: [{ mimeType: 'text/html', body: { data: b64(html) } }],
    },
  };
}

function fakeFetch(address, messages, onActivate) {
  const requests = [];
  const fetcher = async (url, init = {}) => {
    requests.push({ method: init.method || 'GET', url: String(url) });
    if (String(url).startsWith(GMAIL)) {
      const path = String(url).slice(GMAIL.length);
      const json = (v) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } });
      if (path === 'profile') return json({ emailAddress: address });
      if (path.startsWith('messages?')) {
        const asked = new URLSearchParams(path.slice(9)), q = asked.get('q');
        const after = Number(/after:(\d+)/.exec(q)[1]), words = /from:\(([^)]*)\)/.exec(q)[1].split(' OR ');
        const found = messages
          .filter((m) => Number(m.internalDate) / 1000 >= after && words.some((w) => m.payload.headers[0].value.toLowerCase().includes(w)))
          .sort((a, b) => Number(b.internalDate) - Number(a.internalDate))
          .slice(0, Number(asked.get('maxResults')));
        return json({ messages: found.map((m) => ({ id: m.id, threadId: m.threadId })) });
      }
      const one = /^messages\/([^?]+)\?format=full$/.exec(path);
      const held = one && messages.find((m) => m.id === decodeURIComponent(one[1]));
      return held ? json(held) : new Response('{}', { status: 404 });
    }
    if (onActivate) return onActivate(String(url), init);
    return new Response('', { status: 200 });
  };
  return { fetcher, requests };
}

test('extracts exact-origin Workday account verification link from myworkday.com, ignores other Workday tenants, pre-activates via GET, and logs no token', async () => {
  const sub = 'dana-workday-verify';
  const person = h.person(sub, { url: 'https://allstate.wd5.myworkdayjobs.com/en-US/allstate_careers/job/USA---IL-Remote/SWE_R37166' });
  const now = Date.now();
  const verifyUrl = 'https://allstate.wd5.myworkdayjobs.com/en-US/allstate_careers/activate/secret-token-abc123?lang=en-US';
  const otherTenantUrl = 'https://zillow.wd5.myworkdayjobs.com/en-US/Zillow_Group_External/activate/zillow-secret-999';
  const messages = [
    htmlMessage('m-zillow', now - 10_000, 'Workday <zillow@myworkday.com>', 'Verify your account',
      `<p>Welcome to Zillow! Click below to verify your account:</p><p><a href="${otherTenantUrl}">Verify your account</a></p>`),
    htmlMessage('m-allstate', now - 20_000, 'Allstate Workday <allstate@myworkday.com>', 'Verify your account',
      `<p>Thank you for creating an account. Please click below to verify your email address:</p><p><a href="${verifyUrl.replace('&', '&amp;')}">Verify your account</a></p><p><a href="https://allstate.wd5.myworkdayjobs.com/en-US/allstate_careers/job/USA---IL-Remote/SWE_R37166">View job</a></p>`),
  ];
  const activated = [];
  const box = fakeFetch('dana@example.test', messages, (u) => { activated.push(u); return new Response('', { status: 200 }); });
  const logs = [];
  const deps = { posting: () => ({ id: 7, url: 'https://allstate.wd5.myworkdayjobs.com/en-US/allstate_careers/job/USA---IL-Remote/SWE_R37166', company: 'Allstate' }) };
  const out = await verifyLink.lookup(sub, person.dir, { postingId: 7 }, deps, { now, fetcher: box.fetcher, log: (n) => logs.push(n) });
  assert.equal(out.status, 'found');
  assert.equal(out.url, verifyUrl, 'picks Allstate link and passes over newer Zillow tenant link');
  assert.equal(out.origin, 'https://allstate.wd5.myworkdayjobs.com');
  assert.equal(out.activatedHttpStatus, 200);
  assert.deepEqual(activated, [verifyUrl]);
  assert.equal(JSON.stringify(logs).includes('secret-token-abc123'), false, 'secret token is never logged');
});

test('POST /api/career-hunter/apply-verify-link enforces signed-in owner auth, mailCodes switch, and closed body schema', async () => {
  const sub = 'dana-verify-route';
  h.person(sub, { url: 'https://zillow.wd5.myworkdayjobs.com/en-US/Zillow_Group_External/job/Remote-USA/TPM_P751886-1' });
  const now = Date.now();
  const zillowUrl = 'https://zillow.wd5.myworkdayjobs.com/en-US/Zillow_Group_External/activate/tok-zillow-777';
  const box = fakeFetch('dana@example.test', [
    htmlMessage('m-z', now - 5000, 'Workday <donotreply@myworkday.com>', 'Verify Your Account',
      `<p>Please verify your candidate account:</p><a href="${zillowUrl}">Verify Account</a>`),
  ]);
  const real = globalThis.fetch;
  globalThis.fetch = (url, init) => (String(url).startsWith('http://127.0.0.1') ? real(url, init) : box.fetcher(url, init));
  try {
    const unauth = await real(h.origin + '/api/career-hunter/apply-verify-link', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ postingId: 7 }),
    });
    assert.equal(unauth.status, 401);

    const bad = await h.call('POST', '/apply-verify-link', { postingId: 7, extra: true }, sub);
    assert.equal(bad.code, 400);

    const ok = await h.call('POST', '/apply-verify-link', { postingId: 7 }, sub);
    assert.equal(ok.code, 200);
    assert.equal(ok.body.status, 'found');
    assert.equal(ok.body.url, zillowUrl);

    const read = (await h.call('GET', '/saved-answers', null, sub)).body;
    assert.equal((await h.call('POST', '/saved-answers', { revision: read.revision, help: { mailCodes: false } }, sub)).code, 200);
    const off = await h.call('POST', '/apply-verify-link', { postingId: 7 }, sub);
    assert.equal(off.code, 200);
    assert.equal(off.body.status, 'off');
  } finally {
    globalThis.fetch = real;
  }
});

test('extracts pre-login vendor magic application link without burning one-time sign-in token via server-side GET and ignores footer unsubscribe links', async () => {
  const sub = 'dana-magic-link';
  const formUrl = 'https://apply.eightfold.ai/careers/apply?pid=881122&domain=examplecorp.com';
  const person = h.person(sub, { url: 'https://apply.eightfold.ai/careers?pid=881122&domain=examplecorp.com' });
  const now = Date.now();
  const magicUrl = 'https://apply.eightfold.ai/careers/apply?pid=881122&magic_token=one-time-magic-xyz987';
  const messages = [
    htmlMessage('m-ef', now - 8000, 'ExampleCorp Recruiting <no-reply@eightfold.ai>', 'Use this link to sign in and continue your application',
      `<p>Check your email before logging in: click below to open your application for ExampleCorp.</p>`
      + `<p><a href="${magicUrl.replace('&', '&amp;')}">Continue your application</a></p>`
      + `<p><a href="https://apply.eightfold.ai/unsubscribe?token=unsub-1">Unsubscribe</a> · <a href="https://apply.eightfold.ai/privacy">Privacy Policy</a></p>`),
  ];
  const activated = [];
  const box = fakeFetch('dana@example.test', messages, (u) => { activated.push(u); return new Response('', { status: 200 }); });
  const logs = [];
  const deps = { posting: () => ({ id: 7, url: formUrl, company: 'ExampleCorp' }) };
  const out = await verifyLink.lookup(sub, person.dir, { postingId: 7 }, deps, { now, fetcher: box.fetcher, log: (n) => logs.push(n) });
  assert.equal(out.status, 'found');
  assert.equal(out.kind, 'open_application');
  assert.equal(out.openInBrowser, true);
  assert.equal(out.url, magicUrl);
  assert.equal(out.activatedHttpStatus, null, 'never consumes one-time magic sign-in token on server');
  assert.deepEqual(activated, []);
  assert.equal(JSON.stringify(logs).includes('one-time-magic-xyz987'), false, 'magic token is never logged');
});

test('supports redirected Taleo targetUrl with Gmail Spam inclusion, persists resolvedFormUrl on generic wrapper postings, and extracts temp user/code + generated access code without logging secrets', async () => {
  const sub = 'dana-uhg-taleo';
  const wrapperUrl = 'https://careers.examplehealth.com/job/eden-prairie/director-software-engineering-remote/34088/104035819920';
  const taleoUrl = 'https://ehg.taleo.net/careersection/10000/jobapply.ftl?job=2388914';
  const person = h.person(sub, { url: wrapperUrl });
  const now = Date.now();
  const setupLink = 'https://ehg.taleo.net/careersection/iam/accessmanagement/login.jsf?guest_email=enc123&redirectionURI=jobapply';
  const setupMsg = htmlMessage(
    'm-taleo-setup',
    now - 15_000,
    'Talent Acquisition <notify@taleo.net>',
    'Create a User Name and Password',
    `<p>Click below to create a user name and password for your candidate account.</p>`
    + `<p>Temporary User Name: temp_dana_99</p><p>Temporary Password: Tmp#8842!</p>`
    + `<p><a href="${setupLink.replace('&', '&amp;')}">Create a User Name and Password</a></p>`,
  );
  const box = fakeFetch('dana@example.test', [setupMsg]);
  const logs = [];
  const deps = { posting: () => ({ id: 7, url: wrapperUrl, company: 'ExampleHealth Group' }) };
  const out = await verifyLink.lookup(sub, person.dir, { postingId: 7, targetUrl: taleoUrl }, deps, { now, fetcher: box.fetcher, log: (n) => logs.push(n) });
  assert.equal(out.status, 'found');
  assert.equal(out.kind, 'open_application');
  assert.equal(out.openInBrowser, true);
  assert.equal(out.url, setupLink);
  assert.equal(out.origin, 'https://ehg.taleo.net');
  assert.equal(out.tempUsername, 'temp_dana_99');
  assert.equal(out.tempCode, 'Tmp#8842!');
  const listReq = box.requests.find((r) => r.url.includes('messages?'));
  assert.ok(listReq.url.includes('includeSpamTrash=true'), 'searches Gmail Spam');
  assert.ok(decodeURIComponent(listReq.url).includes('-in:trash'), 'excludes Gmail Trash');
  assert.equal(JSON.stringify(logs).includes('Tmp#8842!'), false, 'temp code never logged');
  assert.equal(JSON.stringify(logs).includes('temp_dana_99'), false, 'temp username never logged');

  // Subsequent review packet for job 7 now resolves directly to ehg.taleo.net (`taleo`) via persisted resolvedFormUrl!
  const rev = await h.call('GET', '/apply-review/7', null, sub);
  assert.equal(rev.code, 200);
  assert.equal(rev.body.site.id, 'taleo');
  assert.equal(rev.body.url, taleoUrl);

  // Subsequent login MFA generated access code email from taleo.net (no link) resolves cleanly as access_code.
  const mfaMsg = htmlMessage(
    'm-taleo-mfa',
    now - 2_000,
    'Talent Acquisition <notify@taleo.net>',
    'Your generated access code',
    '<p>Use the generated access code below to finish signing in:</p><p>Generated Access Code: 739204</p>',
  );
  const mfaBox = fakeFetch('dana@example.test', [mfaMsg, setupMsg]);
  const mfaLogs = [];
  const mfaOut = await verifyLink.lookup(sub, person.dir, { postingId: 7 }, deps, { now, fetcher: mfaBox.fetcher, log: (n) => mfaLogs.push(n) });
  assert.equal(mfaOut.status, 'found');
  assert.equal(mfaOut.kind, 'access_code');
  assert.equal(mfaOut.openInBrowser, false);
  assert.equal(mfaOut.accessCode, '739204');
  assert.equal(mfaOut.messageId, 'm-taleo-mfa');
  assert.equal(mfaOut.atMs, now - 2_000);
  assert.equal(JSON.stringify(mfaLogs).includes('739204'), false, 'access code never logged');
});

test('enforces sentAfterMs post-send MFA timestamp floor, skips excludeMessageIds, and extracts Oracle Taleo punctuation symbol access codes without matching prose words or logging secrets', async () => {
  const sub = 'dana-taleo-postsend';
  const taleoUrl = 'https://uhg.taleo.net/careersection/10000/jobapply.ftl?job=2388914';
  const person = h.person(sub, { url: taleoUrl });
  const now = Date.now();
  const sentAfterMs = now - 30_000;
  const deps = { posting: () => ({ id: 7, url: taleoUrl, company: 'UnitedHealth Group' }) };

  // Unit-check all 4 Oracle Taleo punctuation codes + prose/URL rejection
  for (const code of ['34r?Jq5d6x', '=$#6UF98e0', 'fPSKe1Fv+Y', '$ck9yqo8uE']) {
    assert.equal(verifyLink.extractTempCredentials(`Enter your Generated Access Code: ${code} on the login screen.`).accessCode, code, code);
  }
  assert.equal(verifyLink.extractTempCredentials('Access Code: Thank you for your interest in applying.').accessCode, '');
  assert.equal(verifyLink.extractTempCredentials('Access Code: https://uhg.taleo.net/login').accessCode, '');

  const staleMfa = htmlMessage(
    'm-stale-mfa',
    sentAfterMs - 5_000, // 5s before Sign In was clicked (> 2s skew tolerance) -> MUST be rejected!
    'Talent Acquisition <notify@taleo.net>',
    'Your Access Code',
    '<p>Access Code: =$#6UF98e0</p>',
  );
  const logs = [];
  const staleBox = fakeFetch('dana@example.test', [staleMfa]);
  const staleOut = await verifyLink.lookup(sub, person.dir, { postingId: 7, sentAfterMs }, deps, { now, fetcher: staleBox.fetcher, log: (n) => logs.push(n) });
  assert.equal(staleOut.status, 'none', 'stale MFA email sent before sentAfterMs - 2000 is strictly rejected');

  // Fresh post-trigger email arrives (and a superseded post-trigger email can be skipped via excludeMessageIds)
  const supersededMfa = htmlMessage(
    'm-superseded',
    sentAfterMs + 1_000,
    'Talent Acquisition <notify@taleo.net>',
    'Your Access Code',
    '<p>Access Code: 34r?Jq5d6x</p>',
  );
  const freshMfa = htmlMessage(
    'm-fresh-symbol',
    sentAfterMs + 12_000,
    'Talent Acquisition <notify@taleo.net>',
    'Your Access Code',
    '<p>Your one-time access code is $ck9yqo8uE.</p>',
  );
  const bothBox = fakeFetch('dana@example.test', [freshMfa, supersededMfa, staleMfa]);
  const latestOut = await verifyLink.lookup(sub, person.dir, { postingId: 7, sentAfterMs }, deps, { now, fetcher: bothBox.fetcher, log: (n) => logs.push(n) });
  assert.equal(latestOut.status, 'found');
  assert.equal(latestOut.kind, 'access_code');
  assert.equal(latestOut.accessCode, '$ck9yqo8uE');
  assert.equal(latestOut.messageId, 'm-fresh-symbol');
  assert.equal(latestOut.atMs, sentAfterMs + 12_000);

  // Excluding m-fresh-symbol skips it without even reading its full payload and finds m-superseded
  const exclBox = fakeFetch('dana@example.test', [freshMfa, supersededMfa, staleMfa]);
  const exclOut = await verifyLink.lookup(
    sub,
    person.dir,
    { postingId: 7, sentAfterMs, excludeMessageIds: ['m-fresh-symbol'] },
    deps,
    { now, fetcher: exclBox.fetcher, log: (n) => logs.push(n) },
  );
  assert.equal(exclOut.status, 'found');
  assert.equal(exclOut.accessCode, '34r?Jq5d6x');
  assert.equal(exclOut.messageId, 'm-superseded');
  assert.equal(exclBox.requests.some((r) => r.url.includes('m-fresh-symbol')), false, 'excluded message ID is never fetched');

  // Invalid sentAfterMs / excludeMessageIds rejected fail-closed
  const badSent = await verifyLink.lookup(sub, person.dir, { postingId: 7, sentAfterMs: -5 }, deps, { now, fetcher: exclBox.fetcher });
  assert.equal(badSent.status, 'invalid');
  const badExcl = await verifyLink.lookup(sub, person.dir, { postingId: 7, excludeMessageIds: ['bad id with spaces'] }, deps, { now, fetcher: exclBox.fetcher });
  assert.equal(badExcl.status, 'invalid');

  const serializedLogs = JSON.stringify(logs);
  for (const secret of ['=$#6UF98e0', '34r?Jq5d6x', '$ck9yqo8uE']) {
    assert.equal(serializedLogs.includes(secret), false, 'symbol access code never logged');
  }
});
