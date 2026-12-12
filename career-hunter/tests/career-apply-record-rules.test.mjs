/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR                                  | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.78.0 (design career-self-improving-applications-2026-11-27 part 3): every rule family of lib/career-apply-record-rules.js on two made-up people whose records answer each question the other way (Ada, whose record says yes, and Bram, whose says no), the whole-word option matcher ("No" never inside "Now"; long-worded options by what they mean), pay and years ranges, and what is never answered by rule (a check that a person is human, a start date, a notice period, time off, a non-compete, a consent without the Attestations switch, a question no rule settles).
 * 2 | maintainer@emeraldcoastsystemsgroup.com | The job-source rule answers only where the person found the job: essays that say "hear about" or "learn about" stay the person's (failed on the old rule).
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Career 1.79.1: the two standing answers (relatives at the employer, three or more consecutive days off planned) answered for every employer, theirs without a standing answer, and the wordings the owner's apply-all run met (the country the person lives in, the passport country, a "City, ST" location list, a yes-or-no time zone, an in-person interview, Hybrid schedule and In-office days, an arbitration agreement, a consent in the question's own words and never one about a criminal record, a province list outside Canada, the zip or postal code and the e-mail, where the person found the job before profile links). Each case failed on 1.79.0's rules; an empty record still answers none of them.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.3: the wordings of the owner's Answers to review (2026-11-28, employers renamed) on two more made-up people, Cora (a U.S. citizen in a split-zone state, a remote job, both Attestations on, Travel for work up to 25%, a master's degree) and Dev (a Canadian citizen with a city government role, no Attestations, no travel answer, no education): work authorization headings and an employer's support to keep it, U.S. person statuses and an export-control list, a sanctioned country's statement before relocation, the person's own government service and a bare conflict-of-interest heading, the city, state, zip and working location, the highest degree's school, degree, discipline and end, a signature field and today's date where the person lives, relocation assistance and relocation with no distance, office days by the posting's own place, travel by Travel for work, the camera in a video interview, past employment at every employer a question names, LGBT2QIA+ and a declined question with no options, a policy heading and a few-word consent, "Where have you learned about"; what stays the person's (relatives of officials, a financial interest, debarment, applications, a start date). A list of check boxes as one question (career-apply-record-groups.js): Example Data's two lists answered "None of the above" and "Not applicable", the "None of these apply to me" beside them a no, a list whose U.S. citizen choice may be hidden left to the person, and fields that only look like choices never grouped. The posting's own place (career-job-place officeMiles). Each case fails on 1.80.2.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.4: contact consents follow the person's own standing answers, on three more made-up people: Eva (yes to text messages about her applications and to employers contacting her about other roles, no WhatsApp), Finn (no to both, uses WhatsApp) and Gil (yes to text messages, uses WhatsApp). Text-message consents in five wordings, talent communities, other roles, recruiters, a newsletter and marketing mail (a marketing text needs both answers), WhatsApp (a no or the list's own words for it, a preferred messaging app's None or Not applicable, a WhatsApp number never typed by rule, a yes for a WhatsApp user who said yes to texts), and what a yes never covers: a recording, terms without the Attestations switch, a criminal record, a box for a phone number. Ada, with none of the three, still gets a no where 1.80.3 said no and nothing where it said nothing; the pinned "even with terms attested" case holds for her. Every yes and every WhatsApp answer here is red on 1.80.3.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.7 (the owner, 2026-11-28: Career answered "I prefer not to say" to self-identification questions he never answered): Career never answers with something the person did not give. On made-up people: with no sexual orientation, transgender or pronouns answer those questions get no answer in Greenhouse, Lever, Ashby and Workday wordings (each red on 1.80.5, which declined them), nor do veteran, disability, gender, race and Hispanic or Latino with a blank answer (the pinned 1.78.0 case now says so); with the standing answers set the form's own option is picked (Heterosexual or straight, Straight / Heterosexual, No, I am not transgender, He/Him/His, Lever's pronoun check boxes, LGBTQ+ from both answers); a chosen Prefer not to say takes the form's prefer-not option or the decline in words, and no pronoun box; and the audit's changes: how the person heard about the job only from their own answer, no N/A in an Other box, an in-person interview and the camera left to them, a location list's region only for their own, an accommodation, the sex assigned at birth, "transgender or non-binary" and a "not Hispanic or Latino" race only from what they said. The 1.79.1, 1.80.3 cases that pinned those defaults now say they are the person's.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.13 (Coinbase's Greenhouse form, 2026-11-29: its Employment block's "End date year" took the education rule's end year, a graduation year): "End date month" and "End date year" alone are no longer education's (words an Employment block shares; an Education block's are answered in career-apply-record-history.test.mjs), while "Graduation month" and "Graduation year" are, as before.
 * 8 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.2: multi-clause Snowflake export-control / sanctioned-country option matching ("I am a citizen of Cuba... AND I am NOT a U.S. person") never registers as "not sanctioned" or selects against a U.S. citizen.
 * 9 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.12: "Have you been employed by <X> ... in the past?" and "... provided services to <X> as a consultant" are past employment, answered from the roles (red before: no rule matched, so both went to him).
 * 10 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.13: "Do you have a higher education degree?" and "a college degree" are a yes from a recorded degree (red before: no rule, the card went to the person).
 * 11 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.15: a residence box (EU, UK or California) is No for a Florida resident and Yes when it names Florida (red before: no rule).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const rules = require('../lib/career-apply-record-rules.js');

/** Ada: authorized, no sponsorship, a U.S. citizen, an active clearance, standing self-identification, near the job. */
const ADA = {
  facts: { 'name.first': 'Ada', 'name.last': 'Example', 'name.full': 'Ada Q Example', 'links.linkedin': 'https://www.linkedin.com/in/ada-example',
    'links.website': 'https://ada.example.test', 'work.employer': 'Example Freight Co' },
  standing: { workAuthorization: 'Yes', sponsorship: 'No', citizenship: 'U.S. Citizen', veteranStatus: 'Yes', disabilityStatus: 'No', gender: 'Female',
    hispanicLatino: 'No', race: 'Asian', heard: 'LinkedIn' },
  saved: [{ text: 'Do you hold a security clearance?', value: 'Active Secret' }, { text: 'What are your salary expectations?', value: '$140,000' }],
  attest: { terms: true, selfIdSignature: false },
  roles: [{ title: 'Office Manager', org: 'Example Freight Co', start: '2019-04', end: null },
    { title: 'SAP ERP Consultant', org: 'Northwind Traders LLC', start: '2004-01', end: '2019-03' }],
  education: [], recordText: 'Office Manager Example Freight Co SAP ERP Consultant Northwind Traders scheduling payroll',
  currentTitle: 'Office Manager', home: { near: 'Springfield, IL', radiusMiles: 50, includeRemote: true },
  job: { company: 'Northwind Traders', title: 'Operations Lead', location: 'Springfield, IL', workplaceType: 'hybrid', distanceMiles: 12 },
  country: 'United States', state: 'Illinois', stateAbbrev: 'IL', city: 'Springfield', letter: 'I keep busy offices running on time.', today: '2026-11-27',
};
/** Bram: not authorized, needs sponsorship, not a citizen, no standing self-identification, far from the job, terms not attested. */
const BRAM = {
  facts: { 'name.first': 'Bram', 'name.last': 'Sample', 'name.full': 'Bram Sample' },
  standing: { workAuthorization: 'No', sponsorship: 'Yes', citizenship: 'Citizen of Canada', veteranStatus: 'No', disabilityStatus: '', gender: '', hispanicLatino: '', race: '' },
  saved: [{ text: 'Security clearance', value: 'None' }], attest: { terms: false, selfIdSignature: false },
  roles: [{ title: 'Analyst', org: 'Contoso Clinic', start: '2023-02', end: null }], education: [], recordText: 'Analyst Contoso Clinic spreadsheets',
  currentTitle: 'Analyst', home: { near: 'Portland, OR', radiusMiles: 25, includeRemote: false },
  job: { company: 'Northwind Traders', title: 'Operations Lead', location: 'Springfield, IL', workplaceType: 'onsite', distanceMiles: 1700 },
  country: 'Canada', state: 'Ontario', stateAbbrev: 'ON', city: 'Toronto', letter: '', today: '2026-11-27',
};
/** The option a settle() answer chose, the words it gives, or why it is left for the person. */
function said(question, options, person) {
  const got = rules.settle(question, options, person);
  if (!got) return null;
  if (got.none) return 'never:' + got.rule;
  return Number.isInteger(got.option) ? options[got.option] : got.answer;
}
const YES_NO = ['Yes', 'No'];

test('the option matcher takes whole words: "No" is never found inside "Now", and long-worded options are read by what they mean', () => {
  assert.equal(rules.pick(['Now', 'No'], 'no'), 1, 'the exact option, never the one that only starts with its letters');
  assert.equal(rules.pick(['Now hiring', 'Nowhere'], 'no'), null, 'no option is "no" as a word');
  assert.equal(rules.pick(['No, I will not', 'Yes'], 'no'), 0, 'an option that begins with the word');
  assert.equal(rules.pick(['Opt out of recording', 'Opt in'], 'opt out'), 0);
  assert.equal(rules.pick(['United States of America', 'Canada'], 'United States'), 0);
  assert.equal(rules.pick(['Not applicable', 'No'], 'no'), 1, '"Not applicable" is not "no"');
  assert.equal(rules.polarity('I am not a protected veteran'), 'no');
  assert.equal(rules.polarity('I identify as one or more of the classifications of protected veteran'), 'yes');
  assert.equal(rules.polarity('No, I do not have a disability and have not had one in the past'), 'no');
  assert.equal(rules.polarity('Yes, I have a disability (or previously had a disability)'), 'yes');
  assert.equal(rules.polarity('I do not wish to answer'), 'decline');
  assert.equal(rules.polarity('Now hiring'), null);
  assert.equal(said('Will you now or in the future require visa sponsorship?', ['Now', 'No', 'Yes'], ADA), 'No');
});

test('ranges: a pay answer falls inside its option, years take the option that holds them, open ends included', () => {
  const pay = ['$80,000 - $100,000', '$100,001 - $130,000', '$130,001 - $150,000', '$150,001+'];
  // Pay is never answered by rule (1.80.7): a saved figure answers its own question only, as a saved answer, never another's.
  assert.equal(said('What are your salary expectations?', pay, ADA), 'never:never-pay-figure', '1.80.5 copied her saved $140,000 into the range');
  assert.equal(said('What is your desired salary?', [], ADA), 'never:never-pay-figure', '1.80.5 typed her saved $140,000');
  assert.equal(said('What are your salary expectations?', pay, BRAM), 'never:never-pay-figure', 'no saved pay answer: the person gives it');
  assert.equal(rules.within(pay, 140000), 2, 'a range still holds an amount (the years rule uses it)');
  assert.equal(rules.within(['Less than 2 years', '2-5 years', '6-10', '10+ years'], 22), 3);
  assert.equal(rules.within(['Less than 2 years', '2-5 years'], 1), 0);
  assert.equal(said('How many years of professional experience do you have?', ['0-5', '6-10', '11-15', '16+'], ADA), '16+', 'Ada\'s roles run from 2004');
  assert.equal(said('How many years of professional experience do you have?', ['0-2', '3-5', '6+'], BRAM), '3-5', 'Bram\'s one role runs from 2023');
  assert.equal(said('How many years of experience do you have?', [], ADA), '22');
});

