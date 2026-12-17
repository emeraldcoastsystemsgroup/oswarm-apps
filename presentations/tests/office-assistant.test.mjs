import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {draftSnapshot} from '../tools/office-assistant.mjs';

test('proposal baseline detects outline, format, title, subtitle and theme changes', () => {
  const draft={kind:'pptx',title:'Review',subtitle:'Q3',outline:'Goal\nOriginal',theme:'aurora'};
  const before=draftSnapshot(draft);
  assert.equal(before,draftSnapshot({...draft}));
  for(const field of Object.keys(draft)) assert.notEqual(before,draftSnapshot({...draft,[field]:'changed'}));
});

test('concierge prompt bar keeps Generate a draft without a duplicate greyed RP-ALL-01 Summarize chip', () => {
  const design = readFileSync(new URL('../tools/office/design.mjs', import.meta.url), 'utf8');
  assert.match(design, /make\('button','office-chip','Generate a draft'\)/);
  assert.doesNotMatch(design, /planned\(['"]RP-ALL-01['"]/);
});
