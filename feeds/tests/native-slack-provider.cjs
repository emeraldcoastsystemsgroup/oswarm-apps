/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Supply deterministic Slack replies at the disposable Native egress boundary without any network access.
 */
'use strict';

const assert = require('node:assert/strict');
const { createEgressFetch: bridgeFetch } = require('./egress_fetch.shipped.js');

const replies = {
  'users.conversations'(url) {
    assert.equal(url.searchParams.get('types'), 'public_channel,private_channel,im,mpim');
    if (!url.searchParams.get('cursor')) return { channels: [], response_metadata: { next_cursor: 'fixture-next' } };
    assert.equal(url.searchParams.get('cursor'), 'fixture-next');
    return { channels: [{ id: 'CABOUT', name: 'release-checks' }, { id: 'DABOUT', is_im: true, user: 'UABOUT' },
      { id: 'CDENIED', name: 'excluded' }] };
  },
  'conversations.history'(url) {
    assert.equal(url.searchParams.get('limit'), '15');
    const source = url.searchParams.get('channel');
    if (source === 'CDENIED') return { ok: false, error: 'not_in_channel' };
    const time = '1796304000.000100';
    const text = source === 'CABOUT' ? 'Synthetic release checklist is ready.' : 'Synthetic private reply is ready.';
    assert.ok(source === 'CABOUT' || source === 'DABOUT');
    const row = { type: 'message', user: 'UABOUT', ts: time, text };
    return { messages: [row, row, { ...row, subtype: 'channel_join', text: 'Synthetic join must stay out' }] };
  },
  'users.info'(url) {
    assert.equal(url.searchParams.get('user'), 'UABOUT');
    return { user: { profile: { display_name: 'Fixture teammate' } } };
  },
};

function createEgressFetch(host) {
  return bridgeFetch(async (_kind, { name, input }) => {
    assert.equal(name, 'http.fetch');
    assert.equal(input.method, 'GET');
    assert.equal(input.body, undefined);
    assert.deepEqual(input.headers, {});
    const url = new URL(input.url);
    assert.equal(url.origin, 'https://slack.com');
    const action = url.pathname.replace(/^\/api\//, '');
    assert.ok(Object.hasOwn(replies, action));
    const body = replies[action](url);
    return { status: 200, body: JSON.stringify({ ok: true, ...body }) };
  });
}

module.exports = { createEgressFetch };
