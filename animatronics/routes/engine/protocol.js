"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.encodeEstopped = exports.encodeErr = exports.encodeOk = exports.encodeRelease = exports.encodeEstop = exports.encodeHello = exports.BUS_POS_CENTER = exports.BUS_POS_MAX = exports.BUS_POS_MIN = exports.WATCHDOG_MS = exports.KEYFRAME_EVERY = exports.PROTOCOL_VERSION = exports.PROTOCOL_NAME = void 0;
exports.checksum = checksum;
exports.withChecksum = withChecksum;
exports.pulseToBusPos = pulseToBusPos;
exports.busPosToPulse = busPosToPulse;
exports.encodeLimits = encodeLimits;
exports.encodeBusLimits = encodeBusLimits;
exports.encodeFrame = encodeFrame;
exports.encodeBusFrame = encodeBusFrame;
exports.encodeReadState = encodeReadState;
exports.encodeChannelState = encodeChannelState;
exports.encodeHelloReply = encodeHelloReply;
exports.parseLine = parseLine;
exports.frameLines = frameLines;
exports.positionsForPulses = positionsForPulses;
exports.busFrameLines = busFrameLines;
exports.frameLinesForBoard = frameLinesForBoard;
exports.splitLines = splitLines;
exports.describeProtocol = describeProtocol;
/** @description Protocol name and version the hello reply carries. */
exports.PROTOCOL_NAME = 'oshal-animatronics';
exports.PROTOCOL_VERSION = 1;
/** @description A full (non-delta) frame is sent every this many frames. */
exports.KEYFRAME_EVERY = 25;
/** @description The controller holds the last frame for this long without traffic before it releases to neutral. */
exports.WATCHDOG_MS = 3000;
/** @description 12-bit serial bus servo encoder word bounds (Feetech STS / Dynamixel class). */
exports.BUS_POS_MIN = 0;
exports.BUS_POS_MAX = 4095;
exports.BUS_POS_CENTER = 2048;
/** @description Two-hex-digit XOR of every character of the body. */
function checksum(body) {
    let x = 0;
    for (let i = 0; i < body.length; i += 1)
        x ^= body.charCodeAt(i) & 0xff;
    return x.toString(16).toUpperCase().padStart(2, '0');
}
/** @description Terminate a body with its checksum and newline. */
function withChecksum(body) { return `${body}*${checksum(body)}\n`; }
/** @description Map a pulse-equivalent microsecond value inside [minUs, maxUs] into a 12-bit bus position word (0…4095). */
function pulseToBusPos(us, minUs, maxUs) {
    const span = maxUs - minUs;
    if (!Number.isFinite(us) || !Number.isFinite(span) || span <= 0)
        return exports.BUS_POS_CENTER;
    const frac = Math.min(1, Math.max(0, (us - minUs) / span));
    return Math.round(exports.BUS_POS_MIN + frac * (exports.BUS_POS_MAX - exports.BUS_POS_MIN));
}
/** @description Inverse of `pulseToBusPos`: map a 12-bit bus position word (0…4095) back to pulse-equivalent microseconds. */
function busPosToPulse(pos, minUs, maxUs) {
    const span = maxUs - minUs;
    if (!Number.isFinite(pos) || !Number.isFinite(span) || span <= 0)
        return Math.round((minUs + maxUs) / 2);
    const clamped = Math.min(exports.BUS_POS_MAX, Math.max(exports.BUS_POS_MIN, pos));
    return minUs + ((clamped - exports.BUS_POS_MIN) / (exports.BUS_POS_MAX - exports.BUS_POS_MIN)) * span;
}
const encodeHello = () => withChecksum('H');
exports.encodeHello = encodeHello;
const encodeEstop = () => withChecksum('E');
exports.encodeEstop = encodeEstop;
const encodeRelease = () => withChecksum('R');
exports.encodeRelease = encodeRelease;
/** @description Controller-side hard clamps for one PWM output. */
function encodeLimits(channel, minUs, maxUs) { return withChecksum(`L ${channel} ${minUs} ${maxUs}`); }
/** @description Controller-side hard position-word clamps (0…4095) for one serial-bus servo id. */
function encodeBusLimits(channel, minPos, maxPos) { return withChecksum(`LB ${channel} ${Math.round(minPos)} ${Math.round(maxPos)}`); }
/** @description One PWM frame: sequence number and the outputs it sets (may be empty = heartbeat). */
function encodeFrame(seq, pairs) {
    return withChecksum(pairs.length ? `F ${seq} ${pairs.map(([c, us]) => `${c}=${us}`).join(',')}` : `F ${seq}`);
}
/** @description One serial-bus frame: sequence number and `id=pos` position words (may be empty = heartbeat). */
function encodeBusFrame(seq, pairs) {
    return withChecksum(pairs.length ? `P ${seq} ${pairs.map(([id, pos]) => `${id}=${pos}`).join(',')}` : `P ${seq}`);
}
/** @description Host query asking a serial-bus controller for position, load, and temperature readback. */
function encodeReadState(ids) {
    return withChecksum(ids && ids.length ? `S ${ids.join(',')}` : 'S');
}
/** @description Controller telemetry reply carrying position word, signed load %, and temperature °C per bus id. */
function encodeChannelState(readings) {
    const items = readings.map((r) => `${r.id}=${Math.round(r.pos)}:${Math.round(r.loadPct * 10) / 10}:${Math.round(r.tempC * 10) / 10}`);
    return withChecksum(`STATE ${items.join(',')}`);
}
/** @description Controller replies. */
const encodeOk = (ref) => withChecksum(`OK ${ref}`);
exports.encodeOk = encodeOk;
const encodeErr = (ref, reason) => withChecksum(`ERR ${ref} ${reason.replace(/[*\r\n]/g, ' ')}`);
exports.encodeErr = encodeErr;
function encodeHelloReply(board, channels, transport) {
    const base = `HELLO ${exports.PROTOCOL_NAME}/${exports.PROTOCOL_VERSION} board=${board} channels=${channels}`;
    return withChecksum(transport ? `${base} transport=${transport}` : base);
}
const encodeEstopped = () => withChecksum('ESTOP');
exports.encodeEstopped = encodeEstopped;
const INT = /^\d{1,6}$/;
const SIGNED_NUM = /^-?\d{1,3}(?:\.\d)?$/;
const int = (s) => (s !== undefined && INT.test(s) ? Number(s) : null);
/**
 * @description Parse one line (with or without its trailing newline). Never throws.
 * @param raw - The line.
 * @returns The typed message, or `invalid` with the reason.
 */
