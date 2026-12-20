'use strict';

const DEFAULT_GREETINGS = {
  handyman: 'Thanks for calling Harborview Handyman. We are on a job right now. Please leave your name, address, and what needs fixing after the beep, and we will call or text you right back with a quote.',
  cleaning: 'Thanks for calling Harborview Cleaning. Please leave your name, property address, bedrooms and bathrooms, and your checkout or preferred date after the beep, and we will call or text you right back.',
  general: 'Thanks for calling Example Services LLC. Please leave your name, number, and how we can help after the beep, and we will return your call promptly.',
};

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Normalize a US phone number into E.164 (+1XXXXXXXXXX) when possible. */
function normalizePhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  if (digits.length >= 10 && digits.length <= 15) return `+${digits}`;
  return '';
}

/**
 * Generate a Twilio TwiML Bin XML document for voicemail-first call routing:
 * rings ownerForwardPhone (if set) for 20s, then plays greeting and records voicemail up to 120s.
 * Works directly inside Twilio even while the host is offline or rebooting; Swarm polls Twilio Recordings.
 */
function buildVoicemailTwiml(business) {
  const greeting = business.voicemail_greeting || DEFAULT_GREETINGS[business.trade_pack] || DEFAULT_GREETINGS.general;
  const forward = normalizePhone(business.owner_forward_phone);
  const parts = ['<?xml version="1.0" encoding="UTF-8"?>', '<Response>'];
  if (forward) {
    parts.push(`  <Dial timeout="20">${escapeXml(forward)}</Dial>`);
  }
  parts.push(`  <Say voice="Polly.Joanna">${escapeXml(greeting)}</Say>`);
  parts.push('  <Record maxLength="120" playBeep="true" finishOnKey="#" />');
  parts.push('  <Say voice="Polly.Joanna">Thank you. We received your message and will be in touch soon.</Say>');
  parts.push('</Response>');
  return parts.join('\n');
}

/** Detect carrier-mandatory STOP / START SMS keywords (OPS-4). */
function parseSmsKeyword(body) {
  const word = String(body || '').trim().toUpperCase();
  if (/^(STOP|STOPALL|UNSUBSCRIBE|CANCEL|END|QUIT)$/.test(word)) return 'opt_out';
  if (/^(START|YES|UNSTOP)$/.test(word)) return 'opt_in';
  if (/^(HELP|INFO)$/.test(word)) return 'help';
  return null;
}

/** Format an actionable callback alert for the owner when a voicemail arrives. */
function formatVoicemailAlert(businessName, callerPhone, transcript, durationSec) {
  const cleanTranscript = String(transcript || '').trim();
  const excerpt = cleanTranscript
    ? cleanTranscript.slice(0, 220)
    : `New ${durationSec ? `${durationSec}s ` : ''}voicemail waiting (no transcript yet).`;
  return {
    title: `Call back ${callerPhone || 'caller'} for a ${businessName} quote`,
    body: `Voicemail on ${businessName} from ${callerPhone || 'unknown number'}: "${excerpt}"`,
  };
}

/**
 * Derive a quick urgency tag from voicemail transcript or lead text.
 */
function inferUrgency(text) {
  const s = String(text || '');
  if (/\b(today|urgent|asap|right now|leak|broken lock|guests? arriv|check[- ]?in today|same[- ]?day)\b/i.test(s)) {
    return 'urgent';
  }
  if (/\b(this week|tomorrow|friday|saturday|weekend)\b/i.test(s)) return 'this_week';
  return 'normal';
}

module.exports = {
  DEFAULT_GREETINGS,
  normalizePhone,
  buildVoicemailTwiml,
  parseSmsKeyword,
  formatVoicemailAlert,
  inferUrgency,
};
