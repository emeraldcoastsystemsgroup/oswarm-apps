/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.1: unit and contract tests for Resume_Parse.rtf (Python rtf_parse.py, generate._packet_files wiring, and Node career-resume-rtf.js on-the-fly fallback), career-apply-packet.js (resume-rtf magic/validation, role.location, tailored résumé bullets, languages, skills, withAnswers and input preservation), and Workday profile rules (autofillDocument: rtf, Location, School alias, Languages, Skills).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const packet = require('../lib/career-apply-packet');
const resumeRtf = require('../lib/career-resume-rtf');
const sites = require('../lib/career-apply-sites');

const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PYTHON = process.env.CAREER_PYTHON || process.env.JOBHUNTER_PYTHON || 'python3';
const DOCX_MAGIC = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('synthetic docx')]);
const PDF_MAGIC = Buffer.from('%PDF-1.7\nsynthetic pdf\n%%EOF');

function sampleFixture() {
  const contact = {
    name: 'Morgan T Sample, MBA',
    email: 'morgan.sample@example.test',
    phone: '555-0199',
    linkedin: 'https://www.linkedin.com/in/morgan-sample',
    location: 'Madison, WI',
    application_contact: {
      address1: '100 Fixture Ave', city: 'Madison', state: 'Wisconsin',
      state_abbrev: 'WI', postal_code: '53703', country: 'United States',
    },
  };
  const roles = [
    { id: 'r1', title: 'Principal Engineer', org: 'Northstar Systems', start: '2021-04', end: null,
      location: 'Madison, WI', deliverables: ['Recorded fallback bullet for Northstar.'] },
    { id: 'r2', title: 'Lead Architect', org: 'Harbor Logistics', start: '2017-01', end: '2021-03',
      location: 'Chicago, IL', deliverables: ['Recorded fallback bullet for Harbor.'] },
    { id: 'r3', title: 'Systems Analyst', org: 'Cedar Analytics', start: '2014', end: '2016',
      deliverables: ['Built quarterly forecasting tools.'] },
  ];
  const resume = {
    headline: 'Principal Engineer | Distributed Platforms',
    summary: 'Builds reliable services with {curly} & C\\C++ café precision.',
    competencies: ['Distributed Systems', 'Platform Reliability'],
    skills: ['Languages: Rust, Python, TypeScript', 'Cloud: AWS, GCP, Kubernetes', 'Rust'],
    experience: [
      { id: 'r1', title: 'Principal Engineer', org: 'Northstar Systems', span: 'Apr 2021 to Present',
        location: 'Wrong City, ZZ', bullets: ['Cut p99 latency by 45% across 12 services.', 'Led {core} migration for café\\api.'] },
      { id: 'r2', title: 'Lead Architect', org: 'Harbor Logistics', span: 'Jan 2017 to Mar 2021', bullets: [] },
      { id: 'r3', title: 'Systems Analyst', org: 'Cedar Analytics', span: '2014 to 2016',
        location: 'Unrecorded City, QQ', bullets: ['Automated nightly reporting.'] },
      { title: 'Open Source Maintainer', org: 'Example OSS Project', span: '2022 to Present',
        location: 'Remote', bullets: ['Maintained deterministic parsers.'] },
    ],
    education: ['MS in Computer Science, Example State University, 2012 - 2014'],
    certifications: ['Certified Cloud Architect'],
  };
  return { contact, roles, resume };
}

