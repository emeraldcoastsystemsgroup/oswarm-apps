import assert from 'node:assert/strict';
import { lstat, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const [journal, toolchain, stage, option] = process.argv.slice(2);
const publishFixture = option === '--publish-fixture';
const stat = await lstat(journal);
assert.ok(stat.isFile() && (stat.mode & 0o077) === 0);
const { origin, actors, kept, generated, oldDraft } = JSON.parse(await readFile(journal, 'utf8'));
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(!['38788', '38798'].includes(new URL(origin).port));
const { chromium } = createRequire(toolchain)('playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });
const root = '/api/social/linkedin-content-queue';
const action = '/connectors/linkedin/actions/create-post';
const exactReceipt = 'urn:li:ugcPost:1234567890123456789';
const brief = { topic: 'Synthetic compost checklist', description: 'Record the two measurements.\nReview the kit before the workshop.  ',
  sourceCitations: ['https://example.invalid/checklist', 'https://example.invalid/kit'] };

async function login(actor, width = 390) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 } });
  ctx.setDefaultTimeout(9000);
  await ctx.route('**/*', route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== origin || url.pathname === '/api/social/post' || url.pathname === action) return route.abort();
    return route.continue();
  });
  assert.equal((await ctx.request.post(origin + '/sessions', { data: { token: actors[actor] }, maxRedirects: 0 })).status(), 201);
  return ctx;
}

