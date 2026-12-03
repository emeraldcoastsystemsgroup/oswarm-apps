/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Observe the real Classroom shell with distinct Teacher and Learner templates.
 */
import assert from 'node:assert/strict';
import { lstat, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const [journal, toolchain] = process.argv.slice(2);
assert.equal((await lstat(journal)).mode & 0o077, 0);
const { origin, actors, school } = JSON.parse(await readFile(journal, 'utf8'));
assert.ok(school?.classId && school.name && school.due);
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(!['38788', '38798'].includes(new URL(origin).port));
const { chromium } = createRequire(toolchain)('playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });

async function visit(role) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  context.setDefaultTimeout(10000);
  await context.route('**/*', route => {
    const req = route.request();
    const url = new URL(req.url());
    const writes = ['/api/education/check-reminders'];
    if (role === 'teacher') writes.push('/api/education/assignments-with-events');
    if (url.origin === origin && (req.method() === 'GET' || (req.method() === 'POST' && writes.includes(url.pathname)))) {
      return route.continue();
    }
    return route.abort();
  });
  const signIn = await context.request.post(origin + '/sessions', { data: { token: actors[role] }, maxRedirects: 0 });
  assert.equal(signIn.status(), 201);
  const page = await context.newPage();
  const opened = await page.goto(origin + '/api/ui/experiences/classroom-experience/open', { waitUntil: 'domcontentloaded' });
  assert.equal(opened.status(), 200);
  await page.getByText('Reading classwork…', { exact: true }).waitFor({ state: 'hidden' });
  return page;
}

function read(page, route) {
  return page.evaluate(async path => {
    const response = await fetch(path, { cache: 'no-store' });
    return { status: response.status, body: await response.json() };
  }, route);
}

async function work() {
  const title = 'Synthetic ecology reading notes';
  const teacher = await visit('teacher');
  assert.equal((await read(teacher, '/api/education/me')).body.role, 'teacher');
  await teacher.getByRole('button', { name: 'Add classwork', exact: true }).click();
  const classField = teacher.locator('#classwork-class');
  try {
    await classField.selectOption({ label: school.name });
  } catch (error) {
    const classes = await read(teacher, '/api/education/classes');
    console.error(JSON.stringify({classRead: classes, dialog: await teacher.getByRole('dialog').allTextContents()}));
    throw error;
  }
  await teacher.getByLabel('Title', { exact: true }).fill(title);
  await teacher.locator('#classwork-type').selectOption('reading');
  await teacher.getByLabel('Due date (optional)', { exact: true }).fill(school.due);
  await teacher.getByLabel('Description (optional)', { exact: true }).fill('Write two observations from the synthetic reading.');
  const [posted] = await Promise.all([
    teacher.waitForResponse(response => new URL(response.url()).pathname === '/api/education/assignments-with-events'
      && response.request().method() === 'POST'),
    teacher.getByRole('button', { name: 'Post classwork', exact: true }).click(),
  ]);
  const response = await posted.json();
  assert.equal(posted.status(), 201, JSON.stringify(response));
  assert.ok(response.assignmentId && response.eventId);
  assert.equal(response.dueDate, school.due);
  await teacher.getByRole('heading', { name: title, exact: true }).waitFor();
  const learner = await visit('learner');
  assert.equal((await read(learner, '/api/education/me')).body.role, 'student');
  await learner.getByRole('heading', { name: title, exact: true }).waitFor();
  assert.equal(await learner.getByRole('button', { name: 'Add classwork', exact: true }).count(), 0);
  const assignments = await read(learner, '/api/education/assignments');
  assert.equal(assignments.status, 200);
  assert.ok(assignments.body.assignments.some(row => row.assignment_id === response.assignmentId));
  const calendarPath = '/api/education/calendar?month=' + school.due.slice(0, 7);
  const calendar = await read(learner, calendarPath);
  assert.equal(calendar.status, 200);
  assert.ok(calendar.body.events.some(event => event.event_id === response.eventId));
  const other = await visit('other');
  await other.getByRole('heading', { name: 'No open classwork.', exact: true }).waitFor();
  const otherAssignments = await read(other, '/api/education/assignments');
  assert.equal(otherAssignments.status, 200);
  assert.deepEqual(otherAssignments.body.assignments, []);
  const otherCalendar = await read(other, calendarPath);
  assert.equal(otherCalendar.status, 200);
  assert.ok(!otherCalendar.body.events.some(event => event.event_id === response.eventId));
  return { viewport: [390, 844], posted: posted.status(), due: response.dueDate,
    learnerSawClasswork: true, learnerSawClassCalendarEvent: true,
    unconnectedLearnerSawClasswork: false, unconnectedLearnerSawCalendarEvent: false };
}

try {
  console.log(JSON.stringify(await work()));
} finally {
  await browser.close();
}
