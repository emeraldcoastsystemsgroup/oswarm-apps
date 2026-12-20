'use strict';

/** Actions that always need the owner, whatever gate is current. */
const OWNER_ONLY_ACTIONS = new Set(['spend', 'approve_gate', 'go_live', 'change_charter']);

/**
 * @typedef {{ id: string, sequence: number, name: string, status: 'locked'|'working'|'ready_for_review'|'approved'|'changes_requested',
 *   scope_allowed: string[], exit_criteria: string[] }} Gate
 * @typedef {{ kind: string, gate_id?: string, status?: string, title?: string, criterion?: string }} WorkspaceItem
 * @typedef {{ outcome: 'progress'|'no_change'|'blocked'|'gate_ready'|'escalated', on_task: boolean }} Cycle
 */

/**
 * The gate agents are working in now: the first gate that is not approved.
 * @param {Gate[]} gates
 * @returns {Gate|null}
 */
function currentGate(gates) {
  return [...gates].sort((a, b) => a.sequence - b.sequence).find((g) => g.status !== 'approved') || null;
}

/**
 * Whether an action kind is allowed now. Owner-only actions are never allowed to an agent.
 * @param {Gate|null} gate
 * @param {string} actionKind
 * @returns {{ allowed: boolean, reason: string }}
 */
function checkAction(gate, actionKind) {
  if (OWNER_ONLY_ACTIONS.has(actionKind)) return { allowed: false, reason: `${actionKind} needs the owner's approval` };
  if (!gate) return { allowed: false, reason: 'the charter has no open gate' };
  if (gate.status === 'ready_for_review') return { allowed: false, reason: `gate "${gate.name}" is waiting for the owner` };
  if (!gate.scope_allowed.includes(actionKind)) return { allowed: false, reason: `"${actionKind}" is outside gate "${gate.name}"` };
  return { allowed: true, reason: 'in scope' };
}

/**
 * Exit criteria of a gate that have recorded evidence in the workspace.
 * @param {Gate} gate
 * @param {WorkspaceItem[]} items
 * @returns {{ met: string[], missing: string[] }}
 */
function exitProgress(gate, items) {
  const evidenced = new Set(items.filter((i) => i.kind === 'evidence' && i.gate_id === gate.id && i.criterion).map((i) => i.criterion));
  const met = gate.exit_criteria.filter((c) => evidenced.has(c));
  return { met, missing: gate.exit_criteria.filter((c) => !evidenced.has(c)) };
}

/**
 * Count the most recent cycles in a row that made no progress.
 * @param {Cycle[]} recentNewestFirst
 * @returns {number}
 */
function stuckCount(recentNewestFirst) {
  let count = 0;
  for (const cycle of recentNewestFirst) {
    if (cycle.outcome === 'progress' || cycle.outcome === 'gate_ready') break;
    count += 1;
  }
  return count;
}

/**
 * Decide what one wake should do. Deterministic: same inputs, same decision.
 * @param {{ gates: Gate[], items: WorkspaceItem[], recentCycles: Cycle[], stuckLimit?: number, driftLimit?: number }} state
 * @returns {{ kind: 'idle'|'gate_ready'|'wait_for_owner'|'escalate'|'replan'|'work', gate: Gate|null, reason: string, task?: WorkspaceItem }}
 */
function decide(state) {
  const gate = currentGate(state.gates);
  if (!gate) return { kind: 'idle', gate: null, reason: 'every gate is approved; the charter is done' };
  if (gate.status === 'ready_for_review') return { kind: 'wait_for_owner', gate, reason: `gate "${gate.name}" is waiting for the owner` };
  const progress = exitProgress(gate, state.items);
  if (progress.missing.length === 0) return { kind: 'gate_ready', gate, reason: 'every exit criterion has evidence' };
  const stuck = stuckCount(state.recentCycles);
  if (stuck >= (state.stuckLimit ?? 4)) return { kind: 'escalate', gate, reason: `no progress in ${stuck} wakes; send the owner a decision brief` };
  const drifting = state.recentCycles.slice(0, state.driftLimit ?? 3).filter((c) => !c.on_task).length;
  if (drifting >= (state.driftLimit ?? 3)) return { kind: 'replan', gate, reason: 'recent work did not serve the goal; re-plan inside the gate' };
  const task = state.items.find((i) => i.kind === 'task' && i.gate_id === gate.id && i.status !== 'done');
  if (!task) return { kind: 'replan', gate, reason: `no open task covers: ${progress.missing.join(', ')}` };
  return { kind: 'work', gate, task, reason: `next task toward: ${progress.missing.join(', ')}` };
}

/**
 * Minutes until the next wake. Business hours wake faster; a low quota slows the loop.
 * The kernel floor for recurring Jarvis actions is 15 minutes.
 * @param {{ hourLocal: number, quotaRemainingPct: number }} now
 * @param {{ businessMinutes?: number, overnightMinutes?: number, businessStart?: number, businessEnd?: number }} [policy]
 * @returns {number}
 */
function nextWakeMinutes(now, policy = {}) {
  const start = policy.businessStart ?? 7;
  const end = policy.businessEnd ?? 20;
  let minutes = now.hourLocal >= start && now.hourLocal < end ? (policy.businessMinutes ?? 30) : (policy.overnightMinutes ?? 120);
  if (now.quotaRemainingPct < 10) minutes *= 4;
  else if (now.quotaRemainingPct < 25) minutes *= 2;
  return Math.max(15, minutes);
}

/**
 * Only the owner may approve a gate or a spend brief. Never a bot, never a service principal.
 * @param {{ kind: 'person'|'bot'|'service', isOwner: boolean }} actor
 * @returns {boolean}
 */
function mayApprove(actor) {
  return actor?.kind === 'person' && actor.isOwner === true;
}

module.exports = { OWNER_ONLY_ACTIONS, currentGate, checkAction, exitProgress, stuckCount, decide, nextWakeMinutes, mayApprove };
