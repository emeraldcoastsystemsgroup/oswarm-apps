
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createProfileStore, emptyProfile, ownProfileActor } from './profile-store.mjs';
import {
  buildCardsJsonExport,
  buildCardsSummary,
  cardsToCsv,
  cardsToMarkdown,
  filterRedactedCards,
  findCallerOverrideHeader,
  parseCardsExportQuery,
} from './cards-export.mjs';

const require = createRequire(import.meta.url);
const express = require('express');
const { Router } = express;

const ALLOWED_QUERIES = new Set(['v', 'audience', 'tab', 'profile']);
const VALID_TABS = new Set(['recall', 'cards', 'asks', 'people', 'trends']);
const ASSETS = new Map([
  ['person-model.css', { file: 'person-model.css', type: 'text/css; charset=utf-8' }],
  ['person-model.js', { file: 'person-model.js', type: 'text/javascript; charset=utf-8' }],
]);

function resolvePackageRoot(ctx) {
  if (ctx && typeof ctx.appPackageDir === 'string' && ctx.appPackageDir.trim()) {
    return fs.realpathSync(ctx.appPackageDir);
  }
  return fs.realpathSync(path.resolve(import.meta.dirname, '..'));
}

function readToolAsset(packageRoot, fileName) {
  const toolsDir = path.join(packageRoot, 'tools');
  const resolved = fs.realpathSync(path.join(toolsDir, fileName));
  const rel = path.relative(toolsDir, resolved);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error('asset escapes tools root');
  }
  return fs.readFileSync(resolved, 'utf8');
}

function validQuery(query) {
  const keys = Object.keys(query || {});
  if (keys.some((k) => !ALLOWED_QUERIES.has(k))) return false;
  if (query?.tab !== undefined && !VALID_TABS.has(String(query.tab))) {
    return false;
  }
  if (query?.profile !== undefined && (typeof query.profile !== 'string' || query.profile.length > 128)) {
    return false;
  }
  return true;
}

function parseListInput(val) {
  if (Array.isArray(val)) {
    return val.map((v) => String(v || '').trim()).filter(Boolean);
  }
  if (typeof val === 'string' && val.trim()) {
    return val.split(/[,;\n]+/).map((v) => v.trim()).filter(Boolean);
  }
  return [];
}

function normalizeQuotes(val, nowIso) {
  if (Array.isArray(val)) {
    return val
      .map((item) => (typeof item === 'string'
        ? { quote: item.trim(), capturedAt: nowIso }
        : { quote: String(item?.quote || '').trim(), capturedAt: item?.capturedAt || nowIso }))
      .filter((q) => q.quote);
  }
  if (typeof val === 'string' && val.trim()) {
    return [{ quote: val.trim(), capturedAt: nowIso }];
  }
  return [];
}