async function api(page, path, data) {
  return page.evaluate(async ({ path, data }) => {
    const response = await fetch(path, data === undefined ? {} :
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    return { http: response.status, value: await response.json() };
  }, { path, data });
}

async function panel(ctx) {
  const page = await ctx.newPage();
  assert.equal((await page.goto(origin + '/cockpit/?app=social&screen=linkedin-assistant', { waitUntil: 'domcontentloaded' })).status(), 200);
  const frame = page.frameLocator('iframe[src^="/api/social/linkedin-content-queue/panel"]');
  await frame.getByRole('heading', { name: 'LinkedIn Assistant' }).waitFor();
  return { page, frame };
}

async function seed() {
  const ctx = await login('owner');
  try {
    const { page, frame } = await panel(ctx);
    await frame.getByLabel('Topic').fill(brief.topic);
    await frame.getByLabel('Brief').fill(brief.description);
    await frame.getByLabel('Source links, one per line').fill(brief.sourceCitations.join('\n'));
    const posted = page.waitForResponse(r => new URL(r.url()).pathname === root && r.request().method() === 'POST');
    await frame.getByRole('button', { name: 'Queue request' }).click();
    const response = await posted;
    const result = await response.json();
    assert.equal(response.status(), 202, JSON.stringify(result));
    assert.deepEqual(result.request.brief.sourceCitations, brief.sourceCitations);
    assert.equal(result.request.brief.description, brief.description);
    await frame.getByRole('listitem').filter({ hasText: brief.sourceCitations[0] }).waitFor();
    const prior = await api(page, '/api/social/content/drafts');
    assert.equal(prior.http, 200);
    assert.ok(prior.value.drafts.some(d => d.draft_id === oldDraft.id && d.draft === oldDraft.text));
    const parallelBrief = { ...brief, topic: 'Concurrent request fixture' };
    const parallel = await Promise.all([api(page, root, parallelBrief), api(page, root, parallelBrief)]);
    assert.equal(parallel.filter(entry => entry.http === 202).length, 1, JSON.stringify(parallel));
    const first = parallel.find(entry => entry.http === 202).value.request.ticketId;
    const retry = await api(page, root, parallelBrief);
    assert.equal(retry.http, 200);
    assert.equal(retry.value.request.ticketId, first);
    return { id: result.request.id, ticket: result.request.ticketId, oldDraftVisible: true, concurrentRetrySharedTicket: true };
  } finally {
    await ctx.close();
  }
}

async function waitGenerated(page, path) {
  const until = Date.now() + 65000;
  while (Date.now() < until) {
    const output = await api(page, path + '/result');
    assert.equal(output.http, 200, JSON.stringify(output));
    if (output.value.result) return output.value.result;
    assert.ok(!['failed', 'cancelled'].includes(output.value.ticketStatus), JSON.stringify(output));
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error('The canonical draft did not complete.');
}

async function boundaries(ownedDraft) {
  const other = await login('other', 1440);
  const outside = await login('outside');
  try {
    const { page, frame } = await panel(other);
    await frame.getByText('No requests yet.', { exact: true }).waitFor();
    const query = root + '/requests/' + kept.id;
    const hidden = await api(page, query);
    assert.equal(hidden.http, 404);
    assert.equal((await api(page, query + '/approve', { draftId: ownedDraft.id, sha256: ownedDraft.sha256 })).http, 404);
    if (publishFixture) {
      assert.equal((await api(page, query + '/publish-review', { draftId: ownedDraft.id, sha256: ownedDraft.sha256 })).http, 404);
    }
    const drafts = await api(page, '/api/social/content/drafts');
    assert.equal(drafts.http, 200);
    assert.equal(drafts.value.drafts.length, 0);
    const refused = await outside.request.get(origin + root, { maxRedirects: 0 });
    assert.ok([401, 403, 404].includes(refused.status()), String(refused.status()));
    return { otherMemberEmpty: true, otherMemberRequestHttp: hidden.http, outsiderHttp: refused.status() };
  } finally {
    await outside.close();
    await other.close();
  }
}

async function review() {
  const ctx = await login('owner', 1440);
  try {
    const { page, frame } = await panel(ctx);
    const resource = root + '/requests/' + kept.id;
    await frame.getByRole('button', { name: brief.topic, exact: true }).click();
    await frame.getByText(brief.sourceCitations[1], { exact: true }).waitFor();
    const reloaded = await api(page, resource);
    assert.equal(reloaded.http, 200);
    assert.equal(reloaded.value.ticketId, kept.ticket);
    assert.equal(reloaded.value.brief.description, brief.description);
    assert.deepEqual(reloaded.value.brief.sourceCitations, brief.sourceCitations);
    const repeat = await api(page, root, brief);
    assert.equal(repeat.http, 200);
    assert.equal(repeat.value.request.ticketId, kept.ticket);
    assert.equal((await api(page, resource + '/start', {})).http, 428);
    const started = page.waitForResponse(response => new URL(response.url()).pathname === resource + '/start' &&
      response.request().method() === 'POST');
    await frame.getByRole('button', { name: 'Generate draft', exact: true }).click();
    const startResponse = await started;
    assert.equal(startResponse.status(), 202, await startResponse.text());
    const accepted = await waitGenerated(page, resource);
    assert.equal(accepted.text.trim(), generated);
    await frame.getByRole('button', { name: 'Refresh status', exact: true }).click();
    const editor = frame.getByRole('textbox', { name: 'Draft', exact: true });
    await editor.waitFor();
    await frame.getByRole('button', { name: 'Save draft', exact: true }).click();
    await frame.getByText('Draft saved.', { exact: true }).waitFor();
    const first = (await api(page, resource)).value.draft;
    const finalText = first.text.trim() + '\nBring notes to the workshop.';
    await editor.fill(finalText);
    await frame.getByRole('button', { name: 'Save draft', exact: true }).click();
    await frame.getByText('Draft saved.', { exact: true }).waitFor();
    const final = (await api(page, resource)).value.draft;
    assert.notEqual(final.id, first.id);
    assert.equal(final.text, finalText);
    assert.equal((await api(page, resource + '/approve', { draftId: first.id, sha256: first.sha256 })).http, 409);
    if (publishFixture) {
      const pending = await api(page, resource + '/publish-review', { draftId: final.id, sha256: final.sha256 });
      assert.equal(pending.http, 409);
    }
    await frame.getByRole('button', { name: 'Approve saved draft', exact: true }).click();
    await frame.getByText('Saved draft approved.', { exact: true }).first().waitFor();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await frame.getByRole('button', { name: brief.topic, exact: true }).click();
    await frame.getByText('Saved draft approved.', { exact: true }).first().waitFor();
    assert.equal(await editor.inputValue(), finalText);
    return { ticketPersisted: true, matchingRetry: true, sources: brief.sourceCitations,
      reviewPersisted: true, staleApprovalHttp: 409, reviewedText: finalText, access: await boundaries(final) };
  } finally {
    await ctx.close();
  }
}

async function verifyPublication(ctx, page, frame, draft) {
  const sent = [];
  let confirmations = 0;
  page.on('request', request => { if (new URL(request.url()).pathname === '/confirmations') confirmations++; });
  await ctx.route('**/connectors', route => route.fulfill({ json: {
    connectors: [{ id: 'linkedin', operations: [{ intent: 'create-post', writes: true }] }],
    httpServices: [{ connector: 'linkedin', configured: true, capabilityLinked: true }],
    connections: [{ connector: 'linkedin', account: 'synthetic-member', status: 'connected', shared: false }],
  } }));
  await ctx.route(/\/connectors\/linkedin\/actions\/create-post\?/, route => {
    const request = route.request();
    assert.equal(new URL(request.url()).origin, origin);
    assert.equal(new URL(request.url()).searchParams.get('account'), 'synthetic-member');
    assert.ok(request.headers()['x-oshal-confirm']);
    assert.deepEqual(request.postDataJSON(), { requestId: draft.id, text: draft.text });
    sent.push(request.postDataJSON());
    return route.fulfill({ json: { status: 201, transport: 'native_connector_http', operation: 'create-post',
      data: { postId: exactReceipt } } });
  });
  await frame.getByRole('button', { name: 'Refresh status', exact: true }).click();
  const launch = frame.getByRole('button', { name: 'Review public post', exact: true });
  const dialog = frame.getByRole('dialog', { name: 'Publish this public post?', exact: true });
  await launch.click();
  assert.equal(await dialog.locator('#publish-preview').textContent(), draft.text);
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  assert.equal(confirmations, 0);
  assert.equal(sent.length, 0);
  await launch.click();
  await dialog.getByRole('button', { name: 'Confirm public post', exact: true }).click();
  await frame.getByText('Published to LinkedIn · ' + exactReceipt, { exact: true }).waitFor();
  assert.equal(confirmations, 1);
  assert.equal(sent.length, 1);
  assert.ok(await launch.isDisabled());
  return { exactReceipt, confirmationRequests: confirmations, approvedShares: sent.length };
}

async function reopen() {
  const ctx = await login('owner');
  try {
    const { page, frame } = await panel(ctx);
    await frame.getByRole('button', { name: brief.topic, exact: true }).click();
    await frame.getByText('Saved draft approved.', { exact: true }).first().waitFor();
    assert.equal(await frame.getByRole('textbox', { name: 'Draft', exact: true }).inputValue(), kept.reviewedText);
    const read = await api(page, root + '/requests/' + kept.id);
    assert.equal(read.http, 200);
    assert.deepEqual(read.value.brief.sourceCitations, brief.sourceCitations);
    assert.equal(read.value.ticketId, kept.ticket);
    assert.ok(read.value.approvedAt);
    const result = { exactApprovedDraftAfterRestart: true };
    if (publishFixture) result.publication = await verifyPublication(ctx, page, frame, read.value.draft);
    return result;
  } finally {
    await ctx.close();
  }
}

try {
  assert.ok(['seed', 'review', 'reopen'].includes(stage));
  const result = await { seed, review, reopen }[stage]();
  console.log(JSON.stringify(result));
} finally {
  await browser.close();
}
