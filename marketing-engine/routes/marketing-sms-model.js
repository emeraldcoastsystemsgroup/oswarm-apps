"use strict";
/**
 *
 * @module marketing-sms-model
 */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.SMS_START_KEYWORDS = exports.SMS_HELP_KEYWORDS = exports.SMS_STOP_KEYWORDS = exports.DEFAULT_SMS_FALLBACK_TIMEZONE = exports.DEFAULT_SMS_QUIET_END_HOUR = exports.DEFAULT_SMS_QUIET_START_HOUR = void 0;
exports.normalizePhoneE164 = normalizePhoneE164;
exports.isValidIanaTimezone = isValidIanaTimezone;
exports.inferTimezoneFromPhone = inferTimezoneFromPhone;
exports.resolveRecipientTimezone = resolveRecipientTimezone;
exports.normalizeSmsConsentEvidence = normalizeSmsConsentEvidence;
exports.buildSmsOptInConfirmationText = buildSmsOptInConfirmationText;
exports.hasValidSmsConsent = hasValidSmsConsent;
exports.evaluateSmsQuietHours = evaluateSmsQuietHours;
exports.evaluateSmsSendGate = evaluateSmsSendGate;
exports.classifyInboundSmsKeyword = classifyInboundSmsKeyword;
exports.computeTwilioSignature = computeTwilioSignature;
exports.verifyTwilioSignature = verifyTwilioSignature;
exports.buildTwimlReply = buildTwimlReply;
const crypto = __importStar(require("node:crypto"));
const marketing_audience_model_1 = require("./marketing-audience-model");
/** @description Strict E.164 pattern: + followed by country code 1-9 and 7..14 more digits. */
const E164_RE = /^\+[1-9][0-9]{7,14}$/;
const US_10_RE = /^[2-9][0-9]{9}$/;
const US_11_RE = /^1[2-9][0-9]{9}$/;
const HELP_WORD_RE = /\bhelp\b/i;
const STOP_WORD_RE = /\bstop\b/i;
/** @description Default recipient-local quiet-hours bounds (9 p.m. to 8 a.m. local). */
exports.DEFAULT_SMS_QUIET_START_HOUR = 21;
exports.DEFAULT_SMS_QUIET_END_HOUR = 8;
exports.DEFAULT_SMS_FALLBACK_TIMEZONE = 'America/New_York';
/** @description CTIA mandatory STOP family keywords (case-insensitive). */
exports.SMS_STOP_KEYWORDS = new Set([
    'STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT',
]);
/** @description CTIA mandatory HELP family keywords (case-insensitive). */
exports.SMS_HELP_KEYWORDS = new Set(['HELP', 'INFO']);
/** @description CTIA re-opt-in START family keywords (case-insensitive). */
exports.SMS_START_KEYWORDS = new Set(['START', 'UNSTOP', 'YES']);
/** @description NANP (US/Canada) area code groups mapped to canonical IANA timezones. */
const NANP_ZONE_GROUPS = [
    ['America/New_York', [
            '201', '202', '203', '207', '212', '215', '216', '229', '239', '240', '248', '267',
            '301', '302', '304', '305', '313', '315', '321', '330', '336', '347', '352', '386',
            '401', '404', '407', '410', '412', '413', '416', '434', '438', '440', '443', '470',
            '475', '478', '502', '508', '513', '514', '516', '517', '518', '540', '561', '570',
            '571', '585', '603', '607', '609', '610', '613', '614', '617', '631', '646', '647',
            '678', '703', '704', '706', '716', '717', '718', '724', '727', '732', '734', '757',
            '770', '772', '774', '781', '786', '802', '803', '804', '813', '814', '828', '843',
            '845', '848', '856', '857', '859', '860', '862', '863', '864', '865', '904', '908',
            '910', '912', '914', '917', '919', '929', '937', '941', '954', '973', '978', '980',
        ]],
    ['America/Chicago', [
            '205', '210', '214', '217', '218', '224', '225', '228', '251', '254', '256', '262',
            '281', '309', '312', '314', '316', '318', '319', '320', '325', '331', '334', '337',
            '346', '361', '402', '405', '409', '414', '417', '430', '432', '469', '479', '501',
            '504', '507', '512', '515', '531', '563', '573', '580', '601', '608', '612', '615',
            '618', '620', '630', '636', '641', '651', '660', '662', '682', '701', '708', '712',
            '713', '715', '731', '737', '763', '769', '773', '785', '806', '815', '816', '817',
            '830', '832', '847', '850', '870', '901', '903', '913', '918', '920', '931', '936',
            '940', '952', '956', '972', '979', '985',
        ]],
    ['America/Denver', [
            '208', '303', '307', '385', '406', '435', '480', '505', '520', '575', '602', '623',
            '719', '720', '801', '915', '928', '970',
        ]],
    ['America/Los_Angeles', [
            '206', '209', '213', '253', '310', '323', '360', '408', '415', '424', '425', '442',
            '458', '503', '509', '510', '530', '541', '559', '562', '604', '619', '626', '628',
            '650', '657', '661', '669', '702', '707', '714', '725', '747', '760', '775', '778',
            '805', '818', '831', '858', '909', '916', '925', '949', '951', '971',
        ]],
    ['America/Anchorage', ['907']],
    ['Pacific/Honolulu', ['808']],
];
const NANP_AREA_CODE_MAP = new Map(NANP_ZONE_GROUPS.flatMap(([zone, codes]) => codes.map((code) => [code, zone])));
/**
 * @description Normalize a phone number to strict E.164 (+[1-9][0-9]{7,14}), cleanly accepting
 * formatted US/CA 10-digit or 1-prefixed 11-digit numbers and rejecting invalid inputs.
 */
