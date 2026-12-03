/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Replay a private synthetic Streams post through review, approval, and schedule.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Follow the Cockpit Approvals link to the exact post and verify another account is refused.
 */
import assert from 'node:assert/strict';
import { lstat, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const [file, toolchain] = process.argv.slice(2);
assert.equal((await lstat(file)).mode & 0o077, 0);
const { origin, actors, requireFixed = true } = JSON.parse(await readFile(file, 'utf8'));
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(!['38788', '38798'].includes(new URL(origin).port));
const { chromium } = createRequire(toolchain)('playwright');
const browser = await chromium.launch();
const base = '/api/switchboard/streams';
const title = 'Synthetic Streams editorial review';
const original = 'Initial synthetic draft for the editorial workflow.';
const reviewed = 'Updated synthetic copy for review, before pressing Save.';
const approved = 'Final synthetic copy for approval, before pressing Save.';
const note = 'Add the corrected detail for the test reader.';
const variant = 'Final synthetic X variant for the planned post.';
const writes = [];
let refused = false;
let externalPublishRequests = 0;

async function open(person) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'UTC' });
  context.setDefaultTimeout(12000);
  await context.route('**/*', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    if (req.method() === 'GET') return route.continue();
    if (url.pathname.endsWith('/publish')) externalPublishRequests++;
    const accepted = person === 'editor' && (
      (req.method() === 'PATCH' && new RegExp('^' + base + '/posts/[^/]+$').test(url.pathname)) ||
      (req.method() === 'POST' && (url.pathname === base + '/posts' ||
        new RegExp('^' + base + '/posts/[^/]+/(transition|schedule)$').test(url.pathname))));
    if (!accepted) return route.abort();
    const body = req.postDataJSON();
    if (body.action) writes.push(body.action);
    else if (req.method() === 'PATCH') writes.push('patch');
    else writes.push(url.pathname.endsWith('/schedule') ? 'schedule' : 'create');
    if (requireFixed && !refused && req.method() === 'PATCH') {
      refused = true;
      return route.fulfill({ status: 503, json: { error: 'Synthetic save unavailable. Try again.' } });
    }
    return route.continue();
  });
  const login = await context.request.post(origin + '/sessions', { data: { token: actors[person] }, maxRedirects: 0 });
  assert.equal(login.status(), 201);
  const page = await context.newPage();
  page.on('pageerror', error => console.error(error.message));
  const response = await page.goto(origin + base, { waitUntil: 'domcontentloaded' });
  assert.equal(response.status(), 200, (await response.text()).slice(0, 350));
  await page.getByRole('heading', { name: 'Streams', exact: true }).waitFor();
  const list = await read(page, '/posts?state=draft');
  assert.equal(list.status, 200, JSON.stringify(list.body));
  assert.deepEqual(list.body.posts, []);
  await page.getByRole('heading', { name: 'Nothing in Drafts', exact: true }).waitFor().catch(async error => {
    console.error((await page.locator('body').innerText()).slice(0, 650));
    throw error;
  });
  return { context, page };
}

async function mutation(page, control, method, path) {
  const [response] = await Promise.all([
    page.waitForResponse(res => new URL(res.url()).pathname === base + path && res.request().method() === method),
    control.click(),
  ]);
  assert.ok(response.ok(), JSON.stringify({ status: response.status(), body: await response.json() }));
  return response.json();
}

async function read(page, path) {
  return page.evaluate(async endpoint => {
    const response = await fetch(endpoint, { credentials: 'same-origin', cache: 'no-store' });
    return { status: response.status, body: await response.json() };
  }, base + path);
}

async function create(page) {
  await page.getByRole('button', { name: 'New post', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'New post' });
  await dialog.getByRole('textbox', { name: /Title/ }).fill(title);
  await dialog.getByRole('textbox', { name: 'Master body' }).fill(original);
  const [created, loaded] = await Promise.all([
    mutation(page, dialog.getByRole('button', { name: 'Create draft' }), 'POST', '/posts'),
    page.waitForResponse(res => new URL(res.url()).pathname.startsWith(base + '/posts/') && res.request().method() === 'GET'),
  ]);
  assert.equal(created.post.state, 'draft');
  assert.equal((await loaded.json()).post.postId, created.post.postId);
  await page.getByRole('heading', { name: title, exact: true }).waitFor();
  return '/posts/' + created.post.postId;
}

async function review(page, path) {
  const editor = page.locator('#editor');
  const submit = editor.getByRole('button', { name: 'Submit for review', exact: true });
  const body = editor.getByRole('textbox', { name: 'Master body' });
  await body.fill(reviewed);
  if (requireFixed) {
    const [attempt] = await Promise.all([
      page.waitForResponse(res => {
        const route = new URL(res.url()).pathname;
        return (route === base + path && res.request().method() === 'PATCH') || route === base + path + '/transition';
      }),
      submit.click(),
    ]);
    assert.equal(attempt.request().method(), 'PATCH', 'submit must save the edited copy before attempting a transition');
    assert.equal(attempt.status(), 503);
    await editor.getByRole('alert').getByText('Synthetic save unavailable. Try again.', { exact: true }).waitFor();
    assert.equal(await body.inputValue(), reviewed);
    assert.deepEqual(writes, ['create', 'patch']);
    const after = await read(page, path);
    assert.equal(after.body.post.state, 'draft');
    assert.equal(after.body.post.body, original);
  }
  const submitted = await mutation(page, submit, 'POST', path + '/transition');
  assert.equal(submitted.post.state, 'in_review');
  assert.equal(submitted.post.body, requireFixed ? reviewed : original);
  const projection = await read(page, '/posts?state=in_review');
  assert.equal(projection.status, 200);
  assert.equal(projection.body.approvals.length, 1);
  assert.match(projection.body.approvals[0].summary, new RegExp(requireFixed ? 'Updated synthetic' : 'Initial synthetic'));
  await editor.getByRole('button', { name: 'Request changes', exact: true }).click();
  await page.locator('#noteInput').fill(note);
  const requested = await mutation(page, page.locator('#noteGo'), 'POST', path + '/transition');
  assert.equal(requested.post.state, 'draft');
  assert.equal(requested.post.note, note);
  await submit.waitFor();
  const clean = await mutation(page, submit, 'POST', path + '/transition');
  assert.equal(clean.post.state, 'in_review');
  return submitted.post.body;
}