test('eligibility and identity: authorization, sponsorship, citizenship, 18 or older and a clearance, from each person\'s own answers', () => {
  const authorized = 'Are you legally authorized to work in the United States?';
  assert.equal(said(authorized, YES_NO, ADA), 'Yes');
  assert.equal(said(authorized, YES_NO, BRAM), null, 'Bram lives in Canada: a question about another country is his');
  assert.equal(said('Are you legally authorized to work in Canada?', YES_NO, BRAM), 'No');
  assert.equal(said('Will you now or in the future require sponsorship for employment visa status?', YES_NO, ADA), 'No');
  assert.equal(said('Will you now or in the future require sponsorship for employment visa status?', YES_NO, BRAM), 'Yes');
  assert.equal(said('Are you authorized to work in the US and will you require sponsorship?', YES_NO, ADA), null, 'two questions in one stay his');
  assert.equal(said('Are you a U.S. citizen?', YES_NO, ADA), 'Yes');
  assert.equal(said('Are you a U.S. citizen?', YES_NO, BRAM), 'No');
  assert.equal(said('What is your citizenship status?', ['U.S. Citizen', 'Permanent Resident', 'Visa holder'], ADA), 'U.S. Citizen');
  assert.equal(said('Are you 18 years of age or older?', YES_NO, ADA), 'Yes', 'a role dated 2004 proves 18 or older');
  assert.equal(said('Are you 18 years of age or older?', YES_NO, BRAM), null, 'a role from 2023 proves nothing: the person answers');
  assert.equal(said('Do you currently hold an active security clearance?', YES_NO, ADA), 'Yes');
  assert.equal(said('Do you currently hold an active security clearance?', YES_NO, BRAM), 'No');
  assert.equal(said('What is your clearance level?', ['Confidential', 'Secret', 'Top Secret', 'None'], ADA), 'Secret');
  assert.equal(said('What is your clearance level?', ['Confidential', 'Secret'], { ...ADA, saved: [] }), null, 'no saved clearance answer: never guessed');
});

test('self-identification: only the standing answers; a blank one leaves the question to the person, and the prefer-not option is theirs only when they chose it', () => {
  const veteran = ['I identify as one or more of the classifications of protected veteran', 'I am not a protected veteran', 'I do not wish to answer'];
  assert.equal(said('Veteran Status', veteran, ADA), veteran[0]);
  assert.equal(said('Veteran Status', veteran, BRAM), veteran[1]);
  const disability = ['Yes, I have a disability', 'No, I do not have a disability', 'I do not want to answer'];
  assert.equal(said('Disability status', disability, ADA), disability[1]);
  assert.equal(said('Disability status', disability, BRAM), 'never:selfid-not-given', 'a blank standing answer is never a decline (1.80.5 chose "I do not want to answer")');
  assert.equal(said('Gender', ['Male', 'Female', 'Decline to self-identify'], ADA), 'Female');
  assert.equal(said('Gender', ['Male', 'Female', 'Decline to self-identify'], BRAM), 'never:selfid-not-given');
  const race = ['White (Not Hispanic or Latino)', 'Asian (Not Hispanic or Latino)', 'Hispanic or Latino', 'I prefer not to say'];
  assert.equal(said('Race/Ethnicity', race, ADA), 'Asian (Not Hispanic or Latino)');
  assert.equal(said('Race/Ethnicity', race, BRAM), 'never:selfid-not-given');
  assert.equal(said('Are you Hispanic or Latino?', YES_NO, ADA), 'No');
  assert.equal(said('What is your sexual orientation?', ['Heterosexual', 'Gay or lesbian', 'I prefer not to say'], ADA), 'never:selfid-not-given', 'she gave no sexual orientation');
  assert.equal(said('Do you identify as transgender?', ['Yes', 'No', 'Decline to answer'], ADA), 'never:selfid-not-given');
  assert.equal(said('Do you identify as transgender?', YES_NO, ADA), 'never:selfid-not-given');
  const chose = { ...BRAM, standing: { ...BRAM.standing, disabilityStatus: 'Prefer not to say', gender: 'Prefer not to say', race: 'Prefer not to say' } };
  assert.equal(said('Disability status', disability, chose), 'I do not want to answer', 'his own choice to decline');
  assert.equal(said('Gender', ['Male', 'Female', 'Decline to self-identify'], chose), 'Decline to self-identify');
  assert.equal(said('Race/Ethnicity', race, chose), 'I prefer not to say');
  assert.equal(said('Gender', ['Male', 'Female'], chose), 'never:selfid-not-given', 'no prefer-not option: his to answer');
});

test('location and work pattern: the Matching area and the job\'s distance answer relocation, office days and "within N miles"', () => {
  assert.equal(said('Are you willing to relocate?', YES_NO, ADA), 'Yes', 'the job is within her 50 miles');
  assert.equal(said('Are you willing to relocate?', YES_NO, BRAM), 'No', 'the job is far outside his 25 miles');
  assert.equal(said('Are you able to work in the office 3 days a week?', YES_NO, ADA), 'Yes');
  assert.equal(said('Are you able to work in the office 3 days a week?', YES_NO, BRAM), 'No');
  assert.equal(said('Do you live within 30 miles of one of our hubs?', YES_NO, ADA), 'Yes');
  assert.equal(said('Do you live within 30 miles of one of our hubs?', YES_NO, BRAM), 'No');
  assert.equal(said('Are you willing to relocate?', YES_NO, { ...ADA, job: { ...ADA.job, distanceMiles: null } }), 'No', 'no distance known: her Matching area never means moving (1.80.3)');
  assert.equal(said('Are you able to work in the office 3 days a week?', YES_NO, { ...ADA, job: { ...ADA.job, distanceMiles: null } }), null, 'office days with no distance known: hers');
  assert.equal(said('Which country do you currently reside in?', ['Canada', 'United States of America', 'Mexico'], ADA), 'United States of America');
  assert.equal(said('Which country do you currently reside in?', ['Canada', 'United States of America'], BRAM), 'Canada');
  assert.equal(said('Which state do you live in?', [], ADA), 'Illinois');
  assert.equal(said('What time zone are you in?', ['Eastern Time (ET)', 'Central Time (CT)', 'Pacific Time (PT)'], ADA), 'Central Time (CT)');
  assert.equal(said('What time zone are you in?', ['Eastern', 'Central'], { ...ADA, stateAbbrev: 'FL', state: 'Florida' }), null, 'a state split between two zones is the person\'s to say');
  assert.equal(said('Do you reside in any of the following states: CA, IL, NY?', YES_NO, ADA), 'Yes');
  assert.equal(said('Do you reside in any of the following states: CA, NY, TX?', YES_NO, ADA), 'No');
  assert.equal(said('Are you a citizen or resident of any of the following countries: Cuba, Iran, North Korea, Syria?', YES_NO, ADA), 'No');
  assert.equal(said('Where are you currently located?', [], ADA), 'Springfield, Illinois, United States');
});

test('career facts: names, current employer, past employment here, an area the record names, links; never a fact it does not hold', () => {
  assert.equal(said('First Name', [], ADA), 'Ada');
  assert.equal(said('Last Name', [], BRAM), 'Sample');
  assert.equal(said('Full legal name', [], ADA), 'Ada Q Example');
  assert.equal(said('Current employer', [], ADA), 'Example Freight Co');
  assert.equal(said('Have you ever worked for Northwind Traders?', YES_NO, ADA), 'Yes', 'Northwind Traders LLC is on her record');
  assert.equal(said('Have you ever worked for Northwind Traders?', YES_NO, BRAM), 'No');
  assert.equal(said('Do you have a higher education degree?', YES_NO, ADA), null, 'no degree on her record: the person\'s');
  assert.equal(said('Have you been employed by Northwind Traders, Inc. or any of its subsidiaries in the past?', YES_NO, ADA), 'Yes', 'the time after the verb');
  assert.equal(said('Have you been employed by Northwind Traders, Inc. or any of its subsidiaries in the past?', YES_NO, BRAM), 'No');
  assert.equal(said('Are you currently or have you ever provided services to Northwind Traders (or any of its subsidiaries) as a consultant or contractor?', YES_NO, BRAM), 'No', 'services as a consultant');
  assert.equal(said('Do you have experience with ERP systems?', YES_NO, ADA), 'Yes');
  assert.equal(said('Do you have experience with ERP systems?', YES_NO, BRAM), null, 'absence from a record is not a no');
  assert.equal(said('Do you have 5+ years of experience with SAP?', YES_NO, ADA), null, 'years with one skill are the person\'s to state');
  assert.equal(said('LinkedIn Profile', [], ADA), 'https://www.linkedin.com/in/ada-example');
  assert.equal(said('LinkedIn Profile', [], BRAM), null);
  assert.equal(said('Website', [], ADA), 'https://ada.example.test');
  assert.equal(said('Other website', [], ADA), null);
  assert.equal(said('Preferred name', [], ADA), 'never:never-not-in-record');
});

test('consents: terms only under the Attestations switch; a consent no standing answer settles, and every recording, is the person\'s; "why us" is theirs to write', () => {
  assert.equal(said('I acknowledge that I have read the privacy notice', ['I acknowledge'], ADA), 'I acknowledge');
  assert.equal(said('I acknowledge that I have read the privacy notice', ['I acknowledge'], BRAM), 'never:consent-needs-attestation');
  assert.equal(said('By checking this box I agree to the terms and conditions', [], ADA), 'Yes');
  assert.equal(said('I agree to receive text messages about my application', YES_NO, ADA), 'never:consent-not-given', 'even with terms attested, for a person without Text messages about my applications (1.80.5: No)');
  assert.equal(said('Would you like to join our talent community for future opportunities?', YES_NO, ADA), 'never:consent-not-given', '1.80.5: No');
  assert.equal(said('Do you consent to this interview being recorded?', ['Opt in to recording', 'Opt out of recording'], ADA), 'never:consent-not-given', '1.80.5: Opt out of recording');
  assert.equal(said('Why do you want to work at Northwind Traders?', [], ADA), null, 'the job\'s letter is Career\'s words: the person writes or approves it (1.80.5 typed the letter)');
  assert.equal(said('Why do you want to work at Northwind Traders?', [], BRAM), null, 'no letter: the person writes it');
  assert.equal(said('How did you hear about this job?', ['LinkedIn', 'Company website', 'Referral'], ADA), 'LinkedIn', 'her standing answer');
  assert.equal(said('How did you hear about this job?', ['Indeed', 'Company website', 'Referral'], BRAM), 'never:heard-not-given', 'he gave no answer: never "Company website" for him (1.80.5)');
  assert.equal(said('How did you hear about this job?', ['Indeed', 'Company website', 'Referral'], ADA), 'never:heard-not-given', 'her LinkedIn is not listed: never another source for her');
});

test('the job-source rule answers only where the person found the job, never an essay that says "hear about" or "learn about"', () => {
  for (const question of ['How did you first learn about Northwind as an employer?', 'Where did you find this job posting?', 'Referral source',
    'How did you find out about this role?', 'How Did You Hear About Us?']) {
    assert.equal(said(question, [], ADA), 'LinkedIn', question + ': her standing answer');
    assert.equal(said(question, [], BRAM), 'never:heard-not-given', question + ': he gave none, so it is his (1.80.5 said "Company careers website")');
  }
  for (const question of ['We\u2019d love to hear about something you built and operated in production. What problem did it solve?',
    'Tell us what you would like to learn about our platform in your first month', 'We want to hear about a time you disagreed with your manager']) {
    assert.equal(rules.settle(question, [], BRAM), null, question + ' stays the person\'s');
  }
});