function normalizePhoneE164(raw) {
    if (typeof raw !== 'string')
        return null;
    const trimmed = raw.trim();
    if (!trimmed)
        return null;
    const stripped = trimmed.replace(/[\s().-]+/g, '');
    if (stripped.startsWith('+')) {
        return E164_RE.test(stripped) ? stripped : null;
    }
    if (US_10_RE.test(stripped))
        return `+1${stripped}`;
    if (US_11_RE.test(stripped))
        return `+${stripped}`;
    return null;
}
/**
 * @description Check whether a candidate string is a valid IANA time zone via Intl.DateTimeFormat.
 */
function isValidIanaTimezone(raw) {
    if (typeof raw !== 'string')
        return false;
    const tz = raw.trim();
    if (!tz || tz.length > 80)
        return false;
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date(0));
        return true;
    }
    catch {
        return false;
    }
}
/**
 * @description Infer a recipient's IANA time zone from a NANP (+1) E.164 phone number's area code,
 * falling back cleanly to fallbackTimezone and always marking inferred: true.
 */
function inferTimezoneFromPhone(phoneE164, fallbackTimezone = exports.DEFAULT_SMS_FALLBACK_TIMEZONE) {
    const safeFallback = isValidIanaTimezone(fallbackTimezone)
        ? fallbackTimezone.trim()
        : exports.DEFAULT_SMS_FALLBACK_TIMEZONE;
    const normalized = normalizePhoneE164(phoneE164);
    if (normalized && normalized.startsWith('+1') && normalized.length === 12) {
        const areaCode = normalized.slice(2, 5);
        const mapped = NANP_AREA_CODE_MAP.get(areaCode);
        if (mapped)
            return { timezone: mapped, inferred: true, areaCode };
        return { timezone: safeFallback, inferred: true, areaCode };
    }
    return { timezone: safeFallback, inferred: true, areaCode: null };
}
/**
 * @description Resolve recipient timezone: explicit valid IANA timezone returns inferred: false;
 * omitted timezone infers from E.164 area code (inferred: true); invalid explicit timezone fails.
 */
function resolveRecipientTimezone(input) {
    if (typeof input.explicitTimezone === 'string' && input.explicitTimezone.trim() !== '') {
        const tz = input.explicitTimezone.trim();
        if (!isValidIanaTimezone(tz))
            return { ok: false, error: 'invalid_timezone' };
        return { ok: true, timezone: tz, inferred: false };
    }
    const inferred = inferTimezoneFromPhone(input.phoneE164, input.fallbackTimezone);
    return { ok: true, timezone: inferred.timezone, inferred: true };
}
/** Extract a bounded trimmed string from an object under primary or snake_case fallback keys. */
function readBoundedText(src, keys, max) {
    for (const k of keys) {
        const v = src[k];
        if (typeof v === 'string' && v.trim() !== '')
            return v.trim().slice(0, max);
    }
    return '';
}
/** Validate a single ISO-8601 timestamp string and return its canonical ISO form or null. */
function parseIsoTimestamp(raw) {
    if (typeof raw !== 'string' || !raw.trim())
        return null;
    const ms = Date.parse(raw.trim());
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}
/**
 * @description Validate and normalize all 7 mandatory TCPA/CTIA prior express written SMS consent
 * evidence fields: programName, disclosureText, frequency, helpText, stopText, feeDisclosure,
 * and recordedAt.
 */
