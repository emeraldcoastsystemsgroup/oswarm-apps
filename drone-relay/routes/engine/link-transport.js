"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.FragmentReassembler = exports.LINK_TRANSPORT_META = exports.MAX_FRAGMENTED_BYTES = exports.MAX_FRAGMENTS = exports.ESP_NOW_MAX_DATA_BYTES = exports.FRAG_HEADER_BYTES = exports.ESP_NOW_MAX_PAYLOAD_BYTES = void 0;
exports.crc8 = crc8;
exports.fragmentCountForBytes = fragmentCountForBytes;
exports.fragmentPayload = fragmentPayload;
exports.parseFragment = parseFragment;
exports.createEspNowSerialAdapter = createEspNowSerialAdapter;
exports.createSimulatedEspNowPair = createSimulatedEspNowPair;
exports.compareProbeToBudget = compareProbeToBudget;
const spec_error_1 = require("./spec-error");
const transports_1 = require("./transports");
/** @description ESP-NOW v1 single-frame payload ceiling in bytes (ESP-IDF). */
exports.ESP_NOW_MAX_PAYLOAD_BYTES = 250;
/** @description Overhead of the oshal relay fragment header `[magic(2), msgId(2), seq(1), total(1), flags(1), len(2), crc8(1)]`. */
exports.FRAG_HEADER_BYTES = 10;
/** @description Maximum application data bytes carried per ESP-NOW v1 fragment. */
exports.ESP_NOW_MAX_DATA_BYTES = exports.ESP_NOW_MAX_PAYLOAD_BYTES - exports.FRAG_HEADER_BYTES;
/** @description Maximum fragments permitted for one reassembled message. */
exports.MAX_FRAGMENTS = 32;
/** @description Maximum reassembled message size across MAX_FRAGMENTS ESP-NOW frames. */
exports.MAX_FRAGMENTED_BYTES = exports.ESP_NOW_MAX_DATA_BYTES * exports.MAX_FRAGMENTS;
const MAGIC_0 = 0x4f; // 'O'
const MAGIC_1 = 0x52; // 'R'
/** @description Capabilities metadata published on GET /capabilities for B2 transport adapters. */
exports.LINK_TRANSPORT_META = Object.freeze({
    adapters: ['esp-now-serial'],
    espNowMaxPayloadBytes: exports.ESP_NOW_MAX_PAYLOAD_BYTES,
    fragmentHeaderBytes: exports.FRAG_HEADER_BYTES,
    maxFragmentDataBytes: exports.ESP_NOW_MAX_DATA_BYTES,
    maxFragments: exports.MAX_FRAGMENTS,
    maxEnvelopeBytes: exports.MAX_FRAGMENTED_BYTES,
    measuredCatalogPending: true,
});
/** @description CRC-8/ATM (polynomial 0x07) over header bytes + fragment payload. */
function crc8(bytes) {
    let c = 0;
    for (let i = 0; i < bytes.length; i += 1) {
        c ^= bytes[i];
        for (let b = 0; b < 8; b += 1)
            c = (c & 0x80) !== 0 ? (((c << 1) ^ 0x07) & 0xff) : ((c << 1) & 0xff);
    }
    return c;
}
/** @description Count how many ESP-NOW fragments a payload of `byteLength` bytes requires. */
function fragmentCountForBytes(byteLength, maxFrameBytes = exports.ESP_NOW_MAX_PAYLOAD_BYTES) {
    const maxData = maxFrameBytes - exports.FRAG_HEADER_BYTES;
    if (maxData <= 0)
        throw new spec_error_1.SpecError('maxFrameBytes', 'frame ceiling must exceed the 10-byte fragment header');
    return Math.max(1, Math.ceil(Math.max(0, byteLength) / maxData));
}
/**
 * @description Split a payload into <= `maxFrameBytes` framed ESP-NOW fragments with CRC-8.
 * @param payload - Application bytes (e.g. JSON-encoded signed RelayEnvelope).
 * @param msgId - 16-bit message identifier.
 * @param maxFrameBytes - Radio frame ceiling (default 250 B for ESP-NOW v1).
 */