test('never by rule: a check that a person is human and the facts no record holds stay the person\'s', () => {
  for (const question of ['What is 7 + 4?', 'Please solve: 3 x 5', 'Verify you are human', 'What is your earliest start date?', 'When can you start?',
    'What is your notice period?', 'Do you have any planned time off?', 'Are you bound by a non-compete agreement?']) {
    const got = rules.settle(question, [], ADA);
    assert.ok(got?.none && /^never-/.test(got.rule), question + ' is never answered by rule: ' + JSON.stringify(got));
    assert.equal(rules.answered(got), false);
  }
  assert.equal(rules.settle('Tell us about a project you are proud of', [], ADA), null, 'no rule settles it: the card stays the person\'s');
  assert.equal(rules.settle('', ['Yes'], ADA), null);
});

test('nothing names one person: the same question takes each person\'s own answer, and an empty record answers nothing', () => {
  const empty = { facts: {}, standing: {}, saved: [], attest: {}, roles: [], education: [], recordText: '', today: '2026-11-27' };
  for (const [question, options] of [['Are you legally authorized to work in the United States?', YES_NO], ['Will you require sponsorship?', YES_NO],
    ['Are you 18 or older?', YES_NO], ['Are you willing to relocate?', YES_NO], ['First name', []], ['What is your salary expectation?', []],
    ['Have you ever worked for Example Co?', YES_NO], ['Why do you want to join us?', []], ['What time zone are you in?', []],
    ['Do you have any relatives working for this company?', YES_NO], ['Any planned time off in the next 3 months?', YES_NO], ['What country are you based in?', []],
    ['Passport Country', []], ['Are you in an Americas time zone?', YES_NO], ['Province or Territory', ['Alberta', 'Not applicable']], ['Zip or postal code', []], ['E-mail', []],
    ['Can we contact you on WhatsApp?', YES_NO], ['WhatsApp number', []], ['Preferred messaging app', ['WhatsApp', 'Telegram', 'None']], ['Text me about my application', []],
    ['What is your sexual orientation?', []], ['Do you identify as transgender?', YES_NO], ['Pronouns', []], ['Do you identify as a member of the LGBTQ+ Community?', YES_NO],
    ['Gender', ['Male', 'Female', 'Decline to self-identify']], ['Veteran Status', ['I am not a protected veteran', 'I do not wish to answer']], ['How did you hear about us?', []],
    ['How did you hear about us?', ['LinkedIn', 'Company website', 'Other']], ['If other, please specify', []], ['Are you available for an in-person interview?', YES_NO]]) {
    const got = rules.settle(question, options, empty);
    assert.ok(!rules.answered(got), question + ' answers nothing from an empty record: ' + JSON.stringify(got));
  }
});

const STANDING_NO = { ...ADA, standing: { ...ADA.standing, relativesAtEmployer: 'No', plannedTimeOff: 'No' } };
const STANDING_YES = { ...ADA, standing: { ...ADA.standing, relativesAtEmployer: 'Yes', plannedTimeOff: 'Yes' } };
const OFF = 'Do you have more than 3 consecutive days scheduled off in the next 120 days?';

test('relatives at the employer: the standing answer, for every employer; anything else about relatives stays the person\'s', () => {
  assert.equal(said('Do you have any relatives currently working for Northwind Traders?', YES_NO, STANDING_NO), 'No');
  assert.equal(said('Do you have any relatives currently working for Northwind Traders?', YES_NO, STANDING_YES), 'Yes');
  assert.equal(said('Are you related to anyone employed by Northwind Traders?', [], STANDING_NO), 'No');
  assert.equal(said('Is anyone in your immediate family employed by this company?', YES_NO, STANDING_NO), 'No');
  assert.equal(said('Do you have relatives working in our office?', YES_NO, STANDING_YES), 'Yes', 'about relatives, never about office days');
  assert.equal(said('Are you related to anyone currently employed by Northwind Traders?', YES_NO, STANDING_NO), 'No', 'never her own past employment there');
  assert.equal(said('Do you have any relatives employed by a government agency?', YES_NO, STANDING_NO), 'never:never-relatives-the-persons', 'relatives somewhere else');
  assert.equal(said('Do you have any relatives working for this company? If yes, please list their names.', [], STANDING_YES), 'never:never-relatives-the-persons', 'their names are hers to give');
  assert.equal(said('Do you have any relatives working for this company? If yes, please list their names.', [], STANDING_NO), 'No');
  assert.equal(said('Do you have any relatives currently working for Northwind Traders?', YES_NO, ADA), 'never:never-relatives-the-persons', 'no standing answer: hers, as before');
});

test('three or more consecutive days off planned: no answers any run of three days or more, yes one of three or fewer; without it time off is never by rule', () => {
  assert.equal(said(OFF, YES_NO, STANDING_NO), 'No', '"in the next 120 days" is a window, never a run');
  assert.equal(said('Any planned time off in the next 3 months?', YES_NO, STANDING_NO), 'No');
  assert.equal(said('Any planned time off in the next 3 months?', YES_NO, STANDING_YES), 'Yes');
  assert.equal(said('Do you have 3 or more consecutive days off planned?', YES_NO, STANDING_YES), 'Yes');
  assert.equal(said('Do you have a week or more of vacation planned?', YES_NO, STANDING_NO), 'No');
  assert.equal(said(OFF, YES_NO, STANDING_YES), 'never:never-not-in-record', 'three days or more may not be more than three: hers to say');
  assert.equal(said('Do you have more than 1 day off planned?', YES_NO, STANDING_NO), 'never:never-not-in-record', 'none of three days says nothing of one or two');
  assert.equal(said('When is your planned vacation?', [], STANDING_NO), 'never:never-not-in-record', 'the dates are hers');
  assert.equal(said('Do you need time off for religious observance?', YES_NO, STANDING_NO), 'never:never-not-in-record');
  assert.equal(said(OFF, YES_NO, ADA), 'never:never-not-in-record', 'no standing answer: never by rule, as before');
  for (const question of ['What is your earliest start date?', 'What is your notice period?', 'Are you bound by a non-compete agreement?'])
    assert.equal(said(question, YES_NO, STANDING_NO), 'never:never-not-in-record', question + ' stays never');
});

test('the country, passport, location and time zone wordings the apply-all run met', () => {
  assert.equal(said('What country are you based in?', [], ADA), 'United States');
  assert.equal(said('What country are you based in?', [], BRAM), 'Canada');
  assert.equal(said('Please choose the country in which you are located.', ['Canada', 'United States of America', 'Mexico'], ADA), 'United States of America');
  assert.equal(said('Country of Residence', ['Canada', 'United States'], ADA), 'United States', 'as before');
  assert.equal(said('Passport Country', ['Canada', 'United States', 'Mexico'], ADA), 'United States', 'from her citizenship');
  assert.equal(said('Passport Country', ['Canada', 'United States'], BRAM), 'Canada');
  assert.equal(said('Passport Country', [], { ...ADA, standing: { ...ADA.standing, citizenship: '' } }), null, 'no citizenship answer: hers');
  assert.equal(said('Where are you currently located?', ['Chicago, IL', 'Springfield, IL', 'Other'], ADA), 'Springfield, IL');
  assert.equal(said('Where are you currently located?', [], ADA), 'Springfield, Illinois, United States', 'as before');
  assert.equal(said('Are you in an Americas time zone?', YES_NO, ADA), 'Yes');
  assert.equal(said('Are you in an Americas time zone?', [], ADA), 'Yes', 'a yes or a no, never her zone\'s name');
  assert.equal(said('Are you in an Americas time zone?', YES_NO, BRAM), 'Yes', 'Canada is in the Americas');
  assert.equal(said('Are you in an European time zone?', YES_NO, ADA), 'No');
  assert.equal(said('Are you in the Eastern or Central time zone?', YES_NO, ADA), 'Yes');
  assert.equal(said('Are you in the Pacific time zone?', YES_NO, ADA), 'No');
  assert.equal(said('Are you in a US time zone?', YES_NO, BRAM), null, 'Toronto keeps US Eastern time: his to say');
  assert.equal(said('Are you able to work Pacific time zone hours?', YES_NO, ADA), null, 'the hours she would work are hers to say');
  assert.equal(said('What time zone are you in?', ['Eastern Time (ET)', 'Central Time (CT)'], ADA), 'Central Time (CT)', 'as before');
});

test('an in-person interview, office days, arbitration and a consent in the question\'s own words', () => {
  assert.equal(said('Are you available to attend an in-person interview if requested', YES_NO, BRAM), 'never:never-interview-availability', 'no record holds it, and it is not the office days (1.80.5 said Yes)');
  assert.equal(said('Are you available to attend an in-person interview if requested', YES_NO, ADA), 'never:never-interview-availability');
  for (const question of ['Hybrid schedule', 'In-office days', 'Are you open to a hybrid schedule with 3 in-office days?',
    'Are you comfortable with the in-office days this role requires?', 'Please confirm you can work a hybrid schedule']) {
    assert.equal(said(question, YES_NO, ADA), 'Yes', question + ': the job is within her Matching area');
    assert.equal(said(question, YES_NO, BRAM), 'No', question + ': far outside his');
  }
  assert.equal(said('Arbitration Agreement', ['I agree'], ADA), 'I agree');
  assert.equal(said('Please review and acknowledge the arbitration agreement', ['I acknowledge'], ADA), 'I acknowledge');
  assert.equal(said('Arbitration Agreement', ['I agree'], BRAM), 'never:consent-needs-attestation', 'only under the Attestations switch');
  assert.equal(said('Have you ever been party to an arbitration?', YES_NO, ADA), null, 'a question about arbitration is no agreement');
  const verify = "We verify the employment history you give. By selecting 'Yes,' you acknowledge and consent to this verification.";
  assert.equal(said(verify, YES_NO, ADA), 'Yes');
  assert.equal(said(verify, YES_NO, BRAM), 'never:consent-needs-attestation');
  for (const question of ["Have you ever been convicted of a felony? By selecting 'Yes,' you acknowledge and consent to this verification.",
    'By checking this box I certify that I have never been convicted of a felony', 'Have you been arrested in the last 7 years? By answering you consent to a background check.'])
    assert.equal(said(question, YES_NO, ADA), 'never:never-criminal-record', question);
});

test('a province list outside Canada, the zip or postal code, the e-mail, and where she found the job before her profile links', () => {
  const full = { ...ADA, facts: { ...ADA.facts, email: 'ada@example.test', 'address.postal': '62701' } };
  assert.equal(said('Province or Territory', ['Alberta', 'Ontario', 'Not applicable'], ADA), 'Not applicable');
  assert.equal(said('Province', ['Alberta', 'Ontario', 'Outside Canada'], ADA), 'Outside Canada');
  assert.equal(said('Province or Territory', ['Alberta', 'Ontario', 'Not applicable'], BRAM), 'Ontario', 'his own province');
  assert.equal(said('Province or Territory', ['Alberta', 'Ontario'], ADA), null, 'no such choice: hers');
  assert.equal(said('Zip or postal code', [], full), '62701');
  assert.equal(said('Postal Code', [], full), '62701');
  assert.equal(said('E-mail', [], full), 'ada@example.test');
  assert.equal(said('Email address', [], full), 'ada@example.test');
  assert.equal(said('E-mail', [], ADA), null, 'a record without one answers nothing');
  assert.equal(said('Where did you find this job posting? (LinkedIn, Indeed, etc.)', [], ADA), 'LinkedIn', 'her standing answer, never her LinkedIn address');
  assert.equal(said('Where did you find this job posting?', [], BRAM), 'never:heard-not-given', 'he gave none: his, never his LinkedIn address either');
});

