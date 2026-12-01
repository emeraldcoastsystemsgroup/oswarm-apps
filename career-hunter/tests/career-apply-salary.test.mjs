/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.9 (the owner, 2026-11-28: "usually when it asks it has a range listed. so what ever best practices are. research this"): a pay question answered the way best practice says from the range the employer lists (lib/career-apply-salary.js through lib/career-apply-record-rules.js), on a made-up person in Lakeland, Florida and made-up employers' postings, each written the way a real board prints pay (a sentence, Greenhouse's three-line range, zones by place, a list of states, zones by number with example cities, ranges only for other states, an Ashby summary of one range and of several, a national range that depends on location, an hourly W-2 rate, a C2C rate, base pay beside on-target earnings, no range). Proved: one number (three quarters of the way up), a range or words for a box, the option that holds the figure, Yes to whether the range works, the zone that names the person's city, state or all other U.S. locations, the job's own place for an on-site job, the unit and the kind of pay asked, the no-range words and a negotiable choice, the person's card for a number with no range, for their pay history, the least they would take, a contract rate the posting does not list and every other pay question of a job they answered themselves; their saved answer to the question itself first; the person view reads the posting's pay only from a row read with it; and no answer holds a figure outside a range the posting or the form lists. Red on 1.80.7 and on 1.80.8 (8 of 10; the parser's own and the no-wrong-figure cases are the module's alone), which answered no pay question.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { loadCompiledModules } from './helpers/career-route-harness.mjs';

const require = createRequire(import.meta.url);
const rules = require('../lib/career-apply-record-rules.js');
const salary = require('../lib/career-apply-salary.js');
const YES_NO = ['Yes', 'No'];
const BANDS = ['$100,000 - $150,000', '$150,001 - $175,000', '$175,001 - $200,000', '$200,001+'];

/** A made-up person in Lakeland, Florida, applying to one made-up posting: the row as Career's corpus keeps it. */
function person(row, more = {}) {
  const job = { company: row.company, title: 'Platform Engineer', location: row.location || 'Remote - US', workplaceType: row.remote === 0 ? 'onsite' : 'remote',
    place: { city: row.jobCity || '', stateAbbrev: row.jobState || '' }, pay: salary.listed(row) };
  return { facts: {}, standing: {}, saved: [], ownPay: false, attest: {}, roles: [], education: [], recordText: '', city: 'Lakeland', state: 'Florida', stateAbbrev: 'FL',
    country: 'United States', job, today: '2026-11-28', ...more };
}
/** The option a settle() answer chose, the words it gives, or why it is left for the person. */
function said(question, options, p) {
  const got = rules.settle(question, options, p);
  if (!got) return null;
  if (got.none) return 'never:' + got.rule;
  return Number.isInteger(got.option) ? options[got.option] : got.answer;
}
const why = (question, options, p) => rules.settle(question, options, p)?.why || '';

const NORTHWIND = { company: 'Northwind Robotics', description: '<h3>Compensation</h3><p>The base salary range for this role is $150,000 - $200,000. Individual pay depends on skills and experience.</p><ul><li>401(k) match</li></ul>' };
const CONTOSO = { company: 'Contoso Cloud', description: '<p>The base pay for this remote role depends on where you live.</p>'
  + '<p>Zone 1 (San Francisco Bay Area, New York City)</p><div class="pay-range"><span>$200,000</span><span class="divider">&mdash;</span><span>$240,000 USD</span></div>'
  + '<p>Zone 2 (Austin, Denver, Miami)</p><div class="pay-range"><span>$180,000</span><span class="divider">&mdash;</span><span>$216,000 USD</span></div>'
  + '<p>Zone 3 (All other U.S. locations)</p><div class="pay-range"><span>$170,000</span><span class="divider">&mdash;</span><span>$204,000 USD</span></div>' };
const FABRIKAM = { company: 'Fabrikam Labs', description: 'For US based candidates, the base pay ranges are listed below.\nCA, NY, NJ\n$190,000\n—\n$210,000 USD\nAL, AK, AZ, AR, FL, GA, ID\n$150,000\n—\n$170,000 USD\nAll other states\n$160,000\n—\n$180,000 USD' };
const LITWARE = { company: 'Litware Health', description: '<p>We offer competitive pay and great benefits.</p>', salaryMin: null, salaryMax: null, salarySource: null };

