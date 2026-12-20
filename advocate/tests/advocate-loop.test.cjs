'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { checkAction, decide, nextWakeMinutes, mayApprove, currentGate } = require('../lib/advocate-loop');

const GATES = [
  { id: 'g0', sequence: 0, name: 'Designs approved', status: 'approved', scope_allowed: ['research', 'draft'], exit_criteria: ['designs'] },
  { id: 'g1', sequence: 1, name: 'UX and intake approved', status: 'working', scope_allowed: ['research', 'draft', 'build_preview'], exit_criteria: ['handyman_preview', 'cleaning_preview', 'quote_preview'] },
  { id: 'g2', sequence: 2, name: 'Accounts and spend approved', status: 'locked', scope_allowed: ['prepare_checklist'], exit_criteria: ['spend_approved'] },
];
const evidence = (criterion) => ({ kind: 'evidence', gate_id: 'g1', criterion });
const progress = { outcome: 'progress', on_task: true };
const noChange = { outcome: 'no_change', on_task: true };

test('the current gate is the first one not yet approved', () => {
  assert.equal(currentGate(GATES).id, 'g1');
});

test('actions outside the current gate, and owner-only actions, are refused', () => {
  const gate = currentGate(GATES);
  assert.equal(checkAction(gate, 'build_preview').allowed, true);
  assert.equal(checkAction(gate, 'prepare_checklist').allowed, false);
  assert.equal(checkAction(gate, 'spend').allowed, false);
  assert.equal(checkAction(gate, 'go_live').allowed, false);
  assert.equal(checkAction({ ...gate, status: 'ready_for_review' }, 'draft').allowed, false);
});

test('a gate is ready for review only when every exit criterion has evidence', () => {
  const partial = decide({ gates: GATES, items: [evidence('handyman_preview'), { kind: 'task', gate_id: 'g1', status: 'open', title: 'cleaning site' }], recentCycles: [progress] });
  assert.equal(partial.kind, 'work');
  const full = decide({ gates: GATES, items: ['handyman_preview', 'cleaning_preview', 'quote_preview'].map(evidence), recentCycles: [progress] });
  assert.equal(full.kind, 'gate_ready');
  const waiting = decide({ gates: GATES.map((g) => (g.id === 'g1' ? { ...g, status: 'ready_for_review' } : g)), items: [], recentCycles: [] });
  assert.equal(waiting.kind, 'wait_for_owner');
});

test('an agent with no progress for four wakes escalates; three off-task wakes force a re-plan', () => {
  const items = [{ kind: 'task', gate_id: 'g1', status: 'open' }];
  assert.equal(decide({ gates: GATES, items, recentCycles: [noChange, noChange, noChange, noChange] }).kind, 'escalate');
  const offTask = { outcome: 'progress', on_task: false };
  assert.equal(decide({ gates: GATES, items, recentCycles: [offTask, offTask, offTask] }).kind, 'replan');
  assert.equal(decide({ gates: GATES.map((g) => ({ ...g, status: 'approved' })), items: [], recentCycles: [] }).kind, 'idle');
});

test('wake cadence: 30 minutes by day, 2 hours overnight, slower on a low quota, never under 15', () => {
  assert.equal(nextWakeMinutes({ hourLocal: 10, quotaRemainingPct: 80 }), 30);
  assert.equal(nextWakeMinutes({ hourLocal: 2, quotaRemainingPct: 80 }), 120);
  assert.equal(nextWakeMinutes({ hourLocal: 10, quotaRemainingPct: 20 }), 60);
  assert.equal(nextWakeMinutes({ hourLocal: 10, quotaRemainingPct: 5 }), 120);
  assert.equal(nextWakeMinutes({ hourLocal: 10, quotaRemainingPct: 80 }, { businessMinutes: 5 }), 15);
});

test('only the owner, as a person, may approve a gate or money', () => {
  assert.equal(mayApprove({ kind: 'person', isOwner: true }), true);
  assert.equal(mayApprove({ kind: 'person', isOwner: false }), false);
  assert.equal(mayApprove({ kind: 'bot', isOwner: true }), false);
  assert.equal(mayApprove({ kind: 'service', isOwner: true }), false);
});
