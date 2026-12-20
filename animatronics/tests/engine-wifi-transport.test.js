/**
 *
 * Dependency-free: plain node against routes/engine and tools/. Run: node --test "tests/*-*.test.js"
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const E = require(path.join(__dirname, '..', 'routes', 'engine', 'index.js'));
const Serial = require(path.join(__dirname, '..', 'tools', 'animatronics-serial.js'));

test('HELLO reply carries optional transport=web-serial|wifi-tcp and refuses unknown transports', () => {
  const legacy = E.encodeHelloReply('pca9685', 16);
  assert.equal(E.checksum('HELLO oshal-animatronics/1 board=pca9685 channels=16'), '21');
  assert.deepEqual(E.parseLine(legacy), { kind: 'hello-reply', name: 'oshal-animatronics', version: 1, board: 'pca9685', channels: 16 });
  const wifi = E.encodeHelloReply('pca9685', 16, 'wifi-tcp');
  assert.deepEqual(E.parseLine(wifi), { kind: 'hello-reply', name: 'oshal-animatronics', version: 1, board: 'pca9685', channels: 16, transport: 'wifi-tcp' });
  const usb = E.encodeHelloReply('serial-bus', 32, 'web-serial');
  assert.deepEqual(E.parseLine(usb), { kind: 'hello-reply', name: 'oshal-animatronics', version: 1, board: 'serial-bus', channels: 32, transport: 'web-serial' });
  const bad = E.parseLine(E.withChecksum('HELLO oshal-animatronics/1 board=pca9685 channels=16 transport=carrier-pigeon'));
  assert.equal(bad.kind, 'invalid');
  assert.match(bad.reason, /transport/);
  assert.match(E.describeProtocol().example.wifiHello, /transport=wifi-tcp\*/);
});

test('controller endpoint validates ws/wss/tcp host:port and refuses credentials, query, or bad schemes', () => {
  const plain = E.validateController({ board: 'pca9685', transport: 'web-serial' });
  assert.deepEqual(plain, { board: 'pca9685', transport: 'web-serial', baud: 115200 });
  const wifi = E.validateController({ board: 'pca9685', transport: 'wifi-tcp', endpoint: 'ws://192.168.1.42:7338' });
  assert.equal(wifi.endpoint, 'ws://192.168.1.42:7338');
  assert.equal(E.validateWifiEndpoint('tcp://prop.local:7337'), 'tcp://prop.local:7337');
  assert.equal(E.validateWifiEndpoint('wss://prop.local:7338/ctrl'), 'wss://prop.local:7338/ctrl');
  for (const bad of ['http://192.168.1.1:80', 'ws://user:pass@127.0.0.1:7338', 'ws://127.0.0.1:99999', 'ws://127.0.0.1:7338?token=1', 'javascript:alert(1)']) {
    assert.throws(() => E.validateWifiEndpoint(bad), (e) => e.name === 'ContractError' && e.field === 'controller.endpoint', bad);
  }
});