test('one range: one number three quarters of the way up, the range from it to the top in a box, the option that holds it, Yes to the range, and never above the top', () => {
  const p = person(NORTHWIND);
  assert.equal(said('What is your desired salary?', [], p), '$188,000 - $200,000', '150,000 + 3/4 of 50,000 = 187,500, to the nearest $1,000, to the top');
  assert.equal(said('Desired salary (numbers only)', [], p), '188000');
  assert.equal(said('Desired annual salary, e.g. 120000', [], p), '188000', 'an example in digits asks for one number');
  assert.equal(said('What are your compensation expectations?', [], p), '$188,000 - $200,000 base salary', 'the posting lists base pay');
  assert.equal(said('Expected salary in USD', [], p), '$188,000 - $200,000 USD');
  assert.equal(said('What is your annual base salary expectation?', BANDS, p), '$175,001 - $200,000');
  assert.equal(said('The base salary range for this role is listed above. Does this align with your expectations?', YES_NO, p), 'Yes');
  assert.equal(said('Is the posted salary range acceptable to you?', [], p), 'Yes');
  assert.equal(rules.settle('What is your desired salary?', [], p).rule, 'pay-posted-range');
  assert.equal(why('What is your desired salary?', [], p), 'From the range Northwind Robotics lists: $150,000 - $200,000 a year. Best practice is to ask in its upper part and never above its top, so Career asks three quarters of the way up.');
  assert.equal(said('Are your salary expectations above this range?', YES_NO, p), 'never:never-pay-figure', 'beyond the range is the person\'s to say');
});

test('several ranges by place: the one naming the person\'s city, else their state, else all other U.S. locations; Florida cities, zones by number and other states only are not theirs', () => {
  assert.equal(said('What is your desired salary?', [], person(CONTOSO)), '$196,000 - $204,000', 'Zone 3, all other U.S. locations (Miami is not Lakeland)');
  assert.match(why('What is your desired salary?', [], person(CONTOSO)), /^From the range Contoso Cloud lists for "Zone 3 \(All other U\.S\. locations\)": \$170,000 - \$204,000 a year\./);
  assert.equal(said('What is your desired salary?', [], person(FABRIKAM)), '$165,000 - $170,000', 'the list of states that holds FL, before all other states');
  const city = { company: 'Adventure Works', description: 'Base pay range by location:\nLakeland, FL and Tampa, FL: $140,000 - $160,000\nAll other U.S. locations: $150,000 - $175,000' };
  assert.equal(said('What is your desired salary?', [], person(city)), '$155,000 - $160,000', 'the zone that names the person\'s own city');
  const floridaCities = { company: 'Trey Research', description: 'The expected base pay range is aligned to one of 2 compensation zones.\nZone 1 (Menlo Park, CA; New York, NY) $94,000 — $110,000 USD\n'
    + 'Zone 2 (Orlando, FL; Clearwater, FL) $73,000 — $86,000 USD\nFor other locations not listed, compensation can be discussed with your recruiter.' };
  const numbered = { company: 'Proseware Defense', description: 'Pay Information\n* Full-time salary range (GEOZONE 1): $150800.00 - $280000.00\n* Includes metropolitan areas such as Sunnyvale CA; New York City metropolitan area; etc.\n'
    + '* Full-time salary range (GEOZONE 3): $120600.00 - $224000.00\n* Includes metropolitan areas such as Dallas, TX; Orlando, FL; etc.' };
  const otherStates = { company: 'Woodgrove Voice', description: 'The salary range applies only to candidates residing in California, Colorado, New York and Washington. Compensation for candidates in other locations will be discussed during the hiring process.\n'
    + 'Based in Colorado or New York: $116,960 - $146,200.\nBased in California or Washington: $123,760 - $154,700.' };
  const afterPlace = { company: 'Lucerne Payroll', description: 'Our cash compensation amount for this role is $179,000/yr to $220,000/yr in Denver & most major metro locations, and $210,000/yr to $260,000/yr for San Francisco, Seattle, & New York.' };
  for (const posting of [floridaCities, numbered, otherStates, afterPlace]) {
    const p = person(posting);
    assert.equal(said('What are your salary expectations?', [], p), salary.NO_RANGE_WORDS, posting.company + ': no range is the person\'s, so words');
    assert.equal(said('Desired salary (numbers only)', [], p), 'never:never-pay-figure', posting.company + ': a number is the person\'s');
    assert.match(why('What are your salary expectations?', [], p), /lists no pay range that applies to you/);
  }
  const onsite = { ...CONTOSO, company: 'Contoso Cloud Austin', remote: 0, jobCity: 'austin', jobState: 'TX', location: 'Austin, TX' };
  assert.equal(said('What is your desired salary?', [], person(onsite)), '$207,000 - $216,000', 'an on-site job: the zone of the job\'s own place, Austin');
});