test('Python rtf_parse.py renders deterministic valid RTF with labelled sections, escaping, dates, locations and bullets', () => {
  const { contact, roles, resume } = sampleFixture();
  const payload = JSON.stringify({ contact, roles, resume });
  const script = [
    'import json, sys, tempfile',
    'from pathlib import Path',
    `sys.path.insert(0, ${JSON.stringify(path.join(PKG_ROOT, 'engine'))})`,
    'from jobhunter import rtf_parse',
    'd = json.loads(sys.stdin.read())',
    'b1 = rtf_parse.render_parse_rtf_bytes(d["contact"], d["resume"], roles=d["roles"])',
    'b2 = rtf_parse.render_parse_rtf_bytes(d["contact"], d["resume"], roles=d["roles"])',
    'assert b1 == b2, "non-deterministic bytes"',
    'with tempfile.TemporaryDirectory() as tmp:',
    '    p = rtf_parse.render_parse_rtf(d["contact"], d["resume"], Path(tmp) / rtf_parse.FILE_NAME, roles=d["roles"])',
    '    assert p.read_bytes() == b1',
    'sys.stdout.write(b1.decode("ascii"))',
  ].join('\n');
  const rtf = execFileSync(PYTHON, ['-c', script], { input: payload, encoding: 'utf8' });
  assert.ok(rtf.startsWith('{\\rtf1\\ansi\\ansicpg1252\\deff0'), 'starts with valid RTF1 header');
  assert.ok(rtf.trimEnd().endsWith('}'), 'ends with closing brace');
  for (const heading of ['Contact Information', 'Summary', 'Experience', 'Education', 'Certifications', 'Skills']) {
    assert.ok(rtf.includes(heading), `missing section heading ${heading}`);
  }
  assert.ok(rtf.includes('{\\b Job Title:} Principal Engineer'));
  assert.ok(rtf.includes('{\\b Company:} Northstar Systems'));
  assert.ok(rtf.includes('{\\b Location:} Madison, WI'));
  assert.equal(rtf.includes('Wrong City, ZZ'), false, 'recorded role location wins over generated entry location');
  assert.equal(rtf.includes('Unrecorded City, QQ'), false, 'recorded role without location prints no Location line');
  assert.ok(rtf.includes('{\\b Location:} Remote'), 'unanchored entry keeps its own location');
  assert.ok(rtf.includes('{\\b Start Date:} 04/2021') && rtf.includes('{\\b End Date:} Present'));
  assert.ok(rtf.includes('\\u8226? Cut p99 latency by 45% across 12 services.'), 'bullet line starts with \\u8226? ');
  assert.ok(rtf.includes('\\{core\\} migration for caf\\u233?\\\\api.'), 'escapes {, }, \\ and non-ASCII Unicode');
  assert.ok(rtf.includes('{\\b School:} Example State University') && rtf.includes('{\\b Field of Study:} Computer Science'));
});

test('Node career-resume-rtf.js fallback synthesizes identical deterministic valid RTF from application.json with zero LLM calls', () => {
  const { contact, roles, resume } = sampleFixture();
  const record = { profile_snapshot: { profile: contact, roles }, generated: { resume } };
  const first = resumeRtf.fromPacket(record, {});
  const second = resumeRtf.fromPacket(record, {});
  assert.ok(Buffer.isBuffer(first));
  assert.deepEqual(first, second, 'Node RTF synthesizer is byte-deterministic');
  const text = first.toString('ascii');
  assert.ok(text.startsWith('{\\rtf1\\ansi\\ansicpg1252\\deff0'));
  assert.ok(text.includes('Contact Information') && text.includes('Experience') && text.includes('Education') && text.includes('Skills'));
  assert.ok(text.includes('{\\b Location:} Madison, WI') && !text.includes('Wrong City, ZZ'));
  assert.ok(text.includes('{\\b Start Date:} 04/2021') && text.includes('{\\b End Date:} Present'));
  assert.ok(text.includes('\\u8226? Cut p99 latency by 45% across 12 services.'));
  assert.ok(text.includes('\\{core\\} migration for caf\\u233?\\\\api.'));
  // Cross-check byte-for-byte parity with Python rtf_parse.py on the same fixture.
  const pyOut = execFileSync(PYTHON, ['-c',
    `import json, sys; sys.path.insert(0, ${JSON.stringify(path.join(PKG_ROOT, 'engine'))}); `
    + 'from jobhunter import rtf_parse; d = json.loads(sys.stdin.read()); '
    + 'sys.stdout.buffer.write(rtf_parse.render_parse_rtf_bytes(d["contact"], d["resume"], roles=d["roles"]))'],
  { input: JSON.stringify({ contact, roles, resume }) });
  assert.deepEqual(first, pyOut, 'Node fallback matches Python rtf_parse.py byte for byte');
});