function applyTeachFact(store, body, nowIso) {
  const text = String(body.fact || body.text || '').trim();
  if (!text) return { error: 'fact_required' };
  const category = String(body.category || 'learned').trim() || 'learned';
  const existing = store.selfProfile.facts.find((f) => f.text.toLowerCase() === text.toLowerCase());
  if (existing) {
    existing.category = category;
    existing.learnedAt = nowIso;
  } else {
    const id = `fact-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    store.selfProfile.facts.unshift({ id, category, text, source: body.source || 'continuous-learning', learnedAt: nowIso });
  }
  store.selfProfile.updatedAt = nowIso;
  return { ok: true, action: 'teach_fact' };
}

function applyDeleteFact(store, body, nowIso) {
  const factId = String(body.factId || body.id || '').trim();
  const text = String(body.fact || body.text || '').trim().toLowerCase();
  store.selfProfile.facts = store.selfProfile.facts.filter((f) => {
    if (factId && f.id === factId) return false;
    if (text && f.text.toLowerCase() === text) return false;
    return true;
  });
  store.selfProfile.updatedAt = nowIso;
  return { ok: true, action: 'delete_fact' };
}

function applyUpdateSelf(store, body, nowIso) {
  const src = body.selfProfile && typeof body.selfProfile === 'object' ? body.selfProfile : body;
  const fields = ['fullName', 'address', 'email', 'phone', 'role', 'organization', 'clearance', 'education'];
  for (const key of fields) {
    if (typeof src[key] === 'string' && src[key].trim()) {
      store.selfProfile[key] = src[key].trim();
    }
  }
  if (typeof src.continuousLearningEnabled === 'boolean') {
    store.selfProfile.continuousLearningEnabled = src.continuousLearningEnabled;
  }
  const addrFact = store.selfProfile.facts.find((f) => f.id === 'fact-address');
  if (addrFact && store.selfProfile.address) {
    addrFact.text = `Primary residence and mailing address: ${store.selfProfile.address}`;
  }
  store.selfProfile.updatedAt = nowIso;
  return { ok: true, action: 'update_self' };
}

function applyUpsertCard(store, body, nowIso) {
  const src = body.card && typeof body.card === 'object' ? body.card : body;
  const name = String(src.name || src.personLabel || '').trim();
  if (!name) return { error: 'card_name_required' };
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'person';
  const cardId = String(src.cardId || '').trim() || `card-${slug}`;
  let card = store.cards.find((c) => c.cardId === cardId || c.name.toLowerCase() === name.toLowerCase());
  if (!card) {
    card = {
      cardId,
      profileId: String(src.profileId || `voice-${slug}`),
      name,
      role: '',
      organization: '',
      email: '',
      phone: '',
      relationship: 'Contact',
      source: String(src.source || 'eavesdrop'),
      utterances: 1,
      lastHeardAt: nowIso,
      topics: [],
      openCommitments: [],
      recentQuotes: [],
      notes: '',
      updatedAt: nowIso,
    };
    store.cards.unshift(card);
  }
  updateCardFields(card, src, nowIso);
  return { ok: true, action: 'upsert_card', card };
}

function updateCardFields(card, src, nowIso) {
  if (src.name) card.name = String(src.name).trim();
  for (const k of ['role', 'organization', 'email', 'phone', 'relationship', 'source', 'notes']) {
    if (typeof src[k] === 'string') card[k] = src[k].trim();
  }
  if (Number.isFinite(Number(src.utterances))) card.utterances = Number(src.utterances);
  const topics = parseListInput(src.topics);
  if (topics.length) card.topics = Array.from(new Set([...topics, ...(card.topics || [])]));
  const commitments = parseListInput(src.openCommitments ?? src.commitments);
  if (commitments.length) card.openCommitments = Array.from(new Set([...commitments, ...(card.openCommitments || [])]));
  const quotes = normalizeQuotes(src.recentQuotes ?? src.quote, nowIso);
  if (quotes.length) card.recentQuotes = [...quotes, ...(card.recentQuotes || [])].slice(0, 6);
  card.lastHeardAt = src.lastHeardAt || nowIso;
  card.updatedAt = nowIso;
}

function applyDeleteCard(store, body) {
  const cardId = String(body.cardId || '').trim();
  const name = String(body.name || '').trim().toLowerCase();
  store.cards = store.cards.filter((c) => {
    if (cardId && c.cardId === cardId) return false;
    if (name && c.name.toLowerCase() === name) return false;
    return true;
  });
  return { ok: true, action: 'delete_card' };
}

function applyProfileAction(action, state, body, now) {
  switch (action) {
    case 'teach_fact': return applyTeachFact(state, body, now);
    case 'delete_fact': return applyDeleteFact(state, body, now);
    case 'update_self': return applyUpdateSelf(state, body, now);
    case 'upsert_card': return applyUpsertCard(state, body, now);
    case 'delete_card': return applyDeleteCard(state, body);
    default: return { error: 'unsupported_profile_action' };
  }
}

function inferProfileAction(body) {
  if (typeof body.action === 'string' && body.action.trim()) return body.action.trim();
  if (body.fact || body.text) return 'teach_fact';
  if (body.card || body.name || body.personLabel) return 'upsert_card';
  if (body.selfProfile || body.fullName || body.address || body.clearance) return 'update_self';
  return 'update_self';
}

function buildStoreStats(store) {
  return {
    learnedFactsCount: Array.isArray(store.selfProfile?.facts) ? store.selfProfile.facts.length : 0,
    businessCardsCount: Array.isArray(store.cards) ? store.cards.length : 0,
    continuousLearningEnabled: Boolean(store.selfProfile?.continuousLearningEnabled),
    updatedAt: store.selfProfile?.updatedAt || new Date().toISOString(),
  };
}

function runRecallSearch(store, rawQuery) {
  const q = String(rawQuery || '').trim();
  const tokens = q.toLowerCase().split(/[^a-z0-9@._-]+/).filter((t) => t.length >= 2);
  const stopWords = new Set(['what', 'who', 'where', 'when', 'how', 'many', 'times', 'did', 'has', 'have', 'the', 'and', 'for', 'about', 'tell', 'show', 'can', 'you']);
  const activeTokens = tokens.filter((t) => !stopWords.has(t));
  const askSelf = /\b(my|me|i|address|home|live|phone|email|clearance|profile|who am i)\b/i.test(q);
  const selfBlob = JSON.stringify(store.selfProfile).toLowerCase();
  const selfMatches = askSelf || activeTokens.some((t) => selfBlob.includes(t))
    ? store.selfProfile.facts.filter((f) => askSelf || activeTokens.some((t) => f.text.toLowerCase().includes(t) || f.category.toLowerCase().includes(t)))
    : [];
  const cardMatches = store.cards.filter((card) => {
    const blob = JSON.stringify(card).toLowerCase();
    return activeTokens.length ? activeTokens.some((t) => blob.includes(t)) : true;
  });
  const summary = formatRecallSummary(store.selfProfile, selfMatches, cardMatches, q);
  return {
    ok: true,
    query: q,
    summary,
    selfProfile: store.selfProfile,
    selfMatches,
    cardMatches,
    totalMatches: selfMatches.length + cardMatches.length,
  };
}

function formatRecallSummary(selfProfile, selfMatches, cardMatches, query) {
  const parts = [];
  if (selfMatches.length || /\b(my|me|i|address|who am i|profile)\b/i.test(query)) {
    parts.push(`${selfProfile.fullName} (${selfProfile.role}, ${selfProfile.organization}) · Address: ${selfProfile.address} · Contact: ${selfProfile.email}, ${selfProfile.phone}.`);
  }
  if (cardMatches.length) {
    const labels = cardMatches.map((c) => `${c.name} (${c.role || c.relationship || 'Contact'}: ${(c.topics || []).slice(0, 3).join(', ') || 'no topics yet'})`);
    parts.push(`Matching Business Cards (${cardMatches.length}): ${labels.join('; ')}.`);
  }
  if (!parts.length) {
    parts.push(`No learned profile facts or business cards matched "${query}".`);
  }
  return parts.join(' ');
}

export function createPersonModelSurfaceRoutes(ctx = {}) {
  const router = Router();
  const packageRoot = resolvePackageRoot(ctx);
  const profiles = createProfileStore(ctx);

  router.use(express.json({ limit: '256kb' }));

  const serveApp = (req, res) => {
    if (!validQuery(req.query)) {
      res.status(400).json({ error: 'ambient_recall_invalid_query' });
      return;
    }
    const html = readToolAsset(packageRoot, 'person-model.html');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.type('text/html; charset=utf-8').send(html);
  };

  router.get('/', serveApp);
  router.get('/app', serveApp);

  router.get('/ui/:asset', (req, res) => {
    const item = ASSETS.get(String(req.params?.asset || ''));
    if (!item) {
      res.status(404).json({ error: 'ambient_recall_asset_not_found' });
      return;
    }
    const content = readToolAsset(packageRoot, item.file);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.type(item.type).send(content);
  });

  const owned = handler => async (req, res) => {
    const actor = ownProfileActor(req);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!actor) return res.status(403).json({ error: 'person_model_owner_required' });
    const override = findCallerOverrideHeader(req.headers);
    if (override) return res.status(400).json({ error: 'caller_override_header_rejected', header: override });
    try {
      await handler(req, res, actor);
    } catch {
      res.status(503).json({ error: 'person_model_private_store_unavailable' });
    }
  };

  const serveCardsSummary = (headOnly) => owned(async (req, res) => {
    const parsed = parseCardsExportQuery(req.query);
    if (!parsed.ok) { res.status(400).json({ error: parsed.error }); return; }
    const state = await profiles.own() || emptyProfile();
    const summary = buildCardsSummary(state.cards, parsed.filter);
    const body = JSON.stringify(summary);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('X-Export-Count', String(summary.matched));
    res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
    if (headOnly) { res.status(200).end(); return; }
    res.status(200).send(body);
  });

  const EXPORT_TYPES = {
    csv: 'text/csv; charset=utf-8',
    json: 'application/json; charset=utf-8',
    md: 'text/markdown; charset=utf-8',
  };

  const serveCardsExport = (kind, headOnly) => owned(async (req, res) => {
    const parsed = parseCardsExportQuery(req.query);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }
    const state = await profiles.own() || emptyProfile();
    const matched = filterRedactedCards(state.cards, parsed.filter).length;
    const body = kind === 'csv'
      ? cardsToCsv(state.cards, parsed.filter)
      : kind === 'md'
        ? cardsToMarkdown(state.cards, parsed.filter)
        : JSON.stringify(buildCardsJsonExport(state.cards, parsed.filter), null, 2);
    res.setHeader('Content-Disposition', `attachment; filename="ambient-business-cards.${kind}"`);
    res.setHeader('Content-Type', EXPORT_TYPES[kind]);
    res.setHeader('X-Export-Count', String(matched));
    res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
    if (headOnly) { res.status(200).end(); return; }
    res.status(200).send(body);
  });

  router.head('/profile-cards/summary', serveCardsSummary(true));
  router.get('/profile-cards/summary', serveCardsSummary(false));
  router.head('/profile-cards/export.csv', serveCardsExport('csv', true));
  router.get('/profile-cards/export.csv', serveCardsExport('csv', false));
  router.head('/profile-cards/export.json', serveCardsExport('json', true));
  router.get('/profile-cards/export.json', serveCardsExport('json', false));
  router.head('/profile-cards/export.md', serveCardsExport('md', true));
  router.get('/profile-cards/export.md', serveCardsExport('md', false));

  router.get('/profile-cards', owned(async (req, res, actor) => {
    const current = await profiles.own();
    const state = current || emptyProfile();
    const q = String(req.query?.q || '').trim().toLowerCase();
    const cards = q ? state.cards.filter(card => JSON.stringify(card).toLowerCase().includes(q)) : state.cards;
    const legacyImportAvailable = !current && profiles.legacyAvailable(actor);
    res.json({ ok: true, selfProfile: state.selfProfile, cards, stats: buildStoreStats(state), legacyImportAvailable });
  }));

  router.post('/profile-cards', owned(async (req, res, actor) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const action = inferProfileAction(body);
    if (action === 'import_legacy' && actor.kind !== 'root') {
      return res.status(403).json({ error: 'person_model_root_required' });
    }
    await profiles.serialize(actor, async () => {
      const current = await profiles.own();
      if (action === 'import_legacy') {
        const migration = current || profiles.legacy(actor);
        if (!migration) return res.status(404).json({ error: 'person_model_legacy_profile_absent' });
        if (!current) await profiles.put(migration);
        return res.json({ ok: true, action, ...migration, stats: buildStoreStats(migration) });
      }
      const state = current || profiles.legacy(actor) || emptyProfile();
      const nowIso = new Date().toISOString();
      const outcome = applyProfileAction(action, state, body, nowIso);
      if (outcome.error) return res.status(400).json({ ok: false, error: outcome.error });
      await profiles.put(state);
      return res.json({ ...outcome, ...state, stats: buildStoreStats(state) });
    });
  }));

  const handleRecall = owned(async (req, res) => {
    const state = await profiles.own() || emptyProfile();
    const q = req.body?.q ?? req.body?.query ?? req.query?.q ?? req.query?.query ?? '';
    res.json(runRecallSearch(state, q));
  });
  router.get('/recall', handleRecall);
  router.post('/recall', handleRecall);

  return router;
}