// ---- Career 1.80.3: the owner's Answers to review, employers renamed ------------------------------------------------
const groups = require('../lib/career-apply-record-groups.js');
const place = require('../lib/career-job-place.js');
/** Cora: a U.S. citizen in Florida (two time zones), a remote job, both Attestations on, travel up to 25%, a master's degree. */
const CORA = {
  facts: { 'name.first': 'Cora', 'name.last': 'Sample', 'name.full': 'Cora J Sample', 'address.postal': '32578', email: 'cora@example.test' },
  standing: { workAuthorization: 'Yes', sponsorship: 'No', citizenship: 'U.S. citizen', heard: 'Company careers website', relativesAtEmployer: 'No', travel: 'Up to 25%' },
  saved: [], attest: { terms: true, selfIdSignature: true },
  roles: [{ title: 'Founder', org: 'Sample Systems LLC', start: '2015-01', end: null }, { title: 'Solution Architect', org: 'Example Software Co', start: '2003-05', end: '2014-12' }],
  education: [{ school: 'Example College', degree: 'BS', field: 'Accounting', start: '1996', end: '2000' },
    { school: 'Sample State University', degree: 'Master of Science in Information Systems', field: null, start: '2008', end: '2010-05' }],
  recordText: 'Founder Sample Systems LLC Solution Architect Example Software Co', orgsText: 'Northwind Analytics . Contoso Bank',
  currentTitle: 'Founder', home: { near: 'Gainesville, FL', radiusMiles: 80, includeRemote: true },
  job: { company: 'Example Card', title: 'Platform Engineer', location: 'Remote', workplaceType: 'remote', distanceMiles: null, officeMiles: 2137 },
  country: 'United States', state: 'Florida', stateAbbrev: 'FL', city: 'Gainesville', letter: '', today: '2026-11-28', now: Date.UTC(2026, 10, 28, 17, 0),
};
/** Dev: a Canadian citizen with a city government role, no Attestations, no travel answer, no education, no Matching area. */
const DEV = {
  facts: { 'name.first': 'Dev', 'name.last': 'Example', 'name.full': 'Dev Example' }, standing: { workAuthorization: 'Yes', sponsorship: 'Yes', citizenship: 'Citizen of Canada' },
  saved: [], attest: { terms: false, selfIdSignature: false }, roles: [{ title: 'Planner', org: 'City of Toronto', start: '2012-01', end: null }], education: [],
  recordText: 'Planner City of Toronto', orgsText: '', currentTitle: 'Planner', home: null,
  job: { company: 'Example Card', title: 'Platform Engineer', location: 'Remote', workplaceType: 'remote', distanceMiles: null, officeMiles: null },
  country: 'Canada', state: 'Ontario', stateAbbrev: 'ON', city: 'Toronto', letter: '', today: '2026-11-28', now: Date.UTC(2026, 10, 28, 17, 0),
};

test('1.80.3 eligibility: work authorization headings, an employer\'s support to keep it, U.S. person statuses and an export-control list', () => {
  assert.equal(said('U.S. WORK AUTHORIZATION', [], CORA), 'Yes');
  assert.equal(said('U.S. WORK AUTHORIZATION', YES_NO, BRAM), null, 'a U.S. heading for a person in Canada: his');
  assert.equal(said('U.S. Work Authorization Status', ['U.S. Citizen', 'Green Card Holder', 'H-1B', 'Other'], CORA), 'U.S. Citizen', 'a status list: the citizen\'s');
  assert.equal(said('Will you, now or in the future, require Sample Vector\'s support to maintain that authorization?', [], CORA), 'No');
  assert.equal(said('Will you, now or in the future, require Sample Vector\'s support to maintain that authorization?', [], DEV), 'Yes');
  assert.equal(said('Do you provide support to maintain our service status page?', [], CORA), null, 'support of something else is no sponsorship');
  assert.equal(said('Are you a U.S. person?', YES_NO, CORA), 'Yes');
  const exportList = ['A United States citizen or national', 'A person lawfully admitted for permanent residence of the United States (i.e., “Green Card” holder)',
    'A person admitted as a refugee to the United States under 8 U.S.C. 1157', 'A person admitted as an asylee to the United States under 8 U.S.C. 1158', 'None of the above'];
  const exportControls = 'EXPORT CONTROLS - This position requires access to information and technology that is subject to U.S. export controls. Your responses to the questions below will be used solely to determine your eligibility under U.S. law to receive information and materials subject to U.S. export controls.';
  assert.equal(said(exportControls, exportList, CORA), 'A United States citizen or national');
  assert.equal(said(exportControls, [], CORA), null, 'a heading with no choices listed: answered once its choices are read');
  assert.equal(said(exportControls, exportList, DEV), null, 'a person who is not a U.S. citizen gives their own status');
  for (const status of ['U.S. non-citizen national', 'U.S. permanent resident (Green Card holder)', 'Individual granted asylum in the U.S.', 'Individual granted refugee status in the U.S.',
    'Are you a lawful permanent resident of the United States?']) {
    assert.equal(said(status, [], CORA), 'No', status);
    assert.equal(said(status, [], DEV), null, status + ': not a U.S. citizen, his to say');
  }
  assert.equal(said('Have you worked with refugees?', YES_NO, CORA), null, 'a question that only mentions a status');
  assert.equal(said('Ordinarily a resident of Russia or Belarus and not willing to relocate for a Example Data role', [], ADA), 'No', 'a sanctioned country, never relocation (1.80.2 said Yes from her near job)');
  assert.equal(said('Individual granted citizenship in a country other than Cuba, Iran, North Korea, or Syria', [], CORA), 'No', 'never her citizenship\'s words in a check box');
  assert.equal(said('Ordinarily a resident of Russia or Belarus', [], { ...DEV, country: 'Russia', standing: { ...DEV.standing, citizenship: 'Citizen of Russia' } }), null, 'her own country: hers');
  const snowflakeExportQ = 'Export Control Notice: Please indicate whether you are a U.S. person or a citizen of Cuba, Iran, North Korea, or Syria.';
  const snowflakeExportOpts = [
    'I am a U.S. person',
    'I am a citizen of Cuba, Iran, North Korea, or Syria AND I am NOT a U.S. person',
    'I am NOT a citizen of Cuba, Iran, North Korea, or Syria AND I am NOT a U.S. person',
  ];
  assert.equal(said(snowflakeExportQ, snowflakeExportOpts, CORA), 'I am a U.S. person', 'U.S. citizen picks I am a U.S. person, never a sanctioned-country clause holding NOT');
  assert.equal(said(snowflakeExportQ, snowflakeExportOpts, DEV), 'I am NOT a citizen of Cuba, Iran, North Korea, or Syria AND I am NOT a U.S. person', 'Canadian citizen picks non-sanctioned non-U.S. option, never citizen of Cuba');
});

test('1.80.3 the person\'s own government service: no from a record with no governmental role; relatives, interests and sanctions stay theirs', () => {
  const official = 'Are you a current government official or were you a government official in the last five years (e.g., employee of a government agency or a government owned/controlled company, holder of public office or a civil service position)?';
  assert.equal(said(official, [], CORA), 'No');
  assert.equal(said(official, ['No, I am not a current or former Government Official', 'Yes, I am a current Government Official', 'Yes, I am a former Government Official'], CORA),
    'No, I am not a current or former Government Official');
  assert.equal(said(official, YES_NO, DEV), null, 'a role at a city may be government service: his');
  assert.equal(said(official, YES_NO, { ...CORA, roles: [] }), null, 'no roles recorded: nothing to go on, and "public office" is no office to work from');
  const federal = 'B. Are you a current employee of the U.S. Federal Government who is either: (i) participating, directly or indirectly (including supervisory responsibilities), in a matter involving Example Workflow or its financial interests, e.g., in a contract competition or award process?';
  assert.equal(said(federal, YES_NO, CORA), 'No', 'the employer\'s financial interests, not hers; the list letter is no part of the question');
  assert.equal(said(federal, YES_NO, DEV), null, 'a government role: his, never read as past employment at the employer');
  assert.equal(said('A. Within the past 5 years, have you ever been an employee of the U.S. Federal Government?', YES_NO, DEV), null, '1.80.2 said No from the employer\'s name');
  assert.equal(said('CONFLICT OF INTEREST', YES_NO, CORA), 'No');
  assert.equal(said('Are you a close relative of a government official (i.e., child/step-child, spouse/partner, parent/guardian, aunt/uncle, first cousin, in-law)?', YES_NO, CORA),
    'never:never-relatives-the-persons', 'relatives working here is another question');
  assert.equal(said('To your knowledge, do you or a close relative currently hold a role, have a significant financial interest in, or maintain a close personal relationship with a senior leader at a company connected to Example Card that could create an actual or perceived conflict of interest?', YES_NO, CORA),
    'never:never-relatives-the-persons', 'it asks about her too: 1.80.2 answered it with Relatives working at the employer');
  assert.equal(said('E. Are you currently, or have you been previously, suspended/debarred, proposed for suspension/debarment, or declared ineligible for award of a contract by any Government entity?', YES_NO, CORA), null);
});

test('1.80.3 location: the city, the state or province, the zip of the residence and the working location as city and state', () => {
  assert.equal(said('City', [], ADA), 'Springfield');
  assert.equal(said('City', [], { ...ADA, city: '' }), null);
  assert.equal(said('Which state or province do you currently live in?', [], ADA), 'Illinois');
  assert.equal(said('Which state or province do you currently live in?', ['(US) Florida', '(US) Illinois', '(CA) Ontario'], ADA), '(US) Illinois');
  assert.equal(said('Which state or province do you currently live in?', [], BRAM), 'Ontario');
  assert.equal(said('What is the zip code of your primary residence?', [], CORA), '32578');
  assert.equal(said('Can you please confirm your working location? City and State', [], ADA), 'Springfield, Illinois');
});

test('1.80.3 education from the highest degree: school, degree, discipline, end month and year, highest level; a start date stays never', () => {
  assert.equal(said('School', [], CORA), 'Sample State University', 'the master\'s, listed after the bachelor\'s');
  assert.equal(said('Degree', [], CORA), 'Master of Science in Information Systems');
  assert.equal(said('Discipline', [], CORA), 'Information Systems', 'the words after "in"');
  // Words an Employment block asks too: education's only inside an Education block (1.80.13, career-apply-record-history.test.mjs).
  assert.equal(said('End date month', [], CORA), null, 'an end date in words Employment shares is no education answer alone');
  assert.equal(said('End date year', [], CORA), null, 'an end date in words Employment shares is no education answer alone');
  assert.equal(said('Graduation month', [], CORA), 'May');
  assert.equal(said('Graduation year', [], CORA), '2010');
  assert.equal(said('What is your highest level of education?', [], CORA), "Master's Degree");
  assert.equal(said('What is your highest level of education?', ['High School', "Associate's Degree", "Bachelor's Degree", "Master's Degree", 'Doctorate'], CORA), "Master's Degree");
  const bachelor = { ...CORA, education: [CORA.education[0]] };
  assert.equal(said('Discipline', [], bachelor), 'Accounting', 'as recorded');
  assert.equal(said('Graduation month', [], bachelor), null, 'the record holds the year alone');
  assert.equal(said('What is your highest level of education?', ["Bachelor's degree or equivalent", "Master's degree or equivalent"], bachelor), "Bachelor's degree or equivalent");
  assert.equal(said('Start date month', [], CORA), 'never:never-not-in-record');
  for (const question of ['School', 'Degree', 'Graduation year', 'What is your highest level of education?']) assert.equal(said(question, [], DEV), null, question + ': no education recorded');
});