test('career-apply-packet.js validates resume-rtf, carries role location & bullets, languages, skills, and preserves them across withAnswers() and input()', () => {
  const { contact, roles, resume } = sampleFixture();
  const careerDb = {
    profile: contact,
    roles,
    education: [{ school: 'Example State University', degree: 'MS', field: 'Computer Science', start: '2012', end: '2014' }],
    languages: [
      { language: 'English', fluent: true, reading: 'Native', speaking: 'Native', writing: 'Native' },
      { language: 'Spanish', fluent: false, reading: 'Conversational', speaking: 'Conversational', writing: 'Basic' },
      { language: 'english', fluent: false },
    ],
    skills: { fallback: { items: ['Go', 'SQL'] } },
  };
  const rtfBytes = resumeRtf.render({ contact, resume, roles });
  const material = {
    posting: { id: 42, company: 'Northstar Systems', title: 'Principal Engineer', url: 'https://northstar.wd1.myworkdayjobs.com/en-US/Careers/job/Principal_R42' },
    profile: { firstName: 'Morgan', lastName: 'Sample', fullName: 'Morgan Sample', email: 'morgan.sample@example.test' },
    standing: {},
    careerDb,
    resume,
    resumeDocx: DOCX_MAGIC,
    resumePdf: PDF_MAGIC,
    coverPdf: PDF_MAGIC,
    resumeRtf: rtfBytes,
    answers: [],
  };
  const built = packet.build(material);
  const rtfDoc = built.task.documents.find((d) => d.id === 'resume-rtf');
  assert.ok(rtfDoc, 'resume-rtf attached');
  assert.equal(rtfDoc.name, 'Northstar Systems - Principal Engineer - Job 42 - Resume.rtf');
  assert.equal(rtfDoc.type, 'application/rtf');
  assert.deepEqual(rtfDoc.bytes, rtfBytes);

  // Role location & bullets: recorded location wins; unanchored keeps its own; empty bullets fall back to careerDb deliverables.
  assert.equal(built.task.roles[0].location, 'Madison, WI');
  assert.deepEqual(built.task.roles[0].deliverables, ['Cut p99 latency by 45% across 12 services.', 'Led {core} migration for café\\api.']);
  assert.equal(built.task.roles[1].location, 'Chicago, IL');
  assert.deepEqual(built.task.roles[1].deliverables, ['Recorded fallback bullet for Harbor.']);
  assert.equal('location' in built.task.roles[2], false, 'recorded role with no location omits location');
  assert.equal(built.task.roles[3].location, 'Remote', 'unanchored role keeps its own location');

  // Languages & skills bounded and deduplicated.
  assert.deepEqual(built.task.languages, [
    { language: 'English', fluent: true, reading: 'Native', speaking: 'Native', writing: 'Native' },
    { language: 'Spanish', fluent: false, reading: 'Conversational', speaking: 'Conversational', writing: 'Basic' },
  ]);
  assert.deepEqual(built.task.skills, ['Rust', 'Python', 'TypeScript', 'AWS', 'GCP', 'Kubernetes']);

  // Fallback to careerDb.skills when resume.skills is empty, and cap at 15 unique skills / 10 languages.
  const manySkills = Array.from({ length: 25 }, (_, i) => `Skill ${i + 1}`);
  const manyLangs = Array.from({ length: 14 }, (_, i) => ({ language: `Lang ${i + 1}` }));
  assert.equal(packet.skillsOf({ skills: [] }, { skills: { all: { items: manySkills } } }).length, 15);
  assert.equal(packet.languagesOf({ languages: manyLangs }, {}).length, 10);
  assert.deepEqual(packet.languagesOf({}, {}), [], 'never invents languages when record has none');

  // Invalid resumeRtf magic is rejected loudly.
  assert.throws(() => packet.build({ ...material, resumeRtf: Buffer.from('NOT-RTF-BYTES') }), /RTF résumé is unavailable/);

  // input() and withAnswers() preserve languages, skills, role.location and resume-rtf cleanly.
  const frozen = packet.input({ id: '11111111-1111-1111-1111-111111111111', attempt: 1, expiresAt: Date.now() + 60000, task: built.task });
  assert.deepEqual(frozen.task.languages, built.task.languages);
  assert.deepEqual(frozen.task.skills, built.task.skills);
  assert.equal(frozen.task.roles[0].location, 'Madison, WI');
  assert.ok(frozen.task.documents.some((d) => d.id === 'resume-rtf' && d.type === 'application/rtf'));

  const refreshed = packet.withAnswers(frozen.task, { answers: [], recordAnswers: [] });
  assert.equal(refreshed.packetDigest, built.packetDigest, 'withAnswers preserves languages, skills, and digest');
  assert.deepEqual(refreshed.task.languages, built.task.languages);
  assert.deepEqual(refreshed.task.skills, built.task.skills);

  // Backward compatibility: omitting languages/skills when empty omits those keys from task.
  const minimal = packet.build({ ...material, careerDb: { roles: [] }, resume: { experience: [] } });
  assert.equal('languages' in minimal.task, false);
  assert.equal('skills' in minimal.task, false);
});