function parseLine(raw) {
    const line = raw.replace(/\r?\n$/, '');
    const star = line.lastIndexOf('*');
    if (star < 0 || line.length - star !== 3)
        return { kind: 'invalid', reason: 'missing checksum', line };
    const body = line.slice(0, star);
    if (checksum(body) !== line.slice(star + 1).toUpperCase())
        return { kind: 'invalid', reason: 'bad checksum', line };
    const parts = body.split(' ');
    switch (parts[0]) {
        case 'H': return parts.length === 1 ? { kind: 'hello' } : { kind: 'invalid', reason: 'hello takes no arguments', line };
        case 'E': return { kind: 'estop' };
        case 'R': return { kind: 'release' };
        case 'ESTOP': return { kind: 'estopped' };
        case 'L': {
            const c = int(parts[1]);
            const lo = int(parts[2]);
            const hi = int(parts[3]);
            return c !== null && lo !== null && hi !== null && lo < hi && parts.length === 4 ? { kind: 'limits', channel: c, minUs: lo, maxUs: hi } : { kind: 'invalid', reason: 'limits need channel min max', line };
        }
        case 'LB': return parseBusLimits(parts, line);
        case 'F': return parseFrame(parts, line);
        case 'P': return parseBusFrame(parts, line);
        case 'S': return parseQueryState(parts, line);
        case 'STATE': return parseChannelState(parts, line);
        case 'OK': return parts.length >= 2 ? { kind: 'ok', ref: parts.slice(1).join(' ') } : { kind: 'invalid', reason: 'ok needs a reference', line };
        case 'ERR': return parts.length >= 3 ? { kind: 'err', ref: parts[1], reason: parts.slice(2).join(' ') } : { kind: 'invalid', reason: 'err needs a reference and a reason', line };
        case 'HELLO': return parseHello(parts, line);
        default: return { kind: 'invalid', reason: `unknown message ${parts[0]}`, line };
    }
}
function parseFrame(parts, line) {
    const seq = int(parts[1]);
    if (seq === null || parts.length > 3)
        return { kind: 'invalid', reason: 'frame needs a sequence number', line };
    const pairs = [];
    if (parts.length === 3) {
        for (const item of parts[2].split(',')) {
            const m = /^(\d{1,3})=(\d{3,4})$/.exec(item);
            if (!m)
                return { kind: 'invalid', reason: `bad output ${item}`, line };
            pairs.push([Number(m[1]), Number(m[2])]);
        }
    }
    return { kind: 'frame', seq, pairs };
}
function parseBusLimits(parts, line) {
    const ch = int(parts[1]);
    const lo = int(parts[2]);
    const hi = int(parts[3]);
    if (parts.length !== 4 || ch === null || ch > 253 || lo === null || hi === null || lo < exports.BUS_POS_MIN || hi > exports.BUS_POS_MAX || lo >= hi) {
        return { kind: 'invalid', reason: 'bus limits need id minPos maxPos within 0..4095', line };
    }
    return { kind: 'bus-limits', channel: ch, minPos: lo, maxPos: hi };
}
function parseBusFrame(parts, line) {
    const seq = int(parts[1]);
    if (seq === null || parts.length > 3)
        return { kind: 'invalid', reason: 'bus frame needs a sequence number', line };
    const pairs = [];
    if (parts.length === 3) {
        for (const item of parts[2].split(',')) {
            const m = /^(\d{1,3})=(\d{1,4})$/.exec(item);
            if (!m)
                return { kind: 'invalid', reason: `bad bus position ${item}`, line };
            const id = Number(m[1]);
            const pos = Number(m[2]);
            if (id > 253 || pos < exports.BUS_POS_MIN || pos > exports.BUS_POS_MAX)
                return { kind: 'invalid', reason: `bus position out of range ${item}`, line };
            pairs.push([id, pos]);
        }
    }
    return { kind: 'bus-frame', seq, pairs };
}
function parseQueryState(parts, line) {
    if (parts.length === 1)
        return { kind: 'query-state', ids: [] };
    if (parts.length > 2)
        return { kind: 'invalid', reason: 'query takes optional comma-separated ids', line };
    const ids = [];
    for (const item of parts[1].split(',')) {
        const id = int(item);
        if (id === null || id > 253)
            return { kind: 'invalid', reason: `bad bus id ${item}`, line };
        ids.push(id);
    }
    return { kind: 'query-state', ids };
}
function parseChannelState(parts, line) {
    if (parts.length !== 2 || !parts[1])
        return { kind: 'invalid', reason: 'state needs id=pos:load:temp entries', line };
    const readings = [];
    for (const item of parts[1].split(',')) {
        const eq = item.indexOf('=');
        if (eq <= 0)
            return { kind: 'invalid', reason: `bad state entry ${item}`, line };
        const id = int(item.slice(0, eq));
        const fields = item.slice(eq + 1).split(':');
        if (id === null || id > 253 || fields.length !== 3)
            return { kind: 'invalid', reason: `bad state entry ${item}`, line };
        const pos = int(fields[0]);
        if (pos === null || pos < exports.BUS_POS_MIN || pos > exports.BUS_POS_MAX)
            return { kind: 'invalid', reason: `bad state position ${item}`, line };
        if (!SIGNED_NUM.test(fields[1]) || !SIGNED_NUM.test(fields[2]))
            return { kind: 'invalid', reason: `bad state load/temp ${item}`, line };
        const loadPct = Number(fields[1]);
        const tempC = Number(fields[2]);
        if (loadPct < -100 || loadPct > 100 || tempC < -20 || tempC > 150)
            return { kind: 'invalid', reason: `state telemetry out of range ${item}`, line };
        readings.push({ id, pos, loadPct, tempC });
    }
    return { kind: 'channel-state', readings };
}
function parseHello(parts, line) {
    if (parts.length !== 4 && parts.length !== 5)
        return { kind: 'invalid', reason: 'hello reply needs name/version board= channels= [transport=]', line };
    const m = /^([a-z-]+)\/(\d+)$/.exec(parts[1] ?? '');
    const board = /^board=([a-z0-9-]+)$/.exec(parts[2] ?? '');
    const channels = /^channels=(\d{1,3})$/.exec(parts[3] ?? '');
    if (!m || !board || !channels)
        return { kind: 'invalid', reason: 'hello reply needs name/version board= channels=', line };
    if (parts.length === 5) {
        const t = /^transport=(web-serial|wifi-tcp)$/.exec(parts[4] ?? '');
        if (!t)
            return { kind: 'invalid', reason: 'hello reply transport must be web-serial or wifi-tcp', line };
        return { kind: 'hello-reply', name: m[1], version: Number(m[2]), board: board[1], channels: Number(channels[1]), transport: t[1] };
    }
    return { kind: 'hello-reply', name: m[1], version: Number(m[2]), board: board[1], channels: Number(channels[1]) };
}
/**
 * @description The lines that stream a compiled pulse table: delta frames with periodic keyframes.
 * @param outputs - Output number per column.
 * @param pulses - Pulse microseconds per frame, per column.
 * @param startSeq - First sequence number.
 * @returns One encoded line per frame.
 */
