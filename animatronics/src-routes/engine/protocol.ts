
/** @description Protocol name and version the hello reply carries. */
export const PROTOCOL_NAME = 'oshal-animatronics';
export const PROTOCOL_VERSION = 1;
/** @description A full (non-delta) frame is sent every this many frames. */
export const KEYFRAME_EVERY = 25;
/** @description The controller holds the last frame for this long without traffic before it releases to neutral. */
export const WATCHDOG_MS = 3000;
/** @description 12-bit serial bus servo encoder word bounds (Feetech STS / Dynamixel class). */
export const BUS_POS_MIN = 0;
export const BUS_POS_MAX = 4095;
export const BUS_POS_CENTER = 2048;

/** @description One bus servo readback sample (position word, signed load %, temperature °C). */
export interface BusChannelReading { id: number; pos: number; loadPct: number; tempC: number }

/** @description Supported transport labels carried in a controller HELLO reply (BACKLOG B8). */
export type HelloTransport = 'web-serial' | 'wifi-tcp';

/** @description Messages in either direction. */
export type Message =
  | { kind: 'hello' }
  | { kind: 'limits'; channel: number; minUs: number; maxUs: number }
  | { kind: 'bus-limits'; channel: number; minPos: number; maxPos: number }
  | { kind: 'frame'; seq: number; pairs: Array<[number, number]> }
  | { kind: 'bus-frame'; seq: number; pairs: Array<[number, number]> }
  | { kind: 'query-state'; ids: number[] }
  | { kind: 'channel-state'; readings: BusChannelReading[] }
  | { kind: 'estop' }
  | { kind: 'release' }
  | { kind: 'ok'; ref: string }
  | { kind: 'err'; ref: string; reason: string }
  | { kind: 'hello-reply'; name: string; version: number; board: string; channels: number; transport?: HelloTransport }
  | { kind: 'estopped' }
  | { kind: 'invalid'; reason: string; line: string };

/** @description Two-hex-digit XOR of every character of the body. */
export function checksum(body: string): string {
  let x = 0;
  for (let i = 0; i < body.length; i += 1) x ^= body.charCodeAt(i) & 0xff;
  return x.toString(16).toUpperCase().padStart(2, '0');
}

/** @description Terminate a body with its checksum and newline. */
export function withChecksum(body: string): string { return `${body}*${checksum(body)}\n`; }

/** @description Map a pulse-equivalent microsecond value inside [minUs, maxUs] into a 12-bit bus position word (0…4095). */
export function pulseToBusPos(us: number, minUs: number, maxUs: number): number {
  const span = maxUs - minUs;
  if (!Number.isFinite(us) || !Number.isFinite(span) || span <= 0) return BUS_POS_CENTER;
  const frac = Math.min(1, Math.max(0, (us - minUs) / span));
  return Math.round(BUS_POS_MIN + frac * (BUS_POS_MAX - BUS_POS_MIN));
}

/** @description Inverse of `pulseToBusPos`: map a 12-bit bus position word (0…4095) back to pulse-equivalent microseconds. */
export function busPosToPulse(pos: number, minUs: number, maxUs: number): number {
  const span = maxUs - minUs;
  if (!Number.isFinite(pos) || !Number.isFinite(span) || span <= 0) return Math.round((minUs + maxUs) / 2);
  const clamped = Math.min(BUS_POS_MAX, Math.max(BUS_POS_MIN, pos));
  return minUs + ((clamped - BUS_POS_MIN) / (BUS_POS_MAX - BUS_POS_MIN)) * span;
}

export const encodeHello = (): string => withChecksum('H');
export const encodeEstop = (): string => withChecksum('E');
export const encodeRelease = (): string => withChecksum('R');
/** @description Controller-side hard clamps for one PWM output. */
export function encodeLimits(channel: number, minUs: number, maxUs: number): string { return withChecksum(`L ${channel} ${minUs} ${maxUs}`); }
/** @description Controller-side hard position-word clamps (0…4095) for one serial-bus servo id. */
export function encodeBusLimits(channel: number, minPos: number, maxPos: number): string { return withChecksum(`LB ${channel} ${Math.round(minPos)} ${Math.round(maxPos)}`); }
/** @description One PWM frame: sequence number and the outputs it sets (may be empty = heartbeat). */
export function encodeFrame(seq: number, pairs: Array<[number, number]>): string {
  return withChecksum(pairs.length ? `F ${seq} ${pairs.map(([c, us]) => `${c}=${us}`).join(',')}` : `F ${seq}`);
}
/** @description One serial-bus frame: sequence number and `id=pos` position words (may be empty = heartbeat). */
export function encodeBusFrame(seq: number, pairs: Array<[number, number]>): string {
  return withChecksum(pairs.length ? `P ${seq} ${pairs.map(([id, pos]) => `${id}=${pos}`).join(',')}` : `P ${seq}`);
}
/** @description Host query asking a serial-bus controller for position, load, and temperature readback. */
export function encodeReadState(ids?: number[]): string {
  return withChecksum(ids && ids.length ? `S ${ids.join(',')}` : 'S');
}
/** @description Controller telemetry reply carrying position word, signed load %, and temperature °C per bus id. */
export function encodeChannelState(readings: BusChannelReading[]): string {
  const items = readings.map((r) => `${r.id}=${Math.round(r.pos)}:${Math.round(r.loadPct * 10) / 10}:${Math.round(r.tempC * 10) / 10}`);
  return withChecksum(`STATE ${items.join(',')}`);
}
/** @description Controller replies. */
export const encodeOk = (ref: string): string => withChecksum(`OK ${ref}`);
export const encodeErr = (ref: string, reason: string): string => withChecksum(`ERR ${ref} ${reason.replace(/[*\r\n]/g, ' ')}`);
export function encodeHelloReply(board: string, channels: number, transport?: HelloTransport): string {
  const base = `HELLO ${PROTOCOL_NAME}/${PROTOCOL_VERSION} board=${board} channels=${channels}`;
  return withChecksum(transport ? `${base} transport=${transport}` : base);
}
export const encodeEstopped = (): string => withChecksum('ESTOP');

