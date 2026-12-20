(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AnimatronicsSerial = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /**
   * @description Create a controller link.
   * @param {object} deps - { serial, protocol, onMessage, onState, now, setTimeout, clearTimeout, TextEncoder, TextDecoder, baud }
   * @returns {object} The link: connect, disconnect, send, sendLines, stream, estop, release, state, hello, counters.
   */
  function createControllerLink(deps) {
    const serial = deps.serial;
    const protocol = deps.protocol;
    const onMessage = deps.onMessage || function () {};
    const onState = deps.onState || function () {};
    const now = deps.now || (() => Date.now());
    const wait = (ms) => new Promise((resolve) => (deps.setTimeout || setTimeout)(resolve, ms));
    const Enc = deps.TextEncoder || TextEncoder; const Dec = deps.TextDecoder || TextDecoder;
    const encoder = new Enc();
    const link = { state: 'disconnected', hello: null, channelState: null, stateCount: 0, counters: { sent: 0, ok: 0, err: 0, invalid: 0 }, lastError: null };
    let port = null; let writer = null; let reader = null; let streaming = null; let readLoop = null;

    function setState(next) { link.state = next; onState(next, link); }

    async function readForever() {
      const decoder = new Dec();
      let rest = '';
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          const split = protocol.splitLines(rest + decoder.decode(value, { stream: true }));
          rest = split.rest;
          for (const line of split.lines) handle(protocol.parseLine(line));
        }
      } catch (error) {
        if (link.state !== 'disconnected') { link.lastError = String(error && error.message || error); setState('disconnected'); }
      }
    }

    function handle(msg) {
      if (msg.kind === 'ok') link.counters.ok += 1;
      else if (msg.kind === 'err') { link.counters.err += 1; link.lastError = msg.reason; }
      else if (msg.kind === 'invalid') link.counters.invalid += 1;
      else if (msg.kind === 'hello-reply') link.hello = msg;
      else if (msg.kind === 'channel-state') { link.channelState = msg.readings; link.stateCount += 1; }
      else if (msg.kind === 'estopped') setState('estopped');
      onMessage(msg, link);
    }

    /** @description Ask the person for a port and open it. */
    async function connect() {
      if (!serial || typeof serial.requestPort !== 'function') throw new Error('Web Serial is not available here — use a Chromium desktop browser over HTTPS or localhost');
      setState('connecting');
      try {
        port = await serial.requestPort();
        await port.open({ baudRate: deps.baud || 115200 });
        writer = port.writable.getWriter();
        reader = port.readable.getReader();
        readLoop = readForever();
        setState('connected');
      } catch (error) { link.lastError = String(error && error.message || error); setState('disconnected'); throw error; }
    }

    /** @description Stop any stream, release the port. */
    async function disconnect() {
      if (streaming) streaming.abort = true;
      setState('disconnected');
      try { if (reader) { await reader.cancel(); reader.releaseLock(); } } catch (_) { /* closing */ }
      try { if (writer) { writer.releaseLock(); } } catch (_) { /* closing */ }
      try { if (port) await port.close(); } catch (_) { /* closing */ }
      if (readLoop) { try { await readLoop; } catch (_) { /* closed */ } }
      port = null; writer = null; reader = null; readLoop = null; link.hello = null; link.channelState = null; link.stateCount = 0;
    }

    /** @description Write one protocol line (already checksummed by the server). */
    async function send(line) {
      if (!writer) throw new Error('controller is not connected');
      await writer.write(encoder.encode(line.endsWith('\n') ? line : line + '\n'));
      link.counters.sent += 1;
    }
    async function sendLines(lines) { for (const line of lines) await send(line); }

    /**
     * @description Stream frame lines at the frame period. Resolves {sent, aborted}.
     * @param {string[]} lines - One line per frame.
     * @param {number} frameMs - Period.
     * @param {object} [opts] - { onProgress(i) }
     */
    async function stream(lines, frameMs, opts) {
      if (!writer) throw new Error('controller is not connected');
      if (streaming) streaming.abort = true;
      const me = { abort: false }; streaming = me;
      setState('streaming');
      const start = now();
      let sent = 0;
      for (let i = 0; i < lines.length; i += 1) {
        if (me.abort) break;
        const due = start + i * frameMs;
        const delay = due - now();
        if (delay > 0) await wait(delay);
        if (me.abort) break;
        await send(lines[i]);
        sent += 1;
        if (opts && opts.onProgress) opts.onProgress(i, lines.length);
      }
      if (streaming === me) { streaming = null; if (link.state === 'streaming') setState('connected'); }
      return { sent, aborted: me.abort };
    }

    /** @description E-STOP: abort any stream and send the stop line ahead of everything. */
    async function estop(line) {
      if (streaming) streaming.abort = true;
      setState('estopped');
      if (writer) await send(line);
    }
    /** @description Release the controller's e-stop latch (the rig still has to be armed again). */
    async function release(line) { await send(line); setState('connected'); }

    return Object.assign(link, { connect, disconnect, send, sendLines, stream, estop, release, isConnected: () => Boolean(writer) });
  }

  /** @description Validate a browser WebSocket endpoint for `wifi-tcp` (`ws://` or `wss://`, no credentials). */
  function validateWifiEndpoint(raw) {
    const s = typeof raw === 'string' ? raw.trim() : '';
    const m = /^(ws|wss):\/\/([a-zA-Z0-9.-]+|\[[0-9a-fA-F:]+\]):(\d{1,5})(\/[a-zA-Z0-9._~/-]*)?$/.exec(s);
    if (!m) throw new Error('Wi-Fi endpoint must be ws:// or wss:// host:port (for example ws://prop.local:7338)');
    const port = Number(m[3]);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Wi-Fi endpoint port must be between 1 and 65535');
    return s;
  }

  /**
   * @description Create a Wi-Fi controller link speaking `oshal-animatronics/1` over WebSocket.
   * @param {object} deps - { endpoint, WebSocket, protocol, onMessage, onState, now, setTimeout }
   * @returns {object} Same link surface as createControllerLink: connect, disconnect, send, sendLines, stream, estop, release, isConnected.
   */
  function createWifiLink(deps) {
    const protocol = deps.protocol;
    const onMessage = deps.onMessage || function () {};
    const onState = deps.onState || function () {};
    const now = deps.now || (() => Date.now());
    const wait = (ms) => new Promise((resolve) => (deps.setTimeout || setTimeout)(resolve, ms));
    const WS = deps.WebSocket || (typeof WebSocket !== 'undefined' ? WebSocket : null);
    const link = { state: 'disconnected', transport: 'wifi-tcp', endpoint: deps.endpoint || '', hello: null, channelState: null, stateCount: 0, counters: { sent: 0, ok: 0, err: 0, invalid: 0 }, lastError: null };
    let socket = null; let streaming = null; let rest = '';

    function setState(next) { link.state = next; onState(next, link); }
    function handle(msg) {
      if (msg.kind === 'ok') link.counters.ok += 1;
      else if (msg.kind === 'err') { link.counters.err += 1; link.lastError = msg.reason; }
      else if (msg.kind === 'invalid') link.counters.invalid += 1;
      else if (msg.kind === 'hello-reply') link.hello = msg;
      else if (msg.kind === 'channel-state') { link.channelState = msg.readings; link.stateCount += 1; }
      else if (msg.kind === 'estopped') setState('estopped');
      onMessage(msg, link);
    }

    async function connect(overrideEndpoint) {
      if (typeof WS !== 'function') throw new Error('WebSocket is not available in this browser');
      const target = validateWifiEndpoint(overrideEndpoint !== undefined ? overrideEndpoint : link.endpoint);
      link.endpoint = target;
      setState('connecting');
      rest = '';
      await new Promise((resolve, reject) => {
        let settled = false;
        const ws = new WS(target);
        const fail = (err) => {
          const msg = String(err && err.message || 'Wi-Fi controller connection failed');
          link.lastError = msg;
          if (!settled) { settled = true; socket = null; setState('disconnected'); reject(new Error(msg)); }
        };
        ws.addEventListener('open', () => {
          socket = ws;
          if (!settled) { settled = true; setState('connected'); resolve(); }
        });
        ws.addEventListener('message', (ev) => {
          const text = typeof ev.data === 'string' ? ev.data : '';
          const split = protocol.splitLines(rest + text);
          rest = split.rest;
          for (const line of split.lines) handle(protocol.parseLine(line));
        });
        ws.addEventListener('error', () => fail(new Error('Wi-Fi controller socket error')));
        ws.addEventListener('close', () => {
          if (streaming) streaming.abort = true;
          const wasConnected = socket === ws;
          socket = null;
          if (!settled) { settled = true; setState('disconnected'); reject(new Error('Wi-Fi controller closed before opening')); }
          else if (wasConnected && link.state !== 'disconnected') setState('disconnected');
        });
      });
    }

    async function disconnect() {
      if (streaming) streaming.abort = true;
      setState('disconnected');
      const ws = socket; socket = null;
      try { if (ws) ws.close(); } catch (_) { /* closing */ }
      link.hello = null; link.channelState = null; link.stateCount = 0; rest = '';
    }

    async function send(line) {
      if (!socket || socket.readyState !== 1) throw new Error('Wi-Fi controller is not connected');
      socket.send(line.endsWith('\n') ? line : line + '\n');
      link.counters.sent += 1;
    }
    async function sendLines(lines) { for (const line of lines) await send(line); }

    async function stream(lines, frameMs, opts) {
      if (!socket || socket.readyState !== 1) throw new Error('Wi-Fi controller is not connected');
      if (streaming) streaming.abort = true;
      const me = { abort: false }; streaming = me;
      setState('streaming');
      const start = now(); let sent = 0;
      for (let i = 0; i < lines.length; i += 1) {
        if (me.abort) break;
        const delay = start + i * frameMs - now();
        if (delay > 0) await wait(delay);
        if (me.abort) break;
        await send(lines[i]);
        sent += 1;
        if (opts && opts.onProgress) opts.onProgress(i, lines.length);
      }
      if (streaming === me) { streaming = null; if (link.state === 'streaming') setState('connected'); }
      return { sent, aborted: me.abort };
    }

    async function estop(line) {
      if (streaming) streaming.abort = true;
      setState('estopped');
      if (socket && socket.readyState === 1) await send(line);
    }
    async function release(line) { await send(line); setState('connected'); }

    return Object.assign(link, { connect, disconnect, send, sendLines, stream, estop, release, isConnected: () => Boolean(socket && socket.readyState === 1) });
  }

  /** @description Is Web Serial available in this browser? */
  function supported(nav) { const n = nav || (typeof navigator !== 'undefined' ? navigator : null); return Boolean(n && n.serial && typeof n.serial.requestPort === 'function'); }
  /** @description Is WebSocket available for Wi-Fi transport? */
  function wifiSupported(win) { const w = win || (typeof window !== 'undefined' ? window : null); return Boolean(w && typeof w.WebSocket === 'function'); }

  return { createControllerLink, createWifiLink, validateWifiEndpoint, supported, wifiSupported };
}));