function normalizeSmsConsentEvidence(raw, fallback) {
    const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const programName = readBoundedText(src, ['programName', 'program_name'], 80);
    const disclosureText = readBoundedText(src, ['disclosureText', 'disclosure_text', 'formText', 'form_text'], 2000);
    const frequency = readBoundedText(src, ['frequency'], 160);
    const helpText = readBoundedText(src, ['helpText', 'help_text'], 240);
    const stopText = readBoundedText(src, ['stopText', 'stop_text'], 240);
    const feeDisclosure = readBoundedText(src, ['feeDisclosure', 'fee_disclosure'], 240);
    const hasExplicitRecorded = 'recordedAt' in src || 'recorded_at' in src;
    const rawRecorded = src.recordedAt ?? src.recorded_at ?? (hasExplicitRecorded ? '' : fallback?.recordedAt);
    const recordedAt = parseIsoTimestamp(rawRecorded);
    const missingFields = [];
    if (programName.length < 2)
        missingFields.push('programName');
    if (!disclosureText)
        missingFields.push('disclosureText');
    if (!frequency)
        missingFields.push('frequency');
    if (!helpText || !HELP_WORD_RE.test(helpText))
        missingFields.push('helpText');
    if (!stopText || !STOP_WORD_RE.test(stopText))
        missingFields.push('stopText');
    if (!feeDisclosure)
        missingFields.push('feeDisclosure');
    if (!recordedAt)
        missingFields.push('recordedAt');
    if (missingFields.length > 0)
        return { ok: false, error: 'sms_consent_incomplete', missingFields };
    const ip = readBoundedText(src, ['ip'], 128) || (fallback?.ip ? fallback.ip.trim().slice(0, 128) : null);
    const userAgent = readBoundedText(src, ['userAgent', 'user_agent'], 512)
        || (fallback?.userAgent ? fallback.userAgent.trim().slice(0, 512) : null);
    const evidence = {
        programName, disclosureText, formText: disclosureText, frequency,
        helpText, stopText, feeDisclosure, recordedAt: recordedAt,
        ip, userAgent, utm: (0, marketing_audience_model_1.normalizeUtm)(src.utm),
    };
    if (fallback?.phoneE164)
        evidence.phoneHash = (0, marketing_audience_model_1.hashAddress)(fallback.phoneE164);
    if (fallback?.timezone) {
        evidence.timezone = fallback.timezone;
        evidence.timezoneInferred = Boolean(fallback.timezoneInferred);
    }
    return { ok: true, evidence };
}
/**
 * @description Deterministically generate the mandatory TCPA/CTIA opt-in confirmation SMS message
 * naming programName, frequency, feeDisclosure, HELP, and STOP.
 */
function buildSmsOptInConfirmationText(evidence) {
    const clean = (s) => String(s || '').trim().replace(/\.+$/, '');
    return `${clean(evidence.programName)}: You are subscribed to SMS updates. ${clean(evidence.frequency)}. `
        + `${clean(evidence.feeDisclosure)}. ${clean(evidence.helpText)}. ${clean(evidence.stopText)}.`;
}
/**
 * @description Verify a stored consent row carries confirmed SMS prior express written consent
 * with every required TCPA/CTIA evidence field present and valid.
 */