test('1.80.3 a signature field under the signature switch, and today\'s date where the person lives, in the form\'s own form', () => {
  assert.equal(said('Name (Signature Field):', [], CORA), 'Cora J Sample');
  assert.equal(said('Name (Signature Field):', [], ADA), 'never:signature-needs-attestation', 'her signature switch is off');
  assert.equal(said('Do you have signature authority for contracts?', [], CORA), null, 'a question about a signature is no signature field');
  assert.equal(said("Today's date", [], CORA), '11/28/2026', 'both of Florida\'s zones say the 28th at 17:00 UTC');
  assert.equal(said("Today's date", [], { ...CORA, now: Date.UTC(2026, 10, 29, 5, 30) }), null, 'just after midnight in the east, still the 28th in the west of her state: hers');
  assert.equal(said("Today's date", [], { ...CORA, now: Date.UTC(2026, 10, 29, 5, 30), saved: [{ text: 'What time zone are you in?', value: 'Central Time (CT)' }] }), '11/28/2026', 'her own time zone settles it');
  assert.equal(said("Today's date (DD/MM/YYYY)", [], CORA), '28/11/2026');
  assert.equal(said('Date signed', [], ADA), 'never:signature-needs-attestation');
  assert.equal(said("Today's date", [], DEV), null, 'outside the United States with no time zone answer');
});

test('1.80.3 work pattern under the job criteria: relocation, office days by the posting\'s own place, travel, the camera', () => {
  const assistance = '[Relocation] Example Fleet will not provide relocation assistance for this role. Do you require relocation assistance?';
  assert.equal(said(assistance, YES_NO, ADA), 'No', '1.80.2 said Yes from her near job');
  assert.equal(said(assistance, [], CORA), 'No');
  assert.equal(said(assistance, [], DEV), null, 'no Matching area: his');
  for (const question of ['If applicable, would you consider relocating for a role with Example Workflow?', 'Are you open to relocation for this role?',
    'Our team currently operates in a select number of states. If you live outside of these areas, would you be open to relocating to an eligible location at your own expense?']) {
    assert.equal(said(question, [], { ...CORA, job: { ...CORA.job, officeMiles: null } }), 'No', question + ': her Matching area never means moving');
  }
  for (const question of ['Are you able to work from our office Monday, Tuesday, and Thursday, in alignment with our hybrid work model?', 'I am comfortable coming into an office at minimum 3 days a week.',
    'Are you able to work onsite from the listed work location?', 'Are you open to working in-person in one of our offices 25% of the time?',
    'Are you open to a hybrid schedule with in-office days on Monday, Wednesday, and Friday?', 'Are you willing to work from the Sample City office 3 days a week, for the full 8 hours of a typical business day?']) {
    assert.equal(said(question, [], CORA), 'No', question + ': the posting\'s office is 2,137 miles away');
    assert.equal(said(question, [], { ...CORA, job: { ...CORA.job, officeMiles: 12 } }), 'Yes', question + ': an office 12 miles away');
    assert.equal(said(question, [], { ...CORA, job: { ...CORA.job, officeMiles: null } }), null, question + ': no place known');
  }
  const firstWeek = 'Travel Expectation: We ask our new hires to join us in person for their first week in our NYC office to receive equipment and complete their I-9 verification. Travel expenses will be covered by Example Card.';
  assert.equal(said(firstWeek, [], CORA), 'Yes', 'a first week fits any allowance but None');
  assert.equal(said(firstWeek, ['Yes - I can legally travel to the NYC office during my first week of employment', 'No - I am unable to travel to the NYC office', 'Other - I will provide more details in the box below'], CORA),
    'Yes - I can legally travel to the NYC office during my first week of employment');
  assert.equal(said(firstWeek, [], { ...CORA, standing: { ...CORA.standing, travel: 'None' } }), 'No');
  assert.equal(said(firstWeek, [], DEV), null, 'no Travel for work answer: his');
  assert.equal(said('This role requires up to 50% travel. Are you willing to travel?', YES_NO, CORA), 'No', 'more than her 25%');
  assert.equal(said('This role requires up to 10% travel. Are you willing to travel?', YES_NO, CORA), 'Yes');
  assert.equal(said('Are you willing to travel?', YES_NO, CORA), null, 'no share and no short visit: hers');
  assert.equal(said('This role is 100% remote with occasional travel. Are you comfortable with occasional travel?', YES_NO, CORA), 'Yes', '"100% remote" is no share of travel');
  const camera = 'Our interviews require you to be on video. Can you confirm that you can keep your camera on for the entire duration of the interview?';
  assert.equal(said(camera, [], CORA), 'never:never-interview-camera', 'no record holds it (1.80.5 said Yes)');
  assert.equal(said(camera, YES_NO, DEV), 'never:never-interview-camera');
  assert.equal(said('Do you consent to this video interview being recorded?', YES_NO, CORA), 'never:consent-not-given', 'a recording is hers to consent to (1.80.5: No)');
});

test('1.80.3 past employment at every employer a question names; one the record names only as a client stays the person\'s', () => {
  const atNorthwind = { ...CORA, job: { ...CORA.job, company: 'Northwind Analytics' } };
  assert.equal(said('Are you currently or have you ever been employed by Northwind Analytics or contracted to provide services to Northwind Analytics?', YES_NO, atNorthwind), null,
    'her record names Northwind Analytics as a client: she may have been contracted there (1.80.2 said No)');
  assert.equal(said('Are you currently or have you ever been employed by Example Card or contracted to provide services to Example Card?', YES_NO, CORA), 'No');
  const atLocate = { ...CORA, job: { ...CORA.job, company: 'Example Locate' }, roles: [...CORA.roles, { title: 'Engineer', org: 'Sample Tag Inc', start: '2001-01', end: '2003-04' }] };
  assert.equal(said('Are you an existing employee at Example Locate, Sample Tag, or Contoso Tracker?', YES_NO, atLocate), 'Yes', 'Sample Tag is on her record');
  assert.equal(said('Are you an existing employee at Example Locate, Sample Tag, or Contoso Tracker?', YES_NO, { ...CORA, job: { ...CORA.job, company: 'Example Locate' } }), 'No');
  assert.equal(said('Are you a current Employee , Contractor, or Temporary Employee at Sample Energy?', [], { ...CORA, job: { ...CORA.job, company: 'Sample Energy' } }), 'No');
  assert.equal(said('Have you ever worked for us as a contractor?', YES_NO, { ...CORA, roles: [...CORA.roles, { title: 'Teller', org: 'US Bank', start: '1999-01', end: '2000-01' }] }), 'No',
    '"us" is never an employer\'s name');
  assert.equal(said('HISTORY WITH EXAMPLE DEFENSE', YES_NO, CORA), null, 'the question under that heading may be about applications: hers');
});

test('1.80.3 self-identification, consents and where the person found the job, in the new wordings', () => {
  assert.equal(said('Do you identify as a member of the LGBT2QIA+ community?', [], CORA), 'never:selfid-not-given', 'she gave no answer that says (1.80.5 typed "I don\'t wish to answer")');
  assert.equal(said('Do you identify as a member of the LGBT2QIA+ community?', ['Yes', 'No', 'I prefer not to answer'], CORA), 'never:selfid-not-given');
  assert.equal(said('I identify as transgender:', [], CORA), 'never:selfid-not-given');
  assert.equal(said('Processing of Personal Data', ['Acknowledge/Confirm'], CORA), 'Acknowledge/Confirm');
  assert.equal(said('Processing of Personal Data', ['Acknowledge/Confirm'], DEV), 'never:consent-needs-attestation');
  assert.equal(said('Do you have experience protecting personal data?', YES_NO, CORA), null, 'a question about personal data is no consent');
  assert.equal(said('I have acknowledged', [], CORA), 'Yes');
  assert.equal(said('Employment Agreement', YES_NO, CORA), null, 'an agreement she may be bound by is hers to say');
  for (const heading of ['AI Policy for Interviewers', 'AI Policy for Application']) {
    assert.equal(said(heading, YES_NO, CORA), 'Yes');
    assert.equal(said(heading, YES_NO, DEV), 'never:consent-needs-attestation');
  }
  assert.equal(said('Where have you learned about Example Fleet? Select all that apply.', [], DEV), 'never:heard-not-given', 'he gave none');
  assert.equal(said('Where have you learned about Example Fleet? Select all that apply.', [], CORA), 'Company careers website', 'her own standing answer');
  assert.equal(said('Where have you learned about Example Fleet? Select all that apply.', ['LinkedIn', 'Example Fleet blog or website', 'Podcast'], CORA), 'Example Fleet blog or website');
});

/** Example Data's two lists of check boxes as the run asked them: each choice its own card, in the page's order. */
const LIST_A = ['Citizen or permanent resident of Cuba, Iran, North Korea, or Syria', 'Ordinarily a resident of Cuba, Iran, North Korea, Syria or the Crimea, Donetsk, Luhansk, Zaporizhzhia, or Kherson regions of Ukraine',
  'Ordinarily a resident of Russia or Belarus and not willing to relocate for a Example Data role', 'None of the above'];
const LIST_B = ['U.S. citizen', 'U.S. non-citizen national', 'U.S. permanent resident (Green Card holder)', 'Individual granted asylum in the U.S.', 'Individual granted refugee status in the U.S.',
  'Individual granted citizenship in a country other than Cuba, Iran, North Korea, or Syria', 'Individual granted permanent residency in a country other than Cuba, Iran, North Korea, or Syria',
  'None of these apply to me', 'Not applicable (i.e., I selected “none of the above” for the prior question)'];
const boxes = (...texts) => texts.map((text) => ({ text, kind: 'checkbox' }));
const answersOf = (items, person) => Object.fromEntries([...groups.settleAll(items, person)].map(([key, found]) => [key, found.answer]));

test('a list of check boxes is one question: Example Data\'s two lists answered from a U.S. citizen\'s record', () => {
  const items = [{ text: 'Do you currently or have you previously worked for Example Data in the past?', kind: 'select' }, ...boxes(...LIST_A, ...LIST_B)];
  assert.deepEqual(groups.groupsOf(items).map((group) => group.labels.length), [4, 9], 'two lists, the second ending with its two "none" choices');
  const got = answersOf(items, CORA);
  assert.equal(got[rules.norm('None of the above')], 'Yes', 'no choice of the first list applies to her');
  assert.equal(got[rules.norm(LIST_B.at(-1))], 'Yes', 'she chose "none of the above" in the prior list');
  assert.equal(got[rules.norm('None of these apply to me')], 'No', 'Not applicable is her answer here, and the U.S. citizen choice applies to her');
  for (const text of [...LIST_A.slice(0, 3), ...LIST_B.slice(1, 7)]) assert.equal(got[rules.norm(text)], 'No', text);
  assert.equal(got[rules.norm('U.S. citizen')], 'Yes');
  for (const text of [...LIST_A, ...LIST_B]) assert.equal(rules.settle(text, [], CORA) && groups.sentinelKind(text) ? 'settled alone' : 'ok', 'ok', text + ': a "none" choice is never answered alone');
});