function fragmentPayload(payload, msgId, maxFrameBytes = exports.ESP_NOW_MAX_PAYLOAD_BYTES) {
    const maxData = maxFrameBytes - exports.FRAG_HEADER_BYTES;
    if (maxData <= 0)
        throw new spec_error_1.SpecError('maxFrameBytes', 'frame ceiling must exceed the 10-byte fragment header');
    const total = fragmentCountForBytes(payload.length, maxFrameBytes);
    if (total > exports.MAX_FRAGMENTS) {
        throw new spec_error_1.SpecError('payload', `payload (${payload.length} B) requires ${total} fragments; max is ${exports.MAX_FRAGMENTS}`);
    }
    const id = msgId & 0xffff;
    const out = [];
    for (let seq = 0; seq < total; seq += 1) {
        const slice = payload.subarray(seq * maxData, Math.min(payload.length, (seq + 1) * maxData));
        const frame = new Uint8Array(exports.FRAG_HEADER_BYTES + slice.length);
        frame[0] = MAGIC_0;
        frame[1] = MAGIC_1;
        frame[2] = (id >> 8) & 0xff;
        frame[3] = id & 0xff;
        frame[4] = seq;
        frame[5] = total;
        frame[6] = 0;
        frame[7] = (slice.length >> 8) & 0xff;
        frame[8] = slice.length & 0xff;
        frame.set(slice, exports.FRAG_HEADER_BYTES);
        const check = new Uint8Array(exports.FRAG_HEADER_BYTES - 1 + slice.length);
        check.set(frame.subarray(0, 9), 0);
        check.set(slice, 9);
        frame[9] = crc8(check);
        out.push(frame);
    }
    return out;
}
/** @description Parse and CRC-verify one incoming fragment; returns null on malformed or corrupted frames. */
function parseFragment(frame) {
    if (frame.length < exports.FRAG_HEADER_BYTES || frame[0] !== MAGIC_0 || frame[1] !== MAGIC_1)
        return null;
    const msgId = (frame[2] << 8) | frame[3];
    const seq = frame[4];
    const total = frame[5];
    const flags = frame[6];
    const len = (frame[7] << 8) | frame[8];
    if (total < 1 || total > exports.MAX_FRAGMENTS || seq >= total || frame.length !== exports.FRAG_HEADER_BYTES + len)
        return null;
    const data = frame.subarray(exports.FRAG_HEADER_BYTES);
    const check = new Uint8Array(exports.FRAG_HEADER_BYTES - 1 + len);
    check.set(frame.subarray(0, 9), 0);
    check.set(data, 9);
    if (crc8(check) !== frame[9])
        return null;
    return { msgId, seq, total, flags, data };
}
/** @description Bounded out-of-order fragment reassembler with duplicate suppression and stale-entry eviction. */
class FragmentReassembler {
    ttlMs;
    maxPending;
    pending = new Map();
    constructor(ttlMs = 10_000, maxPending = 64) {
        this.ttlMs = ttlMs;
        this.maxPending = maxPending;
    }
    push(peerId, frame, rssiDbm, nowMs = Date.now()) {
        this.evict(nowMs);
        const parsed = parseFragment(frame);
        if (!parsed)
            return null;
        if (parsed.total === 1) {
            return { peerId, payload: new Uint8Array(parsed.data), rssiDbm, receivedAtMs: nowMs };
        }
        const key = `${peerId}:${parsed.msgId}`;
        let entry = this.pending.get(key);
        if (!entry) {
            if (this.pending.size >= this.maxPending) {
                const oldest = this.pending.keys().next().value;
                if (oldest)
                    this.pending.delete(oldest);
            }
            entry = { total: parsed.total, createdAtMs: nowMs, parts: new Map(), rssis: [] };
            this.pending.set(key, entry);
        }
        if (entry.total !== parsed.total)
            return null;
        if (!entry.parts.has(parsed.seq))
            entry.parts.set(parsed.seq, new Uint8Array(parsed.data));
        if (rssiDbm !== null && Number.isFinite(rssiDbm))
            entry.rssis.push(rssiDbm);
        if (entry.parts.size < entry.total)
            return null;
        this.pending.delete(key);
        let totalLen = 0;
        for (let i = 0; i < entry.total; i += 1)
            totalLen += (entry.parts.get(i)?.length ?? 0);
        const merged = new Uint8Array(totalLen);
        let off = 0;
        for (let i = 0; i < entry.total; i += 1) {
            const part = entry.parts.get(i);
            merged.set(part, off);
            off += part.length;
        }
        const meanRssi = entry.rssis.length ? Number((entry.rssis.reduce((a, b) => a + b, 0) / entry.rssis.length).toFixed(1)) : null;
        return { peerId, payload: merged, rssiDbm: meanRssi, receivedAtMs: nowMs };
    }
    evict(nowMs) {
        for (const [k, v] of this.pending) {
            if (nowMs - v.createdAtMs > this.ttlMs)
                this.pending.delete(k);
        }
    }
}
exports.FragmentReassembler = FragmentReassembler;
function validPeer(peerId) {
    const clean = String(peerId ?? '').trim();
    if (!/^[A-Za-z0-9._:-]{1,48}$/.test(clean))
        throw new spec_error_1.SpecError('peerId', 'peerId must match [A-Za-z0-9._:-]{1,48}');
    return clean;
}
/**
 * @description Create an ESP-NOW LinkTransport speaking the newline-framed ESP32 serial bridge
 * protocol (`TX <peer> <hex>`, `RX <peer> <rssi> <hex>`, `PING <peer> <seq>`, `PONG <peer> <seq> <rssi>`).
 */
