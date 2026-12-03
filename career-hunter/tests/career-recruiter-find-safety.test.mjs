/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Review 1310: search results at any LinkedIn path or subdomain
 * never reach the page reader; eligible pages on other hosts still do. Only injected search/read fixtures.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const finder = require('../lib/career-recruiter-find.js');
const now = () => Date.parse('2026-12-02T12:00:00Z');

/** Run the real finder on one named synthetic search result with no external calls. */
async function searchResult(url) {
  const reads = [];
  const web = {
    search: async () => ({ results: [{ title: 'Alex Fixture - Recruiter - Example Staffing | LinkedIn', url, snippet: '' }] }),
    read: async (request) => { reads.push(request.url); return { status: 200, content: 'alex.fixture@example.test' }; },
  };
  const result = await finder.find(web, [{ query: 'synthetic recruiter', why: 'fixture' }], [], now(), now);
  return { reads, result };
}

test('a LinkedIn language path, mobile profile, public profile or post is never read', async () => {
  for (const url of ['https://www.linkedin.com/in/alex-fixture/en', 'https://m.linkedin.com/in/alex-fixture',
    'https://www.linkedin.com/pub/alex-fixture/1/2/3', 'https://www.linkedin.com/posts/alex-fixture',
    'https://linkedin.com/in/alex-fixture', 'https://WWW.LINKEDIN.COM./posts/alex-fixture']) {
    const { reads, result } = await searchResult(url);
    assert.equal(result.found.length, 1, 'the named recruiter is retained from the search result');
    assert.deepEqual(reads, [], url);
    assert.ok(!result.found[0].contact_email, 'no address is invented from an unread page');
  }
});

test('another site still supplies the named recruiter’s email through the reader', async () => {
  for (const url of ['https://people.example.test/alex', 'https://linkedin.com.example.test/alex']) {
    const { reads, result } = await searchResult(url);
    assert.deepEqual(reads, [url]);
    assert.equal(result.found[0].contact_email, 'alex.fixture@example.test');
  }
});