const INT = /^\d{1,6}$/;
const SIGNED_NUM = /^-?\d{1,3}(?:\.\d)?$/;
const int = (s: string | undefined): number | null => (s !== undefined && INT.test(s) ? Number(s) : null);

/**
 * @description Parse one line (with or without its trailing newline). Never throws.
 * @param raw - The line.
 * @returns The typed message, or `invalid` with the reason.
 */
export function parseLine(raw: string): Message {
  const line = raw.replace(/\r?\n$/, '');
  const star = line.lastIndexOf('*');
  if (star < 0 || line.length - star !== 3) return { kind: 'invalid', reason: 'missing checksum', line };
  const body = line.slice(0, star);
  if (checksum(body) !== line.slice(star + 1).toUpperCase()) return { kind: 'invalid', reason: 'bad checksum', line };
  const parts = body.split(' ');
  switch (parts[0]) {
    case 'H': return parts.length === 1 ? { kind: 'hello' } : { kind: 'invalid', reason: 'hello takes no arguments', line };
    case 'E': return { kind: 'estop' };
    case 'R': return { kind: 'release' };
    case 'ESTOP': return { kind: 'estopped' };
    case 'L': { const c = int(parts[1]); const lo = int(parts[2]); const hi = int(parts[3]); return c !== null && lo !== null && hi !== null && lo < hi && parts.length === 4 ? { kind: 'limits', channel: c, minUs: lo, maxUs: hi } : { kind: 'invalid', reason: 'limits need channel min max', line }; }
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

function parseFrame(parts: string[], line: string): Message {
  const seq = int(parts[1]);
  if (seq === null || parts.length > 3) return { kind: 'invalid', reason: 'frame needs a sequence number', line };
  const pairs: Array<[number, number]> = [];
  if (parts.length === 3) {
    for (const item of parts[2].split(',')) {
      const m = /^(\d{1,3})=(\d{3,4})$/.exec(item);
      if (!m) return { kind: 'invalid', reason: `bad output ${item}`, line };
      pairs.push([Number(m[1]), Number(m[2])]);
    }
  }
  return { kind: 'frame', seq, pairs };
}

function parseBusLimits(parts: string[], line: string): Message {
  const ch = int(parts[1]); const lo = int(parts[2]); const hi = int(parts[3]);
  if (parts.length !== 4 || ch === null || ch > 253 || lo === null || hi === null || lo < BUS_POS_MIN || hi > BUS_POS_MAX || lo >= hi) {
    return { kind: 'invalid', reason: 'bus limits need id minPos maxPos within 0..4095', line };
  }
  return { kind: 'bus-limits', channel: ch, minPos: lo, maxPos: hi };
}

function parseBusFrame(parts: string[], line: string): Message {
  const seq = int(parts[1]);
  if (seq === null || parts.length > 3) return { kind: 'invalid', reason: 'bus frame needs a sequence number', line };
  const pairs: Array<[number, number]> = [];
  if (parts.length === 3) {
    for (const item of parts[2].split(',')) {
      const m = /^(\d{1,3})=(\d{1,4})$/.exec(item);
      if (!m) return { kind: 'invalid', reason: `bad bus position ${item}`, line };
      const id = Number(m[1]); const pos = Number(m[2]);
      if (id > 253 || pos < BUS_POS_MIN || pos > BUS_POS_MAX) return { kind: 'invalid', reason: `bus position out of range ${item}`, line };
      pairs.push([id, pos]);
    }
  }
  return { kind: 'bus-frame', seq, pairs };
}

function parseQueryState(parts: string[], line: string): Message {
  if (parts.length === 1) return { kind: 'query-state', ids: [] };
  if (parts.length > 2) return { kind: 'invalid', reason: 'query takes optional comma-separated ids', line };
  const ids: number[] = [];
  for (const item of parts[1].split(',')) {
    const id = int(item);
    if (id === null || id > 253) return { kind: 'invalid', reason: `bad bus id ${item}`, line };
    ids.push(id);
  }
  return { kind: 'query-state', ids };
}

function parseChannelState(parts: string[], line: string): Message {
  if (parts.length !== 2 || !parts[1]) return { kind: 'invalid', reason: 'state needs id=pos:load:temp entries', line };
  const readings: BusChannelReading[] = [];
  for (const item of parts[1].split(',')) {
    const eq = item.indexOf('=');
    if (eq <= 0) return { kind: 'invalid', reason: `bad state entry ${item}`, line };
    const id = int(item.slice(0, eq));
    const fields = item.slice(eq + 1).split(':');
    if (id === null || id > 253 || fields.length !== 3) return { kind: 'invalid', reason: `bad state entry ${item}`, line };
    const pos = int(fields[0]);
    if (pos === null || pos < BUS_POS_MIN || pos > BUS_POS_MAX) return { kind: 'invalid', reason: `bad state position ${item}`, line };
    if (!SIGNED_NUM.test(fields[1]) || !SIGNED_NUM.test(fields[2])) return { kind: 'invalid', reason: `bad state load/temp ${item}`, line };
    const loadPct = Number(fields[1]); const tempC = Number(fields[2]);
    if (loadPct < -100 || loadPct > 100 || tempC < -20 || tempC > 150) return { kind: 'invalid', reason: `state telemetry out of range ${item}`, line };
    readings.push({ id, pos, loadPct, tempC });
  }
  return { kind: 'channel-state', readings };
}

function parseHello(parts: string[], line: string): Message {
  if (parts.length !== 4 && parts.length !== 5) return { kind: 'invalid', reason: 'hello reply needs name/version board= channels= [transport=]', line };
  const m = /^([a-z-]+)\/(\d+)$/.exec(parts[1] ?? '');
  const board = /^board=([a-z0-9-]+)$/.exec(parts[2] ?? '');
  const channels = /^channels=(\d{1,3})$/.exec(parts[3] ?? '');
  if (!m || !board || !channels) return { kind: 'invalid', reason: 'hello reply needs name/version board= channels=', line };
  if (parts.length === 5) {
    const t = /^transport=(web-serial|wifi-tcp)$/.exec(parts[4] ?? '');
    if (!t) return { kind: 'invalid', reason: 'hello reply transport must be web-serial or wifi-tcp', line };
    return { kind: 'hello-reply', name: m[1], version: Number(m[2]), board: board[1], channels: Number(channels[1]), transport: t[1] as HelloTransport };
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
export function frameLines(outputs: number[], pulses: number[][], startSeq = 1): string[] {
  const lines: string[] = [];
  let previous: number[] | null = null;
  pulses.forEach((row, f) => {
    const full = previous === null || f % KEYFRAME_EVERY === 0;
    const pairs: Array<[number, number]> = [];
    row.forEach((us, i) => { if (full || us !== (previous as number[])[i]) pairs.push([outputs[i], us]); });
    lines.push(encodeFrame(startSeq + f, pairs));
    previous = row;
  });
  return lines;
}

/** @description Convert a compiled pulse table to 12-bit bus position words (0…4095) per channel clamp range. */
export function positionsForPulses(pulses: number[][], clamps: Array<{ minUs: number; maxUs: number }>): number[][] {
  return pulses.map((row) => row.map((us, i) => pulseToBusPos(us, clamps[i].minUs, clamps[i].maxUs)));
}

/** @description Delta-encoded `P <seq> id=pos,…` frame lines for a `serial-bus` controller board. */
export function busFrameLines(outputs: number[], positions: number[][], startSeq = 1): string[] {
  const lines: string[] = [];
  let previous: number[] | null = null;
  positions.forEach((row, f) => {
    const full = previous === null || f % KEYFRAME_EVERY === 0;
    const pairs: Array<[number, number]> = [];
    row.forEach((pos, i) => { if (full || pos !== (previous as number[])[i]) pairs.push([outputs[i], pos]); });
    lines.push(encodeBusFrame(startSeq + f, pairs));
    previous = row;
  });
  return lines;
}

/** @description Choose PWM `F` or serial-bus `P` frame lines based on the rig's controller board. */
export function frameLinesForBoard(board: string, outputs: number[], pulses: number[][], clamps: Array<{ minUs: number; maxUs: number }>, startSeq = 1): string[] {
  if (board === 'serial-bus') return busFrameLines(outputs, positionsForPulses(pulses, clamps), startSeq);
  return frameLines(outputs, pulses, startSeq);
}

/** @description Split a byte stream into complete lines, keeping the remainder. */
export function splitLines(buffer: string): { lines: string[]; rest: string } {
  const parts = buffer.split('\n');
  const rest = parts.pop() ?? '';
  return { lines: parts.filter((l) => l.trim().length > 0), rest };
}

/** @description The protocol as the capabilities route publishes it. */
export function describeProtocol(): Record<string, unknown> {
  return {
    name: PROTOCOL_NAME, version: PROTOCOL_VERSION, framing: 'ASCII line, `*XX` XOR checksum of the body, LF', baud: 115200, keyframeEvery: KEYFRAME_EVERY, watchdogMs: WATCHDOG_MS,
    busPositionRange: [BUS_POS_MIN, BUS_POS_MAX],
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
      hello: encodeHello().trim(),
    },
  };
}