test('workday.json carries generic Workday Autofill DOCX, Location, School alias, Languages, and Skills rules with zero company-specific exceptions', () => {
  const workday = sites.siteRules('workday');
  assert.equal(workday.document, 'docx');
  assert.equal(workday.autofillDocument, 'docx');
  const exp = workday.groups.find((g) => g.facts === 'roles');
  assert.equal(exp.fields.Location, 'location');
  const edu = workday.groups.find((g) => g.facts === 'education');
  assert.equal(edu.fields['School or University'], 'school');
  assert.equal(edu.fields.School, 'school');
  const lang = workday.groups.find((g) => g.facts === 'languages');
  assert.deepEqual(lang, {
    page: 'experience',
    heading: 'Languages',
    facts: 'languages',
    keys: ['language', 'language'],
    fields: {
      Language: 'language',
      Reading: 'reading',
      Read: 'reading',
      Speaking: 'speaking',
      Speak: 'speaking',
      Writing: 'writing',
      Write: 'writing',
      'I am fluent in this language': 'fluent',
      Fluent: 'fluent',
    },
  });
  assert.deepEqual(workday.skills, { page: 'experience', heading: 'Skills', label: ['Type to Add Skills', 'Skills'], max: 15 });
});

test('generate._packet_files writes Resume_Parse.rtf beside Resume_Parse.docx', () => {
  const { contact, roles, resume } = sampleFixture();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'career-gen-rtf-'));
  try {
    const script = [
      'import json, sys',
      'from pathlib import Path',
      `sys.path.insert(0, ${JSON.stringify(path.join(PKG_ROOT, 'engine'))})`,
      'from jobhunter import generate',
      'd = json.loads(sys.stdin.read())',
      'out = Path(d["out"])',
      'generate.docx_resume.build_packet_docx_artifacts = lambda outdir, *a, **kw: {"family": "Professional"}',
      'generate._render_pdf = lambda hp, pp: pp.write_bytes(b"%PDF-1.7\\n%%EOF")',
      'paths = generate._packet_files(out, {"resume": d["resume"], "cover": {"greeting": "Dear Team,", "paragraphs": ["Hello."], "closing": "Sincerely,"}}, {"contact": d["contact"], "company": "Northstar Systems", "title": "Principal Engineer", "job_url": "https://example.invalid", "today": "December 4, 2026"}, roles=d["roles"])',
      'print(json.dumps({"docx": str(paths["Resume_Parse"]), "rtf": str(paths["Resume_Parse_RTF"])}))',
    ].join('\n');
    const out = JSON.parse(execFileSync(PYTHON, ['-c', script], { input: JSON.stringify({ out: tmp, contact, roles, resume }), encoding: 'utf8' }));
    assert.equal(path.basename(out.docx), 'Resume_Parse.docx');
    assert.equal(path.basename(out.rtf), 'Resume_Parse.rtf');
    const rtfBytes = fs.readFileSync(out.rtf);
    assert.ok(rtfBytes.subarray(0, 5).equals(Buffer.from('{\\rtf')), 'Resume_Parse.rtf starts with {\\rtf');
    assert.ok(rtfBytes.toString('ascii').includes('{\\b Location:} Madison, WI'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