function hasValidSmsConsent(consentRow) {
    if (!consentRow || typeof consentRow !== 'object')
        return false;
    if (String(consentRow.channel || '') !== 'sms')
        return false;
    if (String(consentRow.status || '') !== 'confirmed')
        return false;
    const checked = normalizeSmsConsentEvidence(consentRow.evidence);
    return checked.ok;
}
/** Extract numeric local date/time parts in an IANA timezone using 24-hour cycle. */
function getLocalDateParts(date, timeZone) {
    const fmt = new Intl.DateTimeFormat('en-US', {
        timeZone,
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
        hourCycle: 'h23',
    });
    const map = {};
    for (const part of fmt.formatToParts(date)) {
        if (part.type !== 'literal')
            map[part.type] = Number(part.value);
    }
    return {
        year: map.year,
        month: map.month,
        day: map.day,
        hour: map.hour === 24 ? 0 : map.hour,
        minute: map.minute,
        second: map.second,
    };
}
/** Convert a wall-clock local date + hour (00:00 minutes/seconds) in an IANA timezone to UTC Date. */
function localWallClockToUtc(year, month, day, hour, timeZone) {
    const targetMs = Date.UTC(year, month - 1, day, hour, 0, 0, 0);
    let guessMs = targetMs;
    for (let i = 0; i < 3; i += 1) {
        const p = getLocalDateParts(new Date(guessMs), timeZone);
        const renderedMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, 0);
        const diffMs = targetMs - renderedMs;
        if (diffMs === 0)
            break;
        guessMs += diffMs;
    }
    return new Date(guessMs);
}
/** Normalize an integer hour bound (0..23) with fallback. */
function clampHour(raw, fallback) {
    const n = Number(raw);
    return Number.isInteger(n) && n >= 0 && n <= 23 ? n : fallback;
}
/**
 * @description Clock-controlled DST-aware evaluator for recipient-local SMS quiet hours
 * (default 21:00-08:00, i.e., permitting 8 a.m.-9 p.m. recipient-local). When held, returns the
 * exact UTC ISO timestamp of the next quietEndHour:00:00 in recipientTimezone.
 */
function evaluateSmsQuietHours(nowIso, recipientTimezone, opts = {}) {
    const nowMs = Date.parse(nowIso);
    if (!Number.isFinite(nowMs))
        throw Object.assign(new Error('Invalid nowIso timestamp'), { code: 'invalid_now_iso' });
    const tz = isValidIanaTimezone(recipientTimezone) ? recipientTimezone.trim() : exports.DEFAULT_SMS_FALLBACK_TIMEZONE;
    const quietStartHour = clampHour(opts.quietStartHour, exports.DEFAULT_SMS_QUIET_START_HOUR);
    const quietEndHour = clampHour(opts.quietEndHour, exports.DEFAULT_SMS_QUIET_END_HOUR);
    const canonicalNowIso = new Date(nowMs).toISOString();
    const local = getLocalDateParts(new Date(nowMs), tz);
    const localTimeLabel = `${String(local.hour).padStart(2, '0')}:${String(local.minute).padStart(2, '0')}`;
    const isQuiet = quietStartHour > quietEndHour
        ? local.hour >= quietStartHour || local.hour < quietEndHour
        : quietStartHour < quietEndHour
            ? local.hour >= quietStartHour && local.hour < quietEndHour
            : false;
    if (!isQuiet) {
        return {
            allowed: true, held: false, recipientTimezone: tz,
            localHour: local.hour, localTimeLabel, releaseAtIso: canonicalNowIso,
            quietStartHour, quietEndHour,
        };
    }
    const needsNextDay = quietStartHour > quietEndHour && local.hour >= quietStartHour;
    const targetDay = new Date(Date.UTC(local.year, local.month - 1, local.day + (needsNextDay ? 1 : 0)));
    const releaseUtc = localWallClockToUtc(targetDay.getUTCFullYear(), targetDay.getUTCMonth() + 1, targetDay.getUTCDate(), quietEndHour, tz);
    return {
        allowed: false, held: true, recipientTimezone: tz,
        localHour: local.hour, localTimeLabel, releaseAtIso: releaseUtc.toISOString(),
        quietStartHour, quietEndHour,
    };
}
/**
 * @description Evaluate the complete SMS send gate: suppression -> valid TCPA/CTIA SMS consent ->
 * recipient-local quiet-hours window. Never allows a suppressed or unconsented recipient.
 */