test('the job row\'s listed range when the words hold none; never Career\'s estimate or a summary of several zones; a national range that depends on location asks at its middle', () => {
  const ashby = { company: 'Wide World Importers', description: '<p>Join our platform team.</p>', salaryMin: 164800, salaryMax: 247200, salaryCurrency: 'USD', salaryPeriod: null, salaryRaw: '$164.8K – $247.2K • Offers Equity', salarySource: 'listed' };
  assert.equal(said('What is your desired salary?', [], person(ashby)), '$227,000 - $247,200');
  const zones = { ...ashby, salaryMin: 165400, salaryMax: 285000, salaryRaw: '$165.4K – $285K • Offers Equity • Multiple Ranges' };
  assert.equal(said('What is your desired salary?', [], person(zones)), salary.NO_RANGE_WORDS, 'a summary of several zones is no one zone\'s range');
  assert.equal(said('What is your desired salary?', [], person({ ...ashby, salarySource: 'ai_estimated' })), salary.NO_RANGE_WORDS, 'Career\'s own estimate is no range the employer lists');
  assert.equal(said('What is your desired salary?', [], person({ ...ashby, salarySource: 'heuristic' })), salary.NO_RANGE_WORDS);
  const national = { company: 'Blue Yonder Freight', description: 'Your actual base pay will depend on your geographic location.\nUnited States | Remote - Anticipated Base Salary Range\n$160,000\n—\n$240,000 USD\n'
    + 'Canada | Remote - Anticipated Base Salary Range\n$150,000\n—\n$190,000 CAD' };
  assert.equal(said('What is your desired salary?', [], person(national)), '$200,000 - $220,000', 'the middle to three quarters: a smaller metro sits in a lower zone');
  assert.equal(said('Desired salary (numbers only)', [], person(national)), '200000');
  assert.match(why('What is your desired salary?', [], person(national)), /It says pay depends on location, so Career asks at its middle, never above its top\.$/);
});

test('hourly, contract and total pay: the unit and the kind the posting lists, a contract rate only where it lists one, total pay from on-target earnings or base pay in words', () => {
  const w2 = person({ company: 'Wingtip Systems', description: 'This is a W2 contract role. Pay rate: $45 - $60 per hour.' });
  assert.equal(said('What is your desired hourly rate?', [], w2), '$56 - $60 an hour', '45 + 3/4 of 15 = 56.25, to the dollar');
  assert.equal(said('Desired hourly rate (numbers only)', [], w2), '56');
  assert.equal(said('What are your salary expectations?', [], w2), '$56 - $60 an hour', 'the unit the posting pays in, named');
  assert.equal(said('What is your desired annual salary?', [], w2), '$56 - $60 an hour', 'a box: the posting\'s own unit, never converted');
  assert.equal(said('What is your desired annual salary? (numbers only)', [], w2), 'never:never-pay-figure', 'another unit in a number is the person\'s');
  assert.equal(said('What is your expected C2C hourly rate?', [], w2), 'never:never-pay-contract', 'a W-2 rate is no C2C rate');
  const c2c = person({ company: 'Wingtip Contracting', description: 'Contract position. Rate: $90 - $100/hr C2C.' });
  assert.equal(said('What is your expected C2C hourly rate?', [], c2c), '$98 - $100 an hour');
  const ote = person({ company: 'Tailspin Data', description: 'Base salary range: $120,000 - $150,000.\nOn-target earnings (OTE): $200,000 - $260,000, with uncapped commission.' });
  assert.equal(said('What are your total compensation expectations (OTE)?', [], ote), '$245,000 - $260,000');
  assert.equal(said('What are your base salary expectations?', [], ote), '$143,000 - $150,000');
  const base = person(NORTHWIND);
  assert.equal(said('What are your total compensation expectations?', [], base), '$188,000 - $200,000 base salary; open to discussing the rest of the package');
  assert.equal(said('Total compensation expectations (numbers only)', [], base), 'never:never-pay-figure', 'no total figure the posting lists');
  assert.equal(said('Total compensation expectations', BANDS, base), 'never:never-pay-figure');
});