test('the choices the owner\'s Answers to review listed: the U.S. citizen choice already answered, the rest still one question each list', () => {
  // The record had answered the other choices before the run waited, so only these were raised, in the page's order, kinds unknown.
  const items = ['Ordinarily a resident of Russia or Belarus and not willing to relocate for a Example Data role', 'None of the above', 'U.S. non-citizen national',
    'U.S. permanent resident (Green Card holder)', 'Individual granted asylum in the U.S.', 'Individual granted refugee status in the U.S.', 'None of these apply to me',
    'Not applicable (i.e., I selected “none of the above” for the prior question)'].map((text) => ({ text }));
  const got = answersOf(items, CORA);
  assert.deepEqual(items.map(({ text }) => got[rules.norm(text)]), ['No', 'Yes', 'No', 'No', 'No', 'No', 'No', 'Yes']);
  assert.deepEqual(answersOf(items, DEV), { [rules.norm(items[0].text)]: 'No', [rules.norm('None of the above')]: 'Yes', [rules.norm(items.at(-1).text)]: 'Yes', [rules.norm('None of these apply to me')]: 'No' },
    'Dev is no U.S. citizen: his statuses are his, and so nothing else of the second list is settled');
});

test('a "none" choice waits for the person when a choice the record would tick may be hidden, and fields that only look like choices are never a list', () => {
  const statuses = boxes('U.S. non-citizen national', 'U.S. permanent resident (Green Card holder)', 'None of these apply to me');
  assert.equal(answersOf(statuses, CORA)[rules.norm('None of these apply to me')], undefined, 'the U.S. citizen choice the record ticks before it is raised may be in this list');
  assert.equal(answersOf(boxes('U.S. citizen', 'U.S. permanent resident (Green Card holder)', 'None of these apply to me'), CORA)[rules.norm('None of these apply to me')], 'No');
  const sanctioned = boxes('Citizen or permanent resident of Cuba, Iran, North Korea, or Syria', 'None of the above');
  assert.equal(answersOf(sanctioned, CORA)[rules.norm('None of the above')], 'Yes');
  assert.equal(answersOf(sanctioned, { ...CORA, country: 'Syria', standing: { ...CORA.standing, citizenship: 'Citizen of Syria' } })[rules.norm('None of the above')], undefined, 'her own country is on it: hers');
  const fields = [{ text: 'School' }, { text: 'Degree' }, { text: 'Discipline' }, { text: 'Are you open to relocation?' }];
  assert.deepEqual(groups.groupsOf(fields), [], 'no "none" choice: no list');
  assert.deepEqual(groups.groupsOf([{ text: 'School', kind: 'text' }, { text: 'None of the above', kind: 'checkbox' }]).map((group) => group.labels), [], 'a text box is never a list\'s choice');
});

test('the posting\'s own place: its city point, else the cities its place words name; a shared name counts only when every one is far', () => {
  const home = { lat: 39.7817, lon: -89.6501, radiusMiles: 80 };
  assert.ok(place.officeMiles({ location: 'San Francisco, CA / Remote' }, home) > 1500);
  assert.ok(place.officeMiles({ location: 'Remote-Friendly (Travel-Required) | San Francisco, CA | Seattle, WA' }, home) > 1500);
  assert.ok(place.officeMiles({ location: 'Des Moines, Iowa, us / Remote' }, home) > 200);
  assert.ok(place.officeMiles({ location: 'Decatur, Illinois, United States' }, home) < 60);
  assert.ok(place.officeMiles({ location: 'San Mateo / Remote' }, home) > 80, 'every San Mateo is far from home');
  for (const location of ['Remote', 'Remote - Texas', 'United States (Remote)', 'Remote - SF Bay Area', 'Europe / Remote']) assert.equal(place.officeMiles({ location }, home), null, location);
  assert.equal(place.officeMiles({ location: 'San Francisco, CA' }, null), null, 'no home');
  assert.ok(place.officeMiles({ lat: 39.8, lon: -89.6, location: 'Remote' }, home) < 10, 'the posting\'s own point');
});

// ---- Career 1.80.4: contact consents follow the person's own standing answers ------------------------------------------
/** Eva: yes to text messages about her applications and to employers contacting her about other roles, and no WhatsApp. */
const EVA = { ...ADA, standing: { ...ADA.standing, smsConsent: 'Yes', contactConsent: 'Yes', whatsapp: "I don't use WhatsApp" } };
/** Finn: no to both, and he uses WhatsApp. Gil: yes to text messages, and he uses WhatsApp. */
const FINN = { ...BRAM, standing: { ...BRAM.standing, smsConsent: 'No', contactConsent: 'No', whatsapp: 'I use WhatsApp' } };
const GIL = { ...EVA, standing: { ...EVA.standing, whatsapp: 'I use WhatsApp' } };
const TEXTS = ['I agree to receive text messages about my application', 'Do you consent to SMS updates about your application?', 'Text me about my application',
  'Mobile updates', 'Can we send you a text about your interview schedule?'];
const OTHER_ROLES = ['Would you like to join our talent community for future opportunities?', 'May we keep your information on file for other roles?',
  'I would like recruiters to contact me about future opportunities', 'Subscribe to our newsletter', 'I would like to receive marketing emails'];

test('1.80.4 text messages follow Text messages about my applications; with no answer they are the person\'s (1.80.7)', () => {
  for (const question of TEXTS) {
    assert.equal(said(question, YES_NO, EVA), 'Yes', question + ': she said yes');
    assert.equal(said(question, [], EVA), 'Yes', question + ': a check box');
    assert.equal(said(question, YES_NO, FINN), 'No', question + ': he said no');
  }
  for (const question of TEXTS.slice(0, 2)) assert.equal(said(question, YES_NO, ADA), 'never:consent-not-given', question + ': no standing answer, hers (1.80.5: No)');
  for (const question of TEXTS.slice(2)) assert.equal(rules.settle(question, [], ADA), null, question + ': no standing answer, still hers as before');
  assert.equal(said('I agree to receive text messages about my application', ['Opt in', 'Opt out'], EVA), 'Opt in');
  assert.equal(said('I agree to receive text messages about my application', ['Opt in', 'Opt out'], FINN), 'Opt out');
  for (const question of ['Mobile phone number for text messages', 'Mobile number (we may text you about interviews)'])
    assert.equal(rules.settle(question, [], EVA), null, question + ': a box for her number, never a yes');
});

test('1.80.4 talent communities, other roles, recruiters and marketing follow Employers may contact me about other roles', () => {
  for (const question of OTHER_ROLES) {
    assert.equal(said(question, YES_NO, EVA), 'Yes', question + ': she said yes');
    assert.equal(said(question, YES_NO, FINN), 'No', question + ': he said no');
  }
  for (const question of [OTHER_ROLES[0], ...OTHER_ROLES.slice(2)]) assert.equal(said(question, YES_NO, ADA), 'never:consent-not-given', question + ': no standing answer, hers (1.80.5: No)');
  assert.equal(rules.settle(OTHER_ROLES[1], YES_NO, ADA), null, 'no standing answer: hers, as before');
  const marketingTexts = 'I agree to receive marketing text messages';
  assert.equal(said(marketingTexts, YES_NO, EVA), 'Yes', 'both of her answers say yes');
  assert.equal(said(marketingTexts, YES_NO, { ...EVA, standing: { ...EVA.standing, contactConsent: '' } }), 'never:consent-not-given', 'yes to texts about her applications is no yes to marketing: hers');
  assert.equal(said(marketingTexts, YES_NO, { ...EVA, standing: { ...EVA.standing, contactConsent: 'No' } }), 'No');
});

test('1.80.4 WhatsApp: with "I don\'t use WhatsApp" a no or the list\'s none, a number box left to the person; with "I use WhatsApp" as her text-message answer', () => {
  const contact = 'Can we contact you on WhatsApp?';
  assert.equal(said(contact, YES_NO, EVA), 'No', 'she does not use it');
  assert.equal(said(contact, [], EVA), 'No');
  assert.equal(said(contact, ['Yes', 'No', 'I do not have WhatsApp'], EVA), 'I do not have WhatsApp', 'the list\'s own words for it');
  assert.equal(said('I agree to receive WhatsApp messages about my application', YES_NO, EVA), 'No');
  assert.equal(said('Do you use WhatsApp?', YES_NO, EVA), 'No');
  assert.equal(said('Preferred messaging app', ['WhatsApp', 'Telegram', 'None'], EVA), 'None');
  assert.equal(said('Which messaging app do you prefer?', ['WhatsApp', 'Signal', 'Not applicable'], EVA), 'Not applicable');
  assert.equal(said('Preferred messaging app', ['WhatsApp', 'Telegram', 'Signal'], EVA), null, 'no none choice: hers');
  for (const question of ['WhatsApp number', 'What is your WhatsApp number?', 'WhatsApp']) {
    assert.equal(said(question, [], EVA), 'never:never-whatsapp-number', question + ': never typed by rule, so an optional box stays empty and a required one is hers');
    assert.equal(said(question, [], GIL), 'never:never-whatsapp-number', question + ': Career does not know which number is his WhatsApp');
  }
  assert.equal(said(contact, YES_NO, GIL), 'Yes', 'he uses it and said yes to text messages');
  assert.equal(said(contact, YES_NO, FINN), 'No', 'he uses it and said no to text messages');
  assert.equal(said('Do you use WhatsApp?', YES_NO, GIL), 'Yes');
  assert.equal(said('Preferred messaging app', ['WhatsApp', 'Telegram', 'None'], GIL), null, 'his to choose');
  assert.equal(said('I agree to receive text messages or WhatsApp messages about my application', YES_NO, EVA), 'Yes', 'no WhatsApp is no reason to refuse her texts');
  assert.equal(said('May we contact you by phone or WhatsApp?', YES_NO, EVA), null, 'nor a phone call: hers to accept');
  assert.equal(said('Have you built WhatsApp integrations?', YES_NO, EVA), null, 'a question about her work, not her WhatsApp');
  for (const [question, options] of [[contact, YES_NO], ['Do you use WhatsApp?', YES_NO], ['WhatsApp number', []], ['Preferred messaging app', ['WhatsApp', 'Telegram', 'None']]])
    assert.equal(rules.settle(question, options, ADA), null, question + ': no standing answer, hers as before');
  assert.equal(said('I agree to receive WhatsApp messages about my application', YES_NO, ADA), 'never:consent-not-given', 'a WhatsApp consent with no standing answer: hers (1.80.5: No)');
});

test('1.80.4 a yes never covers more than the contact: a recording is the person\'s, terms need the Attestations switch, never a criminal record', () => {
  assert.equal(said('Do you consent to this interview being recorded?', YES_NO, EVA), 'never:consent-not-given', 'an interview recording is hers to consent to (1.80.5: No)');
  assert.equal(said('Do you consent to this call being recorded and to receive text messages about your application?', YES_NO, EVA), 'never:consent-not-given', 'a recording in it: hers');
  const termsToo = 'I agree to the Terms and Conditions and to receive text messages about my application';
  assert.equal(said(termsToo, YES_NO, EVA), 'Yes', 'her terms switch is on');
  assert.equal(said(termsToo, YES_NO, { ...EVA, attest: { terms: false, selfIdSignature: false } }), 'never:consent-not-given', 'terms without the switch: hers (1.80.5: No)');
  assert.equal(said('By checking this box I agree to receive text messages and certify that I have never been convicted of a felony', YES_NO, EVA), 'never:consent-not-given', 'never a yes about a criminal record, nor a no chosen for her');
});