function evaluateSmsSendGate(input) {
    const tz = isValidIanaTimezone(input.timezone) ? input.timezone.trim() : exports.DEFAULT_SMS_FALLBACK_TIMEZONE;
    const inferred = Boolean(input.timezoneInferred);
    if (input.suppressed) {
        return {
            allowed: false, decision: 'refused_suppressed', reason: 'sms_suppressed',
            recipientTimezone: tz, timezoneInferred: inferred, localHour: null, localTimeLabel: null, releaseAtIso: null,
        };
    }
    if (!hasValidSmsConsent(input.consentRow)) {
        return {
            allowed: false, decision: 'refused_consent', reason: 'sms_consent_required',
            recipientTimezone: tz, timezoneInferred: inferred, localHour: null, localTimeLabel: null, releaseAtIso: null,
        };
    }
    if (!normalizePhoneE164(input.phoneE164)) {
        return {
            allowed: false, decision: 'refused_invalid_phone', reason: 'invalid_phone',
            recipientTimezone: tz, timezoneInferred: inferred, localHour: null, localTimeLabel: null, releaseAtIso: null,
        };
    }
    const qh = evaluateSmsQuietHours(input.nowIso ?? new Date().toISOString(), tz, input.quietHours);
    return {
        allowed: qh.allowed,
        decision: qh.held ? 'held_quiet_hours' : 'allowed',
        reason: qh.held ? 'quiet_hours_hold' : 'permitted_window',
        recipientTimezone: qh.recipientTimezone,
        timezoneInferred: inferred,
        localHour: qh.localHour,
        localTimeLabel: qh.localTimeLabel,
        releaseAtIso: qh.releaseAtIso,
    };
}
/**
 * @description Pure deterministic CTIA inbound keyword classifier matching STOP family
 * (STOP/STOPALL/UNSUBSCRIBE/CANCEL/END/QUIT), HELP family (HELP/INFO), and START family
 * (START/UNSTOP/YES), case-insensitive with trailing punctuation stripped.
 */
function classifyInboundSmsKeyword(body, programName = 'Open Swarm Alerts') {
    if (typeof body !== 'string')
        return { action: 'none', keyword: null, suppress: false, replyText: null };
    const token = body.trim().replace(/[.!?]+$/, '').toUpperCase();
    const prog = typeof programName === 'string' && programName.trim()
        ? programName.trim().slice(0, 80)
        : 'Open Swarm Alerts';
    if (exports.SMS_STOP_KEYWORDS.has(token)) {
        return {
            action: 'stop',
            keyword: token,
            suppress: true,
            replyText: `${prog}: You are unsubscribed and will receive no further SMS messages. Reply HELP for support.`,
        };
    }
    if (exports.SMS_HELP_KEYWORDS.has(token)) {
        return {
            action: 'help',
            keyword: token,
            suppress: false,
            replyText: `${prog} SMS support: Reply STOP to opt out at any time. Msg & data rates may apply.`,
        };
    }
    if (exports.SMS_START_KEYWORDS.has(token)) {
        return {
            action: 'start',
            keyword: token,
            suppress: false,
            resubscribe: true,
            replyText: `${prog}: You have been re-subscribed to SMS alerts. Reply STOP to opt out, HELP for support. Msg & data rates may apply.`,
        };
    }
    return { action: 'none', keyword: null, suppress: false, replyText: null };
}
/**
 * @description Compute Twilio's canonical X-Twilio-Signature HMAC-SHA1 base64 digest over the
 * webhook URL and alphabetically sorted form parameters.
 */
function computeTwilioSignature(authToken, webhookUrl, params = {}) {
    const sortedKeys = Object.keys(params).sort();
    let payload = webhookUrl;
    for (const key of sortedKeys) {
        const val = params[key];
        if (val !== undefined && val !== null)
            payload += key + String(val);
    }
    return crypto.createHmac('sha1', authToken).update(payload, 'utf8').digest('base64');
}
/**
 * @description Constant-time verification of a Twilio X-Twilio-Signature header. Fails closed on
 * empty authToken, missing/forged signature, non-http(s) webhookUrl, or digest length mismatch.
 */
function verifyTwilioSignature(input) {
    const token = typeof input.authToken === 'string' ? input.authToken.trim() : '';
    if (!token)
        return { ok: false, reason: 'missing_auth_token' };
    const sig = typeof input.signature === 'string' ? input.signature.trim() : '';
    if (!sig)
        return { ok: false, reason: 'missing_signature' };
    const url = typeof input.webhookUrl === 'string' ? input.webhookUrl.trim() : '';
    if (!/^https?:\/\/\S+$/i.test(url))
        return { ok: false, reason: 'invalid_webhook_url' };
    const expected = computeTwilioSignature(token, url, input.params ?? {});
    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return { ok: false, reason: 'signature_mismatch' };
    }
    return { ok: true };
}
function escapeXml(text) {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}
/**
 * @description Build a valid, XML-escaped TwiML MessagingResponse for inbound SMS compliance replies.
 */
function buildTwimlReply(replyText) {
    const clean = typeof replyText === 'string' ? replyText.trim() : '';
    if (!clean)
        return '<?xml version="1.0" encoding="UTF-8"?><Response/>';
    return `<?xml version="1.0" encoding="UTF-8"?><Response><Message>${escapeXml(clean)}</Message></Response>`;
}