test('real loopback TCP server speaks oshal-animatronics/1 with HELLO transport=wifi-tcp', async () => {
  const received = [];
  const server = net.createServer((sock) => {
    let rest = '';
    sock.on('data', (chunk) => {
      const split = E.splitLines(rest + chunk.toString('utf8'));
      rest = split.rest;
      for (const raw of split.lines) {
        const msg = E.parseLine(raw);
        received.push(msg);
        if (msg.kind === 'hello') sock.write(E.encodeHelloReply('pca9685', 16, 'wifi-tcp'));
        else if (msg.kind === 'limits') sock.write(E.encodeOk(`L ${msg.channel}`));
        else if (msg.kind === 'frame') sock.write(E.encodeOk(String(msg.seq)));
        else if (msg.kind === 'estop') sock.write(E.encodeEstopped());
        else if (msg.kind === 'release') sock.write(E.encodeOk('R'));
      }
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const replies = [];
    const client = net.createConnection({ host: '127.0.0.1', port });
    await new Promise((resolve) => client.once('connect', resolve));
    let buf = '';
    const done = new Promise((resolve) => {
      client.on('data', (chunk) => {
        const split = E.splitLines(buf + chunk.toString('utf8'));
        buf = split.rest;
        for (const l of split.lines) replies.push(E.parseLine(l));
        if (replies.length >= 5) resolve();
      });
    });
    client.write(E.encodeHello());
    client.write(E.encodeLimits(0, 500, 2400));
    client.write(E.encodeFrame(1, [[0, 1500]]));
    client.write(E.encodeEstop());
    client.write(E.encodeRelease());
    await done;
    client.end();
    assert.equal(replies[0].kind, 'hello-reply');
    assert.equal(replies[0].transport, 'wifi-tcp');
    assert.deepEqual(replies.map((r) => r.kind), ['hello-reply', 'ok', 'ok', 'estopped', 'ok']);
    assert.equal(received[2].kind, 'frame');
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('AnimatronicsSerial.createWifiLink streams paced frames, aborts on E-STOP, and parses HELLO transport=wifi-tcp', async () => {
  const written = [];
  class FakeWS {
    constructor(url) {
      this.url = url; this.readyState = 0; this.listeners = { open: [], message: [], error: [], close: [] };
      queueMicrotask(() => { this.readyState = 1; this.emit('open', {}); });
    }
    addEventListener(type, fn) { this.listeners[type].push(fn); }
    emit(type, ev) { for (const fn of this.listeners[type]) fn(ev); }
    send(data) {
      written.push(data);
      const msg = E.parseLine(data);
      if (msg.kind === 'hello') this.emit('message', { data: E.encodeHelloReply('pca9685', 16, 'wifi-tcp') });
      else if (msg.kind === 'frame') this.emit('message', { data: E.encodeOk(String(msg.seq)) });
      else if (msg.kind === 'estop') this.emit('message', { data: E.encodeEstopped() });
    }
    close() { this.readyState = 3; this.emit('close', {}); }
  }
  let clock = 0;
  const link = Serial.createWifiLink({
    endpoint: 'ws://127.0.0.1:7338', WebSocket: FakeWS, protocol: E,
    now: () => clock, setTimeout: (fn, ms) => { clock += ms; fn(); },
  });
  await link.connect();
  assert.equal(link.isConnected(), true);
  assert.equal(link.transport, 'wifi-tcp');
  await link.send(E.encodeHello());
  assert.equal(link.hello.transport, 'wifi-tcp');
  const lines = E.frameLines([0], Array.from({ length: 20 }, (_, i) => [1500 + i]));
  let stopping = null;
  const r = await link.stream(lines, 20, { onProgress: (i) => { if (i === 3 && !stopping) stopping = link.estop(E.encodeEstop()); } });
  await stopping;
  assert.equal(r.aborted, true);
  assert.equal(written[written.length - 1], 'E*45\n');
  assert.equal(link.state, 'estopped');
  await link.disconnect();
  assert.equal(link.isConnected(), false);
  assert.throws(() => Serial.validateWifiEndpoint('http://bad:80'), /ws:\/\/ or wss:\/\//);
});

test('reference esp32-wifi-tcp sketch declares transport=wifi-tcp, TCP_PORT, WS_PORT, and watchdog', () => {
  const sketch = fs.readFileSync(path.join(__dirname, '..', 'firmware', 'esp32-wifi-tcp', 'animatronics_wifi_tcp.ino'), 'utf8');
  assert.match(sketch, /TRANSPORT\s*=\s*"wifi-tcp"/);
  assert.match(sketch, /TCP_PORT\s*=\s*7337/);
  assert.match(sketch, /WS_PORT\s*=\s*7338/);
  assert.match(sketch, /transport=%s/);
  assert.match(sketch, /WATCHDOG_MS\s*=\s*3000/);
  assert.match(sketch, /outputsOff\(\)/);
});