function frameLines(outputs, pulses, startSeq = 1) {
    const lines = [];
    let previous = null;
    pulses.forEach((row, f) => {
        const full = previous === null || f % exports.KEYFRAME_EVERY === 0;
        const pairs = [];
        row.forEach((us, i) => { if (full || us !== previous[i])
            pairs.push([outputs[i], us]); });
        lines.push(encodeFrame(startSeq + f, pairs));
        previous = row;
    });
    return lines;
}
/** @description Convert a compiled pulse table to 12-bit bus position words (0…4095) per channel clamp range. */
function positionsForPulses(pulses, clamps) {
    return pulses.map((row) => row.map((us, i) => pulseToBusPos(us, clamps[i].minUs, clamps[i].maxUs)));
}
/** @description Delta-encoded `P <seq> id=pos,…` frame lines for a `serial-bus` controller board. */
function busFrameLines(outputs, positions, startSeq = 1) {
    const lines = [];
    let previous = null;
    positions.forEach((row, f) => {
        const full = previous === null || f % exports.KEYFRAME_EVERY === 0;
        const pairs = [];
        row.forEach((pos, i) => { if (full || pos !== previous[i])
            pairs.push([outputs[i], pos]); });
        lines.push(encodeBusFrame(startSeq + f, pairs));
        previous = row;
    });
    return lines;
}
/** @description Choose PWM `F` or serial-bus `P` frame lines based on the rig's controller board. */
function frameLinesForBoard(board, outputs, pulses, clamps, startSeq = 1) {
    if (board === 'serial-bus')
        return busFrameLines(outputs, positionsForPulses(pulses, clamps), startSeq);
    return frameLines(outputs, pulses, startSeq);
}
/** @description Split a byte stream into complete lines, keeping the remainder. */
function splitLines(buffer) {
    const parts = buffer.split('\n');
    const rest = parts.pop() ?? '';
    return { lines: parts.filter((l) => l.trim().length > 0), rest };
}
/** @description The protocol as the capabilities route publishes it. */
function describeProtocol() {
    return {
        name: exports.PROTOCOL_NAME, version: exports.PROTOCOL_VERSION, framing: 'ASCII line, `*XX` XOR checksum of the body, LF', baud: 115200, keyframeEvery: exports.KEYFRAME_EVERY, watchdogMs: exports.WATCHDOG_MS,
        busPositionRange: [exports.BUS_POS_MIN, exports.BUS_POS_MAX],
        host: {
            H: 'hello',
            'L ch min max': 'controller-side PWM pulse clamps',
            'LB id minPos maxPos': 'controller-side serial-bus 12-bit position clamps (0..4095)',
            'F seq ch=us,…': 'PWM frame (delta; empty = heartbeat)',
            'P seq id=pos,…': 'serial-bus position word frame (delta, 0..4095; empty = heartbeat)',
            'S [id,…]': 'query serial-bus servo position / load / temperature telemetry',
            E: 'e-stop: outputs off, latched',
            R: 'release e-stop',
        },
        controller: {
            'HELLO name/ver board= channels= [transport=]': 'hello reply (optional transport=web-serial|wifi-tcp)',
            'OK ref': 'acknowledged',
            'ERR ref reason': 'refused',
            'STATE id=pos:load:temp,…': 'serial-bus readback telemetry for channel-state senses',
            ESTOP: 'outputs are off',
        },
        example: {
            frame: encodeFrame(7, [[0, 1500], [1, 1720]]).trim(),
            busFrame: encodeBusFrame(7, [[1, 2048], [2, 2498]]).trim(),
            channelState: encodeChannelState([{ id: 1, pos: 2048, loadPct: 12, tempC: 34 }]).trim(),
            wifiHello: encodeHelloReply('pca9685', 16, 'wifi-tcp').trim(),
            hello: (0, exports.encodeHello)().trim(),
        },
    };
}