test('no range listed: a box takes the words best practice gives, a list its negotiable choice, and a number, a list without one or Yes to a range are the person\'s', () => {
  const p = person(LITWARE);
  assert.equal(said('What are your salary expectations?', [], p), 'Open to discussing based on the full compensation package');
  assert.equal(rules.settle('What are your salary expectations?', [], p).rule, 'pay-no-range-words');
  assert.equal(why('What are your salary expectations?', [], p), 'Litware Health lists no pay range, so Career answers in words, as best practice says, and gives no figure.');
  assert.equal(said('Desired salary (numbers only)', [], p), 'never:never-pay-figure');
  assert.equal(said('What is your desired salary?', ['$100,000 - $150,000', '$150,000 - $200,000'], p), 'never:never-pay-figure');
  assert.equal(said('What is your desired salary?', ['$100,000 - $150,000', '$150,000 - $200,000', 'Negotiable'], p), 'Negotiable');
  assert.equal(said('Is the salary range acceptable to you?', YES_NO, p), 'never:never-pay-figure');
  // The form's own words list the range: that is the range the employer lists for this question.
  assert.equal(said('What is your desired salary? The range for this role is $110,000 - $130,000.', [], p), '$125,000 - $130,000');
  assert.match(why('What is your desired salary? The range for this role is $110,000 - $130,000.', [], p), /^From the range Litware Health lists on its form: \$110,000 - \$130,000 a year\./);
  assert.equal(said('The salary range for this position is $130,000 - $150,000. Does this align with your expectations?', YES_NO, p), 'Yes');
  // A view built from a row read without its pay never reads as a posting that lists nothing (1.80.7: never-pay-figure).
  assert.equal(said('What are your salary expectations?', [], { ...p, job: { ...p.job, pay: null } }), 'never:never-pay-figure');
});

test('never by rule: current or past pay, the least or most the person would take; a question that only says not to give past pay is still answered', () => {
  const p = person(NORTHWIND);
  for (const question of ['What is your current salary?', 'Current base compensation', 'Salary history', 'What was your total compensation last year?'])
    assert.equal(said(question, [], p), 'never:never-pay-history', question);
  for (const question of ['What is the lowest salary you would accept?', 'Minimum salary requirement', 'Maximum salary'])
    assert.equal(said(question, [], p), 'never:never-pay-bound', question);
  assert.equal(said('Desired salary range (min and max)', [], p), '$188,000 - $200,000');
  assert.equal(said('Desired salary (please do not include your current salary)', [], p), '$188,000 - $200,000');
});

test('the person\'s own answer always wins: theirs answers its own question first, and every other pay question of that job is theirs', () => {
  const { modules: { settle, ids } } = loadCompiledModules({ settle: 'lib/career-answers-settle.js', ids: 'lib/career-apply-answers.js' });
  const text = 'What is your desired salary?', question = { key: 'k:' + 'a'.repeat(32), text, options: [], ids: [ids.questionId(text, 'text')], kind: 'plain' };
  const mine = [{ id: ids.questionId(text, 'text'), text, value: '$210,000', jobs: [7] }];
  const p = person(NORTHWIND, { saved: mine.map(({ text: t, value }) => ({ text: t, value })), ownPay: true });
  assert.deepEqual(settle.settle(question, p, mine, null), { value: '$210,000', rule: 'saved-answer', source: 'saved' }, 'her own words, never the range\'s figure');
  assert.equal(said('What is your desired salary range?', [], p), 'never:pay-own-figure', 'another pay question of that job is hers too');
  const fromRecord = settle.settle(question, person(NORTHWIND), [], null);
  assert.deepEqual(fromRecord, { value: '$188,000 - $200,000', rule: 'pay-posted-range', source: 'record', why: rules.settle(text, [], person(NORTHWIND)).why }, 'with no answer of his, the range, with its words');
});