async function openApproval(context, path, expectedText) {
  const queue = await context.newPage();
  try {
    await queue.goto(origin + '/cockpit/?screen=approvals', { waitUntil: 'domcontentloaded' });
    const pending = queue.getByRole('region', { name: 'Pending approvals' });
    await pending.getByText(expectedText).waitFor();
    const link = pending.getByRole('link', { name: 'Open in Switchboard', exact: true });
    const href = new URL(await link.getAttribute('href'), origin);
    assert.equal(href.origin, origin);
    assert.equal(href.pathname, base, 'the approval must link to the Streams editor');
    assert.equal(href.searchParams.get('postId'), path.split('/').at(-1), 'the approval must name the selected post');
    const popup = queue.waitForEvent('popup', { timeout: 1300 }).catch(() => null);
    await link.click();
    const destination = (await popup) || queue;
    try {
      const editor = destination.locator('#editor');
      await editor.getByRole('heading', { name: title, exact: true }).waitFor();
      assert.equal(await editor.getByRole('textbox', { name: 'Master body' }).inputValue(), expectedText);
      assert.ok(await editor.getByRole('button', { name: 'Approve', exact: true }).isVisible());
    } finally {
      if (destination !== queue) await destination.close();
    }
    return href.href;
  } finally {
    await queue.close();
  }
}

async function refusesOtherApproval(page, href, path) {
  const [detail] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === base + path),
    page.goto(href, { waitUntil: 'domcontentloaded' }),
  ]);
  assert.equal(detail.status(), 404);
  await page.getByText("Couldn't open the post — post not found", { exact: true }).waitFor();
  assert.equal(await page.locator('#editor').getByRole('heading', { name: title, exact: true }).count(), 0);
}

async function approve(page, path) {
  const editor = page.locator('#editor');
  await editor.getByRole('textbox', { name: 'Master body' }).fill(approved);
  await editor.getByRole('textbox', { name: 'X variant', exact: true }).fill(variant);
  const accepted = await mutation(page, editor.getByRole('button', { name: 'Approve', exact: true }), 'POST', path + '/transition');
  assert.equal(accepted.post.state, 'approved');
  assert.equal(accepted.post.body, requireFixed ? approved : original);
  if (requireFixed) assert.equal(accepted.post.variants.find(row => row.platform === 'x').body, variant);
  return accepted.post.body;
}

async function schedule(page, path, expectedText) {
  const editor = page.locator('#editor');
  await editor.getByRole('button', { name: 'Schedule', exact: true }).click();
  const later = new Date(Date.now() + 48 * 3600000).toISOString().slice(0, 16);
  await editor.getByLabel('Schedule date and time').fill(later);
  const scheduled = await mutation(page, page.locator('#schedGo'), 'POST', path + '/schedule');
  assert.equal(scheduled.post.state, 'scheduled');
  assert.equal(new Date(scheduled.post.scheduledAt).toISOString(), later + ':00.000Z');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('navigation', { name: 'Post states' }).getByRole('button', { name: /^Scheduled/ }).click();
  await page.getByRole('region', { name: 'Posts' }).getByText(title, { exact: true }).click();
  await editor.getByRole('heading', { name: title, exact: true }).waitFor();
  assert.equal(await editor.getByRole('textbox', { name: 'Master body' }).inputValue(), expectedText);
  const saved = await read(page, path);
  assert.equal(saved.status, 200);
  assert.equal(saved.body.post.scheduledAt, scheduled.post.scheduledAt);
  if (requireFixed) {
    assert.equal(saved.body.post.variants.find(row => row.platform === 'x').body, variant);
    assert.equal(saved.body.revisions.length, 2);
  }
  const reset = await mutation(page, editor.getByRole('button', { name: 'Unschedule', exact: true }), 'POST', path + '/transition');
  assert.equal(reset.post.state, 'approved');
  assert.equal(reset.post.scheduledAt, null);
  return { preservedAfterReload: true, unscheduledToApproved: true };
}

try {
  const owner = await open('editor');
  const path = await create(owner.page);
  const reviewedText = await review(owner.page, path);
  const approvalHref = await openApproval(owner.context, path, reviewedText);
  const approvedText = await approve(owner.page, path);
  const scheduling = await schedule(owner.page, path, approvedText);
  const other = await open('other');
  await refusesOtherApproval(other.page, approvalHref, path);
  assert.equal(externalPublishRequests, 0);
  if (requireFixed) assert.deepEqual(writes,
    ['create', 'patch', 'patch', 'submit', 'request_changes', 'submit', 'patch', 'approve', 'schedule', 'unschedule']);
  console.log(JSON.stringify({ savedEditsReachedReview: reviewedText === reviewed, savedEditsReachedApproval: approvedText === approved,
    saveRefusalPreservedDraft: refused, requestChangesNoteRetained: true, ...scheduling, approvalOpenedExactPost: true, separatePersonCannotRead: true,
    externalPublishRequests, writes }));
} finally {
  await browser.close();
}
