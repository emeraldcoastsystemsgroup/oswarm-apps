/** CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | 1.82.3: verify standalone Project Addendum (`GET /resume?id=<job>&kind=addendum` for `&as=html`, `&format=docx`, `&format=rtf`, `&format=pdf`, plus `has_addendum` on `GET /jobs/:id`) renders dynamic multi-user engagement schedules with zero internal schema terms (`project_ledger`, raw snake_case job keys) and zero addendum references on the résumé itself.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync, spawnSync } from 'node:child_process';
import { isolateRunnerEnv, loadCompiledModules, sqliteRows } from './helpers/career-route-harness.mjs';

const require = createRequire(import.meta.url);
const toolchain = path.resolve(import.meta.dirname, '../../scripts/toolchain');
const express = require(require.resolve('express', { paths: [toolchain] }));
const Database = require(require.resolve('better-sqlite3', { paths: [toolchain] }));
const docx = require('../lib/career-docx-export');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'career-addendum-route-'));
const hasSoffice = spawnSync('sh', ['-c', 'command -v soffice || command -v libreoffice'], { encoding: 'utf8' }).status === 0;
let restoreEnv, server, origin, modules;

function seedPerson(sub, { withLedger = true } = {}) {
  const paths = modules.store.userPaths(sub);
  const folder = path.join(paths.userDir, 'applications', 'Acme_Health__81');
  fs.mkdirSync(folder, { recursive: true });
  const profile = {
    name: 'Jordan M Sample',
    location: 'Austin, TX',
    email: 'jordan@example.test',
    phone: '555-0192',
    linkedin: 'linkedin.com/in/jordan-sample',
    citizenship: 'U.S. Citizen',
  };
  const roles = [
    {
      id: 'r1',
      title: 'Director of Cloud Engineering',
      org: 'Northstar Enclave',
      start: '2021-03',
      end: null,
      deliverables: ['Directed 45 engineers across multi-cloud Kubernetes enclaves.'],
    },
    {
      id: 'r2',
      title: 'Principal / Senior Technology Consultant',
      org: 'Enterprise Systems Corp',
      start: '2006-05',
      end: '2011-06',
      deliverables: [
        'Covers most engagements in the project_ledger',
        'Delivered 15 enterprise ERP and portal production go-lives across North America.',
      ],
    },
    {
      id: 'r3',
      title: 'Systems Technician',
      org: 'Early Plant Co',
      start: '2000',
      end: '2001',
      exclude_from_resume: true,
      deliverables: ['Maintained legacy servers.'],
    },
  ];
  const projectLedger = withLedger
    ? [
        {
          job: 'enterprise_principal_consultant',
          industry: 'Pharmaceuticals (IN)',
          project: 'Java->ABAP WebDynpro conversion',
          role: '(Spot) Lead Solutions Architect',
          duration_months: 12,
          tech: ['SAP NetWeaver', 'Java->ABAP RFC', 'Offshore mgmt'],
        },
        {
          job: 'enterprise_principal_consultant',
          industry: 'Financial Services',
          project: 'Portal & SSO Rollout',
          role: 'Principal Consultant',
          duration_months: 0.5,
          tech: ['SAML 2.0', '50+ forms'],
        },
        {
          job: 'unlinked_internal_slug',
          industry: 'Industrial Manufacturing',
          project: 'Shop-Floor Telemetry Integration',
          role: 'Integration Lead',
          duration_months: 6,
          tech: ['OPC-UA', 'PostgreSQL'],
        },
      ]
    : [];

  fs.writeFileSync(
    path.join(paths.userDir, 'career_db.json'),
    JSON.stringify({ profile, roles, ...(withLedger ? { project_ledger: projectLedger } : {}) }),
  );
  // Simulate a packet generated before 1.82.3 where profile_snapshot lacked project_ledger:
  // career_db.json fallback still powers has_addendum and addendum rendering!
  fs.writeFileSync(
    path.join(folder, 'application.json'),
    JSON.stringify({
      posting_id: 81,
      company: 'Acme Health',
      req: 'R-2388914',
      title: 'VP of Platform Engineering',
      template_family: 'Leadership',
      generated: {
        resume: {
          headline: 'VP of Platform Engineering',
          summary: 'Cloud and enterprise platform executive.',
          experience: [
            {
              id: 'r1',
              title: 'Director of Cloud Engineering',
              org: 'Northstar Enclave',
              span: 'Mar 2021 to Present',
              bullets: ['Directed 45 engineers across multi-cloud Kubernetes enclaves.'],
            },
            {
              id: 'r2',
              title: 'Principal / Senior Technology Consultant',
              org: 'Enterprise Systems Corp',
              span: 'May 2006 to Jun 2011',
              bullets: ['Delivered 15 enterprise ERP and portal production go-lives across North America.'],
            },
          ],
          additional_experience: [
            {
              title: 'Founder / Principal Engineer (Independent)',
              org: 'Open Swarm (oswarm.ai)',
              span: '2024 to Present',
              bullets: ['Engineered multi-agent Rust runtime with sandboxed package execution.'],
            },
          ],
        },
        cover: { greeting: 'Dear Hiring Team,', paragraphs: ['Excited to apply.'], closing: 'Sincerely,' },
      },
      profile_snapshot: { profile, roles },
    }),
  );
  fs.writeFileSync(path.join(folder, 'Resume_ATS.pdf'), '%PDF-1.7\nresume\n%%EOF');
  sqliteRows(paths, sub, [
    ['INSERT OR REPLACE INTO corpus.companies(id,name) VALUES(?,?)', [1, 'Acme Health']],
    [
      'INSERT OR REPLACE INTO corpus.postings_corpus(id,company_id,ats_job_id,title,url,active,posted_date,first_seen_at) VALUES(?,?,?,?,?,1,datetime("now"),datetime("now"))',
      [81, 1, 'R-2388914', 'VP of Platform Engineering', 'https://careers.example.test/jobs/2388914'],
    ],
    ['INSERT OR REPLACE INTO user_signals(posting_id,status,resume_path) VALUES(?,?,?)', [81, 'generated', path.join(folder, 'Resume_ATS.pdf')]],
  ]);
  return folder;
}

const get = async (route, sub) => {
  const r = await fetch(origin + '/api/career-hunter' + route, { headers: sub ? { 'x-test-person': sub } : {} });
  return {
    status: r.status,
    type: r.headers.get('content-type') || '',
    disposition: r.headers.get('content-disposition') || '',
    bytes: Buffer.from(await r.arrayBuffer()),
  };
};

const documentXml = (bytes) =>
  execFileSync(
    process.env.JOBHUNTER_PYTHON || 'python3',
    ['-c', 'import io,sys,zipfile; print(zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())).read("word/document.xml").decode())'],
    { input: bytes, encoding: 'utf8' },
  );

before(async () => {
  restoreEnv = isolateRunnerEnv(path.join(root, 'store'));
  ({ modules } = loadCompiledModules(
    { board: 'routes/career-board-routes.js', store: 'routes/career-user-store.js' },
    { 'better-sqlite3': Database, express },
  ));
  const app = express();
  const router = express.Router();
  app.use((req, _res, next) => {
    const sub = req.headers['x-test-person'];
    if (sub) req.oidc = { user: { sub: String(sub) } };
    next();
  });
  modules.board.registerCareerBoardRoutes(router, { pool: { async query() { return { rows: [] }; } } });
  app.use('/api/career-hunter', router);
  server = app.listen(0, '127.0.0.1');
  await new Promise((done) => server.once('listening', done));
  origin = 'http://127.0.0.1:' + server.address().port;
});

after(async () => {
  await new Promise((done) => (server ? server.close(done) : done()));
  restoreEnv?.();
  fs.rmSync(root, { recursive: true, force: true });
});

test('GET /jobs/:id exposes has_addendum strictly when project_ledger is non-empty and GET /resume?kind=addendum serves HTML, DOCX, RTF, and PDF with zero internal schema terms', async () => {
  const folder = seedPerson('jordan-ledger', { withLedger: true });
  seedPerson('jordan-no-ledger', { withLedger: false });
  const beforeFiles = fs.readdirSync(folder).sort();

  const detailWith = await get('/jobs/81', 'jordan-ledger');
  assert.equal(detailWith.status, 200);
  assert.equal(JSON.parse(detailWith.bytes.toString()).job.has_addendum, true);

  const detailWithout = await get('/jobs/81', 'jordan-no-ledger');
  assert.equal(detailWithout.status, 200);
  assert.equal(JSON.parse(detailWithout.bytes.toString()).job.has_addendum, false);
  assert.equal((await get('/resume?id=81&kind=addendum&format=docx', 'jordan-no-ledger')).status, 404);
  assert.equal((await get('/resume?id=81&kind=addendum&format=docx')).status, 401);

  // HTML preview
  const htmlRes = await get('/resume?id=81&kind=addendum&as=html', 'jordan-ledger');
  assert.equal(htmlRes.status, 200);
  const htmlText = htmlRes.bytes.toString('utf8');
  assert.ok(htmlText.includes('Jordan M Sample'));
  assert.ok(htmlText.includes('Enterprise Program &amp; Technical Engagement Addendum'));
  assert.ok(htmlText.includes('Northstar Enclave, Mar 2021 to Present'), 'carries current role highlight');
  assert.ok(htmlText.includes('Open Swarm (oswarm.ai)'), 'carries ticked additional_experience');
  assert.ok(htmlText.includes('Enterprise Systems Corp — Principal / Senior Technology Consultant Engagement Schedule (May 2006 to Jun 2011)'));
  assert.ok(htmlText.includes('Java-to-ABAP WebDynpro conversion'), 'expands -> to -to-');
  assert.ok(htmlText.includes('Lead Solutions Architect | 1 yr'), 'strips (Spot) and formats 12 months as 1 yr');
  assert.ok(htmlText.includes('Principal Consultant | 2 wks'), 'formats 0.5 months as 2 wks');
  assert.ok(htmlText.includes('Additional Technical Engagement Schedule'), 'unlinked slug falls back to clean human heading');
  assert.equal(htmlText.includes('project_ledger'), false, 'never mentions project_ledger');
  assert.equal(htmlText.includes('enterprise_principal_consultant'), false, 'never prints raw internal job key');
  assert.equal(htmlText.includes('unlinked_internal_slug'), false, 'never prints unlinked snake_case slug');
  assert.equal(htmlText.includes('Early Plant Co'), false, 'omits exclude_from_resume roles');

  // DOCX export
  const docxRes = await get('/resume?id=81&kind=addendum&format=docx', 'jordan-ledger');
  assert.equal(docxRes.status, 200);
  assert.equal(docxRes.type.split(';')[0], docx.MIME_BY_FORMAT.docx);
  assert.match(docxRes.disposition, /Acme_Health_R-2388914_Jordan_M_Sample_Project_Addendum\.docx"$/);
  const xml = documentXml(docxRes.bytes);
  assert.ok(xml.includes('Enterprise Program &amp; Technical Engagement Addendum'));
  assert.ok(xml.includes('Java-to-ABAP WebDynpro conversion'));
  assert.ok(xml.includes('Offshore Workstream Management'));
  assert.equal(xml.includes('project_ledger'), false);
  assert.equal(xml.includes('enterprise_principal_consultant'), false);

  // RTF export
  const rtfRes = await get('/resume?id=81&kind=addendum&format=rtf', 'jordan-ledger');
  assert.equal(rtfRes.status, 200);
  assert.equal(rtfRes.type.split(';')[0], docx.MIME_BY_FORMAT.rtf);
  assert.match(rtfRes.disposition, /Acme_Health_R-2388914_Jordan_M_Sample_Project_Addendum\.rtf"$/);
  assert.ok(rtfRes.bytes.subarray(0, 6).toString('ascii').startsWith('{\\rtf'));

  // PDF export (when LibreOffice soffice is installed on the host)
  if (hasSoffice) {
    const pdfRes = await get('/resume?id=81&kind=addendum&format=pdf', 'jordan-ledger');
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.type.split(';')[0], docx.MIME_BY_FORMAT.pdf);
    assert.match(pdfRes.disposition, /Acme_Health_R-2388914_Jordan_M_Sample_Project_Addendum\.pdf"$/);
    assert.equal(pdfRes.bytes.subarray(0, 5).toString('ascii'), '%PDF-');
  }

  // Résumé DOCX itself has zero mention of project_ledger or the addendum
  const resDocx = await get('/resume?id=81&format=docx', 'jordan-ledger');
  assert.equal(resDocx.status, 200);
  const resXml = documentXml(resDocx.bytes);
  assert.equal(resXml.toLowerCase().includes('project_ledger'), false);
  assert.equal(resXml.toLowerCase().includes('addendum'), false);

  assert.deepEqual(fs.readdirSync(folder).sort(), beforeFiles, 'exports do not mutate packet directory');
});