test('the person view reads the posting\'s pay only from a row read with it, and knows the person\'s own pay answer for this job', () => {
  const { modules: { record } } = loadCompiledModules({ record: 'lib/career-apply-record-person.js' });
  const profile = { firstName: 'Mira', lastName: 'Sample', city: 'Lakeland', state: 'Florida', stateAbbrev: 'FL', country: 'United States' };
  const row = { id: 41, company: 'Northwind Robotics', title: 'Platform Engineer', location: 'Remote - US', remote: 1, jobCity: null, jobState: null, ...NORTHWIND,
    salaryMin: null, salaryMax: null, salaryCurrency: null, salaryPeriod: null, salaryRaw: null, salarySource: null };
  const view = record.view({ profile, standing: {}, saved: [], attest: {}, careerDb: {}, cover: null, posting: row, home: null, today: '2026-11-28' });
  assert.equal(view.job.pay.ranges.length, 1);
  assert.equal(said('What is your desired salary?', [], view), '$188,000 - $200,000');
  const { description: _d, salaryMin: _a, salaryMax: _b, salaryCurrency: _c, salaryPeriod: _e, salaryRaw: _f, salarySource: _g, ...bare } = row;
  const unread = record.view({ profile, standing: {}, saved: [], attest: {}, careerDb: {}, cover: null, posting: bare, home: null, today: '2026-11-28' });
  assert.equal(unread.job.pay, null, 'a row read without its pay');
  assert.equal(said('What is your desired salary?', [], unread), 'never:never-pay-figure');
  const own = record.view({ profile, standing: {}, saved: [{ text: 'What is your desired salary?', value: '$210,000' }], attest: {}, careerDb: {}, cover: null, posting: row, home: null, today: '2026-11-28' });
  assert.equal(own.ownPay, true);
  assert.equal(said('What are your salary expectations?', [], own), 'never:pay-own-figure');
});

test('the parser: a malformed amount, a "k" only one end carries, a stipend, another currency are no range; "between ... and", an hourly range and a range on three lines are', () => {
  const ranges = (words) => salary.rangesIn(salary.plainText(words)).map(({ min, max, currency, period }) => [min, max, currency, period]);
  assert.deepEqual(ranges('USA base pay range (all other U.S. states):\n $204,00 - $264,000'), [], 'a malformed amount is never read as another');
  assert.deepEqual(ranges('The salary range is $150-200K.'), [], 'a "k" only one end carries');
  assert.deepEqual(ranges('Base salary: $150,000. We offer a $500 - $1,000 learning stipend.'), []);
  assert.deepEqual(ranges('The base salary is between $90,000 and $110,000.'), [[90000, 110000, 'USD', 'year']]);
  assert.deepEqual(ranges('Salary range: CA$120,000 - CA$140,000'), [], 'Canadian dollars are no U.S. range');
  assert.deepEqual(ranges('Salary range: $120,000 - $140,000 CAD'), [[120000, 140000, 'CAD', 'year']]);
  assert.deepEqual(ranges('OTE: $200,000 - $260,000, with uncapped commission.'), [[200000, 260000, 'USD', 'year']], 'a range followed by a comma');
  assert.deepEqual(ranges('Pay rate: $31/hr to $37/hr'), [[31, 37, 'USD', 'hour']]);
  assert.deepEqual(ranges('<p>Base pay</p><div><span>$199,000</span><span>&mdash;</span><span>$210,000 USD</span></div>'), [[199000, 210000, 'USD', 'year']]);
  assert.deepEqual(ranges('The base salary range is $150K–$200K per year.'), [[150000, 200000, 'USD', 'year']]);
});

test('no answer holds a figure outside a range the posting or the form lists, and no figure when none applies', () => {
  const postings = [NORTHWIND, CONTOSO, FABRIKAM, LITWARE, { company: 'Wingtip Systems', description: 'Pay rate: $45 - $60 per hour.' },
    { company: 'Wide World Importers', description: '', salaryMin: 164800, salaryMax: 247200, salaryCurrency: 'USD', salaryRaw: '$164.8K – $247.2K', salarySource: 'listed' }];
  const questions = [['What is your desired salary?', []], ['Desired salary (numbers only)', []], ['What are your compensation expectations?', []], ['What is your desired hourly rate?', []],
    ['What are your total compensation expectations?', []], ['What is your annual base salary expectation?', BANDS], ['Expected salary in USD', []]];
  for (const posting of postings) {
    const p = person(posting), listed = p.job.pay.ranges.filter((range) => range.currency === 'USD');
    for (const [question, options] of questions) {
      const got = rules.settle(question, options, p);
      if (!rules.answered(got)) continue;
      const words = Number.isInteger(got.option) ? null : got.answer;
      if (words === null) {
        const span = rules.span(options[got.option]);
        assert.ok(listed.some((range) => span.low <= range.max && span.high >= range.min), `${posting.company}: ${options[got.option]} overlaps a listed range`);
        continue;
      }
      const figures = [...words.matchAll(/\$?(\d[\d,]*(?:\.\d+)?)/g)].map((m) => Number(m[1].replace(/,/g, '')));
      if (!listed.length) assert.deepEqual(figures, [], `${posting.company}: no figure without a range: ${words}`);
      for (const figure of figures) assert.ok(listed.some((range) => figure >= range.min && figure <= range.max), `${posting.company} "${question}": ${figure} is inside a listed range (${words})`);
    }
  }
});