// ---- Career 1.80.7: Career never answers with something the person did not give ----------------------------------------
/** Ivo: no sexual orientation, transgender or pronouns answer, and every other self-identification answer blank too. */
const IVO = { ...ADA, standing: { workAuthorization: 'Yes', sponsorship: 'No', citizenship: 'U.S. Citizen', heard: 'LinkedIn' } };
/** Juno: heterosexual or straight, not transgender, he/him, male, white and not Hispanic or Latino. */
const JUNO = { ...ADA, standing: { ...ADA.standing, gender: 'Male', race: 'White', hispanicLatino: 'No', sexualOrientation: 'Heterosexual/Straight', transgender: 'No', pronouns: 'He/him' } };
/** Kai: bisexual, transgender, they/them. Lena: gay or lesbian, not transgender, she/her. Moss: another orientation, not transgender. */
const KAI = { ...ADA, standing: { ...ADA.standing, gender: 'Female', sexualOrientation: 'Bisexual', transgender: 'Yes', pronouns: 'They/them' } };
const LENA = { ...ADA, standing: { ...ADA.standing, sexualOrientation: 'Gay or Lesbian', transgender: 'No', pronouns: 'She/her' } };
const MOSS = { ...ADA, standing: { ...ADA.standing, sexualOrientation: 'Another orientation', transgender: 'No' } };
/** The wordings of four application sites (employers renamed), each [question, options] as the run reads it. */
const GREENHOUSE = [['What sexual orientation do you most closely identify with?', []], ['Are you a person of transgender experience?', []], ['I identify as transgender:', []],
  ['Do you identify as a member of the LGBT2QIA+ community?', []],
  ['How would you describe your sexual orientation?', ['Heterosexual or straight', 'Gay or lesbian', 'Bisexual', 'Queer', 'I prefer to self-describe', "I don't wish to answer"]],
  ['Do you identify as transgender?', ['Yes', 'No', "I don't wish to answer"]]];
const LEVER = [['Sexual Orientation', ['Straight / Heterosexual', 'Bisexual', 'Gay', 'Lesbian', 'Queer', 'Pansexual', 'Asexual', 'Not listed', 'Prefer not to disclose']],
  ['Do you identify as a member of the LGBTQ+ Community?', ['Yes', 'No', 'Prefer not to disclose']], ['He/him', []], ['She/her', []], ['They/them', []], ['Use name only', []]];
const ASHBY = [['What pronouns would you like our team to use when addressing you?', ['He/him', 'She/her', 'They/them', 'Prefer not to say']], ['Preferred Pronouns', []],
  ['Sexual orientation', ['Straight/Heterosexual', 'Gay', 'Lesbian', 'Bisexual', 'Asexual', 'Pansexual', 'Queer', 'Other', 'I prefer not to say']]];
const WORKDAY = [['Sexual Orientation', ['Heterosexual', 'Gay', 'Lesbian', 'Bisexual', 'Asexual', 'Pansexual', 'Queer', 'Other', 'I do not wish to self-identify']],
  ['Do you identify as transgender?', ['Yes, I identify as transgender', 'No, I do not identify as transgender', 'I do not wish to self-identify']],
  ['Transgender', ['Yes, I am transgender', 'No, I am not transgender', 'I do not wish to self-identify']],
  ['Pronouns', ['He/Him/His', 'She/Her/Hers', 'They/Them/Theirs', 'Ze/Zir/Zirs', 'I do not wish to self-identify']]];
const ALL_SITES = [...GREENHOUSE, ...LEVER, ...ASHBY, ...WORKDAY];

test('1.80.7 no answer the person did not give: no sexual orientation, transgender or pronouns answer leaves every such question to them, on all four sites', () => {
  for (const [question, options] of ALL_SITES) {
    const got = rules.settle(question, options, IVO);
    assert.deepEqual(got, { rule: 'selfid-not-given', none: true }, `${question}: hers to answer (1.80.5 answered ${JSON.stringify(got)})`);
    assert.equal(rules.answered(got), false);
  }
  for (const [question, options] of [['Gender', ['Male', 'Female', 'Decline to self-identify']], ['Race/Ethnicity', ['White', 'Asian', 'I prefer not to say']],
    ['Are you Hispanic or Latino?', ['Yes', 'No', 'Decline to self-identify']], ['Veteran Status', ['I am not a protected veteran', 'I do not wish to answer']],
    ['Disability status', ['Yes, I have a disability', 'No, I do not have a disability', 'I do not want to answer']], ['Gender', []]])
    assert.equal(said(question, options, IVO), 'never:selfid-not-given', question + ': a blank answer is never a decline');
  // Juno's answers settle her own questions, never another kind's.
  assert.equal(said('Are you a protected veteran?', ['Yes', 'No', 'I do not wish to answer'], { ...JUNO, standing: { ...JUNO.standing, veteranStatus: '' } }), 'never:selfid-not-given');
});

test('1.80.7 the standing answers set: the form\'s own option on Greenhouse, Lever, Ashby and Workday', () => {
  const juno = ALL_SITES.map(([question, options]) => said(question, options, JUNO));
  assert.deepEqual(juno, ['Heterosexual', 'No', 'No', 'No', 'Heterosexual or straight', 'No',
    'Straight / Heterosexual', 'No', 'Yes', 'No', 'No', 'No',
    'He/him', 'He/him', 'Straight/Heterosexual',
    'Heterosexual', 'No, I do not identify as transgender', 'No, I am not transgender', 'He/Him/His']);
  assert.deepEqual(ALL_SITES.map(([question, options]) => said(question, options, KAI)), ['Bisexual', 'Yes', 'Yes', 'Yes', 'Bisexual', 'Yes',
    'Bisexual', 'Yes', 'No', 'No', 'Yes', 'No',
    'They/them', 'They/them', 'Bisexual',
    'Bisexual', 'Yes, I identify as transgender', 'Yes, I am transgender', 'They/Them/Theirs']);
  assert.equal(said('How would you describe your sexual orientation?', GREENHOUSE[4][1], LENA), 'Gay or lesbian', 'a list\'s combined choice');
  assert.equal(said('Sexual Orientation', LEVER[0][1], LENA), 'never:selfid-not-given', '"Gay" or "Lesbian" alone: hers to choose');
  assert.equal(said('Do you identify as a member of the LGBTQ+ Community?', LEVER[1][1], LENA), 'Yes');
  assert.equal(said('Pronouns', WORKDAY[3][1], LENA), 'She/Her/Hers');
  assert.equal(said('Sexual orientation', ['Heterosexual', 'Gay', 'Bisexual', 'Other', 'Prefer not to say'], MOSS), 'Other');
  assert.equal(said('Sexual Orientation', WORKDAY[0][1], MOSS), 'never:selfid-not-given', 'the list names orientations hers may be: hers to choose');
  assert.equal(said('What sexual orientation do you most closely identify with?', [], MOSS), 'never:selfid-not-given');
  assert.equal(said('Do you identify as a member of the LGBTQ+ Community?', LEVER[1][1], MOSS), 'never:selfid-not-given', 'neither answer says yes, and hers is not heterosexual');
  assert.equal(said('Sexual orientation', ['Heterosexual', 'Non-heterosexual', 'Prefer not to say'], JUNO), 'Heterosexual');
  assert.equal(said('Sexual orientation', ['Non-heterosexual', 'Gay or lesbian', 'Prefer not to say'], JUNO), 'never:selfid-not-given', '"Non-heterosexual" is never his answer');
  assert.equal(said('Gender Identity', ['Man', 'Woman', 'Non-binary', 'Not Listed', 'Prefer not to disclose'], JUNO), 'Man');
  assert.equal(said('Gender', ['Transgender male', 'Male', 'Female'], JUNO), 'Male');
  assert.equal(said('Gender', ['Transgender male', 'Transgender female', 'Cisgender'], { ...JUNO, standing: { ...JUNO.standing, transgender: '' } }), 'never:selfid-not-given');
  assert.equal(said('Do you identify as cisgender?', YES_NO, JUNO), 'Yes', 'the opposite question takes the opposite answer');
});

test('1.80.7 a chosen Prefer not to say is the person\'s own decline: the form\'s prefer-not option, the decline in words for a box, and no pronoun box ticked', () => {
  const NOT = { ...ADA, standing: { ...ADA.standing, sexualOrientation: 'Prefer not to say', transgender: 'Prefer not to say', pronouns: 'Prefer not to say', gender: 'Prefer not to say',
    race: 'Prefer not to say', hispanicLatino: 'Prefer not to say', veteranStatus: 'Prefer not to say', disabilityStatus: 'Prefer not to say' } };
  assert.deepEqual(ALL_SITES.map(([question, options]) => said(question, options, NOT)), ["I don't wish to answer", "I don't wish to answer", "I don't wish to answer", "I don't wish to answer",
    "I don't wish to answer", "I don't wish to answer", 'Prefer not to disclose', 'Prefer not to disclose', 'No', 'No', 'No', 'No', 'Prefer not to say', "I don't wish to answer",
    'I prefer not to say', 'I do not wish to self-identify', 'I do not wish to self-identify', 'I do not wish to self-identify', 'I do not wish to self-identify']);
  for (const [question, options, decline] of [['Gender', ['Male', 'Female', 'Decline to self-identify'], 'Decline to self-identify'], ['Race', ['White', 'Asian', 'I prefer not to say'], 'I prefer not to say'],
    ['Are you Hispanic or Latino?', ['Yes', 'No', 'Decline to self-identify'], 'Decline to self-identify'],
    ['Veteran Status', ['I identify as one or more of the classifications of protected veteran', 'I am not a protected veteran', 'I do not wish to answer'], 'I do not wish to answer'],
    ['Disability status', ['Yes, I have a disability', 'No, I do not have a disability', 'I do not want to answer'], 'I do not want to answer']])
    assert.equal(said(question, options, NOT), decline, question);
  assert.equal(said('Gender', ['Male', 'Female'], NOT), 'never:selfid-not-given', 'no prefer-not option: hers');
  assert.equal(said('Do you identify as a member of the LGBTQ+ Community?', LEVER[1][1], { ...NOT, standing: { ...NOT.standing, transgender: 'Yes' } }), 'Yes', 'her own yes to transgender says it');
  assert.equal(said('Preferred name and pronouns', [], NOT), 'never:selfid-not-given', 'the preferred name is hers to give');
});