function createEspNowSerialAdapter(serial, opts = {}) {
    const transportId = opts.transportId ?? 'esp-now';
    const maxPayloadBytes = opts.maxPayloadBytes ?? exports.ESP_NOW_MAX_PAYLOAD_BYTES;
    const now = opts.now ?? (() => Date.now());
    const reassembler = new FragmentReassembler(opts.reassemblyTtlMs ?? 10_000);
    const listeners = new Set();
    const pendingPings = new Map();
    let nextMsgId = 1;
    let nextPingSeq = 1;
    let closed = false;
    const unsub = serial.onLine((raw) => {
        const parts = raw.trim().split(/\s+/);
        if (parts[0] === 'RX' && parts.length >= 4) {
            const peerId = parts[1];
            const rssi = Number(parts[2]);
            const hex = parts[3];
            if (!/^[0-9a-fA-F]+$/.test(hex) || hex.length % 2 !== 0)
                return;
            const frame = reassembler.push(peerId, Buffer.from(hex, 'hex'), Number.isFinite(rssi) ? rssi : null, now());
            if (frame)
                for (const fn of listeners)
                    fn(frame);
        }
        else if (parts[0] === 'PONG' && parts.length >= 4) {
            const key = `${parts[1]}:${parts[2]}`;
            const hit = pendingPings.get(key);
            if (!hit)
                return;
            pendingPings.delete(key);
            const rssi = Number(parts[3]);
            hit.resolve({ rssiDbm: Number.isFinite(rssi) ? rssi : null, rttMs: Math.max(0, now() - hit.sentAt) });
        }
    });
    const sendOnePing = (peerId, seq, timeoutMs) => new Promise((resolve) => {
        const key = `${peerId}:${seq}`;
        const timer = setTimeout(() => { pendingPings.delete(key); resolve(null); }, timeoutMs);
        pendingPings.set(key, { sentAt: now(), resolve: (hit) => { clearTimeout(timer); resolve(hit); } });
        serial.writeLine(`PING ${peerId} ${seq}`);
    });
    return {
        transportId,
        maxPayloadBytes,
        async send(peerId, payload) {
            if (closed)
                throw new spec_error_1.SpecError('transport', 'adapter is closed');
            const peer = validPeer(peerId);
            const msgId = nextMsgId;
            nextMsgId = (nextMsgId % 65535) + 1;
            for (const frag of fragmentPayload(payload, msgId, maxPayloadBytes)) {
                serial.writeLine(`TX ${peer} ${Buffer.from(frag).toString('hex')}`);
            }
        },
        onReceive(handler) {
            listeners.add(handler);
            return () => { listeners.delete(handler); };
        },
        async probe(peerId, probeOpts = {}) {
            if (closed)
                throw new spec_error_1.SpecError('transport', 'adapter is closed');
            const peer = validPeer(peerId);
            const count = Math.max(1, Math.min(50, Math.round(probeOpts.count ?? 5)));
            const timeoutMs = Math.max(20, Math.min(5000, Math.round(probeOpts.timeoutMs ?? 250)));
            const rssis = [];
            const rtts = [];
            let received = 0;
            for (let i = 0; i < count; i += 1) {
                const seq = nextPingSeq;
                nextPingSeq = (nextPingSeq % 65535) + 1;
                const hit = await sendOnePing(peer, seq, timeoutMs);
                if (!hit)
                    continue;
                received += 1;
                if (hit.rssiDbm !== null)
                    rssis.push(hit.rssiDbm);
                rtts.push(hit.rttMs);
            }
            const mean = (xs) => (xs.length ? Number((xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(2)) : null);
            return {
                transportId, peerId: peer, sent: count, received,
                lossRate: Number(((count - received) / count).toFixed(4)),
                rssiMeanDbm: mean(rssis),
                rssiMinDbm: rssis.length ? Math.min(...rssis) : null,
                rssiMaxDbm: rssis.length ? Math.max(...rssis) : null,
                rttMeanMs: mean(rtts),
                rttMaxMs: rtts.length ? Math.max(...rtts) : null,
                measured: received > 0,
            };
        },
        async close() {
            closed = true;
            unsub();
            listeners.clear();
            pendingPings.clear();
            serial.close();
        },
    };
}
/**
 * @description Create two coupled SerialByteLinks (local node `aId` <-> remote node `bId`) that
 * emulate two ESP32 ESP-NOW serial bridges back to back without hardware.
 */
function createSimulatedEspNowPair(aId, bId, opts = {}) {
    const rssi = opts.rssiDbm ?? -74;
    const delay = opts.latencyMs ?? 2;
    const dropSet = new Set(opts.dropPingSeqs ?? []);
    const wireFrames = [];
    const aListeners = new Set();
    const bListeners = new Set();
    const emit = (set, line) => {
        setTimeout(() => { for (const fn of set)
            fn(line); }, delay);
    };
    let txQueue = [];
    let flushScheduled = false;
    const scheduleTxFlush = (fromId, targetListeners) => {
        if (flushScheduled)
            return;
        flushScheduled = true;
        setTimeout(() => {
            flushScheduled = false;
            const batch = txQueue.slice();
            txQueue = [];
            const ordered = opts.reverseFragmentOrder ? batch.reverse() : batch;
            if (opts.duplicateFirstFragment && ordered.length)
                ordered.push(ordered[0]);
            for (const hex of ordered)
                emit(targetListeners, `RX ${fromId} ${rssi} ${hex}`);
        }, delay);
    };
    const makeEnd = (selfId, own, peer) => ({
        writeLine(line) {
            const parts = line.trim().split(/\s+/);
            if (parts[0] === 'TX' && parts.length >= 3) {
                wireFrames.push(Buffer.from(parts[2], 'hex'));
                txQueue.push(parts[2]);
                scheduleTxFlush(selfId, peer);
            }
            else if (parts[0] === 'PING' && parts.length >= 3) {
                const seq = Number(parts[2]);
                if (!dropSet.has(seq))
                    emit(own, `PONG ${parts[1]} ${seq} ${rssi}`);
            }
        },
        onLine(handler) { own.add(handler); return () => { own.delete(handler); }; },
        close() { own.clear(); },
    });
    return { a: makeEnd(aId, aListeners, bListeners), b: makeEnd(bId, bListeners, aListeners), wireFrames };
}
/**
 * @description Compare a measured bench probe RSSI at `distanceM` against the catalog log-distance
 * link budget and compute the implied empirical path-loss exponent (BACKLOG B2).
 */
function compareProbeToBudget(input) {
    const t = (0, transports_1.findTransport)(input.transport);
    if (!t)
        throw new spec_error_1.SpecError('transport', `transport "${String(input.transport)}" is not in the catalog`);
    const distanceM = Number(input.distanceM);
    if (!Number.isFinite(distanceM) || distanceM < 1 || distanceM > 100_000) {
        throw new spec_error_1.SpecError('distanceM', 'distanceM must be between 1 and 100000 m');
    }
    const measuredRssiDbm = Number(input.measuredRssiDbm);
    if (!Number.isFinite(measuredRssiDbm) || measuredRssiDbm < -150 || measuredRssiDbm > 10) {
        throw new spec_error_1.SpecError('measuredRssiDbm', 'measuredRssiDbm must be between -150 and +10 dBm');
    }
    const requiredMarginDb = input.requiredMarginDb === undefined ? 10 : Number(input.requiredMarginDb);
    if (!Number.isFinite(requiredMarginDb) || requiredMarginDb < 0 || requiredMarginDb > 40) {
        throw new spec_error_1.SpecError('requiredMarginDb', 'requiredMarginDb must be between 0 and 40 dB');
    }
    const exponent = input.pathLossExponent === undefined ? transports_1.DEFAULT_PATH_LOSS_EXPONENT : Number(input.pathLossExponent);
    if (!Number.isFinite(exponent) || exponent < 1.5 || exponent > 5) {
        throw new spec_error_1.SpecError('pathLossExponent', 'pathLossExponent must be between 1.5 and 5.0');
    }
    const lossRate = input.lossRate === undefined || input.lossRate === null || input.lossRate === '' ? null : Number(input.lossRate);
    if (lossRate !== null && (!Number.isFinite(lossRate) || lossRate < 0 || lossRate > 1)) {
        throw new spec_error_1.SpecError('lossRate', 'lossRate must be between 0 and 1');
    }
    const rttMeanMs = input.rttMeanMs === undefined || input.rttMeanMs === null || input.rttMeanMs === '' ? null : Number(input.rttMeanMs);
    if (rttMeanMs !== null && (!Number.isFinite(rttMeanMs) || rttMeanMs < 0 || rttMeanMs > 60_000)) {
        throw new spec_error_1.SpecError('rttMeanMs', 'rttMeanMs must be between 0 and 60000 ms');
    }
    const budget = (0, transports_1.linkBudget)(t, distanceM, requiredMarginDb, exponent);
    const expectedRssiDbm = Number(budget.rxPowerDbm.toFixed(2));
    const rssiDeltaDb = Number((measuredRssiDbm - expectedRssiDbm).toFixed(2));
    const effectiveMarginDb = Number((measuredRssiDbm - t.sensitivityDbm - t.fadeMarginDb).toFixed(2));
    const fspl1m = (0, transports_1.interceptDb)(t.freqMhz);
    const measuredLossDb = t.txPowerDbm + 2 * t.antennaGainDbi - measuredRssiDbm;
    const fittedExponent = distanceM > 1
        ? Number(((measuredLossDb - fspl1m) / (10 * Math.log10(distanceM))).toFixed(2))
        : null;
    const verdict = rssiDeltaDb >= 2 ? 'better-than-model' : rssiDeltaDb <= -2 ? 'worse-than-model' : 'within-model';
    const note = `${t.id} bench probe at ${distanceM} m read ${measuredRssiDbm} dBm (${rssiDeltaDb >= 0 ? '+' : ''}${rssiDeltaDb} dB vs datasheet model ${expectedRssiDbm} dBm; effective margin ${effectiveMarginDb} dB). Catalog defaults remain datasheet-based until physical hardware bench sweeps replace them.`;
    return {
        transportId: t.id, distanceM, pathLossExponent: exponent, requiredMarginDb,
        expectedRssiDbm, expectedMarginDb: Number(budget.marginDb.toFixed(2)),
        measuredRssiDbm, rssiDeltaDb, effectiveMarginDb,
        meetsRequiredMargin: effectiveMarginDb >= requiredMarginDb,
        fittedExponent, lossRate, rttMeanMs, verdict, note,
    };
}
//# sourceMappingURL=link-transport.js.map