test('1.80.7 the rule audit: how the person heard, an Other box, an in-person interview, the camera, a region, an accommodation, the sex at birth and combined choices', () => {
  assert.equal(said('How did you hear about this job?', ['Indeed', 'Company website', 'Referral'], IVO), 'never:heard-not-given', 'her LinkedIn is not listed (1.80.5: Company website)');
  assert.equal(said('How did you hear about this job?', ['Indeed', 'LinkedIn', 'Referral'], IVO), 'LinkedIn');
  assert.equal(said('How did you hear about this job?', [], BRAM), 'never:heard-not-given', 'he gave none (1.80.5: Company careers website)');
  assert.equal(said('How did you hear about us?', ['Indeed', 'Example Fleet careers page', 'Other'], { ...BRAM, standing: { ...BRAM.standing, heard: 'Company careers website' } }), 'Example Fleet careers page');
  assert.equal(said('How did you hear about us?', ['Indeed job board website', 'Other'], { ...BRAM, standing: { ...BRAM.standing, heard: 'Company careers website' } }), 'never:heard-not-given', 'a job board is not the employer\'s own site');
  assert.equal(said('How did you hear about us?', ['Example Fleet careers page', 'Other'], { ...BRAM, standing: { ...BRAM.standing, heard: 'Indeed website' } }), 'never:heard-not-given', 'his answer names a job board, never the employer\'s own site');
  for (const question of ['If other, please specify', 'Other (please specify)', 'Other'])
    assert.equal(rules.settle(question, [], ADA), null, question + ': no N/A typed for her (1.80.5: N/A)');
  assert.equal(said('Are you available to attend an in-person interview if requested?', YES_NO, ADA), 'never:never-interview-availability', '1.80.5: Yes');
  assert.equal(said('Can you confirm that you can keep your camera on for the entire duration of the interview?', YES_NO, ADA), 'never:never-interview-camera', '1.80.5: Yes');
  const berlin = { ...ADA, country: 'Germany', state: '', stateAbbrev: '', city: 'Berlin' };
  assert.equal(said('Where are you currently located?', ['North America', 'Europe', 'Asia Pacific'], berlin), null, 'never North America for a person in Germany (1.80.5: North America)');
  assert.equal(said('Where are you currently located?', ['North America', 'Europe', 'Asia Pacific'], ADA), 'North America', 'her own country\'s region');
  const disabled = { ...ADA, standing: { ...ADA.standing, disabilityStatus: 'Yes' } };
  assert.equal(said('Do you need an accommodation for a disability during the interview process?', YES_NO, disabled), 'never:selfid-not-given', 'having a disability is not needing an accommodation (1.80.5: Yes)');
  assert.equal(said('Disability status', ['Yes, I have a disability', 'No, I do not have a disability'], disabled), 'Yes, I have a disability');
  assert.equal(said('What was your sex assigned at birth?', ['Male', 'Female'], JUNO), 'Male', 'he said he is not transgender');
  assert.equal(said('What was your sex assigned at birth?', ['Male', 'Female'], { ...JUNO, standing: { ...JUNO.standing, transgender: '' } }), 'never:selfid-not-given', '1.80.5: Male');
  assert.equal(said('Are you transgender or non-binary?', YES_NO, JUNO), 'never:selfid-not-given', 'a no to transgender says nothing of non-binary');
  assert.equal(said('Are you transgender or non-binary?', YES_NO, KAI), 'Yes');
  const race = ['White (Not Hispanic or Latino)', 'Asian (Not Hispanic or Latino)', 'Hispanic or Latino', 'I prefer not to say'];
  assert.equal(said('Race/Ethnicity', race, { ...JUNO, standing: { ...JUNO.standing, hispanicLatino: '' } }), 'never:selfid-not-given', 'she never said "not Hispanic or Latino" (1.80.5 chose it)');
  assert.equal(said('Race/Ethnicity', [...race, 'White'], { ...JUNO, standing: { ...JUNO.standing, hispanicLatino: '' } }), 'White');
  assert.equal(said('Race/Ethnicity', race, JUNO), 'White (Not Hispanic or Latino)');
  assert.equal(said('Veteran Status', ['I am not a protected Veteran / I prefer not to answer', 'I identify as one or more of the Classifications of Protected Veteran Listed above'], BRAM),
    'I am not a protected Veteran / I prefer not to answer', 'his no in the form\'s own words');
});

test('1.80.7 a question about the person\'s work with a group, or one that only names it, is never answered with their own identity', () => {
  for (const [question, options] of [['Have you led gender equity initiatives?', []], ['Do you have experience working with veterans?', YES_NO],
    ['Have you supported LGBTQ+ employee resource groups?', YES_NO], ['Tell us about your work with transgender patients', []], ['Have you worked with people with disabilities?', YES_NO],
    ['Describe your experience supporting racial equity initiatives', []]])
    assert.equal(said(question, options, JUNO), 'never:selfid-not-identity', question + ' (1.80.5 answered some of these from his own answers)');
  assert.equal(said('Do you identify as gay?', YES_NO, JUNO), 'never:selfid-not-given', 'it names one orientation, not his');
  assert.equal(said('Do you identify as gay?', [], JUNO), 'never:selfid-not-given', 'never "Heterosexual" typed into a yes-or-no box');
  assert.equal(said('Do you use gender-neutral pronouns in your writing?', [], JUNO), 'never:selfid-not-given', 'no question about his pronouns');
  assert.equal(said('LGBTQ+ inclusive benefits matter to me when choosing an employer', YES_NO, KAI), 'never:selfid-not-given', 'no question about her identity');
  assert.equal(said('Are you a protected veteran?', ['Yes', 'No', 'I do not wish to answer'], BRAM), 'No', 'his own status');
  // A standard self-identification form's own words are no question about work.
  const disability = ['Yes, I have a disability (or previously had a disability)', 'No, I do not have a disability and have not had one in the past', 'I do not want to answer'];
  assert.equal(said('Voluntary Self-Identification of Disability: Form CC-305, Office of Federal Contract Compliance Programs. Do you have a disability?', disability, JUNO), disability[1]);
  assert.equal(said('Veteran Status: Are you a protected veteran? (Office of Federal Contract Compliance Programs)', ['Yes', 'No', 'I do not wish to answer'], BRAM), 'No');
  assert.equal(said('Please tell us your gender identity', ['Man', 'Woman', 'Non-binary', 'Prefer not to say'], JUNO), 'Man');
  // "Ethnicity" whose choices are Hispanic or Latino and not takes the Hispanic or Latino answer.
  assert.equal(said('Ethnicity', ['Hispanic or Latino', 'Not Hispanic or Latino', 'I do not wish to answer'], JUNO), 'Not Hispanic or Latino');
  assert.equal(said('Ethnicity', ['Hispanic or Latino', 'Not Hispanic or Latino'], { ...JUNO, standing: { ...JUNO.standing, hispanicLatino: '' } }), 'never:selfid-not-given');
});

test('1.80.7 the sent-answers audit: no salary figure, essay, consent, filler or guess the person never gave', () => {
  // Salary: a saved figure answers only its own question, as a saved answer; never copied into another (1.80.5: $175,000).
  const figure = { ...IVO, saved: [{ text: 'What is your desired salary?', value: '$175,000' }] };
  for (const question of ['What are your salary requirements?', 'What are your salary expectations for this role?', 'What is your desired salary?', 'Compensation expectations'])
    assert.equal(said(question, [], figure), 'never:never-pay-figure', question);
  assert.equal(said('What is your annual base salary expectation in USD', ['$150K - $175K', '$175K - $200K'], figure), 'never:never-pay-figure');
  // Written answers: never the job's letter in Career's words (1.80.5: why-us-letter).
  assert.equal(said('Why are you interested in this job at Sample Systems?', [], { ...IVO, letter: 'Sample Systems needs reliable agentic workflows.' }), null);
  // Consents only from the standing answers (1.80.5: Opt out of recording, and No to recruiting texts).
  assert.equal(said('Interview Recording Consent', ['Opt in to recording', 'Opt out of recording'], IVO), 'never:consent-not-given');
  const texts = 'By selecting YES, I consent to receive recruiting SMS messages from Example Health at the phone number provided';
  assert.equal(said(texts, YES_NO, IVO), 'never:consent-not-given');
  assert.equal(said(texts, YES_NO, { ...IVO, standing: { ...IVO.standing, smsConsent: 'Yes' } }), 'Yes', 'his own yes to text messages');
  assert.equal(said(texts, YES_NO, { ...IVO, standing: { ...IVO.standing, smsConsent: 'No' } }), 'No', 'his own no');
  // Fillers and guesses: no N/A, no "Other" for where he heard, no phone type, no yes the record does not hold to its end.
  assert.equal(rules.settle('If Other, please explain:', [], IVO), null, '1.80.5 typed N/A');
  const nowhere = { ...IVO, standing: { ...IVO.standing, heard: '' } };
  assert.equal(said('How Did You Hear About Us?', ['LinkedIn', 'Indeed', 'Other'], nowhere), 'never:heard-not-given', '1.80.5 chose Other');
  assert.equal(said('How did you hear about Example Flow?', ['Company Website or Blog', 'LinkedIn', 'Other'], nowhere), 'never:heard-not-given', '1.80.5 chose the company website');
  const website = { ...IVO, standing: { ...IVO.standing, heard: 'Website' } };
  assert.equal(said('How did you hear about Example Flow?', ['Company Website or Blog', 'LinkedIn', 'Other'], website), 'Company Website or Blog', 'his own answer, Website');
  assert.equal(said('Details', [], website), null, 'a box that names nothing he answered stays his');
  assert.equal(said('How did you hear about this position?', ['Example Defense Career Site', 'Indeed', 'Other'], website), 'Example Defense Career Site');
  assert.equal(rules.settle('Phone Device Type', ['Mobile', 'Home', 'Work'], IVO), null, 'no rule types a phone type: only the standing answer, as a packet fact');
  assert.equal(said('Have you worked with with ERP systems (e.g. NetSuite, Sage Intacct, Microsoft Dynamics, Oracle Fusion) and finance/accounting workflows?', YES_NO, ADA), null);
  assert.equal(said('Do you have experience with SAP ERP payroll scheduling and office systems and freight and NetSuite?', YES_NO, ADA), null, 'NetSuite is past what 1.80.5 read (its first 60 letters): a yes it never held');
  assert.equal(said('Do you have experience with SAP ERP?', YES_NO, ADA), 'Yes', 'everything it names is in her record');
  assert.equal(said('Do you have experience with office scheduling systems?', YES_NO, BRAM), null, 'his experience, never the job\'s office days (1.80.5: No from the job\'s distance)');
  // A wrong value: "First and Last Name" is the whole name (1.80.5 gave the last name alone).
  assert.equal(said('First and Last Name', [], ADA), 'Ada Q Example');
  assert.equal(said('First & Last Name', [], ADA), 'Ada Q Example');
  assert.equal(said('Last Name', [], ADA), 'Example');
  // Profile links only from the person's own (the Website and GitHub standing answers reach the view as links.website and links.github).
  const links = { ...IVO, facts: { ...IVO.facts, 'links.github': 'https://github.com/ivo-example', 'links.website': 'ivo.example.test' } };
  assert.equal(said('GitHub', [], links), 'https://github.com/ivo-example');
  assert.equal(said('Personal website', [], links), 'ivo.example.test');
  assert.equal(said('GitHub URL', [], { ...IVO, facts: {} }), null, 'none given: his');
  assert.equal(said('Website', [], { ...IVO, facts: {} }), null);
});

test('a recorded degree answers whether the person holds a higher education degree', () => {
  assert.equal(said('Do you have a higher education degree?', YES_NO, CORA), 'Yes', 'a BS and an MS on her record');
  assert.equal(said('Do you have a college degree?', YES_NO, CORA), 'Yes');
  assert.equal(said("Do you have a bachelor's degree?", YES_NO, CORA), 'Yes');
});

test('a residence box is ticked only when it names the person\'s own state', () => {
  const question = 'If you are a resident of the European Union (EU), United Kingdom (UK), or the state of California, please check this box.';
  assert.equal(said(question, [], CORA), 'No', 'Cora lives in Florida');
  assert.equal(said('If you are a resident of the state of Florida, please check this box.', [], CORA), 'Yes');
});

